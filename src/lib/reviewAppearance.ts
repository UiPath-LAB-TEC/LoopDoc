export type ReviewColorMode = 'dark' | 'light';
export type ReviewDensity = 'compact' | 'comfortable';
export type ReviewFontPairing = 'system' | 'humanist' | 'technical';
export type ReviewAccent = 'blue' | 'teal' | 'violet';

export const REVIEW_COLOR_MODES: Array<{
  value: ReviewColorMode;
  label: string;
  description: string;
}> = [
  {
    value: 'dark',
    label: 'Apollo Dark',
    description: 'Apollo dark surfaces for low-glare document review.',
  },
  {
    value: 'light',
    label: 'Apollo Light',
    description: 'Apollo light surfaces for a brighter corporate workspace.',
  },
];

export const REVIEW_DENSITIES: Array<{
  value: ReviewDensity;
  label: string;
  description: string;
}> = [
  {
    value: 'compact',
    label: 'Compact',
    description: 'Tighter rows for faster throughput and more visible fields.',
  },
  {
    value: 'comfortable',
    label: 'Comfortable',
    description: 'More breathing room for longer review sessions.',
  },
];

export const REVIEW_APPEARANCE_DEFAULTS = {
  colorMode: 'dark' as ReviewColorMode,
  density: 'compact' as ReviewDensity,
  fontPairing: 'system' as ReviewFontPairing,
  accent: 'blue' as ReviewAccent,
};

/** Returns Apollo primary accent colors for SVG overlays. */
export function apolloAccentPalette(colorMode: ReviewColorMode): {
  stroke: string;
  fill: string;
  fillStrong: string;
} {
  if (colorMode === 'dark') {
    return {
      stroke: '#66adff',
      fill: 'rgba(102,173,255,0.18)',
      fillStrong: 'rgba(102,173,255,0.28)',
    };
  }

  return {
    stroke: '#0067df',
    fill: 'rgba(0,103,223,0.18)',
    fillStrong: 'rgba(0,103,223,0.28)',
  };
}
