use axum::body::Body;
use axum::extract::{Multipart, Path, State};
use axum::http::{header, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;

use crate::app::AppState;
use crate::auth::CurrentUser;
use crate::backups;
use crate::error::{AppError, AppResult};
use crate::model::{
    Backup, BackupIndex, BackupKind, CreateWorldRequest, DataPacks, Dimensions, ResourceKind, ServerState,
    UpdateScheduleRequest, UpdateWorldRequest, World, WorldLayout, WorldStatus,
};
use crate::store::Asset;
use crate::supervisor::{self, ConfigScope};
use crate::util::{dir_size, new_id, now_iso, slugify};

const MAX_WORLD_SIZE: u32 = 29_999_984;

pub fn new_world(req: CreateWorldRequest) -> AppResult<World> {
    let name = req.name.trim();
    if name.is_empty() {
        return Err(AppError::bad_request("Give the world a name."));
    }
    if req.max_world_size == 0 || req.max_world_size > MAX_WORLD_SIZE {
        return Err(AppError::bad_request(format!("World border radius must be between 1 and {MAX_WORLD_SIZE}.")));
    }
    let now = now_iso();
    Ok(World {
        id: new_id("world"),
        name: name.to_owned(),
        folder: slugify(name),
        level_type: req.level_type,
        seed: req.seed.map(|seed| seed.trim().to_owned()).filter(|seed| !seed.is_empty()),
        generate_structures: req.generate_structures,
        generated: false,
        layout: WorldLayout::Vanilla,
        data_version: None,
        saved_with: None,
        max_world_size: req.max_world_size,
        allow_nether: req.allow_nether,
        difficulty: req.difficulty,
        gamemode: req.gamemode,
        hardcore: req.hardcore,
        spawn_protection: 16,
        spawn_monsters: true,
        spawn_npcs: true,
        pvp: true,
        allow_flight: false,
        enable_command_block: false,
        data_packs: DataPacks { enabled: vec!["vanilla".into()], disabled: vec![] },
        size_bytes: 0,
        created_at: now.clone(),
        updated_at: now,
        attached_instance_id: None,
    })
}

pub async fn list(State(app): State<AppState>, user: CurrentUser) -> AppResult<Json<Vec<World>>> {
    Ok(Json(app.store.list_worlds(Some(&user.id)).await?))
}

pub async fn get(State(app): State<AppState>, user: CurrentUser, Path(id): Path<String>) -> AppResult<Json<World>> {
    user.check(&app.store, Asset::World, &id).await?;
    Ok(Json(app.store.get_world(&id).await?))
}

pub async fn create(
    State(app): State<AppState>,
    user: CurrentUser,
    Json(req): Json<CreateWorldRequest>,
) -> AppResult<(StatusCode, Json<World>)> {
    let world = new_world(req)?;
    app.store.insert_world(&world, &user.id).await?;
    tokio::fs::create_dir_all(app.paths.world(&world.id)).await?;
    app.events.changed(ResourceKind::Worlds, Some(world.id.clone()));
    Ok((StatusCode::CREATED, Json(world)))
}

pub async fn update(
    State(app): State<AppState>,
    user: CurrentUser,
    Path(id): Path<String>,
    Json(patch): Json<UpdateWorldRequest>,
) -> AppResult<Json<World>> {
    user.check(&app.store, Asset::World, &id).await?;
    let mut world = app.store.get_world(&id).await?;
    let touches_generation = patch.level_type.is_some_and(|value| value != world.level_type)
        || patch.generate_structures.is_some_and(|value| value != world.generate_structures)
        || patch.seed.as_ref().is_some_and(|seed| Some(seed.trim()).filter(|s| !s.is_empty()) != world.seed.as_deref());
    if world.generated && touches_generation {
        return Err(AppError::conflict(
            "world_generated",
            "Seed, level type and structures are fixed once a world has generated. Create a new world to change them.",
        ));
    }
    // Everything but the name is a server.properties setting.
    let needs_restart = patch.level_type.is_some()
        || patch.seed.is_some()
        || patch.max_world_size.is_some()
        || patch.generate_structures.is_some()
        || patch.difficulty.is_some()
        || patch.gamemode.is_some()
        || patch.hardcore.is_some()
        || patch.allow_nether.is_some()
        || patch.spawn_protection.is_some()
        || patch.spawn_monsters.is_some()
        || patch.spawn_npcs.is_some()
        || patch.pvp.is_some()
        || patch.allow_flight.is_some()
        || patch.enable_command_block.is_some()
        || patch.data_packs.is_some();
    if let Some(name) = patch.name {
        let name = name.trim();
        if name.is_empty() {
            return Err(AppError::bad_request("Give the world a name."));
        }
        world.name = name.to_owned();
    }
    if let Some(value) = patch.level_type {
        world.level_type = value;
    }
    if let Some(seed) = patch.seed {
        world.seed = Some(seed.trim().to_owned()).filter(|seed| !seed.is_empty());
    }
    if let Some(value) = patch.max_world_size {
        if value == 0 || value > MAX_WORLD_SIZE {
            return Err(AppError::bad_request(format!("World border radius must be between 1 and {MAX_WORLD_SIZE}.")));
        }
        world.max_world_size = value;
    }
    macro_rules! apply {
        ($($field:ident),*) => { $( if let Some(value) = patch.$field { world.$field = value; } )* };
    }
    apply!(
        generate_structures,
        difficulty,
        gamemode,
        hardcore,
        allow_nether,
        spawn_protection,
        spawn_monsters,
        spawn_npcs,
        pvp,
        allow_flight,
        enable_command_block,
        data_packs
    );
    world.updated_at = now_iso();
    app.store.update_world(&world).await?;
    if needs_restart {
        supervisor::config_changed(&app, ConfigScope::World(&world.id));
    }
    app.events.changed(ResourceKind::Worlds, Some(world.id.clone()));
    app.events.changed(ResourceKind::Instances, None);
    Ok(Json(world))
}

pub async fn delete(State(app): State<AppState>, user: CurrentUser, Path(id): Path<String>) -> AppResult<StatusCode> {
    user.check(&app.store, Asset::World, &id).await?;
    app.store.get_world(&id).await?;
    app.store.delete_world(&id).await?;
    let _ = tokio::fs::remove_dir_all(app.paths.world(&id)).await;
    let _ = tokio::fs::remove_dir_all(app.paths.backups(&id)).await;
    app.events.deleted(ResourceKind::Worlds, &id);
    Ok(StatusCode::NO_CONTENT)
}

pub async fn duplicate(
    State(app): State<AppState>,
    user: CurrentUser,
    Path(id): Path<String>,
) -> AppResult<(StatusCode, Json<World>)> {
    user.check(&app.store, Asset::World, &id).await?;
    let source = app.store.get_world(&id).await?;
    if let Some(instance) = &source.attached_instance_id {
        let slot = app.instances.slot(instance);
        if slot.state() == ServerState::Running {
            // Flush chunks so the copy is consistent.
            let _ = supervisor::rcon(&slot, "save-all flush").await;
        }
    }
    let now = now_iso();
    let copy = World {
        id: new_id("world"),
        name: format!("{} (copy)", source.name),
        attached_instance_id: None,
        created_at: now.clone(),
        updated_at: now,
        ..source.clone()
    };
    let (from, to) = (app.paths.world(&source.id), app.paths.world(&copy.id));
    tokio::task::spawn_blocking(move || copy_dir(&from, &to)).await.map_err(anyhow::Error::from)??;
    app.store.insert_world(&copy, &user.id).await?;
    app.events.changed(ResourceKind::Worlds, Some(copy.id.clone()));
    Ok((StatusCode::CREATED, Json(copy)))
}

fn copy_dir(from: &std::path::Path, to: &std::path::Path) -> std::io::Result<()> {
    std::fs::create_dir_all(to)?;
    if !from.exists() {
        return Ok(());
    }
    for entry in std::fs::read_dir(from)? {
        let entry = entry?;
        let target = to.join(entry.file_name());
        if entry.file_type()?.is_dir() {
            copy_dir(&entry.path(), &target)?;
        } else if entry.file_name() != "session.lock" {
            std::fs::copy(entry.path(), target)?;
        }
    }
    Ok(())
}

pub async fn status(
    State(app): State<AppState>,
    user: CurrentUser,
    Path(id): Path<String>,
) -> AppResult<Json<WorldStatus>> {
    user.check(&app.store, Asset::World, &id).await?;
    let world = app.store.get_world(&id).await?;
    let universe = app.paths.world(&id);
    let level = universe.join(&world.folder);
    let (disk_bytes, dimensions) = {
        let world = world.clone();
        tokio::task::spawn_blocking(move || {
            let dims = if world.generated {
                match world.layout {
                    WorldLayout::Vanilla => {
                        Dimensions { nether: level.join("DIM-1").exists(), end: level.join("DIM1").exists() }
                    }
                    WorldLayout::Bukkit => Dimensions {
                        nether: universe.join(format!("{}_nether", world.folder)).exists(),
                        end: universe.join(format!("{}_the_end", world.folder)).exists(),
                    },
                }
            } else {
                Dimensions { nether: world.allow_nether, end: true }
            };
            (dir_size(&universe), dims)
        })
        .await
        .map_err(anyhow::Error::from)?
    };
    let live_time = match &world.attached_instance_id {
        Some(instance) => supervisor::world_time(&app, instance).await,
        None => None,
    };
    // Offline (or no RCON): the day as last saved.
    let time = match live_time {
        Some(time) => Some(time),
        None => {
            let path = app.paths.world(&id).join(&world.folder).join("level.dat");
            tokio::task::spawn_blocking(move || crate::level::read(&path))
                .await
                .ok()
                .flatten()
                .and_then(|info| info.day_time)
                .map(|ticks| (ticks / 24_000, crate::logparse::daytime_label(ticks)))
        }
    };
    let players = app.store.world_players(&id).await?;
    Ok(Json(WorldStatus {
        world_id: id,
        attached: world.attached_instance_id.is_some(),
        disk_bytes,
        day: time.as_ref().map(|(day, _)| *day),
        time_of_day: time.map(|(_, label)| label),
        dimensions,
        player_count: players.len() as u32,
        last_played_at: players.iter().map(|player| player.last_seen.clone()).max(),
    }))
}

/* ---------------------------- import / export --------------------------- */

/// Streams a multipart upload's first file to disk: worlds can be gigabytes.
async fn upload_to_disk(app: &AppState, mut multipart: Multipart) -> AppResult<(String, std::path::PathBuf)> {
    use tokio::io::AsyncWriteExt;
    while let Some(mut field) = multipart.next_field().await.map_err(|err| AppError::bad_request(err.body_text()))? {
        let Some(name) = field.file_name().map(str::to_owned) else { continue };
        let path = app.paths.tmp().join(new_id("upload"));
        let mut file = tokio::fs::File::create(&path).await?;
        while let Some(chunk) = field.chunk().await.map_err(|err| AppError::bad_request(err.body_text()))? {
            file.write_all(&chunk).await?;
        }
        file.flush().await?;
        return Ok((name, path));
    }
    Err(AppError::bad_request("Attach a world .zip."))
}

/// Imports a zipped world (a singleplayer save, or a server's world folder).
pub async fn import(
    State(app): State<AppState>,
    user: CurrentUser,
    multipart: Multipart,
) -> AppResult<(StatusCode, Json<World>)> {
    let (filename, upload) = upload_to_disk(&app, multipart).await?;
    let id = new_id("world");
    let universe = app.paths.world(&id);
    let staging = universe.clone();
    let unpacked = tokio::task::spawn_blocking(move || {
        crate::worldfiles::import_zip(&upload, &staging, "world").inspect(|_| {
            let _ = std::fs::remove_file(&upload);
        })
    })
    .await
    .map_err(anyhow::Error::from)?;
    let (info, layout) = match unpacked {
        Ok(found) => found,
        Err(err) => {
            let _ = tokio::fs::remove_dir_all(&universe).await;
            return Err(err);
        }
    };
    let stem = filename.trim_end_matches(".zip").trim_end_matches(".ZIP");
    let name = info.level_name.clone().filter(|n| !n.trim().is_empty()).unwrap_or_else(|| stem.to_owned());
    let mut world = new_world(CreateWorldRequest {
        name: name.clone(),
        level_type: crate::model::LevelType::Normal,
        seed: info.seed.map(|seed| seed.to_string()),
        generate_structures: true,
        difficulty: match info.difficulty {
            Some(0) => crate::model::Difficulty::Peaceful,
            Some(1) => crate::model::Difficulty::Easy,
            Some(3) => crate::model::Difficulty::Hard,
            _ => crate::model::Difficulty::Normal,
        },
        gamemode: match info.game_type {
            Some(1) => crate::model::GameMode::Creative,
            Some(2) => crate::model::GameMode::Adventure,
            Some(3) => crate::model::GameMode::Spectator,
            _ => crate::model::GameMode::Survival,
        },
        hardcore: info.hardcore.unwrap_or(false),
        max_world_size: MAX_WORLD_SIZE,
        allow_nether: true,
    })?;
    world.id = id.clone();
    // The files were unpacked as `world`; rename to the world's folder name.
    if world.folder != "world" {
        for suffix in ["", "_nether", "_the_end"] {
            let from = universe.join(format!("world{suffix}"));
            if from.exists() {
                tokio::fs::rename(&from, universe.join(format!("{}{suffix}", world.folder))).await?;
            }
        }
    }
    world.generated = true;
    world.layout = layout;
    world.data_version = info.data_version;
    world.saved_with = info.version_name;
    world.size_bytes = tokio::task::spawn_blocking(move || dir_size(&universe)).await.unwrap_or(0);
    app.store.insert_world(&world, &user.id).await?;
    app.events.changed(ResourceKind::Worlds, Some(world.id.clone()));
    Ok((StatusCode::CREATED, Json(world)))
}

/// The world as a zip, ready for singleplayer or another server.
pub async fn download(State(app): State<AppState>, user: CurrentUser, Path(id): Path<String>) -> AppResult<Response> {
    user.check(&app.store, Asset::World, &id).await?;
    let world = app.store.get_world(&id).await?;
    let running = world
        .attached_instance_id
        .as_ref()
        .filter(|instance| app.instances.slot(instance).state() == ServerState::Running)
        .cloned();
    if let Some(instance) = &running {
        // A consistent copy: flush, and hold autosave while zipping.
        let slot = app.instances.slot(instance);
        let _ = supervisor::rcon(&slot, "save-off").await;
        let _ = supervisor::rcon(&slot, "save-all flush").await;
    }
    let out = app.paths.tmp().join(format!("{}.zip", new_id("export")));
    let (universe, folder, target) = (app.paths.world(&id), world.folder.clone(), out.clone());
    let zipped = tokio::task::spawn_blocking(move || crate::worldfiles::export_zip(&universe, &folder, &target)).await;
    if let Some(instance) = &running {
        let _ = supervisor::rcon(&app.instances.slot(instance), "save-on").await;
    }
    zipped.map_err(anyhow::Error::from)??;
    let file = tokio::fs::File::open(&out).await?;
    let length = file.metadata().await?.len();
    // Unlinked now; the open handle keeps streaming it.
    let _ = tokio::fs::remove_file(&out).await;
    let body = Body::from_stream(tokio_util::io::ReaderStream::new(file));
    let name = format!("{}.zip", slugify(&world.name));
    Ok((
        [
            (header::CONTENT_TYPE, "application/zip".to_owned()),
            (header::CONTENT_LENGTH, length.to_string()),
            (header::CONTENT_DISPOSITION, format!("attachment; filename=\"{name}\"")),
        ],
        body,
    )
        .into_response())
}

/* -------------------------------- backups ------------------------------- */

pub async fn all_backups(State(app): State<AppState>, user: CurrentUser) -> AppResult<Json<Vec<Backup>>> {
    let mine: std::collections::HashSet<String> =
        app.store.list_worlds(Some(&user.id)).await?.into_iter().map(|world| world.id).collect();
    Ok(Json(app.store.list_backups(None).await?.into_iter().filter(|backup| mine.contains(&backup.world_id)).collect()))
}

pub async fn backups(
    State(app): State<AppState>,
    user: CurrentUser,
    Path(id): Path<String>,
) -> AppResult<Json<BackupIndex>> {
    user.check(&app.store, Asset::World, &id).await?;
    Ok(Json(backups::index(&app, &id).await?))
}

pub async fn create_backup(
    State(app): State<AppState>,
    user: CurrentUser,
    Path(id): Path<String>,
) -> AppResult<(StatusCode, Json<Backup>)> {
    user.check(&app.store, Asset::World, &id).await?;
    Ok((StatusCode::ACCEPTED, Json(backups::create(&app, &id, BackupKind::Manual).await?)))
}

pub async fn delete_backup(
    State(app): State<AppState>,
    user: CurrentUser,
    Path((id, backup_id)): Path<(String, String)>,
) -> AppResult<StatusCode> {
    user.check(&app.store, Asset::World, &id).await?;
    backups::delete(&app, &id, &backup_id).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn restore_backup(
    State(app): State<AppState>,
    user: CurrentUser,
    Path((id, backup_id)): Path<(String, String)>,
) -> AppResult<StatusCode> {
    user.check(&app.store, Asset::World, &id).await?;
    backups::restore(&app, &id, &backup_id).await?;
    Ok(StatusCode::ACCEPTED)
}

pub async fn patch_schedule(
    State(app): State<AppState>,
    user: CurrentUser,
    Path(id): Path<String>,
    Json(patch): Json<UpdateScheduleRequest>,
) -> AppResult<Json<BackupIndex>> {
    user.check(&app.store, Asset::World, &id).await?;
    Ok(Json(backups::patch_schedule(&app, &id, patch).await?))
}
