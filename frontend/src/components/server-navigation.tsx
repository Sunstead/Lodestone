import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
  SidebarRail,
} from '@sunstead/ui/components/resizable-sidebar';
import {
  Box,
  Container,
  FileText,
  Gamepad2,
  Gauge,
  Layers,
  Puzzle,
  Settings,
  Terminal,
  UserGroup,
  type LucideIcon,
} from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@sunstead/ui/components/dropdown-menu';
import { ChevronsUpDown, GripVertical, LogOut } from 'lucide-react';
import type { ReactNode } from 'react';
import { SidebarInstanceButton } from './sidebar-server-button';
import { signOut } from '#/api/client';
import { useInstanceAction, useMe, useReorderInstances, useSystem } from '#/api/queries';
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { restrictToVerticalAxis } from '#/lib/dnd';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { Instance } from '#/api/types';

/**
 * Lodestone has three asset kinds plus the directories that list them.
 * A location is exactly one of these sections; the pages below it belong
 * to that section and never leak into another one's ribbon.
 */
export type Section = 'instance' | 'profile' | 'world' | 'directory';

/**
 * Every page is owned by exactly one section:
 *
 *   instance   what the container is doing right now, plus shortcuts that
 *              edit its configuration and world in place
 *   profile    software, version, mods, properties, limits
 *   world      terrain, gameplay rules, backups
 *   directory  the lists of configurations and worlds
 */
export const PAGES = [
  { id: 'dashboard', label: 'Dashboard', icon: Gauge, section: 'instance' },
  { id: 'console', label: 'Console', icon: Terminal, section: 'instance' },
  { id: 'players', label: 'Players', icon: UserGroup, section: 'instance' },
  // The server's configuration and world, edited from the server itself.
  { id: 'server-settings', label: 'Settings', icon: Settings, section: 'instance' },
  { id: 'server-mods', label: 'Mods & Plugins', icon: Puzzle, section: 'instance' },
  { id: 'server-properties', label: 'Properties', icon: FileText, section: 'instance' },
  { id: 'server-gameplay', label: 'Gameplay', icon: Gamepad2, section: 'instance' },

  { id: 'gameplay', label: 'Gameplay', icon: Gamepad2, section: 'world' },
  { id: 'generation', label: 'Generation', icon: Layers, section: 'world' },
  { id: 'backups', label: 'Backups', icon: Container, section: 'world' },

  { id: 'settings', label: 'Settings', icon: Settings, section: 'profile' },
  { id: 'properties', label: 'Properties', icon: FileText, section: 'profile' },
  { id: 'mods', label: 'Mods & Plugins', icon: Puzzle, section: 'profile' },

  { id: 'worlds', label: 'Worlds', icon: Layers, section: 'directory' },
  { id: 'profiles', label: 'Configurations', icon: Box, section: 'directory' },
  { id: 'all-backups', label: 'Backups', icon: Container, section: 'directory' },
  { id: 'app-settings', label: 'Settings', icon: Settings, section: 'directory' },
] as const satisfies readonly {
  id: string;
  label: string;
  icon: LucideIcon;
  section: Section;
}[];

export type Page = (typeof PAGES)[number]['id'];
export type PageMeta = (typeof PAGES)[number];
/** A page as a tab: its label may be specialised (e.g. "Plugins" on Paper). */
export type PageTab = { id: Page; label: string; icon: LucideIcon };

export function isPage(value: unknown): value is Page {
  return PAGES.some((page) => page.id === value);
}

/** Pages that can be shown while a given section is active. */
export function pagesOf(section: Section): readonly PageMeta[] {
  return PAGES.filter((page) => page.section === section);
}

/** The page a section opens on when you click its asset in the sidebar. */
export const DEFAULT_PAGE: Record<Section, Page> = {
  instance: 'dashboard',
  profile: 'settings',
  world: 'gameplay',
  directory: 'worlds',
};

/** Human name used in breadcrumbs and the ribbon's accessible label. */
export const SECTION_LABEL: Record<Section, string> = {
  instance: 'Server',
  profile: 'Configurations',
  world: 'Worlds',
  directory: 'Directory',
};

/**
 * The sidebar lists the servers you run, then a flat set of links to the
 * shared libraries (configurations, worlds) and the app's own pages
 * (backups, settings). Assets are no longer enumerated here — each list
 * lives on its own page, so the sidebar stays short no matter how many
 * worlds or configurations exist.
 */
export function LodestoneSidebar({
  instances,
  activeInstanceId,
  activePage,
  section,
  onInstanceOpenConfig,
  onInstanceOpenWorld,
  onInstanceDelete,
  onInstanceSelect,
  onOpenConfigurations,
  onOpenWorlds,
  onOpenBackups,
  onOpenSettings,
  children,
}: {
  instances: Instance[];
  activeInstanceId: string;
  activePage: Page;
  section: Section;
  onInstanceSelect: (id: string) => void;
  onInstanceOpenConfig: (instance: Instance) => void;
  onInstanceOpenWorld: (instance: Instance) => void;
  onInstanceDelete: (instance: Instance) => void;
  onOpenConfigurations: () => void;
  onOpenWorlds: () => void;
  onOpenBackups: () => void;
  onOpenSettings: () => void;
  children: ReactNode;
}) {
  const running = instances.filter((instance) => instance.state === 'running').length;
  const reorder = useReorderInstances();
  const sensors = useSensors(
    // A short drag threshold keeps clicks on the handle from starting a drag.
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const ids = instances.map((instance) => instance.id);
    const next = arrayMove(ids, ids.indexOf(String(active.id)), ids.indexOf(String(over.id)));
    reorder.mutate(next);
  };

  const links = [
    { label: 'Configurations', icon: Box, page: 'profiles' as Page, onClick: onOpenConfigurations },
    { label: 'Worlds', icon: Layers, page: 'worlds' as Page, onClick: onOpenWorlds },
    { label: 'Backups', icon: Container, page: 'all-backups' as Page, onClick: onOpenBackups },
    { label: 'Settings', icon: Settings, page: 'app-settings' as Page, onClick: onOpenSettings },
  ];

  return (
    <Sidebar>
      <SidebarHeader className='h-12 shrink-0 justify-center border-b py-0 text-xl font-semibold'>
        <div className='px-2 tracking-wide'>LODESTONE</div>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarMenu className='gap-2 px-2'>{children}</SidebarMenu>
        </SidebarGroup>

        <SidebarGroup>
          <SidebarGroupLabel>
            Servers
            <span className='ml-auto text-xs font-normal text-muted-foreground tabular-nums'>
              {running}/{instances.length} online
            </span>
          </SidebarGroupLabel>
          <SidebarMenu className='space-y-1 px-2'>
            {instances.length === 0 ? (
              <p className='px-2 py-1.5 text-sm text-muted-foreground'>
                No servers yet — launch a world to create one.
              </p>
            ) : (
              <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                modifiers={[restrictToVerticalAxis]}
                onDragEnd={onDragEnd}
                accessibility={{
                  screenReaderInstructions: {
                    draggable: 'To reorder, press space or enter, use the arrow keys to move, then space or enter to drop.',
                  },
                }}
              >
                <SortableContext items={instances.map((instance) => instance.id)} strategy={verticalListSortingStrategy}>
                  {instances.map((instance) => (
                    <SidebarServerRow
                      key={instance.id}
                      instance={instance}
                      active={instance.id === activeInstanceId}
                      onSelect={() => onInstanceSelect(instance.id)}
                      onOpenConfig={() => onInstanceOpenConfig(instance)}
                      onOpenWorld={() => onInstanceOpenWorld(instance)}
                      onDelete={() => onInstanceDelete(instance)}
                    />
                  ))}
                </SortableContext>
              </DndContext>
            )}
          </SidebarMenu>
        </SidebarGroup>

        <SidebarGroup>
          <SidebarGroupLabel>Library</SidebarGroupLabel>
          <SidebarMenu className='space-y-1 px-2'>
            {links.map(({ label, icon: Icon, page, onClick }) => {
              const active = section === 'directory' && activePage === page;
              return (
                <SidebarMenuItem key={label}>
                  <SidebarMenuButton
                    onClick={onClick}
                    aria-current={active ? 'page' : undefined}
                    className={`gap-3 border-l-4 py-2 ${
                      active ? 'border-l-main bg-sidebar-accent' : 'border-l-transparent'
                    }`}
                  >
                    <Icon aria-hidden='true' className='size-4 text-muted-foreground' />
                    <span className='text-base text-foreground'>{label}</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              );
            })}
          </SidebarMenu>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter className='border-t p-2'>
        <AccountMenu onOpenSettings={onOpenSettings} />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}

/** Who's signed in, with the way out. */
function AccountMenu({ onOpenSettings }: { onOpenSettings: () => void }) {
  const me = useMe();
  const system = useSystem();
  const user = me.data?.user;
  const initials = (user?.displayName ?? '?')
    .split(/\s+/)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
  const runtime = system.data
    ? system.data.runtime.available
      ? `${system.data.runtime.kind === 'docker' ? 'Docker' : system.data.runtime.kind} ${system.data.runtime.version ?? ''}`.trim()
      : 'Runtime unavailable'
    : '';
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            type='button'
            className='flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none'
          />
        }
      >
        <span className='flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-xs font-semibold'>
          {initials}
        </span>
        <span className='min-w-0 flex-1'>
          <span className='block truncate text-sm font-medium'>{user?.displayName ?? 'Loading…'}</span>
          <span className='block truncate text-xs text-muted-foreground'>
            {user ? `@${user.username}${user.admin ? ' · admin' : ''}` : runtime}
          </span>
        </span>
        <ChevronsUpDown aria-hidden='true' className='size-4 shrink-0 text-muted-foreground' />
      </DropdownMenuTrigger>
      <DropdownMenuContent side='top' align='start' className='w-56'>
        {runtime ? <p className='px-2 py-1.5 text-xs text-muted-foreground'>{runtime}</p> : null}
        <DropdownMenuItem onClick={onOpenSettings}>
          <Settings /> Settings
        </DropdownMenuItem>
        {me.data?.auth.mode === 'oidc' ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => void signOut()}>
              <LogOut /> Sign out
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * One server row in the sidebar. Owns its own action mutation so the
 * dropdown can start, stop and restart the server without the sidebar
 * re-rendering the whole list.
 */
function SidebarServerRow({
  instance,
  active,
  onSelect,
  onOpenConfig,
  onOpenWorld,
  onDelete,
}: {
  instance: Instance;
  active: boolean;
  onSelect: () => void;
  onOpenConfig: () => void;
  onOpenWorld: () => void;
  onDelete: () => void;
}) {
  const action = useInstanceAction(instance.id);
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: instance.id,
  });

  return (
    <SidebarInstanceButton
      sortable={{
        ref: setNodeRef,
        style: { transform: CSS.Translate.toString(transform), transition },
        dragging: isDragging,
        handle: (
          <button
            type='button'
            ref={setActivatorNodeRef}
            {...attributes}
            {...listeners}
            aria-label={`Move ${instance.name}`}
            title='Drag to reorder'
            className='absolute top-1/2 left-0 z-10 flex h-10 w-4 -translate-y-1/2 cursor-grab touch-none items-center justify-center text-muted-foreground opacity-0 transition-opacity group-hover/drag:opacity-100 hover:text-foreground focus-visible:opacity-100 active:cursor-grabbing'
          >
            <GripVertical className='size-3.5' />
          </button>
        ),
      }}
      instance={instance}
      active={active}
      onClick={onSelect}
      onOpenConfig={onOpenConfig}
      onOpenWorld={onOpenWorld}
      onStart={() => action.mutate('start')}
      onStop={() => action.mutate('stop')}
      onRestart={() => action.mutate('restart')}
      onDelete={onDelete}
    />
  );
}

/**
 * The page ribbon: the tabs that belong to the current section and nothing
 * else. It is a plain tab strip — the asset identity lives in the header
 * breadcrumb above it, so no directory entry is mixed in here.
 */
export function PageRibbon({
  pages,
  activePage,
  onPageSelect,
  label,
}: {
  pages: readonly PageTab[];
  activePage: Page;
  onPageSelect: (page: Page) => void;
  /** Names the asset these pages belong to, for screen readers. */
  label: string;
}) {
  return (
    <nav
      aria-label={`${label} pages`}
      className='scrollbar-hidden flex min-w-0 flex-1 items-stretch overflow-x-auto overflow-y-hidden'
    >
      {pages.map(({ id, label: pageLabel, icon: Icon }) => (
        <a
          key={id}
          href={`?page=${id}`}
          aria-current={activePage === id ? 'page' : undefined}
          onClick={(event) => {
            event.preventDefault();
            onPageSelect(id);
          }}
          className={`flex h-full shrink-0 items-center gap-2 px-4 py-4 text-sm font-medium transition-colors hover:bg-foreground/5 hover:text-foreground ${
            activePage === id ? 'shadow-[inset_0_-4px_0_0_var(--color-main)]' : 'text-muted-foreground'
          }`}
        >
          <Icon aria-hidden='true' className='size-4' />
          <span>{pageLabel}</span>
        </a>
      ))}
    </nav>
  );
}
