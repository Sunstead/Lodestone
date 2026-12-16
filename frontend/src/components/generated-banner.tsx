import { useMemo } from 'react';

/**
 * A blocky landscape drawn from a seed (the server id), so every server gets
 * its own banner without shipping anyone's artwork. Same seed, same picture.
 */

const WIDTH = 1600;
const HEIGHT = 480;
const BLOCK = 20;

type Palette = {
  name: string;
  sky: [string, string];
  sun: string;
  far: string;
  mid: string;
  top: string;
  ground: string;
  leaves: string;
  trunk: string;
  cloud: string;
  stars?: boolean;
  cactus?: boolean;
};

const PALETTES: Palette[] = [
  {
    name: 'day',
    sky: ['#4f8fd0', '#a8d3f2'],
    sun: '#fff2a8',
    far: '#86ad95',
    mid: '#55905f',
    top: '#5fa83b',
    ground: '#7a5230',
    leaves: '#2f6b2a',
    trunk: '#5a3b22',
    cloud: '#ffffff',
  },
  {
    name: 'sunset',
    sky: ['#2b2d5c', '#f29e6d'],
    sun: '#ffd27a',
    far: '#7a5579',
    mid: '#4a3a5e',
    top: '#3f6b3a',
    ground: '#4a3324',
    leaves: '#28452a',
    trunk: '#3b2718',
    cloud: '#f7c6a3',
  },
  {
    name: 'night',
    sky: ['#070b1f', '#24386a'],
    sun: '#e8ecf5',
    far: '#1f2d4d',
    mid: '#17233a',
    top: '#2c4a3a',
    ground: '#2a2420',
    leaves: '#1b3326',
    trunk: '#2a1d14',
    cloud: '#36466d',
    stars: true,
  },
  {
    name: 'snow',
    sky: ['#8fb8dc', '#e3f0fa'],
    sun: '#fffbe6',
    far: '#c8d7e5',
    mid: '#9db4c6',
    top: '#f3f7fb',
    ground: '#7d8a96',
    leaves: '#3e5e4f',
    trunk: '#4d3a2b',
    cloud: '#ffffff',
  },
  {
    name: 'desert',
    sky: ['#5ea6dc', '#f3dcae'],
    sun: '#fff4c2',
    far: '#d9b77a',
    mid: '#c99a5b',
    top: '#ead193',
    ground: '#c7a46a',
    leaves: '#4e8a3a',
    trunk: '#4e8a3a',
    cloud: '#fff8ec',
    cactus: true,
  },
];

/** FNV-1a, enough to spread ids over the seed space. */
function hash(text: string): number {
  let value = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    value ^= text.charCodeAt(index);
    value = Math.imul(value, 0x01000193);
  }
  return value >>> 0;
}

/** mulberry32: small, fast, deterministic. */
function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Column heights (surface y per block column) between `top` and `bottom`. */
function terrain(next: () => number, top: number, bottom: number, roughness: number): number[] {
  const columns = Math.ceil(WIDTH / BLOCK) + 1;
  const waves = [0, 1, 2].map((index) => ({
    length: (180 + next() * 420) / (index + 1),
    phase: next() * Math.PI * 2,
    weight: 1 / (index + 1),
  }));
  const total = waves.reduce((sum, wave) => sum + wave.weight, 0);
  return Array.from({ length: columns }, (_, column) => {
    const x = column * BLOCK;
    const wave = waves.reduce((sum, w) => sum + Math.sin(x / w.length + w.phase) * w.weight, 0) / total;
    const noise = (next() - 0.5) * roughness;
    const level = (wave + 1) / 2 + noise;
    const y = top + Math.min(1, Math.max(0, level)) * (bottom - top);
    return Math.round(y / BLOCK) * BLOCK;
  });
}

/** A stepped outline filled down to the bottom edge. */
function profilePath(heights: number[], offset = 0): string {
  let path = `M0 ${HEIGHT}`;
  heights.forEach((y, column) => {
    const x = column * BLOCK;
    path += ` L${x} ${y + offset} L${x + BLOCK} ${y + offset}`;
  });
  return `${path} L${WIDTH} ${HEIGHT} Z`;
}

type Rect = { x: number; y: number; w: number; h: number; fill: string; opacity?: number };

function scene(seed: string) {
  const next = random(hash(seed || 'lodestone'));
  const palette = PALETTES[Math.floor(next() * PALETTES.length)];
  const rects: Rect[] = [];

  if (palette.stars) {
    for (let index = 0; index < 70; index += 1) {
      const size = next() < 0.85 ? 3 : 5;
      rects.push({ x: next() * WIDTH, y: next() * HEIGHT * 0.6, w: size, h: size, fill: '#ffffff', opacity: 0.4 + next() * 0.6 });
    }
  }

  const sunSize = BLOCK * (3 + Math.floor(next() * 2));
  const sun = { x: WIDTH * (0.12 + next() * 0.76), y: HEIGHT * (0.36 + next() * 0.16) };

  const clouds: Rect[] = [];
  const cloudCount = 3 + Math.floor(next() * 4);
  for (let index = 0; index < cloudCount; index += 1) {
    const x = Math.round((next() * WIDTH) / BLOCK) * BLOCK;
    const y = Math.round((HEIGHT * (0.3 + next() * 0.22)) / BLOCK) * BLOCK;
    const length = 4 + Math.floor(next() * 6);
    clouds.push({ x, y, w: length * BLOCK, h: BLOCK, fill: palette.cloud, opacity: 0.85 });
    const bump = 1 + Math.floor(next() * Math.max(1, length - 3));
    clouds.push({ x: x + bump * BLOCK, y: y - BLOCK, w: Math.max(2, length - bump - 1) * BLOCK, h: BLOCK, fill: palette.cloud, opacity: 0.85 });
  }

  const far = terrain(next, HEIGHT * 0.5, HEIGHT * 0.66, 0.08);
  const mid = terrain(next, HEIGHT * 0.62, HEIGHT * 0.78, 0.12);
  const near = terrain(next, HEIGHT * 0.78, HEIGHT * 0.9, 0.1);

  const plants: Rect[] = [];
  const plantCount = 4 + Math.floor(next() * 6);
  for (let index = 0; index < plantCount; index += 1) {
    const column = 1 + Math.floor(next() * (near.length - 3));
    const x = column * BLOCK;
    const ground = near[column];
    if (palette.cactus) {
      const tall = 2 + Math.floor(next() * 2);
      plants.push({ x, y: ground - tall * BLOCK, w: BLOCK, h: tall * BLOCK, fill: palette.leaves });
    } else {
      const trunk = 2 + Math.floor(next() * 2);
      plants.push({ x, y: ground - trunk * BLOCK, w: BLOCK, h: trunk * BLOCK, fill: palette.trunk });
      plants.push({ x: x - BLOCK, y: ground - (trunk + 2) * BLOCK, w: BLOCK * 3, h: BLOCK * 2, fill: palette.leaves });
      plants.push({ x, y: ground - (trunk + 3) * BLOCK, w: BLOCK, h: BLOCK, fill: palette.leaves });
    }
  }

  return { palette, rects, sun, sunSize, clouds, far, mid, near, plants };
}

export function GeneratedBanner({ seed, className }: { seed: string; className?: string }) {
  const art = useMemo(() => scene(seed), [seed]);
  const gradient = `banner-sky-${hash(seed).toString(36)}`;
  const { palette } = art;
  return (
    <svg
      aria-hidden='true'
      className={className}
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      preserveAspectRatio='xMidYMax slice'
      shapeRendering='crispEdges'
      data-palette={palette.name}
    >
      <defs>
        <linearGradient id={gradient} x1='0' y1='0' x2='0' y2='1'>
          <stop offset='0' stopColor={palette.sky[0]} />
          <stop offset='1' stopColor={palette.sky[1]} />
        </linearGradient>
      </defs>
      <rect width={WIDTH} height={HEIGHT} fill={`url(#${gradient})`} />
      {art.rects.map((rect, index) => (
        <rect key={`s${index}`} x={rect.x} y={rect.y} width={rect.w} height={rect.h} fill={rect.fill} opacity={rect.opacity} />
      ))}
      <rect x={art.sun.x} y={art.sun.y} width={art.sunSize} height={art.sunSize} fill={palette.sun} />
      {art.clouds.map((rect, index) => (
        <rect key={`c${index}`} x={rect.x} y={rect.y} width={rect.w} height={rect.h} fill={rect.fill} opacity={rect.opacity} />
      ))}
      <path d={profilePath(art.far)} fill={palette.far} />
      <path d={profilePath(art.mid)} fill={palette.mid} />
      {art.plants.map((rect, index) => (
        <rect key={`p${index}`} x={rect.x} y={rect.y} width={rect.w} height={rect.h} fill={rect.fill} />
      ))}
      <path d={profilePath(art.near)} fill={palette.top} />
      <path d={profilePath(art.near, BLOCK / 2)} fill={palette.ground} />
    </svg>
  );
}
