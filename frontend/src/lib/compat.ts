/**
 * Whether a world can run on a configuration. Mirrors
 * `supervisor::check_world_compatible` in the backend so the UI can say so
 * before the user clicks, and the demo refuses what the backend refuses.
 */
import type { ServerSoftwareId, World } from '#/api/types';

export type CompatWorld = Pick<World, 'name' | 'generated' | 'layout' | 'savedWith'>;
export type CompatProfile = { softwareId: ServerSoftwareId; software: string; version: string };

export type Compat =
  | { ok: true; warning: string | null }
  | { ok: false; code: 'world_newer' | 'layout_mismatch'; message: string };

/** Dotted versions compared numerically; snapshots and the like give `null`. */
export function versionAtLeast(version: string, minimum: string): boolean | null {
  const parse = (value: string) => {
    const parts = value.split('.').map((part) => (/^\d+$/.test(part) ? Number(part) : NaN));
    return parts.some(Number.isNaN) ? null : parts;
  };
  const a = parse(version);
  const b = parse(minimum);
  if (!a || !b) return null;
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    const left = a[index];
    const right = b[index];
    // Rust compares Vecs lexicographically: a shorter prefix is smaller.
    if (left === undefined) return false;
    if (right === undefined) return true;
    if (left !== right) return left > right;
  }
  return true;
}

const layoutFor = (softwareId: ServerSoftwareId) => (softwareId === 'paper' ? 'bukkit' : 'vanilla');

export function checkCompat(world: CompatWorld, profile: CompatProfile): Compat {
  if (world.savedWith && versionAtLeast(profile.version, world.savedWith) === false) {
    return {
      ok: false,
      code: 'world_newer',
      message: `"${world.name}" was last saved by Minecraft ${world.savedWith}. Opening it with ${profile.version} could corrupt it. Use a configuration on ${world.savedWith} or newer, or restore a backup from before the upgrade.`,
    };
  }
  const wants = layoutFor(profile.softwareId);
  if (world.generated && world.layout === 'bukkit' && wants === 'vanilla') {
    return {
      ok: false,
      code: 'layout_mismatch',
      message: `"${world.name}" was saved by Paper, which keeps the Nether and End in separate folders. ${profile.software} would not find them. Run it with a Paper configuration.`,
    };
  }
  if (wants === 'bukkit' && world.layout === 'vanilla') {
    return {
      ok: true,
      warning: world.generated
        ? `Paper moves "${world.name}"'s Nether and End into separate folders on first start. After that, only Paper configurations can run it.`
        : 'Worlds started on Paper keep their Nether and End in separate folders, so only Paper configurations can run them afterwards.',
    };
  }
  return { ok: true, warning: null };
}

/** The newest version in `versions` (newest first) that can open the world. */
export function suggestVersion(world: CompatWorld | undefined, versions: readonly string[]): string | undefined {
  if (!world?.savedWith) return versions[0];
  return versions.find((version) => versionAtLeast(version, world.savedWith!) !== false) ?? versions[0];
}
