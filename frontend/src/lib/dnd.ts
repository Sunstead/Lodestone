import type { Modifier } from '@dnd-kit/core';

/** Keeps a dragged row in its column (what @dnd-kit/modifiers offers, without the dependency). */
export const restrictToVerticalAxis: Modifier = ({ transform }) => ({ ...transform, x: 0 });
