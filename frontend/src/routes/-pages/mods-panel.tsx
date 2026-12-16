import { Alert, AlertDescription, AlertTitle } from '@sunstead/ui/components/alert';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@sunstead/ui/components/alert-dialog';
import { Badge } from '@sunstead/ui/components/badge';
import { Button } from '@sunstead/ui/components/button';
import { Card, CardContent } from '@sunstead/ui/components/card';
import { Checkbox } from '@sunstead/ui/components/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@sunstead/ui/components/dialog';
import { Input } from '@sunstead/ui/components/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@sunstead/ui/components/select';
import { Skeleton } from '@sunstead/ui/components/skeleton';
import { Switch } from '@sunstead/ui/components/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@sunstead/ui/components/tabs';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@sunstead/ui/components/tooltip';
import { cn } from '@sunstead/ui/utils';
import {
  keys,
  useApplyContent,
  useCheckContentUpdates,
  useContent,
  useProvideContentFile,
  useContentSearch,
  useContentVersions,
  usePlanContent,
  useRemoveContent,
  useSetContentEnabled,
  useUploadContent,
} from '#/api/queries';
import type {
  ContentEntry,
  ContentProject,
  ContentProviderInfo,
  ContentRef,
  ContentSearchResult,
  ContentSource,
  InstallPlan,
  PlanSuggestion,
} from '#/api/types';
import { EmptyState, StatStrip } from '#/components/page-parts';
import { BevelButton } from '#/components/server-hero';
import { formatBytes, formatNumber, formatRelative } from '#/lib/format';
import {
  ArrowUpCircle,
  Download,
  ExternalLink,
  Link2,
  Loader2,
  PackageOpen,
  RefreshCw,
  Search,
  Trash2,
  TriangleAlert,
  Upload,
} from 'lucide-react';
import { type InfiniteData, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';

const SOURCE_LABEL: Record<ContentEntry['provider'], string> = {
  modrinth: 'Modrinth',
  hangar: 'Hangar',
  curseforge: 'CurseForge',
  upload: 'Uploaded',
};

/** Identifies a project across sources: `provider:projectId`. */
const refKey = (ref: { provider: ContentSource; projectId: string }) => `${ref.provider}:${ref.projectId}`;

const LOADER_LABEL: Record<string, string> = { paper: 'Paper', fabric: 'Fabric', forge: 'Forge', neoforge: 'NeoForge' };

type Sort = 'relevance' | 'downloads' | 'updated' | 'newest';
const SORTS: { value: Sort; label: string }[] = [
  { value: 'relevance', label: 'Relevance' },
  { value: 'downloads', label: 'Downloads' },
  { value: 'updated', label: 'Recently updated' },
  { value: 'newest', label: 'Newest' },
];

function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

function ProjectIcon({ url, name, className }: { url: string | null; name: string; className?: string }) {
  const [broken, setBroken] = useState(false);
  return (
    <div
      className={cn(
        'flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-muted text-sm font-semibold text-muted-foreground',
        className,
      )}
    >
      {url && !broken ? (
        <img src={url} alt='' loading='lazy' className='size-full object-cover' onError={() => setBroken(true)} />
      ) : (
        name.slice(0, 2).toUpperCase()
      )}
    </div>
  );
}

/** An icon button with a tooltip naming what it does. */
function IconAction({
  label,
  onClick,
  disabled,
  className,
  children,
  href,
}: {
  label: string;
  onClick?: () => void;
  disabled?: boolean;
  className?: string;
  children: React.ReactNode;
  href?: string;
}) {
  const button = href ? (
    <Button variant='ghost' size='icon-sm' aria-label={label} className={className} nativeButton={false} render={<a href={href} target='_blank' rel='noreferrer' />}>
      {children}
    </Button>
  ) : (
    <Button variant='ghost' size='icon-sm' aria-label={label} disabled={disabled} onClick={onClick} className={className}>
      {children}
    </Button>
  );
  return (
    <Tooltip>
      <TooltipTrigger render={<span className='inline-flex' />}>{button}</TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/* ------------------------------ installed ------------------------------ */

function InstalledRow({
  entry,
  target,
  pending,
  onToggle,
  onUpdate,
  onRemove,
  onProvideFile,
}: {
  entry: ContentEntry;
  target: string;
  pending: boolean;
  onToggle: (enabled: boolean) => void;
  onUpdate: () => void;
  onRemove: () => void;
  onProvideFile: (file: File) => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  return (
    <div className={cn('flex flex-col gap-3 p-4', !entry.enabled && 'opacity-60')}>
    <div className='flex flex-col gap-3 sm:flex-row sm:items-center'>
      <div className='flex min-w-0 flex-1 items-start gap-3'>
        <ProjectIcon url={entry.iconUrl} name={entry.name} />
        <div className='min-w-0 flex-1'>
          <div className='flex flex-wrap items-center gap-x-2 gap-y-1'>
            <p className='truncate font-medium'>{entry.name}</p>
            {entry.versionName ? (
              <span className='font-mono text-xs text-muted-foreground'>{entry.versionName}</span>
            ) : null}
            {entry.update ? (
              <Badge variant='outline' className='gap-1 border-sky-500/40 text-sky-500'>
                <ArrowUpCircle className='size-3' />
                {entry.update.versionName}
              </Badge>
            ) : null}
            {!entry.compatible ? (
              <Badge variant='outline' className='gap-1 border-amber-500/40 text-amber-500'>
                <TriangleAlert className='size-3' />
                Not built for {target}
              </Badge>
            ) : null}
            {entry.requiredBy.length > 0 ? (
              <Badge variant='secondary' className='gap-1'>
                <Link2 className='size-3' />
                Needed by {entry.requiredBy.join(', ')}
              </Badge>
            ) : null}
          </div>
          <p className='mt-0.5 line-clamp-1 text-sm text-muted-foreground'>
            {entry.description || entry.filename}
          </p>
          <p className='mt-0.5 truncate text-xs text-muted-foreground'>
            {[entry.author && `by ${entry.author}`, SOURCE_LABEL[entry.provider], formatBytes(entry.sizeBytes, 1), entry.filename]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
      </div>
      <div className='flex shrink-0 items-center gap-1 sm:justify-end'>
        {entry.update ? (
          <Button variant='outline' size='sm' disabled={pending} onClick={onUpdate}>
            Update
          </Button>
        ) : null}
        {entry.pageUrl ? (
          <IconAction label={`Open on ${SOURCE_LABEL[entry.provider]}`} href={entry.pageUrl}>
            <ExternalLink />
          </IconAction>
        ) : null}
        <IconAction label='Remove' disabled={pending} onClick={onRemove} className='text-destructive hover:text-destructive'>
          <Trash2 />
        </IconAction>
        <Tooltip>
          <TooltipTrigger render={<span className='ml-1 inline-flex' />}>
            <Switch
              checked={entry.enabled}
              disabled={pending}
              onCheckedChange={(value) => onToggle(value)}
              aria-label={`${entry.enabled ? 'Disable' : 'Enable'} ${entry.name}`}
            />
          </TooltipTrigger>
          <TooltipContent>{entry.enabled ? 'Enabled: loaded on start' : 'Disabled: left out on start'}</TooltipContent>
        </Tooltip>
      </div>
    </div>
      {entry.manualDownload ? (
        <div className='flex flex-col gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm sm:flex-row sm:items-center'>
          <p className='min-w-0 flex-1'>
            <span className='font-medium'>Download this file yourself.</span>{' '}
            <span className='text-muted-foreground'>
              {SOURCE_LABEL[entry.provider]}'s author doesn't allow other apps to download it. Get{' '}
              <code className='text-xs'>{entry.filename}</code>, then upload it here; Lodestone checks it's the right file.
              Servers using this configuration won't start until then.
            </span>
          </p>
          <div className='flex shrink-0 gap-2'>
            <Button
              variant='outline'
              size='sm'
              nativeButton={false}
              render={<a href={entry.manualDownload} target='_blank' rel='noreferrer' download={entry.filename} />}
            >
              <Download /> Download
            </Button>
            <Button variant='outline' size='sm' disabled={pending} onClick={() => fileInput.current?.click()}>
              <Upload /> Upload file
            </Button>
            <input
              ref={fileInput}
              type='file'
              accept='.jar'
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) onProvideFile(file);
                event.target.value = '';
              }}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}

/* -------------------------------- browse ------------------------------- */

function ResultRow({
  project,
  onInstall,
  onChooseVersion,
  queued,
  onToggleQueue,
  busy,
}: {
  project: ContentProject;
  onInstall: () => void;
  onChooseVersion: () => void;
  queued: boolean;
  onToggleQueue: (queued: boolean) => void;
  busy: boolean;
}) {
  return (
    <div className='flex flex-col gap-3 p-4 sm:flex-row sm:items-center'>
      <div className='flex min-w-0 flex-1 items-start gap-3'>
        <ProjectIcon url={project.iconUrl} name={project.name} />
        <div className='min-w-0 flex-1'>
          <div className='flex flex-wrap items-center gap-x-2 gap-y-1'>
            <a
              href={project.pageUrl}
              target='_blank'
              rel='noreferrer'
              className='truncate font-medium underline-offset-4 hover:underline'
            >
              {project.name}
            </a>
            <span className='text-xs text-muted-foreground'>by {project.author}</span>
          </div>
          <p className='mt-0.5 line-clamp-2 text-sm text-muted-foreground'>{project.description}</p>
          <div className='mt-1 flex flex-wrap items-center gap-1.5'>
            <span className='text-xs text-muted-foreground tabular-nums'>{formatNumber(project.downloads)} downloads</span>
            {project.categories.slice(0, 3).map((category) => (
              <Badge key={category} variant='secondary' className='text-[11px] capitalize'>
                {category}
              </Badge>
            ))}
          </div>
        </div>
      </div>
      <div className='flex shrink-0 items-center gap-1'>
        {project.installed ? (
          <Badge variant='outline'>Installed</Badge>
        ) : (
          <>
            <label
              className={cn(
                'flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-xs font-medium text-muted-foreground select-none hover:bg-foreground/5',
                queued && 'text-foreground',
              )}
            >
              <Checkbox
                checked={queued}
                onCheckedChange={(checked) => onToggleQueue(!!checked)}
                aria-label={`Add ${project.name} to queue`}
              />
              Add to queue
            </label>
            <Button variant='ghost' size='sm' onClick={onChooseVersion} disabled={busy}>
              Versions
            </Button>
            <BevelButton className='px-3 py-3.5 text-xs' disabled={busy} onClick={onInstall}>
              Install
            </BevelButton>
          </>
        )}
      </div>
    </div>
  );
}

function VersionPicker({
  profileId,
  project,
  onClose,
  onPick,
}: {
  profileId: string;
  project: ContentProject | null;
  onClose: () => void;
  onPick: (versionId: string) => void;
}) {
  const versions = useContentVersions(profileId, project?.provider ?? 'modrinth', project?.id ?? null);
  return (
    <Dialog open={!!project} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className='sm:max-w-lg'>
        <DialogHeader>
          <DialogTitle>{project?.name} versions</DialogTitle>
          <DialogDescription>Only versions built for this configuration are listed. Newest first.</DialogDescription>
        </DialogHeader>
        <div className='-mx-1 max-h-[55vh] min-w-0 overflow-x-hidden overflow-y-auto px-1'>
          {versions.isLoading ? (
            <div className='space-y-2'>
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className='h-12' />
              ))}
            </div>
          ) : versions.error ? (
            <p className='text-sm text-destructive'>{versions.error.message}</p>
          ) : (
            <ul className='divide-y rounded-md border'>
              {(versions.data ?? []).map((version) => (
                <li key={version.id} className='flex items-center gap-3 px-3 py-2'>
                  <div className='min-w-0 flex-1'>
                    <p className='truncate text-sm font-medium'>{version.versionNumber}</p>
                    <p className='truncate text-xs text-muted-foreground'>
                      {formatRelative(version.publishedAt)} · {version.gameVersions.slice(0, 4).join(', ')}
                    </p>
                  </div>
                  {version.channel !== 'release' ? (
                    <Badge variant='outline' className='capitalize'>
                      {version.channel}
                    </Badge>
                  ) : null}
                  <Button variant='outline' size='sm' onClick={() => onPick(version.id)}>
                    Install
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Where to browse: each source, with why it's unavailable when it is. */
function SourcePicker({
  sources,
  value,
  onChange,
}: {
  sources: ContentProviderInfo[];
  value: ContentSource;
  onChange: (source: ContentSource) => void;
}) {
  return (
    <div role='radiogroup' aria-label='Source' className='flex flex-wrap gap-1 rounded-md border p-1'>
      {sources.map((source) => (
        <Tooltip key={source.id}>
          <TooltipTrigger render={<span className='inline-flex flex-1' />}>
            <Button
              role='radio'
              aria-checked={value === source.id}
              variant={value === source.id ? 'secondary' : 'ghost'}
              size='sm'
              className={cn('h-auto w-full flex-col items-start gap-0 px-3 py-1.5 text-left', !source.available && 'opacity-60')}
              onClick={() => onChange(source.id)}
            >
              <span className='font-medium'>{source.label}</span>
              <span className='text-xs font-normal text-muted-foreground'>
                {source.available ? source.description : 'Unavailable'}
              </span>
            </Button>
          </TooltipTrigger>
          <TooltipContent>{source.reason ?? source.description}</TooltipContent>
        </Tooltip>
      ))}
    </div>
  );
}

/* ---------------------------- install plan ---------------------------- */

/**
 * What an install takes, before anything is downloaded: the requested
 * project, its required dependencies, optional extras to opt into, and
 * anything that blocks it.
 */
function PlanDialog({
  profileId,
  request,
  onClose,
  onInstalled,
}: {
  profileId: string;
  request: ContentRef[] | null;
  onClose: () => void;
  /** Called with what was applied: requested projects and their dependencies. */
  onInstalled: (installed: ContentRef[]) => void;
}) {
  const planner = usePlanContent(profileId);
  const apply = useApplyContent(profileId);
  // Ticked suggestions, kept whole: once ticked they leave `plan.optional`
  // (they're part of `plan.install`), but stay listed so they can be unticked.
  const [extras, setExtras] = useState<PlanSuggestion[]>([]);
  const [plan, setPlan] = useState<InstallPlan | null>(null);
  const requestKey = JSON.stringify(request);
  const extrasKey = extras.map(refKey).join(',');

  useEffect(() => {
    setExtras([]);
    setPlan(null);
    apply.reset();
  }, [requestKey]);

  useEffect(() => {
    if (!request) return;
    const items: ContentRef[] = [
      ...request,
      ...extras.map((extra) => ({ provider: extra.provider, projectId: extra.projectId })),
    ];
    planner.mutate(items, { onSuccess: setPlan });
  }, [requestKey, extrasKey]);

  // While re-planning (e.g. an extra was just ticked) the shown plan is stale.
  const blocked = !plan || planner.isPending || plan.conflicts.length > 0 || plan.install.length === 0;
  const total = plan?.install.reduce((sum, item) => sum + item.sizeBytes, 0) ?? 0;
  const count = request?.length ?? 0;
  const requested = plan?.install.filter((item) => !item.requiredBy) ?? [];
  const updating = requested.length > 0 && requested.every((item) => item.replaces);
  const verb = updating ? 'Update' : 'Install';
  const title =
    count > 1
      ? `${verb} ${count} projects`
      : `${plan?.install.some((item) => item.replaces) && plan.install.length === 1 ? 'Update' : 'Install'} ${requested[0]?.name ?? ''}`.trim();
  const error = planner.error ?? apply.error;
  const options = [
    ...(plan?.optional ?? []),
    ...extras.filter((extra) => !plan?.optional.some((o) => refKey(o) === refKey(extra))),
  ];

  return (
    <Dialog open={!!request} onOpenChange={(open) => !open && !apply.isPending && onClose()}>
      <DialogContent className='sm:max-w-lg'>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            Files are checked against the hashes their source publishes. Servers using this configuration pick them up on
            their next start.
          </DialogDescription>
        </DialogHeader>

        <div className='-mx-1 max-h-[55vh] min-w-0 space-y-4 overflow-x-hidden overflow-y-auto px-1'>
          {!plan && planner.isPending ? (
            <div className='space-y-2'>
              <Skeleton className='h-12' />
              <Skeleton className='h-12' />
            </div>
          ) : null}

          {plan && plan.install.length > 0 ? (
            <ul className='divide-y rounded-md border'>
              {plan.install.map((item) => (
                <li key={item.projectId} className='flex items-center gap-3 px-3 py-2.5'>
                  <ProjectIcon url={item.iconUrl} name={item.name} className='size-8' />
                  <div className='min-w-0 flex-1'>
                    <p className='truncate text-sm font-medium'>
                      {item.name} <span className='font-mono text-xs font-normal text-muted-foreground'>{item.versionNumber}</span>
                    </p>
                    <p className='truncate text-xs text-muted-foreground'>
                      {item.replaces
                        ? `Replaces ${item.replaces.versionName}`
                        : item.requiredBy
                          ? `Required by ${item.requiredBy}`
                          : 'Requested'}
                      {' · '}
                      {formatBytes(item.sizeBytes, 1)}
                    </p>
                  </div>
                  {item.manualDownload ? (
                    <Badge variant='outline' className='border-amber-500/40 text-amber-500'>
                      Manual download
                    </Badge>
                  ) : item.requiredBy ? (
                    <Badge variant='secondary'>Dependency</Badge>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}

          {plan?.install.some((item) => item.manualDownload) ? (
            <p className='text-sm text-muted-foreground'>
              Files marked <span className='font-medium text-foreground'>Manual download</span> can't be fetched by Lodestone:
              their authors only allow downloads from the source's website. After installing, download each one and upload it
              in the list.
            </p>
          ) : null}

          {plan && plan.install.length === 0 && plan.conflicts.length === 0 ? (
            <p className='text-sm text-muted-foreground'>That's already installed at this version. Nothing to do.</p>
          ) : null}

          {plan && options.length > 0 ? (
            <div className='space-y-2'>
              <p className='text-sm font-medium'>Optional extras</p>
              {options.map((option) => {
                const key = refKey(option);
                const checked = extras.some((extra) => refKey(extra) === key);
                return (
                  <label key={key} className='flex items-center gap-2 text-sm'>
                    <Checkbox
                      checked={checked}
                      disabled={apply.isPending}
                      onCheckedChange={(value) =>
                        setExtras((previous) =>
                          value ? [...previous, option] : previous.filter((extra) => refKey(extra) !== key),
                        )
                      }
                    />
                    <span>
                      {option.name} <span className='text-muted-foreground'>· works with {option.suggestedBy}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          ) : null}

          {plan && plan.conflicts.length > 0 ? (
            <Alert variant='destructive'>
              <TriangleAlert />
              <AlertTitle>Can't install this as is</AlertTitle>
              <AlertDescription>
                <ul className='list-disc pl-4'>
                  {plan.conflicts.map((conflict, index) => (
                    <li key={index}>{conflict.message}</li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          ) : null}

          {error ? <p className='text-sm text-destructive'>{error.message}</p> : null}
        </div>

        <DialogFooter>
          <Button variant='outline' disabled={apply.isPending} onClick={onClose}>
            Cancel
          </Button>
          <BevelButton
            className='px-4 py-4 text-sm'
            disabled={blocked || apply.isPending}
            onClick={() => {
              if (!plan) return;
              const items = plan.install.map((item) => ({
                provider: item.provider,
                projectId: item.projectId,
                versionId: item.versionId,
              }));
              apply.mutate(items, { onSuccess: () => onInstalled(items) });
            }}
          >
            {apply.isPending || (plan && planner.isPending) ? <Loader2 className='animate-spin' /> : null}
            {plan && plan.install.length > 1 ? `${verb} ${plan.install.length} · ${formatBytes(total, 1)}` : verb}
          </BevelButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* --------------------------------- panel ------------------------------- */

/** Mods and plugins a profile installs into every server that runs it. */
export function ModsPanel({ profileId }: { profileId: string }) {
  const query = useContent(profileId);
  const toggle = useSetContentEnabled(profileId);
  const remove = useRemoveContent(profileId);
  const check = useCheckContentUpdates(profileId);
  const upload = useUploadContent(profileId);
  const provideFile = useProvideContentFile(profileId);
  const queryClient = useQueryClient();
  const fileInput = useRef<HTMLInputElement>(null);
  // Null until the user picks one: then the first available source is used.
  const [sourceChoice, setSource] = useState<ContentSource | null>(null);

  const [tab, setTab] = useState('installed');
  const [filter, setFilter] = useState('');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<Sort>('relevance');
  const [planFor, setPlanFor] = useState<ContentRef[] | null>(null);
  const [versionsFor, setVersionsFor] = useState<ContentProject | null>(null);
  const [removing, setRemoving] = useState<ContentEntry | null>(null);
  // Projects picked for one batched install; kept across searches and sources.
  const [queue, setQueue] = useState<ContentRef[]>([]);
  // Entries with a change in flight, so only their rows are disabled.
  const [busyEntries, setBusyEntries] = useState<ReadonlySet<string>>(() => new Set());
  const [actionError, setActionError] = useState<Error | null>(null);

  const index = query.data;
  const entries = index?.entries ?? [];
  const isPlugins = index?.kind === 'plugins';
  const noun = isPlugins ? 'plugins' : 'mods';
  const target = index ? `${LOADER_LABEL[index.loaders[0]] ?? index.loaders[0] ?? ''} ${index.gameVersion}` : '';
  const updates = entries.filter((entry) => entry.update);
  const waitingForFiles = entries.filter((entry) => entry.manualDownload);
  const sources = index?.providers ?? [];
  const source: ContentSource =
    sourceChoice ?? sources.find((p) => p.available)?.id ?? sources[0]?.id ?? 'modrinth';
  const sourceInfo = sources.find((p) => p.id === source);
  const sourceLabel = sourceInfo?.label ?? 'Modrinth';
  const queued = useMemo(() => new Set(queue.map(refKey)), [queue]);

  const changeTab = (value: string) => {
    setTab(value);
    setActionError(null);
  };

  /** Runs a change, marking `entry`'s row busy until it settles and showing any error. */
  const run = (entry: string | null, action: () => Promise<unknown>) => {
    if (entry) setBusyEntries((previous) => new Set(previous).add(entry));
    setActionError(null);
    action()
      .catch((error: unknown) => setActionError(error instanceof Error ? error : new Error(String(error))))
      .finally(() => {
        if (!entry) return;
        setBusyEntries((previous) => {
          const next = new Set(previous);
          next.delete(entry);
          return next;
        });
      });
  };

  const toggleQueued = (project: ContentProject, add: boolean) => {
    const ref: ContentRef = { provider: project.provider, projectId: project.id };
    setQueue((previous) =>
      add
        ? previous.some((item) => refKey(item) === refKey(ref))
          ? previous
          : [...previous, ref]
        : previous.filter((item) => refKey(item) !== refKey(ref)),
    );
  };

  /** Marks just-installed projects in every cached search page, ahead of the refetch. */
  const markInstalled = (installed: ContentRef[]) => {
    const done = new Set(installed.map(refKey));
    queryClient.setQueriesData<InfiniteData<ContentSearchResult>>(
      { queryKey: [...keys.profileContent(profileId), 'search'] },
      (data) =>
        data && {
          ...data,
          pages: data.pages.map((page) => ({
            ...page,
            hits: page.hits.map((hit) =>
              !hit.installed && done.has(refKey({ provider: hit.provider, projectId: hit.id }))
                ? { ...hit, installed: true }
                : hit,
            ),
          })),
        },
    );
  };

  const debounced = useDebounced(search.trim(), 300);
  const results = useContentSearch(
    tab === 'browse' && index?.kind !== 'vanilla' && sourceInfo?.available ? profileId : '',
    debounced,
    sort,
    source,
  );
  const hits = results.data?.pages.flatMap((page) => page.hits) ?? [];
  const total = results.data?.pages[0]?.total ?? 0;

  const visible = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    return needle
      ? entries.filter((e) => e.name.toLowerCase().includes(needle) || e.filename.toLowerCase().includes(needle))
      : entries;
  }, [entries, filter]);

  if (query.isLoading) {
    return (
      <div className='space-y-3'>
        <Skeleton className='h-20' />
        <Skeleton className='h-80' />
      </div>
    );
  }
  if (query.error) {
    return <p className='text-sm text-destructive'>{query.error.message}</p>;
  }
  if (!index || index.kind === 'vanilla') {
    return (
      <EmptyState
        icon={PackageOpen}
        title="Vanilla doesn't load mods or plugins"
        description='Switch this configuration to Paper for plugins, or Fabric or NeoForge for mods, in Settings.'
      />
    );
  }

  return (
    <TooltipProvider delay={300}>
      <div className='flex w-full min-w-0 flex-col gap-4'>
        <StatStrip
          items={[
            { label: 'Runs', value: target, hint: isPlugins ? 'Bukkit, Spigot and Paper plugins' : `${index.loaders.join(', ')} mods` },
            { label: 'Installed', value: String(entries.length), hint: `${entries.filter((e) => e.enabled).length} enabled` },
            {
              label: 'Updates',
              value: index.checkedAt ? String(updates.length) : '—',
              hint: index.checkedAt ? `checked ${formatRelative(index.checkedAt)}` : 'not checked yet',
            },
            { label: 'Size', value: formatBytes(entries.reduce((sum, e) => sum + e.sizeBytes, 0), 1) },
          ]}
        />

        <Tabs value={tab} onValueChange={changeTab}>
          <div className='flex flex-wrap items-center gap-2'>
            <TabsList>
              <TabsTrigger value='installed'>Installed ({entries.length})</TabsTrigger>
              <TabsTrigger value='browse'>Browse</TabsTrigger>
            </TabsList>
            <div className='ml-auto flex flex-wrap items-center gap-2'>
              {tab === 'installed' ? (
                <>
                  {updates.length > 0 ? (
                    <Button
                      variant='outline'
                      size='sm'
                      disabled={!!planFor}
                      onClick={() =>
                        // One plan for everything: shared dependencies resolve once.
                        setPlanFor(
                          updates.flatMap((entry) =>
                            entry.projectId && entry.update
                              ? [{ provider: entry.provider, projectId: entry.projectId, versionId: entry.update.versionId }]
                              : [],
                          ),
                        )
                      }
                    >
                      <ArrowUpCircle /> Update all ({updates.length})
                    </Button>
                  ) : null}
                  <Button variant='outline' size='sm' disabled={check.isPending} onClick={() => run(null, () => check.mutateAsync())}>
                    <RefreshCw className={check.isPending ? 'animate-spin' : undefined} /> Check for updates
                  </Button>
                  <Button variant='outline' size='sm' disabled={upload.isPending} onClick={() => fileInput.current?.click()}>
                    {upload.isPending ? <Loader2 className='animate-spin' /> : <Upload />} Upload .jar
                  </Button>
                  <input
                    ref={fileInput}
                    type='file'
                    accept='.jar'
                    hidden
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (file) run(null, () => upload.mutateAsync(file));
                      event.target.value = '';
                    }}
                  />
                </>
              ) : null}
            </div>
          </div>

          {actionError ? <p className='mt-3 text-sm text-destructive'>{actionError.message}</p> : null}
          {waitingForFiles.length > 0 && tab === 'installed' ? (
            <p className='mt-3 text-sm text-amber-500'>
              {waitingForFiles.map((e) => e.name).join(', ')} {waitingForFiles.length === 1 ? 'needs' : 'need'} downloading by
              hand before servers using this configuration can start.
            </p>
          ) : null}

          <TabsContent value='installed' className='mt-3 space-y-3'>
            {entries.length > 0 ? (
              <div className='relative'>
                <Search aria-hidden='true' className='pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground' />
                <Input
                  value={filter}
                  onChange={(event) => setFilter(event.target.value)}
                  placeholder={`Filter installed ${noun}…`}
                  className='pl-8'
                  aria-label={`Filter installed ${noun}`}
                />
              </div>
            ) : null}
            <Card className='gap-0 overflow-hidden py-0'>
              {visible.length === 0 ? (
                <CardContent className='p-6'>
                  <EmptyState
                    icon={PackageOpen}
                    title={entries.length === 0 ? `No ${noun} yet` : 'No matches'}
                    description={
                      entries.length === 0
                        ? `Browse Modrinth${isPlugins ? ', Hangar' : ''} or CurseForge for ${noun} built for ${target}, or upload a .jar.`
                        : 'Try a different filter.'
                    }
                  >
                    {entries.length === 0 ? (
                      <Button variant='outline' size='sm' onClick={() => changeTab('browse')}>
                        <Search /> Browse
                      </Button>
                    ) : null}
                  </EmptyState>
                </CardContent>
              ) : (
                <div className='divide-y'>
                  {visible.map((entry) => (
                    <InstalledRow
                      key={entry.id}
                      entry={entry}
                      target={target}
                      pending={busyEntries.has(entry.id)}
                      onToggle={(enabled) => run(entry.id, () => toggle.mutateAsync({ entry: entry.id, enabled }))}
                      onUpdate={() =>
                        entry.projectId &&
                        entry.update &&
                        setPlanFor([{ provider: entry.provider, projectId: entry.projectId, versionId: entry.update.versionId }])
                      }
                      onRemove={() =>
                        entry.requiredBy.length ? setRemoving(entry) : run(entry.id, () => remove.mutateAsync(entry.id))
                      }
                      onProvideFile={(file) => run(entry.id, () => provideFile.mutateAsync({ entry: entry.id, file }))}
                    />
                  ))}
                </div>
              )}
            </Card>
            <p className='text-xs text-muted-foreground'>
              Changes apply when servers using this configuration next start. Lodestone keeps the {noun} folder's .jar files in
              step with this list; config folders beside them are left alone.
            </p>
          </TabsContent>

          <TabsContent value='browse' className='mt-3 space-y-3'>
            <SourcePicker sources={sources} value={source} onChange={setSource} />
            {sourceInfo && !sourceInfo.available ? (
              <Card>
                <CardContent className='p-6'>
                  <EmptyState icon={PackageOpen} title={`${sourceInfo.label} isn't available here`} description={sourceInfo.reason ?? undefined} />
                </CardContent>
              </Card>
            ) : (
            <>
            <div className='flex flex-wrap items-center gap-2'>
              <div className='relative min-w-48 flex-1'>
                <Search aria-hidden='true' className='pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground' />
                <Input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder={`Search ${sourceLabel} ${noun} for ${target}…`}
                  className='pl-8'
                  aria-label={`Search ${sourceLabel} ${noun}`}
                />
              </div>
              <Select items={SORTS} value={sort} onValueChange={(value) => value && setSort(value as Sort)}>
                <SelectTrigger className='w-44' aria-label='Sort results'>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SORTS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Card className='gap-0 overflow-hidden py-0'>
              {results.isLoading ? (
                <div className='space-y-px'>
                  {[0, 1, 2, 3].map((i) => (
                    <Skeleton key={i} className='h-20 rounded-none' />
                  ))}
                </div>
              ) : results.error ? (
                <CardContent className='p-6'>
                  <EmptyState icon={TriangleAlert} title={`Couldn't search ${sourceLabel}`} description={results.error.message} />
                </CardContent>
              ) : hits.length === 0 ? (
                <CardContent className='p-6'>
                  <EmptyState
                    icon={Search}
                    title='Nothing found'
                    description={
                      debounced
                        ? `No ${noun} matching "${debounced}" are built for ${target}.`
                        : `${sourceLabel} has no ${noun} built for ${target}.`
                    }
                  />
                </CardContent>
              ) : (
                <div className={cn('divide-y', results.isPlaceholderData && 'opacity-60')}>
                  {hits.map((project) => (
                    <ResultRow
                      key={project.id}
                      project={project}
                      busy={!!planFor}
                      queued={queued.has(refKey({ provider: project.provider, projectId: project.id }))}
                      onToggleQueue={(add) => toggleQueued(project, add)}
                      onInstall={() => setPlanFor([{ provider: project.provider, projectId: project.id }])}
                      onChooseVersion={() => setVersionsFor(project)}
                    />
                  ))}
                </div>
              )}
            </Card>
            <div className='flex items-center justify-between gap-2 text-xs text-muted-foreground'>
              <span>
                {total > 0 ? `${formatNumber(Math.min(hits.length, total))} of ${formatNumber(total)}` : null} · Only {noun} that run
                on {target} servers are shown.
              </span>
              {results.hasNextPage ? (
                <Button variant='outline' size='sm' disabled={results.isFetchingNextPage} onClick={() => results.fetchNextPage()}>
                  {results.isFetchingNextPage ? <Loader2 className='animate-spin' /> : null} Load more
                </Button>
              ) : null}
            </div>
            </>
            )}
            {queue.length > 0 ? (
              <div className='sticky bottom-3 z-10 flex flex-wrap items-center gap-3 rounded-md border bg-background/95 px-4 py-2.5 shadow-lg backdrop-blur'>
                <span className='text-sm font-medium tabular-nums'>{queue.length} queued</span>
                <span aria-hidden='true' className='text-muted-foreground'>
                  ·
                </span>
                <Button variant='ghost' size='sm' className='hover:bg-foreground/5' disabled={!!planFor} onClick={() => setQueue([])}>
                  Clear
                </Button>
                <BevelButton className='ml-auto px-3 py-3.5 text-xs' disabled={!!planFor} onClick={() => setPlanFor(queue)}>
                  <Download /> Review &amp; install
                </BevelButton>
              </div>
            ) : null}
          </TabsContent>
        </Tabs>

        <VersionPicker
          profileId={profileId}
          project={versionsFor}
          onClose={() => setVersionsFor(null)}
          onPick={(versionId) => {
            const project = versionsFor!;
            setVersionsFor(null);
            setPlanFor([{ provider: project.provider, projectId: project.id, versionId }]);
          }}
        />
        <PlanDialog
          profileId={profileId}
          request={planFor}
          onClose={() => setPlanFor(null)}
          onInstalled={(installed) => {
            // Stay where the user was. Whatever was asked for, and anything
            // installed along with it, leaves the queue.
            const done = new Set([...(planFor ?? []), ...installed].map(refKey));
            setQueue((previous) => previous.filter((item) => !done.has(refKey(item))));
            markInstalled(installed);
            setPlanFor(null);
          }}
        />
        <AlertDialog open={!!removing} onOpenChange={(open) => !open && setRemoving(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Remove {removing?.name}?</AlertDialogTitle>
              <AlertDialogDescription>
                {removing?.requiredBy.join(', ')} {removing && removing.requiredBy.length === 1 ? 'needs' : 'need'} it, and may
                fail to load without it.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel render={<Button variant='outline' />}>Cancel</AlertDialogCancel>
              <AlertDialogAction
                render={
                  <BevelButton
                    tone='danger'
                    className='px-4 py-4 text-sm'
                    onClick={() => {
                      if (removing) {
                        const id = removing.id;
                        run(id, () => remove.mutateAsync(id));
                      }
                      setRemoving(null);
                    }}
                  />
                }
              >
                Remove anyway
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </TooltipProvider>
  );
}
