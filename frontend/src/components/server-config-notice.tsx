import { Button } from '@sunstead/ui/components/button';
import { useInstanceAction, useInstances } from '#/api/queries';
import type { Instance } from '#/api/types';
import { Box, ExternalLink, Layers, RotateCw } from 'lucide-react';

/**
 * Sits above a server's Settings / Mods / Properties / Gameplay tabs: says
 * what is really being edited (the configuration or world, which other
 * servers may share) and offers the restart that applies saved changes.
 */
export function ServerConfigNotice({
  instance,
  scope,
  onOpen,
}: {
  instance: Instance;
  scope: 'profile' | 'world';
  onOpen: () => void;
}) {
  const instances = useInstances();
  const others =
    scope === 'profile'
      ? (instances.data ?? []).filter((entry) => entry.profileId === instance.profileId && entry.id !== instance.id)
      : [];
  const Icon = scope === 'profile' ? Box : Layers;
  const name = scope === 'profile' ? instance.profile.name : instance.world.name;

  return (
    <div className='mx-auto w-full max-w-[1600px] px-4 pt-4 md:px-6 md:pt-6'>
      <div className='flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md border bg-muted/30 px-4 py-3 text-sm'>
        <Icon aria-hidden='true' className='size-4 shrink-0 text-muted-foreground' />
        <p className='min-w-0 flex-1'>
          {scope === 'profile' ? 'Editing configuration ' : 'Editing world '}
          <span className='font-semibold'>{name}</span>
          {others.length > 0 ? (
            <span className='text-muted-foreground'>
              {' '}
              · also used by {others.map((entry) => entry.name).join(', ')}, so changes apply there too
            </span>
          ) : (
            <span className='text-muted-foreground'> · changes apply when the server next starts</span>
          )}
        </p>
        <Button variant='ghost' size='sm' onClick={onOpen}>
          <ExternalLink />
          Open {scope === 'profile' ? 'configuration' : 'world'}
        </Button>
      </div>
      <RestartRequiredBanner instance={instance} />
    </div>
  );
}

/** "Restart to apply" for a running server whose settings changed under it. */
export function RestartRequiredBanner({ instance }: { instance: Instance }) {
  const action = useInstanceAction(instance.id);
  if (!instance.restartRequired) return null;
  return (
    <div
      role='status'
      className='mt-2 flex flex-wrap items-center gap-3 rounded-md border border-yellow-500/40 bg-yellow-500/10 px-4 py-3 text-sm'
    >
      <RotateCw aria-hidden='true' className='size-4 shrink-0 text-yellow-600 dark:text-yellow-500' />
      <p className='min-w-0 flex-1'>
        <span className='font-medium'>Saved changes are waiting for a restart.</span>{' '}
        <span className='text-muted-foreground'>{instance.name} is still running with its previous settings.</span>
      </p>
      <Button size='sm' variant='outline' disabled={action.isPending} onClick={() => action.mutate('restart')}>
        <RotateCw />
        {action.isPending ? 'Restarting…' : 'Restart now'}
      </Button>
    </div>
  );
}
