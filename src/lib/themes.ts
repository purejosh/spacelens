import type { ThemeMode } from '../types/disk';

export type ThemeGroup = 'Light' | 'Dark' | 'Special';

export interface ThemeMeta {
  id: ThemeMode;
  label: string;
  group: ThemeGroup;
  base: 'light' | 'dark';
  swatches: [string, string, string];
  isPro?: boolean;
}

export const THEME_LIST: ThemeMeta[] = [
  {
    id: 'light',
    label: 'Light',
    group: 'Light',
    base: 'light',
    swatches: ['#eef1f5', '#2563eb', '#52946b'],
  },
  {
    id: 'material-light',
    label: 'Material Light',
    group: 'Light',
    base: 'light',
    swatches: ['#f6f8fc', '#1a73e8', '#188038'],
    isPro: true,
  },
  {
    id: 'solarized-light',
    label: 'Solarized Light',
    group: 'Light',
    base: 'light',
    swatches: ['#fdf6e3', '#268bd2', '#b58900'],
    isPro: true,
  },
  {
    id: 'dark',
    label: 'Dark',
    group: 'Dark',
    base: 'dark',
    swatches: ['#0f131a', '#60a5fa', '#48b8aa'],
  },
  {
    id: 'material-darker',
    label: 'Material Darker',
    group: 'Dark',
    base: 'dark',
    swatches: ['#212121', '#82aaff', '#c3e88d'],
    isPro: true,
  },
  {
    id: 'material-ocean',
    label: 'Material Ocean',
    group: 'Dark',
    base: 'dark',
    swatches: ['#0f111a', '#84ffff', '#c792ea'],
    isPro: true,
  },
  {
    id: 'material-palenight',
    label: 'Material Palenight',
    group: 'Dark',
    base: 'dark',
    swatches: ['#292d3e', '#c792ea', '#ffcb6b'],
    isPro: true,
  },
  {
    id: 'material-forest',
    label: 'Material Forest',
    group: 'Dark',
    base: 'dark',
    swatches: ['#101815', '#7fd8a6', '#4fd1c5'],
    isPro: true,
  },
  {
    id: 'darcula',
    label: 'Darcula',
    group: 'Dark',
    base: 'dark',
    swatches: ['#2b2b2b', '#4a88c7', '#cc7832'],
    isPro: true,
  },
  {
    id: 'dracula',
    label: 'Dracula',
    group: 'Dark',
    base: 'dark',
    swatches: ['#282a36', '#bd93f9', '#ff79c6'],
    isPro: true,
  },
  {
    id: 'nord',
    label: 'Nord',
    group: 'Dark',
    base: 'dark',
    swatches: ['#2e3440', '#88c0d0', '#a3be8c'],
    isPro: true,
  },
  {
    id: 'catppuccin',
    label: 'Catppuccin Mocha',
    group: 'Dark',
    base: 'dark',
    swatches: ['#1e1e2e', '#cba6f7', '#89b4fa'],
    isPro: true,
  },
  {
    id: 'onedark',
    label: 'One Dark',
    group: 'Dark',
    base: 'dark',
    swatches: ['#282c34', '#61afef', '#e06c75'],
    isPro: true,
  },
  {
    id: 'edgerunner',
    label: 'Edgerunner',
    group: 'Special',
    base: 'dark',
    swatches: ['#070b11', '#ffe600', '#2ce0f0'],
    isPro: true,
  },
];

const THEME_MAP = new Map<ThemeMode, ThemeMeta>(THEME_LIST.map((t) => [t.id, t]));

export function isValidTheme(val: unknown): val is ThemeMode {
  return typeof val === 'string' && THEME_MAP.has(val as ThemeMode);
}

export function getThemeMeta(theme: ThemeMode): ThemeMeta {
  return THEME_MAP.get(theme) ?? THEME_LIST[0];
}

export function isLightTheme(theme: ThemeMode): boolean {
  return getThemeMeta(theme).base === 'light';
}
