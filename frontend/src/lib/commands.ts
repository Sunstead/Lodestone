/**
 * Server commands the console can suggest, with their usage and the kind of
 * value each argument takes, so it can complete arguments as well as names.
 * Java Edition vanilla commands, plus the few Paper adds that admins reach for.
 */

export type ArgKind =
  | 'player'
  | 'text'
  | 'number'
  | { values: readonly string[] };

export type ArgSpec = { name: string; kind: ArgKind; optional?: boolean };

export type CommandSpec = {
  name: string;
  hint: string;
  args?: readonly ArgSpec[];
  /** Only offered on servers whose software name contains this (lowercase). */
  software?: string;
};

const GAMEMODES = ['survival', 'creative', 'adventure', 'spectator'] as const;
const DIFFICULTIES = ['peaceful', 'easy', 'normal', 'hard'] as const;
const ON_OFF = ['true', 'false'] as const;

export const GAMERULES = [
  'announceAdvancements',
  'commandBlockOutput',
  'doDaylightCycle',
  'doEntityDrops',
  'doFireTick',
  'doImmediateRespawn',
  'doInsomnia',
  'doMobLoot',
  'doMobSpawning',
  'doPatrolSpawning',
  'doTraderSpawning',
  'doWeatherCycle',
  'drowningDamage',
  'fallDamage',
  'fireDamage',
  'keepInventory',
  'mobGriefing',
  'naturalRegeneration',
  'playersSleepingPercentage',
  'randomTickSpeed',
  'showDeathMessages',
  'spawnRadius',
  'spectatorsGenerateChunks',
] as const;

const EFFECTS = [
  'speed',
  'slowness',
  'haste',
  'strength',
  'instant_health',
  'jump_boost',
  'regeneration',
  'resistance',
  'fire_resistance',
  'water_breathing',
  'invisibility',
  'night_vision',
  'saturation',
  'glowing',
  'slow_falling',
] as const;

const player = (name = 'player', optional = false): ArgSpec => ({ name, kind: 'player', optional });
const values = (name: string, list: readonly string[], optional = false): ArgSpec => ({ name, kind: { values: list }, optional });
const text = (name: string, optional = false): ArgSpec => ({ name, kind: 'text', optional });
const number = (name: string, optional = false): ArgSpec => ({ name, kind: 'number', optional });

export const COMMANDS: readonly CommandSpec[] = [
  { name: 'list', hint: 'Show who is online' },
  { name: 'say', hint: 'Broadcast a message', args: [text('message')] },
  { name: 'msg', hint: 'Message one player', args: [player(), text('message')] },
  { name: 'kick', hint: 'Disconnect a player', args: [player(), text('reason', true)] },
  { name: 'ban', hint: 'Ban a player', args: [player(), text('reason', true)] },
  { name: 'pardon', hint: 'Lift a ban', args: [player()] },
  { name: 'ban-ip', hint: 'Ban an address or a player’s address', args: [text('address|player'), text('reason', true)] },
  { name: 'pardon-ip', hint: 'Lift an address ban', args: [text('address')] },
  { name: 'banlist', hint: 'Show bans', args: [values('type', ['players', 'ips'], true)] },
  { name: 'op', hint: 'Make a player an operator', args: [player()] },
  { name: 'deop', hint: 'Remove operator status', args: [player()] },
  {
    name: 'whitelist',
    hint: 'Manage the whitelist',
    args: [values('action', ['add', 'remove', 'list', 'on', 'off', 'reload']), player('player', true)],
  },
  { name: 'gamemode', hint: 'Change a player’s game mode', args: [values('mode', GAMEMODES), player('player', true)] },
  { name: 'defaultgamemode', hint: 'Game mode for new players', args: [values('mode', GAMEMODES)] },
  { name: 'difficulty', hint: 'Set the difficulty', args: [values('difficulty', DIFFICULTIES)] },
  {
    name: 'time',
    hint: 'Set or query the time of day',
    args: [values('action', ['set', 'add', 'query']), values('value', ['day', 'noon', 'night', 'midnight', 'daytime', 'gametime'])],
  },
  { name: 'weather', hint: 'Change the weather', args: [values('type', ['clear', 'rain', 'thunder']), number('seconds', true)] },
  { name: 'gamerule', hint: 'Read or change a game rule', args: [values('rule', GAMERULES), values('value', ON_OFF, true)] },
  { name: 'tp', hint: 'Teleport a player', args: [player('who'), player('to')] },
  { name: 'give', hint: 'Give items', args: [player(), text('item'), number('count', true)] },
  { name: 'clear', hint: 'Clear a player’s inventory', args: [player('player', true), text('item', true)] },
  { name: 'effect', hint: 'Give or clear effects', args: [values('action', ['give', 'clear']), player(), values('effect', EFFECTS, true)] },
  { name: 'xp', hint: 'Give experience', args: [values('action', ['add', 'set', 'query']), player(), number('amount', true)] },
  { name: 'kill', hint: 'Kill entities or a player', args: [player('target', true)] },
  { name: 'spawnpoint', hint: 'Set a player’s spawn', args: [player('player', true)] },
  { name: 'setworldspawn', hint: 'Set the world spawn' },
  { name: 'seed', hint: 'Show the world seed' },
  { name: 'locate', hint: 'Find the nearest structure or biome', args: [values('kind', ['structure', 'biome', 'poi']), text('id')] },
  { name: 'worldborder', hint: 'Manage the world border', args: [values('action', ['get', 'set', 'add', 'center', 'damage', 'warning'])] },
  { name: 'title', hint: 'Show a title on screen', args: [player('player'), values('slot', ['title', 'subtitle', 'actionbar', 'clear']), text('text', true)] },
  { name: 'save-all', hint: 'Write chunks and players to disk', args: [values('flush', ['flush'], true)] },
  { name: 'save-off', hint: 'Pause autosaving' },
  { name: 'save-on', hint: 'Resume autosaving' },
  { name: 'tick', hint: 'Query or change the tick rate', args: [values('action', ['query', 'rate', 'freeze', 'unfreeze', 'step', 'sprint'])] },
  { name: 'reload', hint: 'Reload data packs' },
  { name: 'stop', hint: 'Save and stop the server' },
  { name: 'help', hint: 'List commands', args: [text('command', true)] },
  { name: 'tps', hint: 'Tick rate over 1m/5m/15m', software: 'paper' },
  { name: 'mspt', hint: 'Milliseconds per tick', software: 'paper' },
  { name: 'plugins', hint: 'List plugins', software: 'paper' },
  { name: 'version', hint: 'Server version', software: 'paper' },
];

export type Suggestion = {
  /** What the input becomes when this is picked. */
  value: string;
  label: string;
  hint: string;
  /** Picking it completes the command rather than moving to an argument. */
  complete: boolean;
};

export type CompletionContext = {
  software?: string;
  players: readonly string[];
  history: readonly string[];
};

export function commandsFor(software?: string): CommandSpec[] {
  const name = software?.toLowerCase() ?? '';
  return COMMANDS.filter((command) => !command.software || name.includes(command.software));
}

export function findCommand(name: string, software?: string): CommandSpec | undefined {
  const lower = name.toLowerCase();
  return commandsFor(software).find((command) => command.name === lower);
}

/** `gamemode <mode> [player]` */
export function usage(command: CommandSpec): string {
  const args = (command.args ?? []).map((arg) => (arg.optional ? `[${arg.name}]` : `<${arg.name}>`));
  return [command.name, ...args].join(' ');
}

function candidates(arg: ArgSpec, context: CompletionContext): readonly string[] {
  if (arg.kind === 'player') return context.players;
  if (typeof arg.kind === 'object') return arg.kind.values;
  return [];
}

/**
 * What to offer for the text typed so far (without the leading slash): command
 * names and matching history while the first word is typed, then values for
 * whichever argument the cursor is on.
 */
export function suggest(input: string, context: CompletionContext, limit = 8): Suggestion[] {
  const typed = input.replace(/^\//, '');
  const tokens = typed.split(' ');
  const current = tokens.at(-1)?.toLowerCase() ?? '';

  if (tokens.length === 1) {
    const fromHistory = context.history
      .filter((entry) => entry.toLowerCase().startsWith(current) && entry.includes(' '))
      .slice(0, 3)
      .map((entry): Suggestion => ({ value: entry, label: entry, hint: 'Recent', complete: true }));
    const fromCatalog = commandsFor(context.software)
      .filter((command) => command.name.startsWith(current))
      .map((command): Suggestion => ({
        value: command.args?.length ? `${command.name} ` : command.name,
        label: usage(command),
        hint: command.hint,
        complete: !command.args?.length,
      }));
    return [...fromHistory, ...fromCatalog].slice(0, limit);
  }

  const command = findCommand(tokens[0], context.software);
  const args = command?.args ?? [];
  const index = tokens.length - 2;
  const arg = args[index];
  if (!arg) return [];
  const prefix = tokens.slice(0, -1).join(' ');
  const last = index === args.length - 1;
  return candidates(arg, context)
    .filter((value) => value.toLowerCase().startsWith(current) && value.toLowerCase() !== current)
    .slice(0, limit)
    .map((value) => ({
      value: last ? `${prefix} ${value}` : `${prefix} ${value} `,
      label: value,
      hint: arg.name,
      complete: last,
    }));
}

/** Usage for the command being typed, with the argument under the cursor marked. */
export function usageHint(input: string, software?: string): { before: string; current: string; after: string } | null {
  const tokens = input.replace(/^\//, '').split(' ');
  if (tokens.length < 2) return null;
  const command = findCommand(tokens[0], software);
  if (!command?.args?.length) return null;
  const parts = command.args.map((arg) => (arg.optional ? `[${arg.name}]` : `<${arg.name}>`));
  const index = Math.min(tokens.length - 2, parts.length);
  return {
    before: [command.name, ...parts.slice(0, index)].join(' '),
    current: parts[index] ?? '',
    after: parts.slice(index + 1).join(' '),
  };
}
