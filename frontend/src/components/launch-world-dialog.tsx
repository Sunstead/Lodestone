import { Badge } from '@sunstead/ui/components/badge';
import { Button } from '@sunstead/ui/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@sunstead/ui/components/dialog';
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from '@sunstead/ui/components/field';
import { Input } from '@sunstead/ui/components/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@sunstead/ui/components/select';
import { Separator } from '@sunstead/ui/components/separator';
import {
  useCreateInstance,
  useProfiles,
  useSoftware,
  useWorlds,
} from '#/api/queries';
import { checkCompat, suggestVersion, type CompatProfile } from '#/lib/compat';
import { AddressNameField } from '#/components/server-address-card';
import type {
  CreateInstanceRequest,
  CreateProfileRequest,
  CreateWorldRequest,
  Difficulty,
  GameMode,
  Instance,
  LevelType,
  ServerSoftwareId,
} from '#/api/types';
import { BevelButton } from '#/components/server-hero';
import { formatBytes } from '#/lib/format';
import {
  Boxes,
  ChevronDown,
  Layers,
  Loader2,
  Play,
  Server,
  Sparkles,
  TriangleAlert,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

const LEVEL_TYPES: { value: LevelType; label: string }[] = [
  { value: 'minecraft:normal', label: 'Normal' },
  { value: 'minecraft:flat', label: 'Superflat' },
  { value: 'minecraft:large_biomes', label: 'Large biomes' },
  { value: 'minecraft:amplified', label: 'Amplified' },
  { value: 'minecraft:single_biome_surface', label: 'Single biome' },
];

const DIFFICULTIES: { value: Difficulty; label: string }[] = [
  { value: 'peaceful', label: 'Peaceful' },
  { value: 'easy', label: 'Easy' },
  { value: 'normal', label: 'Normal' },
  { value: 'hard', label: 'Hard' },
];

const GAMEMODES: { value: GameMode; label: string }[] = [
  { value: 'survival', label: 'Survival' },
  { value: 'creative', label: 'Creative' },
  { value: 'adventure', label: 'Adventure' },
  { value: 'spectator', label: 'Spectator' },
];

type Phase = 'configure' | 'launching' | 'done';

const EMPTY_WORLD: CreateWorldRequest = {
  name: '',
  levelType: 'minecraft:normal',
  seed: null,
  generateStructures: true,
  difficulty: 'normal',
  gamemode: 'survival',
  hardcore: false,
  maxWorldSize: 29_999_984,
  allowNether: true,
};

/**
 * The one-screen "launch a world" flow. It picks a world (or makes one),
 * pairs it with an existing configuration or a new one built from a software
 * and version, then creates and starts the server in a single step. Pairings
 * the backend would refuse are flagged before launching.
 */
export function LaunchWorldDialog({
  open,
  onOpenChange,
  worldId,
  profileId,
  onLaunched,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Preselects a world when launched from its page. */
  worldId?: string;
  /** Preselects an existing configuration when launched from its page. */
  profileId?: string;
  onLaunched: (instanceId: string) => void;
}) {
  const worlds = useWorlds();
  const profiles = useProfiles();
  const software = useSoftware();
  const createInstance = useCreateInstance();

  const [phase, setPhase] = useState<Phase>('configure');
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [created, setCreated] = useState<Instance | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [worldSource, setWorldSource] = useState<'existing' | 'new'>('existing');
  const [selectedWorldId, setSelectedWorldId] = useState('');
  const [serverName, setServerName] = useState('');
  const [configSource, setConfigSource] = useState<'new' | 'existing'>('new');
  const [selectedProfileId, setSelectedProfileId] = useState('');

  const options = software.data?.software ?? [];
  const [softwareId, setSoftwareId] = useState<ServerSoftwareId>('paper');
  const [version, setVersion] = useState('1.21.4');
  const selectedSoftware = options.find((entry) => entry.id === softwareId);
  const versions =
    selectedSoftware?.versions.map((entry) => ({ value: entry.version, label: entry.version })) ?? [];

  const [maxMemory, setMaxMemory] = useState(4096);
  // `null` = let the backend pick a free port.
  const [minecraftPort, setMinecraftPort] = useState<number | null>(null);
  const [rconPort, setRconPort] = useState<number | null>(null);
  const [hostname, setHostname] = useState('');

  const [worldDraft, setWorldDraft] = useState<CreateWorldRequest>(EMPTY_WORLD);

  const freeWorlds = useMemo(
    () => (worlds.data ?? []).filter((world) => world.attachedInstanceId === null),
    [worlds.data],
  );

  const profileList = profiles.data ?? [];

  // Reset to a fresh state each time the dialog opens, and refresh the world
  // list so a world another tab just attached isn't offered.
  useEffect(() => {
    if (!open) return;
    void worlds.refetch();
    setPhase('configure');
    setAdvancedOpen(false);
    setCreated(null);
    setError(null);
    setWorldSource(freeWorlds.length > 0 || !worlds.isFetched ? 'existing' : 'new');
    const preselected = worldId && freeWorlds.some((world) => world.id === worldId) ? worldId : '';
    setSelectedWorldId(preselected || (worldId ? '' : freeWorlds[0]?.id) || '');
    setServerName('');
    setConfigSource(profileId ? 'existing' : 'new');
    setSelectedProfileId(profileId ?? '');
    setSoftwareId('paper');
    setVersion('1.21.4');
    setMaxMemory(4096);
    setMinecraftPort(null);
    setRconPort(null);
    setHostname('');
    setWorldDraft(EMPTY_WORLD);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // The world list may arrive after opening: pick the asked-for world (or the
  // first free one) once it does, rather than silently picking another.
  useEffect(() => {
    if (!open || worldSource !== 'existing' || selectedWorldId) return;
    const preselected = worldId && freeWorlds.some((world) => world.id === worldId) ? worldId : '';
    const next = preselected || freeWorlds[0]?.id;
    if (next) setSelectedWorldId(next);
    else if (worlds.isFetched && freeWorlds.length === 0) setWorldSource('new');
  }, [open, worldSource, selectedWorldId, worldId, freeWorlds, worlds.isFetched]);

  const chosenWorld =
    worldSource === 'existing'
      ? freeWorlds.find((world) => world.id === selectedWorldId)
      : undefined;

  // New configurations default to a version that can open the chosen world.
  useEffect(() => {
    if (!open || configSource !== 'new' || !chosenWorld?.savedWith || !selectedSoftware) return;
    const next = suggestVersion(chosenWorld, selectedSoftware.versions.map((entry) => entry.version));
    if (next) setVersion(next);
    // Only when the world or software changes, not on every refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, configSource, chosenWorld?.id, chosenWorld?.savedWith, softwareId]);

  const chosenProfile = profileList.find((entry) => entry.id === selectedProfileId);
  const target: CompatProfile | undefined =
    configSource === 'existing'
      ? chosenProfile
      : { softwareId, software: selectedSoftware?.label ?? softwareId, version };
  const compat = target ? checkCompat(chosenWorld ?? { ...worldDraft, generated: false, layout: 'vanilla', savedWith: null }, target) : null;

  const suggestedName = useMemo(() => {
    if (worldSource === 'existing') {
      const world = freeWorlds.find((entry) => entry.id === selectedWorldId);
      return world ? world.name : '';
    }
    return worldDraft.name;
  }, [worldSource, freeWorlds, selectedWorldId, worldDraft.name]);

  const busy = createInstance.isPending;

  const canLaunch =
    (worldSource === 'existing' ? selectedWorldId !== '' : worldDraft.name.trim().length > 0) &&
    (serverName.trim().length > 0 || suggestedName.trim().length > 0) &&
    (configSource === 'existing' ? !!chosenProfile : versions.some((entry) => entry.value === version)) &&
    compat?.ok === true;

  const launch = async () => {
    setError(null);
    setPhase('launching');
    try {
      const newProfile: CreateProfileRequest = {
        name: `${selectedSoftware?.label ?? softwareId} ${version} · ${suggestedName || serverName}`.trim(),
        description: 'Created by the Launch world flow',
        softwareId,
        version,
        memory: { minMb: Math.min(2048, maxMemory), maxMb: maxMemory, initialMb: Math.min(2048, maxMemory) },
        cpuCores: null,
        javaArgs: '-XX:+UseG1GC -XX:MaxGCPauseMillis=200',
        autoStart: false,
        restartOnCrash: true,
        crashThreshold: 3,
      };
      // World, configuration and instance are created in one transaction;
      // starting happens after, in the background.
      const body: CreateInstanceRequest = {
        name: serverName.trim() || suggestedName.trim(),
        ...(worldSource === 'new' ? { newWorld: worldDraft } : { worldId: selectedWorldId }),
        ...(configSource === 'existing' ? { profileId: selectedProfileId } : { newProfile }),
        ...(minecraftPort !== null ? { minecraftPort } : {}),
        ...(rconPort !== null ? { rconPort } : {}),
        ...(hostname.trim() ? { hostname: hostname.trim() } : {}),
        start: true,
      };
      const instance = await createInstance.mutateAsync(body);
      setCreated(instance);
      setPhase('done');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Something went wrong while launching.');
      setPhase('configure');
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className='sm:max-w-xl'>
        <DialogHeader>
          <DialogTitle>Launch a world</DialogTitle>
          <DialogDescription>
            Pick a world and a configuration, and Lodestone creates a server and starts it. The
            world and configuration are both kept.
          </DialogDescription>
        </DialogHeader>

        {phase === 'configure' ? (
          <div className='-mx-1 max-h-[64vh] min-w-0 space-y-5 overflow-x-hidden overflow-y-auto px-1 pb-1'>
            <FieldGroup>
              <Field>
                <FieldLabel>World</FieldLabel>
                <div className='flex items-center gap-1 rounded-md border p-1'>
                  <Button
                    variant={worldSource === 'existing' ? 'secondary' : 'ghost'}
                    size='sm'
                    disabled={freeWorlds.length === 0}
                    aria-pressed={worldSource === 'existing'}
                    onClick={() => setWorldSource('existing')}
                  >
                    {freeWorlds.length === 0 ? 'None free' : `Existing (${freeWorlds.length})`}
                  </Button>
                  <Button
                    variant={worldSource === 'new' ? 'secondary' : 'ghost'}
                    size='sm'
                    aria-pressed={worldSource === 'new'}
                    onClick={() => setWorldSource('new')}
                  >
                    New world
                  </Button>
                </div>
              </Field>

              {worldSource === 'existing' ? (
                <Field>
                  <Select
                    value={selectedWorldId}
                    items={freeWorlds.map((world) => ({
                      value: world.id,
                      label: `${world.name} · ${world.folder}`,
                    }))}
                    onValueChange={(value) => value !== null && setSelectedWorldId(value)}
                  >
                    <SelectTrigger className='w-full'>
                      <SelectValue placeholder='Pick a free world' />
                    </SelectTrigger>
                    <SelectContent>
                      {freeWorlds.map((world) => (
                        <SelectItem key={world.id} value={world.id}>
                          {world.name} · {world.folder} · {formatBytes(world.sizeBytes, 1)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {chosenWorld ? (
                    <FieldDescription>
                      {chosenWorld.generated
                        ? 'Already generated — its terrain stays as it is.'
                        : 'Pristine — generation settings still apply at first start.'}
                    </FieldDescription>
                  ) : null}
                </Field>
              ) : (
                <div className='space-y-4'>
                  <Field>
                    <FieldLabel htmlFor='launch-world-name'>World name</FieldLabel>
                    <Input
                      id='launch-world-name'
                      value={worldDraft.name}
                      placeholder='Survival Season 2'
                      onChange={(event) =>
                        setWorldDraft((previous) => ({ ...previous, name: event.target.value }))
                      }
                    />
                    <FieldDescription>The folder on disk is derived from this name.</FieldDescription>
                  </Field>
                  <div className='grid grid-cols-1 gap-4 sm:grid-cols-3'>
                    <Field>
                      <FieldLabel>Level type</FieldLabel>
                      <Select
                        value={worldDraft.levelType}
                        items={LEVEL_TYPES}
                        onValueChange={(value) =>
                          setWorldDraft((previous) => ({ ...previous, levelType: value as LevelType }))
                        }
                      >
                        <SelectTrigger className='w-full'>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {LEVEL_TYPES.map((entry) => (
                            <SelectItem key={entry.value} value={entry.value}>
                              {entry.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </Field>
                    <Field>
                      <FieldLabel>Difficulty</FieldLabel>
                      <Select
                        value={worldDraft.difficulty}
                        items={DIFFICULTIES}
                        onValueChange={(value) =>
                          setWorldDraft((previous) => ({ ...previous, difficulty: value as Difficulty }))
                        }
                      >
                        <SelectTrigger className='w-full'>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {DIFFICULTIES.map((entry) => (
                            <SelectItem key={entry.value} value={entry.value}>
                              {entry.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </Field>
                    <Field>
                      <FieldLabel>Gamemode</FieldLabel>
                      <Select
                        value={worldDraft.gamemode}
                        items={GAMEMODES}
                        onValueChange={(value) =>
                          setWorldDraft((previous) => ({ ...previous, gamemode: value as GameMode }))
                        }
                      >
                        <SelectTrigger className='w-full'>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {GAMEMODES.map((entry) => (
                            <SelectItem key={entry.value} value={entry.value}>
                              {entry.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </Field>
                  </div>
                </div>
              )}
            </FieldGroup>

            <Separator />

            <FieldGroup>
              <Field>
                <FieldLabel>Configuration</FieldLabel>
                <div className='flex items-center gap-1 rounded-md border p-1'>
                  <Button
                    variant={configSource === 'new' ? 'secondary' : 'ghost'}
                    size='sm'
                    aria-pressed={configSource === 'new'}
                    onClick={() => setConfigSource('new')}
                  >
                    New configuration
                  </Button>
                  <Button
                    variant={configSource === 'existing' ? 'secondary' : 'ghost'}
                    size='sm'
                    disabled={profileList.length === 0}
                    aria-pressed={configSource === 'existing'}
                    onClick={() => {
                      setConfigSource('existing');
                      if (!selectedProfileId) setSelectedProfileId(profileList[0]?.id ?? '');
                    }}
                  >
                    {profileList.length === 0 ? 'None yet' : `Existing (${profileList.length})`}
                  </Button>
                </div>
              </Field>

              {configSource === 'existing' ? (
                <Field>
                  <Select
                    value={selectedProfileId}
                    items={profileList.map((entry) => ({
                      value: entry.id,
                      label: `${entry.name} · ${entry.software} ${entry.version}`,
                    }))}
                    onValueChange={(value) => value !== null && setSelectedProfileId(value)}
                  >
                    <SelectTrigger className='w-full'>
                      <SelectValue placeholder='Pick a configuration' />
                    </SelectTrigger>
                    <SelectContent>
                      {profileList.map((entry) => {
                        const fits = chosenWorld ? checkCompat(chosenWorld, entry).ok : true;
                        return (
                          <SelectItem key={entry.id} value={entry.id}>
                            {entry.name} · {entry.software} {entry.version}
                            {fits ? '' : ' · can’t open this world'}
                          </SelectItem>
                        );
                      })}
                    </SelectContent>
                  </Select>
                  {chosenProfile ? (
                    <FieldDescription className='flex items-center gap-1.5'>
                      <Boxes aria-hidden='true' className='size-3.5' />
                      Uses its mods, properties and memory settings
                      {chosenProfile.instanceCount > 0
                        ? `, shared with ${chosenProfile.instanceCount} other server${chosenProfile.instanceCount === 1 ? '' : 's'}`
                        : ''}
                      .
                    </FieldDescription>
                  ) : null}
                </Field>
              ) : (
                <div className='flex items-start gap-2 rounded-md border bg-muted/40 p-3 text-sm'>
                  <Sparkles className='mt-0.5 size-4 shrink-0 text-main' />
                  <div className='min-w-0'>
                    <p className='font-medium'>Recommended setup</p>
                    <p className='text-xs text-muted-foreground'>
                      Paper runs most plugins and performs well out of the box. Change the software below
                      if this world is built for something else.
                    </p>
                  </div>
                </div>
              )}

              <Field>
                <FieldLabel htmlFor='launch-server-name'>Server name</FieldLabel>
                <Input
                  id='launch-server-name'
                  value={serverName}
                  placeholder={suggestedName || 'Survival (main)'}
                  onChange={(event) => setServerName(event.target.value)}
                />
              </Field>

              <AddressNameField id='launch-hostname' value={hostname} onChange={setHostname} />

              {configSource === 'new' ? (
              <div className='grid grid-cols-1 gap-4 sm:grid-cols-2'>
                <Field>
                  <FieldLabel>Software</FieldLabel>
                  <Select
                    value={softwareId}
                    items={options.map((entry) => ({ value: entry.id, label: entry.label }))}
                    onValueChange={(value) => {
                      const id = value as ServerSoftwareId;
                      const option = options.find((entry) => entry.id === id);
                      setSoftwareId(id);
                      setVersion(option?.versions[0]?.version ?? version);
                    }}
                  >
                    <SelectTrigger className='w-full'>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {options.map((entry) => (
                        <SelectItem key={entry.id} value={entry.id}>
                          {entry.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {selectedSoftware ? (
                    <FieldDescription>{selectedSoftware.blurb}</FieldDescription>
                  ) : null}
                </Field>

                <Field>
                  <FieldLabel>Minecraft version</FieldLabel>
                  <Select
                    value={version}
                    items={versions}
                    onValueChange={(value) => value !== null && setVersion(value)}
                  >
                    <SelectTrigger className='w-full'>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {versions.map((entry) => (
                        <SelectItem key={entry.value} value={entry.value}>
                          {entry.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {chosenWorld?.savedWith ? (
                    <FieldDescription>Last saved by {chosenWorld.savedWith}.</FieldDescription>
                  ) : null}
                </Field>
              </div>
              ) : null}

              {compat && !compat.ok ? (
                <div role='alert' className='flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm'>
                  <TriangleAlert className='mt-0.5 size-4 shrink-0 text-destructive' />
                  <p>{compat.message}</p>
                </div>
              ) : compat?.ok && compat.warning ? (
                <div className='flex items-start gap-2 rounded-md border border-yellow-500/40 bg-yellow-500/10 p-3 text-sm'>
                  <TriangleAlert className='mt-0.5 size-4 shrink-0 text-yellow-500' />
                  <p className='text-xs text-muted-foreground'>{compat.warning}</p>
                </div>
              ) : null}

              {configSource === 'new' && selectedSoftware?.kind === 'mods' ? (
                <div className='flex items-start gap-2 rounded-md border border-yellow-500/40 bg-yellow-500/10 p-3 text-sm'>
                  <TriangleAlert className='mt-0.5 size-4 shrink-0 text-yellow-500' />
                  <div>
                    <p className='font-medium'>Modded loader</p>
                    <p className='text-xs text-muted-foreground'>
                      {selectedSoftware.label} loads mods. Add them from the configuration page before
                      relying on this world.
                    </p>
                  </div>
                </div>
              ) : null}
            </FieldGroup>

            <div className='rounded-md border'>
              <button
                type='button'
                className='flex w-full items-center justify-between gap-2 px-4 py-3 text-left text-sm font-medium'
                aria-expanded={advancedOpen}
                onClick={() => setAdvancedOpen((previous) => !previous)}
              >
                <span>Advanced</span>
                <ChevronDown
                  aria-hidden='true'
                  className={`size-4 text-muted-foreground transition-transform ${advancedOpen ? 'rotate-180' : ''}`}
                />
              </button>
              {advancedOpen ? (
                <div className='space-y-4 border-t p-4'>
                  <div className='grid grid-cols-1 gap-4 sm:grid-cols-3'>
                    <Field>
                      <FieldLabel htmlFor='launch-memory'>Max heap (MB)</FieldLabel>
                      <Input
                        id='launch-memory'
                        type='number'
                        disabled={configSource === 'existing'}
                        value={configSource === 'existing' ? (chosenProfile?.memory.maxMb ?? maxMemory) : maxMemory}
                        className='tabular-nums'
                        onChange={(event) => setMaxMemory(Number(event.target.value))}
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor='launch-mc-port'>Minecraft port</FieldLabel>
                      <Input
                        id='launch-mc-port'
                        type='number'
                        value={minecraftPort ?? ''}
                        placeholder='auto'
                        className='tabular-nums'
                        onChange={(event) => setMinecraftPort(event.target.value === '' ? null : Number(event.target.value))}
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor='launch-rcon-port'>RCON port</FieldLabel>
                      <Input
                        id='launch-rcon-port'
                        type='number'
                        value={rconPort ?? ''}
                        placeholder='auto'
                        className='tabular-nums'
                        onChange={(event) => setRconPort(event.target.value === '' ? null : Number(event.target.value))}
                      />
                    </Field>
                  </div>
                  <FieldDescription>
                    {configSource === 'existing'
                      ? 'Memory comes from the configuration. Each server needs its own ports.'
                      : 'A new configuration is created for this server with these limits. Each server needs its own ports.'}
                  </FieldDescription>
                </div>
              ) : null}
            </div>

            {error ? (
              <div className='flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm'>
                <TriangleAlert className='mt-0.5 size-4 shrink-0 text-destructive' />
                <p>{error}</p>
              </div>
            ) : null}
          </div>
        ) : phase === 'launching' ? (
          <div className='flex flex-col items-center gap-3 py-10'>
            <Loader2 aria-hidden='true' className='size-8 animate-spin text-main' />
            <p className='font-medium'>Launching {serverName.trim() || suggestedName}…</p>
            <p className='text-sm text-muted-foreground'>
              Creating the configuration, mounting the world and starting the container.
            </p>
          </div>
        ) : (
          <div className='space-y-4 py-2'>
            <div className='flex items-start gap-3 rounded-md border border-main/40 bg-main/10 p-4'>
              <Loader2 aria-hidden='true' className='mt-0.5 size-5 shrink-0 animate-spin text-main' />
              <div className='min-w-0'>
                <p className='font-medium'>Preparing {created?.name}…</p>
                <p className='text-sm text-muted-foreground'>
                  Lodestone is downloading what it needs and starting the server. Follow along in the
                  console; once it's running, join at <code className='text-xs'>{created?.address}</code>.
                </p>
              </div>
            </div>
            <div className='divide-y rounded-md border'>
              <div className='flex items-center justify-between gap-3 px-4 py-2.5 text-sm'>
                <span className='flex items-center gap-2 text-muted-foreground'>
                  <Layers className='size-4' /> World
                </span>
                <span className='font-medium'>{chosenWorld?.name ?? worldDraft.name}</span>
              </div>
              <div className='flex items-center justify-between gap-3 px-4 py-2.5 text-sm'>
                <span className='flex items-center gap-2 text-muted-foreground'>
                  <Server className='size-4' /> Software
                </span>
                <Badge variant='secondary'>
                  {configSource === 'existing' && chosenProfile
                    ? `${chosenProfile.name} · ${chosenProfile.software} ${chosenProfile.version}`
                    : `${selectedSoftware?.label ?? softwareId} ${version}`}
                </Badge>
              </div>
            </div>
          </div>
        )}

        <DialogFooter>
          {phase === 'done' ? (
            <BevelButton
              className='w-full px-5 py-4 text-sm sm:w-auto'
              onClick={() => {
                if (created) onLaunched(created.id);
                onOpenChange(false);
              }}
            >
              <Play />
              Open console
            </BevelButton>
          ) : (
            <>
              <Button variant='outline' disabled={phase === 'launching'} onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <BevelButton
                className='px-5 py-4 text-sm'
                disabled={!canLaunch || busy || phase === 'launching'}
                onClick={launch}
              >
                <Play />
                {busy ? 'Launching…' : 'Launch server'}
              </BevelButton>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
