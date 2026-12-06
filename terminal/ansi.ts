import type { Style, StyleKind } from './text.ts';

export const tones: Record<StyleKind, number> = {
  heading: 1, label: 90, link: 94, command: 36, dim: 2, speaker: 35, refusal: 31,
};

export const ansiStyle: Style = (kind, text) => '\x1b[' + tones[kind] + 'm' + text + '\x1b[0m';
