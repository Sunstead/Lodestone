/**
 * Contract parity: the same scenarios run against the in-memory demo
 * backend and, when `LODESTONE_CONTRACT_API` points at one, a real
 * Lodestone backend (usually `--runtime fake --providers fake`).
 *
 * If the demo and the backend disagree about a shape or a rule, this
 * fails, so demo mode can never drift into showing something the real
 * product does not do.
 *
 *   npm test                                      # demo only
 *   just test-contract                            # demo + live backend
 */

import { beforeAll, describe, expect, it, vi } from 'vitest';
import type * as Client from './client';
import type { CreateProfileRequest, CreateWorldRequest, Instance, ServerState } from './types';

const LIVE_API = process.env.LODESTONE_CONTRACT_API;

const targets: { name: string; mode: 'demo' | 'live'; base?: string }[] = [
  { name: 'demo backend', mode: 'demo' },
  ...(LIVE_API ? [{ name: `live backend (${LIVE_API})`, mode: 'live' as const, base: LIVE_API }] : []),
];

const unique = () => Math.random().toString(36).slice(2, 8);

const worldSpec = (name: string): CreateWorldRequest => ({
  name,
  levelType: 'minecraft:normal',
  seed: null,
  generateStructures: true,
  difficulty: 'normal',
  gamemode: 'survival',
  hardcore: false,
  maxWorldSize: 29_999_984,
  allowNether: true,
});

const profileSpec = (name: string): CreateProfileRequest => ({
  name,
  description: '',
  softwareId: 'paper',
  version: '1.21.4',
  memory: { minMb: 1024, maxMb: 2048, initialMb: 1024 },
  cpuCores: null,
  javaArgs: '',
  autoStart: false,
  restartOnCrash: false,
  crashThreshold: 3,
});

async function until<T>(what: string, read: () => Promise<T>, done: (value: T) => boolean, timeoutMs = 20_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let last: T | undefined;
  while (Date.now() < deadline) {
    last = await read();
    if (done(last)) return last;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`timed out waiting for ${what}: ${JSON.stringify(last)}`);
}

describe.each(targets)('contract: $name', ({ mode, base }) => {
  let api: typeof Client;

  beforeAll(async () => {
    vi.resetModules();
    if (base) vi.stubEnv('VITE_API_BASE', base);
    api = await import('./client');
    api.forceMode(mode);
    if (mode === 'live') {
      // The dev user accepts the EULA for their own servers.
      await api.updateMe({ eulaAccepted: true });
    }
  });

  const waitState = (id: string, state: ServerState) =>
    until(`instance ${state}`, () => api.getInstance(id), (instance: Instance) => instance.state === state);

  it('serves a software catalog with Java versions', async () => {
    const catalog = await api.getSoftware();
    const paper = catalog.software.find((option) => option.id === 'paper');
    expect(paper?.kind).toBe('plugins');
    expect(paper?.versions[0]).toMatchObject({ version: expect.any(String), javaMajor: expect.any(Number), stable: true });
  });

  it('creates an instance with a new world and configuration in one step', async () => {
    const tag = unique();
    const instance = await api.createInstance({
      name: `contract-${tag}`,
      newWorld: worldSpec(`Contract World ${tag}`),
      newProfile: profileSpec(`Contract Profile ${tag}`),
    });
    expect(instance).toMatchObject({
      name: `contract-${tag}`,
      state: 'stopped',
      lastError: null,
      profile: { software: 'Paper', version: '1.21.4' },
      world: { name: `Contract World ${tag}` },
    });
    expect(instance.ports.minecraft).toBeGreaterThanOrEqual(25565);

    const world = await api.getWorld(instance.worldId);
    expect(world.attachedInstanceId).toBe(instance.id);
    expect(world.generated).toBe(false);
    const profile = await api.getProfile(instance.profileId);
    expect(profile.instanceCount).toBe(1);
    expect(profile.image).toMatch(/^eclipse-temurin:\d+-jre$/);

    // A world belongs to one instance at a time.
    await expect(
      api.createInstance({ name: `dup-${tag}`, worldId: instance.worldId, profileId: instance.profileId }),
    ).rejects.toThrow(/already attached/);

    // Deleting the instance keeps both assets.
    await api.deleteInstance(instance.id);
    expect((await api.getWorld(instance.worldId)).attachedInstanceId).toBeNull();
    expect((await api.getProfile(instance.profileId)).instanceCount).toBe(0);
  });

  it('uploads and removes a server banner', async () => {
    const tag = unique();
    const instance = await api.createInstance({
      name: `banner-${tag}`,
      newWorld: worldSpec(`Banner World ${tag}`),
      newProfile: profileSpec(`Banner Profile ${tag}`),
    });
    expect(instance.bannerVersion).toBeNull();
    // The 8-byte PNG signature is all the sniffing looks at.
    const png = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])], 'banner.png', {
      type: 'image/png',
    });
    const withBanner = await api.uploadInstanceBanner(instance.id, png);
    expect(withBanner.bannerVersion).not.toBeNull();
    expect(api.instanceBannerUrl(withBanner)).toBeTruthy();

    const text = new File(['not an image'], 'banner.txt', { type: 'text/plain' });
    await expect(api.uploadInstanceBanner(instance.id, text)).rejects.toThrow(/PNG, JPEG or WebP/);

    const cleared = await api.removeInstanceBanner(instance.id);
    expect(cleared.bannerVersion).toBeNull();
    expect(api.instanceBannerUrl(cleared)).toBeNull();
    await api.deleteInstance(instance.id);
  });

  it('refuses to open a world with an older version or the wrong layout', async () => {
    const tag = unique();
    const first = await api.createInstance({
      name: `compat-${tag}`,
      newWorld: worldSpec(`Compat World ${tag}`),
      newProfile: profileSpec(`Compat Paper ${tag}`),
      start: true,
    });
    await waitState(first.id, 'running');
    await api.runAction(first.id, 'stop');
    await waitState(first.id, 'stopped');
    const world = await api.getWorld(first.worldId);
    expect(world).toMatchObject({ generated: true, layout: 'bukkit', savedWith: '1.21.4' });
    await api.deleteInstance(first.id);

    // Older than the version that last saved it.
    await expect(
      api.createInstance({
        name: `older-${tag}`,
        worldId: world.id,
        newProfile: { ...profileSpec(`Older ${tag}`), version: '1.20.6' },
      }),
    ).rejects.toThrow(/last saved by Minecraft 1\.21\.4/);
    // Same version, but vanilla can't find Paper's split Nether and End.
    await expect(
      api.createInstance({
        name: `vanilla-${tag}`,
        worldId: world.id,
        newProfile: { ...profileSpec(`Vanilla ${tag}`), softwareId: 'vanilla' },
      }),
    ).rejects.toThrow(/saved by Paper/);
    // Nothing was left behind by the refusals.
    expect((await api.getWorld(world.id)).attachedInstanceId).toBeNull();
  });

  it('reorders servers', async () => {
    const tag = unique();
    const created: Instance[] = [];
    for (const index of [0, 1, 2]) {
      created.push(
        await api.createInstance({
          name: `order-${index}-${tag}`,
          newWorld: worldSpec(`Order ${index} ${tag}`),
          newProfile: profileSpec(`Order ${index} ${tag}`),
        }),
      );
    }
    const [a, b, c] = created.map((instance) => instance.id);
    const ours = (list: Instance[]) => list.map((instance) => instance.id).filter((id) => [a, b, c].includes(id));
    expect(ours(await api.listInstances())).toEqual([a, b, c]);

    const others = (await api.listInstances()).map((instance) => instance.id).filter((id) => ![a, b, c].includes(id));
    const reordered = await api.reorderInstances([c, a, b, ...others]);
    expect(ours(reordered)).toEqual([c, a, b]);
    expect(ours(await api.listInstances())).toEqual([c, a, b]);
    await expect(api.reorderInstances([a, a])).rejects.toThrow(/once/);

    for (const id of [a, b, c]) await api.deleteInstance(id);
  });

  it('rejects asking for both an existing and a new world', async () => {
    const world = await api.createWorld(worldSpec(`Either ${unique()}`));
    await expect(
      api.createInstance({ name: 'x', worldId: world.id, newWorld: worldSpec('Or'), newProfile: profileSpec('p') }),
    ).rejects.toThrow(/not both/);
  });

  it('keeps server.properties keys on their owner', async () => {
    const profile = await api.createProfile(profileSpec(`Props ${unique()}`));
    const file = await api.getProfileProperties(profile.id);
    expect(file.fields.every((field) => field.scope === 'profile')).toBe(true);

    const saved = await api.saveProfileProperties(profile.id, { motd: 'Hello from the contract' });
    expect(saved.fields.find((field) => field.key === 'motd')?.value).toBe('Hello from the contract');

    await expect(api.saveProfileProperties(profile.id, { difficulty: 'hard' })).rejects.toThrow(/belongs to the world/);
    await expect(api.saveProfileProperties(profile.id, { 'rcon.port': '1' })).rejects.toThrow(/managed by Lodestone/);
  });

  it('updates world gameplay settings', async () => {
    const world = await api.createWorld(worldSpec(`Rules ${unique()}`));
    const updated = await api.updateWorld(world.id, { difficulty: 'hard', pvp: false });
    expect(updated).toMatchObject({ difficulty: 'hard', pvp: false });
  });

  it('starts, runs commands and stops a server', async () => {
    const tag = unique();
    const instance = await api.createInstance({
      name: `run-${tag}`,
      newWorld: worldSpec(`Run ${tag}`),
      newProfile: profileSpec(`Run ${tag}`),
    });
    await api.runAction(instance.id, 'start');
    await waitState(instance.id, 'running');

    const lines = await api.sendCommand(instance.id, 'list');
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.some((line) => /players online/i.test(line.message))).toBe(true);

    const status = await api.getInstanceStatus(instance.id);
    expect(status.state).toBe('running');

    expect((await api.getWorld(instance.worldId)).generated).toBe(true);

    // Configuration changes ask the running server to restart; renames don't.
    expect((await api.getInstance(instance.id)).restartRequired).toBe(false);
    await api.updateProfile(instance.profileId, { name: `Renamed ${tag}` });
    expect((await api.getInstance(instance.id)).restartRequired).toBe(false);
    await api.saveProfileProperties(instance.profileId, { motd: `Hello ${tag}` });
    expect((await api.getInstance(instance.id)).restartRequired).toBe(true);
    await api.runAction(instance.id, 'restart');
    await until(
      'restarted with the change',
      () => api.getInstance(instance.id),
      (current: Instance) => current.state === 'running' && !current.restartRequired,
    );

    await api.runAction(instance.id, 'stop');
    await waitState(instance.id, 'stopped');
  });

  it('backs up a world', async () => {
    const world = await api.createWorld(worldSpec(`Backup ${unique()}`));
    const backup = await api.createBackup(world.id);
    expect(backup.worldId).toBe(world.id);
    const index = await until(
      'backup to complete',
      () => api.getBackups(world.id),
      (value) => value.backups.some((entry) => entry.id === backup.id && entry.status === 'complete'),
    );
    expect(index.schedule).toMatchObject({ enabled: expect.any(Boolean), intervalMinutes: expect.any(Number) });
    expect((await api.listAllBackups()).some((entry) => entry.id === backup.id)).toBe(true);
  });

  it('gives servers address names through SRV records', async () => {
    const tag = unique();
    const name = `n${tag}`;
    await api.updateSettings({ publicAddress: 'play.example.com' });
    try {
      const instance = await api.createInstance({
        name: `named-${tag}`,
        newWorld: worldSpec(`Named ${tag}`),
        newProfile: profileSpec(`Named ${tag}`),
        hostname: ` ${name.toUpperCase()} `,
      });
      expect(instance.hostname).toBe(name);
      const port = instance.ports.minecraft;
      const direct = port === 25565 ? 'play.example.com' : `play.example.com:${port}`;
      expect(instance.directAddress).toBe(direct);
      const synced = await until('the SRV record', () => api.getInstance(instance.id), (i: Instance) => i.dns?.status === 'synced');
      expect(synced.address).toBe(`${name}.play.example.com`);
      expect(synced.dns).toMatchObject({
        host: `${name}.play.example.com`,
        record: `_minecraft._tcp.${name}.play.example.com`,
        value: `0 5 ${port} play.example.com`,
      });

      // One DNS label, and no two servers share a name.
      await expect(api.updateInstance(instance.id, { hostname: 'a.b' })).rejects.toThrow(/one word/);
      await expect(
        api.createInstance({ name: `dup-${tag}`, newWorld: worldSpec(`Dup ${tag}`), newProfile: profileSpec(`Dup ${tag}`), hostname: name }),
      ).rejects.toThrow(/already uses the name/);

      const cleared = await api.updateInstance(instance.id, { hostname: null });
      expect(cleared.hostname).toBeNull();
      expect(cleared.dns).toBeNull();
      expect(cleared.address).toBe(direct);
      await api.deleteInstance(instance.id);
    } finally {
      await api.updateSettings({ publicAddress: '' });
    }
  });

  it('reads and writes app settings', async () => {
    const settings = await api.updateSettings({ publicAddress: 'play.example.com' });
    expect(settings.publicAddress).toBe('play.example.com');
    expect((await api.getMe()).eulaAccepted).toBe(true);
    const system = await api.getSystem();
    expect(system.runtime.available).toBe(true);
    await api.updateSettings({ publicAddress: '' });
  });

  it('says who is signed in', async () => {
    const me = await api.getMe();
    expect(me.user).toMatchObject({ id: expect.any(String), username: expect.any(String), admin: true });
    expect(me.auth.mode).toBe('dev');
    const users = await api.listUsers();
    expect(users.some((row) => row.user.id === me.user.id)).toBe(true);
  });

  it('searches, plans and installs plugins with their dependencies', async () => {
    const profile = await api.createProfile(profileSpec(`Plugins ${unique()}`));
    const empty = await api.getContent(profile.id);
    expect(empty).toMatchObject({ kind: 'plugins', loaders: ['paper', 'spigot', 'bukkit'], gameVersion: '1.21.4', entries: [] });

    const results = await api.searchContent(profile.id, { q: 'guard' });
    expect(results.hits[0]).toMatchObject({ name: 'WorldGuard', kind: 'plugin', installed: false });
    expect((await api.searchContent(profile.id, { q: 'lithium' })).total).toBe(0);

    const versions = await api.getContentVersions(profile.id, 'modrinth', results.hits[0].id);
    expect(versions.every((version) => version.compatible)).toBe(true);

    const plan = await api.planContent(profile.id, { items: [{ provider: 'modrinth', projectId: results.hits[0].id }] });
    expect(plan.install.map((item) => [item.name, item.requiredBy])).toEqual([
      ['WorldGuard', null],
      ['WorldEdit', 'WorldGuard'],
    ]);
    expect(plan.conflicts).toEqual([]);

    const index = await api.applyContent(
      profile.id,
      plan.install.map((item) => ({ provider: item.provider, projectId: item.projectId, versionId: item.versionId })),
    );
    const worldedit = index.entries.find((entry) => entry.name === 'WorldEdit');
    expect(worldedit).toMatchObject({ dependency: true, requiredBy: ['WorldGuard'], compatible: true, enabled: true });

    const conflict = await api.planContent(profile.id, { items: [{ provider: 'modrinth', projectId: 'fk-coreprotect' }] });
    expect(conflict.conflicts[0].message).toBe('CoreProtect has no version for Paper 1.21.4.');
  });

  it('checks for updates, updates, toggles and removes', async () => {
    const profile = await api.createProfile(profileSpec(`Updates ${unique()}`));
    let index = await api.applyContent(profile.id, [
      { provider: 'modrinth', projectId: 'fk-worldedit', versionId: 'fk-worldedit-7.3.9' },
    ]);
    const entry = index.entries[0].id;
    index = await api.checkContentUpdates(profile.id);
    expect(index.entries[0].update).toMatchObject({ versionName: '7.3.10' });
    expect(index.checkedAt).toEqual(expect.any(String));

    index = await api.updateContent(profile.id, entry);
    expect(index.entries[0]).toMatchObject({ id: entry, versionName: '7.3.10', update: null });

    index = await api.setContentEnabled(profile.id, entry, false);
    expect(index.entries[0].enabled).toBe(false);
    index = await api.removeContent(profile.id, entry);
    expect(index.entries).toEqual([]);
  });

  it('offers Hangar for Paper, and CurseForge once it has a key', async () => {
    const paper = await api.createProfile(profileSpec(`Sources ${unique()}`));
    const sources = (await api.getContent(paper.id)).providers;
    expect(sources.map((p) => [p.id, p.available])).toEqual([
      ['modrinth', true],
      ['hangar', true],
      ['curseforge', false],
    ]);
    expect(sources[2].reason).toContain('API key');
    const fabric = await api.createProfile({ ...profileSpec(`Fabric ${unique()}`), softwareId: 'fabric' });
    expect((await api.getContent(fabric.id)).providers.find((p) => p.id === 'hangar')?.available).toBe(false);

    const hangar = await api.searchContent(paper.id, { q: 'guard', provider: 'hangar' });
    expect(hangar.hits[0]).toMatchObject({ provider: 'hangar', name: 'WorldGuard' });
    await expect(api.searchContent(paper.id, { q: 'x', provider: 'curseforge' })).rejects.toThrow(/API key/);

    const settings = await api.updateSettings({ curseforgeApiKey: 'contract-key' });
    expect(settings.curseforgeKeySet).toBe(true);
    expect(JSON.stringify(settings)).not.toContain('contract-key');
    expect((await api.getContent(paper.id)).providers.find((p) => p.id === 'curseforge')?.available).toBe(true);
    expect((await api.updateSettings({ curseforgeApiKey: '' })).curseforgeKeySet).toBe(false);
  });

  it('records restricted files as manual downloads and checks the upload', async () => {
    await api.updateSettings({ curseforgeApiKey: 'contract-key' });
    try {
      const profile = await api.createProfile(profileSpec(`Manual ${unique()}`));
      const plan = await api.planContent(profile.id, { items: [{ provider: 'curseforge', projectId: 'fk-essentialsx' }] });
      const item = plan.install[0];
      expect(item.manualDownload).toEqual(expect.any(String));
      let index = await api.applyContent(profile.id, [
        { provider: item.provider, projectId: item.projectId, versionId: item.versionId },
      ]);
      const entry = index.entries[0];
      expect(entry).toMatchObject({ provider: 'curseforge', manualDownload: expect.any(String) });

      const wrong = new File(['not it'], 'EssentialsX.jar');
      await expect(api.provideContentFile(profile.id, entry.id, wrong)).rejects.toThrow(/checksum/);
      const right = new File([`lodestone fake content: ${item.versionId}\n`], 'EssentialsX.jar');
      index = await api.provideContentFile(profile.id, entry.id, right);
      expect(index.entries[0].manualDownload).toBeNull();
    } finally {
      await api.updateSettings({ curseforgeApiKey: '' });
    }
  });
});
