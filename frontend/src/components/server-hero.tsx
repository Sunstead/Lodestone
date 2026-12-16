import { Button } from '@sunstead/ui/components/button';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@sunstead/ui/components/tooltip';
import { cn } from '@sunstead/ui/utils';
import { ServerStateBadge } from '#/components/server-state';
import { formatBytes, formatNumber, percent } from '#/lib/format';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@sunstead/ui/components/dropdown-menu';
import { Box, Cpu, ImageIcon, ImageUp, Layers, MemoryStick, RotateCcw, RotateCw, Users } from 'lucide-react';
import { useRef } from 'react';
import type { Instance, InstanceStatus } from '#/api/types';
import { instanceBannerUrl } from '#/api/client';
import { useActiveJob, useInstanceBanner } from '#/api/queries';
import { GeneratedBanner } from '#/components/generated-banner';

/**
 * Bevel button that carries the Lodestone/Minecraft look from the hero
 * into the rest of the app. `tone` picks the flat colour underneath.
 */
const TONE: Record<'main' | 'gray' | 'danger', string> = {
  main: 'bevel-main',
  gray: 'bevel-gray',
  danger: 'bevel-danger',
};

export function BevelButton({
  tone = 'main',
  className,
  ...props
}: React.ComponentProps<typeof Button> & { tone?: 'main' | 'gray' | 'danger' }) {
  return (
    <Button
      variant='ghost'
      className={cn(
        'bevel bg-(--bevel-base)! font-semibold uppercase text-white! hover:bg-(--bevel-base)! hover:text-white! aria-expanded:text-white!',
        TONE[tone],
        className,
      )}
      {...props}
    />
  );
}

function Meter({ value, label }: { value: number; label: string }) {
  return (
    <div className='space-y-1'>
      <div className='h-1.5 w-full overflow-hidden rounded-full bg-muted'>
        <div
          role='progressbar'
          aria-label={label}
          aria-valuenow={Math.round(value)}
          aria-valuemin={0}
          aria-valuemax={100}
          className='h-full bg-primary transition-[width] duration-500'
          style={{ width: `${Math.min(100, Math.max(0, value))}%` }}
        />
      </div>
    </div>
  );
}

/**
 * Live instance header: wallpaper hero plus a status strip that carries
 * the numbers an admin actually watches. Everything is read from
 * `/instances/:id/status`, and the subtitle names the profile and world
 * the container is made of.
 */
export function ServerHero({
  instance,
  status,
  playersOnline,
  busy,
  onStart,
  onStop,
  onRestart,
  onOpenProfile,
  onOpenWorld,
  children,
}: {
  instance: Instance;
  status?: InstanceStatus;
  playersOnline?: number;
  busy?: boolean;
  onStart: () => void;
  onStop: () => void;
  onRestart: () => void;
  onOpenProfile: () => void;
  onOpenWorld: () => void;
  children?: React.ReactNode;
}) {
  const state = status?.state ?? instance.state;
  const online = playersOnline ?? status?.players.online ?? instance.players.online;
  const max = status?.players.max ?? instance.players.max;
  const running = state === 'running';
  const transitioning = state === 'starting' || state === 'stopping' || state === 'preparing';
  const job = useActiveJob(instance.id);
  const banner = useInstanceBanner(instance.id);
  const bannerUrl = instanceBannerUrl(instance);
  const fileInput = useRef<HTMLInputElement | null>(null);

  const metrics = [
    {
      label: 'Players',
      icon: Users,
      value: `${online}/${max}`,
      meter: percent(online, max),
    },
    {
      label: 'Memory',
      icon: MemoryStick,
      value: status ? formatBytes(status.memory.usedBytes, 1) : '—',
      hint: status ? `of ${formatBytes(status.memory.limitBytes, 0)}` : undefined,
      meter: status ? percent(status.memory.usedBytes, status.memory.limitBytes) : 0,
    },
    {
      label: 'CPU',
      icon: Cpu,
      value: status ? `${Math.round(status.cpuPercent)}%` : '—',
      meter: status?.cpuPercent ?? 0,
    },
    {
      label: 'Tick rate',
      icon: Box,
      value: status && running && status.tps !== null ? status.tps.toFixed(2) : '—',
      hint:
        status && running
          ? status.tickMs !== null
            ? `${formatNumber(status.tickMs)} ms per tick`
            : 'Not reported by this server'
          : undefined,
      meter: status?.tickMs != null ? Math.min(100, (status.tickMs / 50) * 100) : 0,
    },
  ];

  return (
    <header className='relative flex w-full flex-col justify-end overflow-hidden bg-neutral-900 text-white'>
      {bannerUrl ? (
        <img src={bannerUrl} alt='' aria-hidden='true' className='absolute inset-0 z-0 size-full object-cover' />
      ) : (
        <GeneratedBanner seed={instance.id} className='absolute inset-0 z-0 size-full' />
      )}
      {/* Pinned dark so the white text reads over any picture, in either theme. */}
      <div aria-hidden='true' className='absolute inset-0 z-0 bg-linear-to-r from-black/55 via-black/15 to-black/45' />

      <div className='absolute top-2 right-2 z-20'>
        <input
          ref={fileInput}
          type='file'
          accept='image/png,image/jpeg,image/webp'
          className='hidden'
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) banner.mutate(file);
            event.target.value = '';
          }}
        />
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant='ghost'
                size='icon'
                aria-label='Change banner'
                title={banner.error?.message ?? 'Change banner'}
                disabled={banner.isPending}
                className='size-8 bg-black/30 text-white/80 ring-1 ring-white/15 backdrop-blur hover:bg-black/55! hover:text-white! aria-expanded:bg-black/55! aria-expanded:text-white!'
              >
                <ImageIcon />
              </Button>
            }
          />
          <DropdownMenuContent align='end' className='w-56'>
            <DropdownMenuItem onClick={() => fileInput.current?.click()}>
              <ImageUp />
              Upload banner…
            </DropdownMenuItem>
            <DropdownMenuItem disabled={!bannerUrl} onClick={() => banner.mutate(null)}>
              <RotateCcw />
              Use generated banner
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div className='relative z-10 flex flex-wrap items-center gap-4 p-4 py-10'>
        <div className='flex min-w-0 items-center gap-4'>
          <Box aria-hidden='true' className='size-16 shrink-0 text-white drop-shadow-lg sm:size-24' />
          <div className='min-w-0'>
            <div className='flex flex-wrap items-center gap-3'>
              <h1 className='truncate text-3xl font-bold text-white text-shadow-lg sm:text-5xl'>{instance.name}</h1>
              <ServerStateBadge state={state} className='bg-black/40 text-white ring-1 ring-white/20 backdrop-blur-lg' />
              {instance.restartRequired && running ? (
                <button
                  type='button'
                  onClick={onRestart}
                  disabled={busy}
                  title='Configuration or world settings changed since this server started'
                  className='flex items-center gap-1.5 rounded-sm bg-yellow-500/85 px-2 py-1 text-xs font-semibold text-black ring-1 ring-yellow-300/60 transition-colors hover:bg-yellow-400'
                >
                  <RotateCw aria-hidden='true' className='size-3.5' />
                  Restart to apply changes
                </button>
              ) : null}
            </div>
            <div className='mt-2 flex flex-wrap items-center gap-2'>
              <button
                type='button'
                onClick={onOpenProfile}
                className='flex items-center gap-1.5 rounded-sm bg-black/40 px-2 py-1 text-sm font-semibold text-white text-shadow-lg ring-1 ring-white/20 backdrop-blur-lg transition-colors hover:bg-black/60'
                title='Open this configuration'
              >
                <Box aria-hidden='true' className='size-3.5' />
                {instance.profile.name}
              </button>
              <span aria-hidden='true' className='text-white/60'>
                ·
              </span>
              <button
                type='button'
                onClick={onOpenWorld}
                className='flex items-center gap-1.5 rounded-sm bg-black/40 px-2 py-1 text-sm font-semibold text-white text-shadow-lg ring-1 ring-white/20 backdrop-blur-lg transition-colors hover:bg-black/60'
                title='Open this world'
              >
                <Layers aria-hidden='true' className='size-3.5' />
                {instance.world.name}
              </button>
              <span className='text-sm font-semibold text-white/80 text-shadow-lg'>{instance.address}</span>
            </div>
            {state === 'preparing' ? (
              <p className='text-sm font-medium text-white text-shadow-lg' role='status'>
                {job?.message ?? 'Preparing…'}
                {job?.progress != null ? ` · ${Math.round(job.progress * 100)}%` : ''}
              </p>
            ) : null}
            {state === 'error' && instance.lastError ? (
              <p
                role='alert'
                className='max-w-3xl rounded bg-red-950/70 px-3 py-2 text-sm text-red-100 ring-1 ring-red-500/40 backdrop-blur'
              >
                {instance.lastError}
              </p>
            ) : null}
          </div>
        </div>

        <div className='ml-auto flex flex-wrap items-center gap-2'>
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger
                render={
                  <BevelButton
                    tone='gray'
                    disabled={busy || transitioning || !running}
                    onClick={onRestart}
                    className='px-5 py-5 text-base'
                  >
                    Restart
                  </BevelButton>
                }
              />
              <TooltipContent>Graceful stop, then start again</TooltipContent>
            </Tooltip>
          </TooltipProvider>

          {running || transitioning ? (
            <BevelButton
              tone='danger'
              disabled={busy || state === 'stopping'}
              onClick={onStop}
              className='px-6 py-5 text-base'
            >
              Stop
            </BevelButton>
          ) : (
            <BevelButton
              disabled={busy}
              onClick={onStart}
              className='px-8 py-5 text-base'
            >
              Start
            </BevelButton>
          )}
          {children}
        </div>
      </div>

      <div className='relative z-10 grid grid-cols-2 gap-px border-t border-border bg-sidebar/50 backdrop-blur-lg md:grid-cols-4'>
        {metrics.map((metric) => (
          <div key={metric.label} className='flex items-center gap-3 px-4 py-3'>
            <metric.icon aria-hidden='true' className='size-5 shrink-0 text-foreground/60' />
            <div className='min-w-0 flex-1'>
              <p className='text-xs font-medium tracking-wide text-foreground/60 uppercase'>{metric.label}</p>
              <p className='text-lg font-semibold tabular-nums text-foreground'>
                {metric.value}
                {metric.hint ? <span className='ml-2 text-xs font-normal text-foreground/50'>{metric.hint}</span> : null}
              </p>
              <div className='mt-1 opacity-80'>
                <Meter value={metric.meter} label={`${metric.label} usage`} />
              </div>
            </div>
          </div>
        ))}
      </div>
    </header>
  );
}
