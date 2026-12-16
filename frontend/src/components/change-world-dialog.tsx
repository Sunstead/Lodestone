import { Button } from '@sunstead/ui/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@sunstead/ui/components/dialog';
import { cn } from '@sunstead/ui/utils';
import { useProfile, useSwitchWorld, useWorlds } from '#/api/queries';
import type { Instance } from '#/api/types';
import { BevelButton } from '#/components/server-hero';
import { checkCompat } from '#/lib/compat';
import { formatBytes } from '#/lib/format';
import { Layers, TriangleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';

/**
 * Points a server at another free world. The old world is kept; a running
 * server restarts onto the new one.
 */
export function ChangeWorldDialog({
  instance,
  open,
  onOpenChange,
}: {
  instance: Instance;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const worlds = useWorlds();
  const profile = useProfile(instance.profileId);
  const switchWorld = useSwitchWorld(instance.id);
  const [selected, setSelected] = useState('');

  useEffect(() => {
    if (!open) return;
    setSelected('');
    switchWorld.reset();
    void worlds.refetch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const free = (worlds.data ?? []).filter((world) => world.attachedInstanceId === null);
  const running = instance.state === 'running' || instance.state === 'starting';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className='sm:max-w-lg'>
        <DialogHeader>
          <DialogTitle>Change world</DialogTitle>
          <DialogDescription>
            {instance.name} switches to another free world. "{instance.world.name}" is kept and becomes free.
            {running ? ' The server restarts to load it.' : ''}
          </DialogDescription>
        </DialogHeader>

        {free.length === 0 ? (
          <p className='py-6 text-center text-sm text-muted-foreground'>
            Every world is in use. Create or import one on the Worlds page first.
          </p>
        ) : (
          <ul className='max-h-80 space-y-1 overflow-y-auto' role='listbox' aria-label='Free worlds'>
            {free.map((world) => {
              const compat = profile.data ? checkCompat(world, profile.data) : null;
              const blocked = compat?.ok === false;
              return (
                <li key={world.id}>
                  <button
                    type='button'
                    role='option'
                    aria-selected={selected === world.id}
                    disabled={blocked}
                    onClick={() => setSelected(world.id)}
                    className={cn(
                      'flex w-full items-start gap-3 rounded-md border p-3 text-left text-sm transition-colors enabled:hover:bg-foreground/5 disabled:opacity-60',
                      selected === world.id && 'border-main bg-main/10',
                    )}
                  >
                    <Layers aria-hidden='true' className='mt-0.5 size-4 shrink-0 text-muted-foreground' />
                    <span className='min-w-0 flex-1'>
                      <span className='block truncate font-medium'>{world.name}</span>
                      <span className='block truncate text-xs text-muted-foreground'>
                        {world.folder} · {formatBytes(world.sizeBytes, 1)}
                        {world.savedWith ? ` · saved by ${world.savedWith}` : ''}
                      </span>
                      {compat && !compat.ok ? (
                        <span className='mt-1 block text-xs text-destructive'>{compat.message}</span>
                      ) : compat?.ok && compat.warning ? (
                        <span className='mt-1 block text-xs text-yellow-600 dark:text-yellow-500'>{compat.warning}</span>
                      ) : null}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        {switchWorld.error ? (
          <p role='alert' className='flex items-start gap-2 text-sm text-destructive'>
            <TriangleAlert className='mt-0.5 size-4 shrink-0' />
            {switchWorld.error.message}
          </p>
        ) : null}

        <DialogFooter>
          <Button variant='outline' onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <BevelButton
            className='px-5 py-4 text-sm'
            disabled={!selected || switchWorld.isPending}
            onClick={() => switchWorld.mutate(selected, { onSuccess: () => onOpenChange(false) })}
          >
            {switchWorld.isPending ? 'Switching…' : running ? 'Switch and restart' : 'Switch world'}
          </BevelButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
