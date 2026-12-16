import { Button } from '@sunstead/ui/components/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@sunstead/ui/components/card';
import { Checkbox } from '@sunstead/ui/components/checkbox';
import { Input } from '@sunstead/ui/components/input';
import { Separator } from '@sunstead/ui/components/separator';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@sunstead/ui/components/tooltip';
import { cn } from '@sunstead/ui/utils';
import { useConsole, useInstance, useInstanceStatus, usePlayers, useSendCommand } from '#/api/queries';
import type { ConsoleLine, LogLevel } from '#/api/types';
import { KeyValue, SectionHeading, StatStrip } from '#/components/page-parts';
import { BevelButton } from '#/components/server-hero';
import { ServerStateDot, serverStateLabel } from '#/components/server-state';
import { suggest, usageHint, type Suggestion } from '#/lib/commands';
import { formatBytes, formatClock, formatDuration, formatNumber } from '#/lib/format';
import {
  ArrowDownToLine,
  Ban,
  CircleCheck,
  CornerDownLeft,
  Download,
  Eraser,
  Pause,
  Play,
  Search,
  Terminal,
  TriangleAlert,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

const LEVEL_META: Record<LogLevel, { label: string; className: string; tone: string }> = {
  DEBUG: { label: 'DEBUG', className: 'text-sky-400', tone: 'debug' },
  INFO: { label: 'INFO ', className: 'text-muted-foreground', tone: 'info' },
  WARN: { label: 'WARN ', className: 'text-yellow-500', tone: 'warn' },
  ERROR: { label: 'ERROR', className: 'text-red-500', tone: 'error' },
};

/** Split a log line so timestamps and levels line up in columns. */
function parseLine(message: string): { text: string; level: LogLevel | null } {
  const match = /^\[[^\]]*?\/(DEBUG|INFO|WARN|ERROR)\]:\s?(.*)$/.exec(message);
  if (match) return { text: match[2], level: match[1] as LogLevel };
  const bare = /^\[(DEBUG|INFO|WARN|ERROR)\]\s?(.*)$/.exec(message);
  if (bare) return { text: bare[2], level: bare[1] as LogLevel };
  return { text: message, level: null };
}

const HISTORY_LIMIT = 50;
const historyKey = (instanceId: string) => `lodestone:console-history:${instanceId}`;

function loadHistory(instanceId: string): string[] {
  try {
    const raw = localStorage.getItem(historyKey(instanceId));
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? parsed.filter((entry): entry is string => typeof entry === 'string') : [];
  } catch {
    return [];
  }
}

function saveHistory(instanceId: string, history: string[]): void {
  try {
    localStorage.setItem(historyKey(instanceId), JSON.stringify(history.slice(0, HISTORY_LIMIT)));
  } catch {
    /* private mode or full: history just won't persist */
  }
}

export function ConsolePage({ instanceId }: { instanceId: string }) {
  const { lines, connected } = useConsole(instanceId);
  const status = useInstanceStatus(instanceId);
  const instance = useInstance(instanceId);
  const players = usePlayers(instanceId);
  const send = useSendCommand(instanceId);

  // Pausing freezes the view at a line; the stream keeps filling underneath.
  const [pausedAt, setPausedAt] = useState<number | null>(null);
  // "Clear view" hides what was there; new lines still show.
  const [clearedAt, setClearedAt] = useState<number | null>(null);
  const [command, setCommand] = useState('');
  const [query, setQuery] = useState('');
  const [levels, setLevels] = useState<Record<LogLevel, boolean>>({
    DEBUG: false,
    INFO: true,
    WARN: true,
    ERROR: true,
  });
  const [menuOpen, setMenuOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [atBottom, setAtBottom] = useState(true);
  const [history, setHistory] = useState<string[]>(() => loadHistory(instanceId));
  const historyIndex = useRef(-1);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setHistory(loadHistory(instanceId));
    historyIndex.current = -1;
    setPausedAt(null);
    setClearedAt(null);
  }, [instanceId]);

  const paused = pausedAt !== null;
  const shown = useMemo(
    () => lines.filter((line) => (clearedAt === null || line.seq > clearedAt) && (pausedAt === null || line.seq <= pausedAt)),
    [lines, clearedAt, pausedAt],
  );
  const buffered = paused ? lines.filter((line) => line.seq > pausedAt).length : 0;

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return shown.filter((line) => {
      const parsed = parseLine(line.message);
      const level = parsed.level ?? line.level;
      if (!levels[level]) return false;
      if (!needle) return true;
      return line.message.toLowerCase().includes(needle);
    });
  }, [shown, levels, query]);

  const counts = useMemo(() => {
    const total = { DEBUG: 0, INFO: 0, WARN: 0, ERROR: 0 } as Record<LogLevel, number>;
    for (const line of shown) {
      const parsed = parseLine(line.message);
      total[parsed.level ?? line.level] += 1;
    }
    return total;
  }, [shown]);

  const scrollToBottom = useCallback(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    viewport.scrollTop = viewport.scrollHeight;
  }, []);

  useEffect(() => {
    if (atBottom) scrollToBottom();
  }, [filtered.length, atBottom, scrollToBottom]);

  const handleScroll = (event: React.UIEvent<HTMLDivElement>) => {
    const el = event.currentTarget;
    setAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 24);
  };

  const software = instance.data?.profile.software;
  const playerNames = useMemo(() => {
    const list = players.data?.players ?? [];
    return [...list].sort((a, b) => Number(b.online) - Number(a.online)).map((player) => player.name);
  }, [players.data]);

  const suggestions = useMemo<Suggestion[]>(
    () => (command.trim() ? suggest(command, { software, players: playerNames, history }) : []),
    [command, software, playerNames, history],
  );
  const usage = usageHint(command, software);
  const showMenu = menuOpen && suggestions.length > 0;

  const submit = (raw: string) => {
    const value = raw.trim().replace(/^\//, '');
    if (!value) return;
    const next = [value, ...history.filter((entry) => entry !== value)].slice(0, HISTORY_LIMIT);
    setHistory(next);
    saveHistory(instanceId, next);
    historyIndex.current = -1;
    send.mutate(value);
    setCommand('');
    setMenuOpen(false);
    setActiveIndex(-1);
    setPausedAt(null);
    setAtBottom(true);
  };

  const accept = (entry: Suggestion) => {
    setCommand(entry.value);
    setActiveIndex(-1);
    // Keep the menu open while there are arguments left to fill in.
    setMenuOpen(!entry.complete);
    inputRef.current?.focus();
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      setMenuOpen(false);
      setActiveIndex(-1);
      return;
    }
    if (event.key === 'Tab') {
      event.preventDefault();
      if (showMenu) accept(suggestions[Math.max(0, activeIndex)]);
      else setMenuOpen(true);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      if (showMenu && activeIndex >= 0) {
        const entry = suggestions[activeIndex];
        if (entry.complete) submit(entry.value);
        else accept(entry);
        return;
      }
      submit(command);
      return;
    }
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      const up = event.key === 'ArrowUp';
      if (showMenu) {
        // The menu sits above the input, so up moves away from it.
        setActiveIndex((index) => {
          if (index < 0) return up ? suggestions.length - 1 : 0;
          const next = index + (up ? -1 : 1);
          return next < 0 || next >= suggestions.length ? -1 : next;
        });
        return;
      }
      const next = up ? Math.min(history.length - 1, historyIndex.current + 1) : historyIndex.current - 1;
      historyIndex.current = Math.max(-1, next);
      setCommand(historyIndex.current >= 0 ? history[historyIndex.current] : '');
    }
  };

  const prefill = (value: string) => {
    setCommand(value);
    setMenuOpen(true);
    inputRef.current?.focus();
  };

  const download = () => {
    const blob = new Blob([lines.map((line) => `${formatClock(line.ts)} ${line.message}`).join('\n')], {
      type: 'text/plain',
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${instanceId}-latest.log`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const run = status.data?.state === 'running';

  return (
    <div className='mx-auto flex w-full min-w-0 max-w-[1600px] flex-col gap-4 p-4 md:p-6'>
      <StatStrip
        items={[
          {
            label: 'Container',
            value: <span className='flex items-center gap-2 text-base'><ServerStateDot state={status.data?.state ?? 'stopped'} />{serverStateLabel(status.data?.state ?? 'stopped')}</span>,
            hint: status.data?.container.name,
          },
          { label: 'Uptime', value: status.data?.uptimeSeconds != null ? formatDuration(status.data.uptimeSeconds) : '—' },
          { label: 'JVM heap', value: status.data ? formatBytes(status.data.memory.usedBytes, 1) : '—', hint: status.data ? `${formatBytes(status.data.memory.limitBytes, 0)} limit` : undefined },
          { label: 'Lines buffered', value: formatNumber(lines.length), hint: `${formatNumber(counts.WARN)} warn · ${counts.ERROR} error` },
        ]}
      />

      <SectionHeading
        title='Live console'
        icon={Terminal}
        description='Streamed from the server log plus RCON replies. Commands are sent through RCON.'
        action={
          <>
            <span className={cn('flex items-center gap-1.5 text-xs font-medium', connected ? 'text-green-500' : 'text-muted-foreground')}>
              <span className={cn('size-2 rounded-full', connected ? 'animate-pulse bg-green-500' : 'bg-muted-foreground')} />
              {connected ? 'Stream connected' : 'Connecting…'}
            </span>
            <Button
              variant='outline'
              size='sm'
              onClick={() => {
                if (paused) {
                  setPausedAt(null);
                  setAtBottom(true);
                } else {
                  setPausedAt(lines.at(-1)?.seq ?? 0);
                }
              }}
            >
              {paused ? <Play /> : <Pause />}
              {paused ? `Resume${buffered ? ` (${formatNumber(buffered)} new)` : ''}` : 'Pause'}
            </Button>
            <Button variant='outline' size='sm' onClick={download} disabled={!lines.length}>
              <Download />
              Download log
            </Button>
          </>
        }
      />

      <Card className='gap-0 overflow-hidden py-0'>
        <div className='flex flex-wrap items-center gap-3 border-b px-4 py-3'>
          <div className='relative min-w-56 flex-1'>
            <Search aria-hidden='true' className='pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground' />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder='Filter lines…'
              className='pl-8'
              aria-label='Filter console output'
            />
          </div>
          <div className='flex flex-wrap items-center gap-4'>
            {(Object.keys(LEVEL_META) as LogLevel[]).map((level) => (
              <label key={level} className='flex items-center gap-2 text-xs font-medium'>
                <Checkbox
                  checked={levels[level]}
                  onCheckedChange={(checked) => setLevels((previous) => ({ ...previous, [level]: checked === true }))}
                />
                <span className={LEVEL_META[level].className}>{level}</span>
                <span className='text-muted-foreground tabular-nums'>{counts[level]}</span>
              </label>
            ))}
          </div>
          <Button variant='ghost' size='sm' onClick={() => setClearedAt(lines.at(-1)?.seq ?? null)}>
            <Eraser />
            Clear view
          </Button>
        </div>

        <div
          ref={viewportRef}
          data-slot='scroll-area-viewport'
          onScroll={handleScroll}
          className='relative h-[26rem] overflow-y-auto bg-background/85'
          role='log'
          aria-live='polite'
          aria-label='Server console output'
        >
          {filtered.length === 0 ? (
            <p className='p-6 font-mono text-xs text-muted-foreground'>
              {shown.length === 0 ? 'Waiting for output…' : 'No lines match the current filters.'}
            </p>
          ) : (
            <ul className='p-3 font-mono text-xs leading-relaxed text-foreground/90'>
              {filtered.map((line) => (
                <ConsoleRow key={line.id} line={line} />
              ))}
            </ul>
          )}
          {!atBottom ? (
            <Button
              size='sm'
              variant='secondary'
              onClick={scrollToBottom}
              className='sticky bottom-3 left-1/2 -translate-x-1/2 shadow-lg'
            >
              <ArrowDownToLine />
              Jump to latest
            </Button>
          ) : null}
        </div>

        <div className='relative border-t'>
          {/* Floats over the log, so opening it never moves the input. */}
          {showMenu ? (
            <ul
              id='console-suggestions'
              role='listbox'
              aria-label='Command suggestions'
              className='absolute right-3 bottom-full left-3 z-30 mb-1 max-h-72 overflow-y-auto rounded-md border bg-popover p-1 text-popover-foreground shadow-lg'
            >
              {suggestions.map((entry, index) => (
                <li key={`${entry.value}-${entry.hint}`} role='option' aria-selected={index === activeIndex}>
                  <button
                    type='button'
                    // Keep focus in the input.
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => accept(entry)}
                    onMouseEnter={() => setActiveIndex(index)}
                    className={cn(
                      'flex w-full items-baseline justify-between gap-3 rounded-sm px-2 py-1.5 text-left font-mono text-xs',
                      index === activeIndex ? 'bg-foreground/10' : 'hover:bg-foreground/5',
                    )}
                  >
                    <span className='truncate font-semibold'>/{entry.label}</span>
                    <span className='shrink-0 text-muted-foreground'>{entry.hint}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <form
            className='flex items-center gap-2 p-3'
            onSubmit={(event) => {
              event.preventDefault();
              submit(command);
            }}
          >
            <span aria-hidden='true' className='font-mono text-lg text-main'>
              /
            </span>
            <div className='min-w-0 flex-1'>
              <Input
                ref={inputRef}
                value={command}
                onChange={(event) => {
                  setCommand(event.target.value);
                  setMenuOpen(true);
                  setActiveIndex(-1);
                  historyIndex.current = -1;
                }}
                onKeyDown={onKeyDown}
                onBlur={() => setMenuOpen(false)}
                placeholder={run ? 'Type a command · Tab completes · ↑ for history' : 'Server is not running'}
                disabled={!run}
                className='font-mono'
                aria-label='Console command'
                aria-autocomplete='list'
                aria-controls={showMenu ? 'console-suggestions' : undefined}
                aria-expanded={showMenu}
                autoComplete='off'
                spellCheck={false}
              />
            </div>
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger
                  render={
                    <BevelButton type='submit' disabled={!run || !command.trim()} className='normal-case'>
                      <CornerDownLeft />
                      Send
                    </BevelButton>
                  }
                />
                <TooltipContent>Runs through RCON and prints the response here</TooltipContent>
              </Tooltip>
            </TooltipProvider>
          </form>
          {/* Always takes its line, so it appearing never shifts the layout. */}
          <p className='-mt-2 h-5 truncate px-3 pb-2 pl-8 font-mono text-[11px] text-muted-foreground' aria-live='polite'>
            {usage ? (
              <>
                /{usage.before} <span className='font-semibold text-foreground'>{usage.current}</span> {usage.after}
              </>
            ) : null}
          </p>
        </div>
      </Card>

      <div className='grid grid-cols-1 gap-4 lg:grid-cols-3'>
        <Card className='lg:col-span-2'>
          <CardHeader>
            <CardTitle className='flex items-center gap-2'>
              <CircleCheck className='size-4' /> Stream health
            </CardTitle>
            <CardDescription>What the console stream is carrying right now</CardDescription>
          </CardHeader>
          <CardContent className='divide-y'>
            <KeyValue label='Connection' value={connected ? 'Open' : 'Reconnecting'} />
            <KeyValue label='Endpoint' value={<code className='text-xs'>/api/v1/instances/{instanceId}/console/stream</code>} />
            <KeyValue label='Latest sequence' value={lines.at(-1)?.seq ?? '—'} />
            <KeyValue label='Log file' value='/server/logs/latest.log' />
            <KeyValue label='Buffered lines' value={formatNumber(lines.length)} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className='flex items-center gap-2'>
              <TriangleAlert className='size-4' /> Quick actions
            </CardTitle>
            <CardDescription>Common commands, sent over RCON</CardDescription>
          </CardHeader>
          <CardContent className='space-y-2'>
            {['save-all', 'list', 'whitelist on', 'weather clear'].map((value) => (
              <Button
                key={value}
                variant='outline'
                className='w-full justify-start font-mono text-xs'
                disabled={!run}
                onClick={() => submit(value)}
              >
                /{value}
              </Button>
            ))}
            <Separator />
            <div className='flex items-center justify-between gap-2 pt-2 text-sm'>
              <span className='flex items-center gap-2'>
                <Ban className='size-4 text-destructive' />
                Ban a player
              </span>
              <Button variant='ghost' size='sm' disabled={!run} onClick={() => prefill('ban ')}>
                Use /ban
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function ConsoleRow({ line }: { line: ConsoleLine }) {
  const parsed = parseLine(line.message);
  const level = parsed.level ?? line.level;
  return (
    <li className='flex gap-3 hover:bg-foreground/5'>
      <span className='shrink-0 text-muted-foreground/70 tabular-nums'>{formatClock(line.ts)}</span>
      <span className={cn('w-11 shrink-0 font-semibold', LEVEL_META[level].className)}>{level}</span>
      {line.source === 'rcon' ? (
        <span aria-label='Sent over RCON' className='w-3 shrink-0 text-main'>
          ›
        </span>
      ) : (
        <span className='w-3 shrink-0' />
      )}
      <span className='min-w-0 wrap-break-word whitespace-pre-wrap'>{parsed.text}</span>
    </li>
  );
}
