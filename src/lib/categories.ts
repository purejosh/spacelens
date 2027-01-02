import type { FileCategory, ThemeMode } from '../types/disk';
import { isLightTheme } from './themes';

export interface CategoryMeta {
  id: FileCategory;
  label: string;
  /** CSS var dot color */
  cssVar: string;
  /** Harmonious HSL palette for soft frosted cushion treemap tiles */
  light: { h: number; s: number; l: number };
  dark: { h: number; s: number; l: number };
  edgerunner: { h: number; s: number; l: number };
}

export const CATEGORY_ORDER: FileCategory[] = [
  'app',
  'model',
  'video',
  'archive',
  'code',
  'image',
  'system',
  'audio',
  'document',
  'other',
];

export const CATEGORY_META: Record<FileCategory, CategoryMeta> = {
  video: {
    id: 'video',
    label: 'Video & Media',
    cssVar: 'var(--cat-video)',
    light: { h: 12, s: 68, l: 64 },
    dark: { h: 12, s: 58, l: 51 },
    edgerunner: { h: 346, s: 68, l: 44 },
  },
  image: {
    id: 'image',
    label: 'Images & Design',
    cssVar: 'var(--cat-image)',
    light: { h: 36, s: 70, l: 61 },
    dark: { h: 36, s: 58, l: 50 },
    edgerunner: { h: 52, s: 82, l: 46 },
  },
  code: {
    id: 'code',
    label: 'Code & Dev',
    cssVar: 'var(--cat-code)',
    light: { h: 211, s: 66, l: 61 },
    dark: { h: 211, s: 58, l: 50 },
    edgerunner: { h: 212, s: 68, l: 46 },
  },
  app: {
    id: 'app',
    label: 'Games & Apps',
    cssVar: 'var(--cat-app)',
    light: { h: 226, s: 44, l: 60 },
    dark: { h: 226, s: 40, l: 49 },
    edgerunner: { h: 248, s: 56, l: 46 },
  },
  model: {
    id: 'model',
    label: 'AI & Models',
    cssVar: 'var(--cat-model)',
    light: { h: 262, s: 48, l: 60 },
    dark: { h: 262, s: 52, l: 54 },
    edgerunner: { h: 292, s: 68, l: 52 },
  },
  audio: {
    id: 'audio',
    label: 'Audio & Music',
    cssVar: 'var(--cat-audio)',
    light: { h: 171, s: 50, l: 51 },
    dark: { h: 171, s: 46, l: 42 },
    edgerunner: { h: 172, s: 64, l: 40 },
  },
  archive: {
    id: 'archive',
    label: 'Archives & ISOs',
    cssVar: 'var(--cat-archive)',
    light: { h: 332, s: 32, l: 59 },
    dark: { h: 332, s: 28, l: 47 },
    edgerunner: { h: 344, s: 62, l: 40 },
  },
  document: {
    id: 'document',
    label: 'Documents & Data',
    cssVar: 'var(--cat-document)',
    light: { h: 145, s: 36, l: 54 },
    dark: { h: 145, s: 34, l: 44 },
    edgerunner: { h: 154, s: 60, l: 38 },
  },
  system: {
    id: 'system',
    label: 'System & Cache',
    cssVar: 'var(--cat-system)',
    light: { h: 216, s: 18, l: 60 },
    dark: { h: 216, s: 16, l: 43 },
    edgerunner: { h: 188, s: 72, l: 38 },
  },
  other: {
    id: 'other',
    label: 'Other',
    cssVar: 'var(--cat-other)',
    light: { h: 215, s: 13, l: 66 },
    dark: { h: 215, s: 12, l: 46 },
    edgerunner: { h: 38, s: 46, l: 42 },
  },
};

const EXT_TO_CATEGORY: Record<string, FileCategory> = {
  // Video & Motion
  mp4: 'video', mkv: 'video', mov: 'video', avi: 'video', wmv: 'video', webm: 'video',
  flv: 'video', m4v: 'video', mpg: 'video', mpeg: 'video', m2ts: 'video', mts: 'video',
  vob: 'video', ogv: 'video', '3gp': 'video', divx: 'video', asf: 'video', usm: 'video',
  bik: 'video', bk2: 'video', prproj: 'video', aep: 'video', braw: 'video', r3d: 'video',
  dav: 'video', mxf: 'video',
  // Images & Design
  jpg: 'image', jpeg: 'image', png: 'image', gif: 'image', webp: 'image', heic: 'image',
  heif: 'image', avif: 'image', bmp: 'image', tiff: 'image', tif: 'image', svg: 'image',
  ico: 'image', cur: 'image', dds: 'image', tga: 'image', ktx: 'image', ktx2: 'image',
  psd: 'image', psb: 'image', ai: 'image', fig: 'image', sketch: 'image', raw: 'image',
  cr2: 'image', cr3: 'image', nef: 'image', arw: 'image', dng: 'image', exr: 'image',
  hdr: 'image', blend: 'image', fbx: 'image', gltf: 'image', glb: 'image', stl: 'image',
  '3ds': 'image', max: 'image', xcf: 'image', kra: 'image',
  // Audio & Music
  mp3: 'audio', wav: 'audio', flac: 'audio', aac: 'audio', ogg: 'audio', opus: 'audio',
  m4a: 'audio', wma: 'audio', aiff: 'audio', alac: 'audio', mid: 'audio', midi: 'audio',
  als: 'audio', flp: 'audio', awb: 'audio', acb: 'audio', wem: 'audio', fsb: 'audio',
  xwm: 'audio', fuz: 'audio', snd: 'audio', mka: 'audio', ape: 'audio', wv: 'audio',
  ac3: 'audio', dts: 'audio',
  // Code & Dev
  rs: 'code', js: 'code', jsx: 'code', ts: 'code', tsx: 'code', mjs: 'code', cjs: 'code',
  json: 'code', jsonc: 'code', jsonl: 'code', toml: 'code', yaml: 'code', yml: 'code',
  xml: 'code', html: 'code', htm: 'code', css: 'code', scss: 'code', sass: 'code',
  less: 'code', py: 'code', pyw: 'code', pyc: 'code', pyd: 'code', go: 'code', java: 'code',
  class: 'code', kt: 'code', kts: 'code', c: 'code', h: 'code', cpp: 'code', cc: 'code',
  cxx: 'code', hpp: 'code', hxx: 'code', cs: 'code', vb: 'code', fs: 'code', rb: 'code',
  php: 'code', swift: 'code', sql: 'code', sh: 'code', bash: 'code', zsh: 'code',
  ps1: 'code', psm1: 'code', bat: 'code', cmd: 'code', md: 'code', mdx: 'code',
  wasm: 'code', map: 'code', rlib: 'code', rmeta: 'code', lock: 'code', pdb: 'code',
  vue: 'code', svelte: 'code', astro: 'code', ipynb: 'code', o: 'code', obj: 'code',
  lib: 'code', a: 'code', so: 'code', dylib: 'code', ini: 'code', cfg: 'code', conf: 'code',
  env: 'code', gradle: 'code', cmake: 'code', lua: 'code', hlsl: 'code', glsl: 'code',
  wgsl: 'code', spv: 'code',
  // AI & Models
  safetensors: 'model', gguf: 'model', ggml: 'model', ckpt: 'model', pt: 'model',
  pth: 'model', onnx: 'model', lora: 'model', vae: 'model', mlx: 'model', tflite: 'model',
  joblib: 'model', tensor: 'model', trt: 'model', mlmodel: 'model',
  // Apps, Games & Executables
  exe: 'app', msi: 'app', msix: 'app', appx: 'app', appxbundle: 'app', msixbundle: 'app',
  jar: 'app', apk: 'app', aab: 'app', ipa: 'app', dmg: 'app', appimage: 'app', deb: 'app',
  rpm: 'app', flatpak: 'app', snap: 'app', archive: 'app', psarc: 'app', par: 'app',
  cpk: 'app', pak: 'app', ucas: 'app', utoc: 'app', vpk: 'app', gcf: 'app', ncf: 'app',
  bsa: 'app', ba2: 'app', esp: 'app', esm: 'app', esl: 'app', wad: 'app', pk3: 'app',
  pk4: 'app', rpf: 'app', pck: 'app', vdf: 'app', acf: 'app', manifest: 'app', big: 'app',
  bnk: 'app', cas: 'app', sb: 'app', toc: 'app', fpk: 'app', upk: 'app', uasset: 'app',
  umap: 'app', ubulk: 'app', uexp: 'app', xp3: 'app', rpa: 'app', unity3d: 'app',
  assets: 'app', ress: 'app', resource: 'app', bundle: 'app', forge: 'app', bdt: 'app',
  bhd: 'app', dcx: 'app', gpk: 'app', mpq: 'app', casc: 'app', idx: 'app', vpp_pc: 'app',
  str2_pc: 'app', saa: 'app', sar: 'app', bar: 'app', dat2: 'app', rfa: 'app',
  sc2map: 'app', w3x: 'app', w3m: 'app', nds: 'app', nsp: 'app', xci: 'app', cia: 'app',
  rvz: 'app', chd: 'app', pbp: 'app',
  // Archives & Disk Images
  zip: 'archive', minizip: 'archive', '7z': 'archive', rar: 'archive', tar: 'archive',
  gz: 'archive', tgz: 'archive', bz2: 'archive', tbz2: 'archive', xz: 'archive',
  txz: 'archive', zst: 'archive', zstd: 'archive', lz4: 'archive', lzma: 'archive',
  lzo: 'archive', br: 'archive', iso: 'archive', img: 'archive', cue: 'archive',
  nrg: 'archive', mdf: 'archive', vhd: 'archive', vhdx: 'archive', vmdk: 'archive',
  vdi: 'archive', ova: 'archive', ovf: 'archive', qcow2: 'archive', cab: 'archive',
  wim: 'archive', esd: 'archive', swm: 'archive', squashfs: 'archive', asar: 'archive',
  nupkg: 'archive', whl: 'archive', crate: 'archive',
  // Documents & Data
  pdf: 'document', doc: 'document', docx: 'document', xls: 'document', xlsx: 'document',
  ppt: 'document', pptx: 'document', txt: 'document', rtf: 'document', csv: 'document',
  tsv: 'document', odt: 'document', ods: 'document', odp: 'document', epub: 'document',
  mobi: 'document', azw3: 'document', cbz: 'document', cbr: 'document', db: 'document',
  sqlite: 'document', sqlite3: 'document', duckdb: 'document', parquet: 'document',
  feather: 'document', arrow: 'document', avro: 'document', orc: 'document', log: 'document',
  one: 'document', pst: 'document', ost: 'document', eml: 'document', msg: 'document',
  mbox: 'document', vcf: 'document', ics: 'document',
  // System, Runtime, Shader Caches & Partial Downloads
  sys: 'system', dll: 'system', mui: 'system', etl: 'system', evtx: 'system',
  dat: 'system', bin: 'system', cat: 'system', inf: 'system', drv: 'system', ocx: 'system',
  cpl: 'system', efi: 'system', nls: 'system', dmp: 'system', mdmp: 'system', hdmp: 'system',
  pf: 'system', 'regtrans-ms': 'system', blf: 'system', edb: 'system', winmd: 'system',
  man: 'system', mum: 'system', sdb: 'system', msc: 'system', lnk: 'system', url: 'system',
  reg: 'system', cer: 'system', crt: 'system', pem: 'system', key: 'system', pfx: 'system',
  nvph: 'system', nvp: 'system', nvc: 'system', nvd: 'system', nvg: 'system',
  'dxvk-cache': 'system', 'vkd3d-proton': 'system', cache: 'system', shader: 'system',
  shd: 'system', pso: 'system', part: 'system', crdownload: 'system', opdownload: 'system',
  download: 'system', incomplete: 'system', aria2: 'system', tmp: 'system', temp: 'system',
  bak: 'system', old: 'system', swp: 'system', swo: 'system', chk: 'system', gid: 'system',
  thumbs: 'system',
};

export function classifyExt(ext?: string): FileCategory {
  if (!ext) return 'other';
  return EXT_TO_CATEGORY[ext.toLowerCase()] ?? 'other';
}

export function getTilePalette(
  category: FileCategory,
  theme: ThemeMode,
  seed: number,
): { top: string; bottom: string; border: string; text: string; subtext: string } {
  const meta = CATEGORY_META[category];
  const isLight = isLightTheme(theme);
  const base = isLight ? meta.light : theme === 'edgerunner' ? meta.edgerunner : meta.dark;

  // Gentle deterministic variation so sibling tiles feel organic rather than flat blocks
  const jitter = ((seed * 2654435761) >>> 0) % 100;
  const hShift = ((jitter % 11) - 5) * 1.1;
  const lShift = ((Math.floor(jitter / 11) % 7) - 3) * (isLight ? 1.8 : 1.7);

  const h = (base.h + hShift + 360) % 360;
  const s = Math.max(10, Math.min(98, base.s + ((jitter % 5) - 2) * 2));
  const l = Math.max(24, Math.min(78, base.l + lShift));

  if (isLight) {
    return {
      top: `hsl(${h.toFixed(1)}, ${s}%, ${Math.min(86, l + 8)}%)`,
      bottom: `hsl(${h.toFixed(1)}, ${Math.min(80, s + 4)}%, ${Math.max(40, l - 4)}%)`,
      border: `hsla(${h.toFixed(1)}, ${Math.min(82, s + 8)}%, ${Math.max(24, l - 22)}%, 0.22)`,
      text: l > 60 ? 'rgba(15, 23, 42, 0.88)' : 'rgba(255, 255, 255, 0.96)',
      subtext: l > 60 ? 'rgba(15, 23, 42, 0.62)' : 'rgba(255, 255, 255, 0.78)',
    };
  }

  if (theme === 'edgerunner') {
    // Matte translucent tactical glass interior with crisp luminous cyan/crimson/gold rim
    return {
      top: `hsla(${h.toFixed(1)}, ${Math.min(76, s)}%, ${Math.min(44, l * 0.88)}%, 0.88)`,
      bottom: `hsla(${h.toFixed(1)}, ${Math.min(78, s + 4)}%, ${Math.max(15, l * 0.44)}%, 0.94)`,
      border: `hsla(${h.toFixed(1)}, ${Math.min(96, s + 22)}%, ${Math.min(72, l + 22)}%, 0.85)`,
      text: 'rgba(238, 248, 252, 0.95)',
      subtext: 'rgba(202, 228, 238, 0.78)',
    };
  }

  return {
    top: `hsl(${h.toFixed(1)}, ${s}%, ${Math.min(64, l + 7)}%)`,
    bottom: `hsl(${h.toFixed(1)}, ${Math.min(70, s + 4)}%, ${Math.max(22, l - 7)}%)`,
    border: `hsla(${h.toFixed(1)}, ${Math.min(72, s + 10)}%, ${Math.min(80, l + 22)}%, 0.22)`,
    text: 'rgba(248, 250, 252, 0.95)',
    subtext: 'rgba(226, 232, 240, 0.74)',
  };
}

/**
 * Age-heatmap tile palette: recent files appear cool slate/blue, aging files turn
 * amber/gold, and stale files glow coral/crimson.
 */
export function getAgeTilePalette(
  modifiedMs: number,
  nowMs: number,
  theme: ThemeMode,
  seed: number,
): { top: string; bottom: string; border: string; text: string; subtext: string } {
  const isLight = isLightTheme(theme);
  const ageDays = modifiedMs > 0 ? Math.max(0, (nowMs - modifiedMs) / 86_400_000) : -1;

  let base: { h: number; s: number; l: number };
  if (ageDays < 0) {
    // Unknown timestamp
    base = isLight ? { h: 215, s: 12, l: 68 } : { h: 215, s: 12, l: 38 };
  } else if (ageDays < 30) {
    // Very recent (< 1 mo): cool blue/cyan
    base = isLight
      ? { h: 205, s: 56, l: 62 }
      : theme === 'edgerunner'
        ? { h: 196, s: 66, l: 42 }
        : { h: 206, s: 52, l: 46 };
  } else if (ageDays < 180) {
    // Recent (1–6 mo): calm teal/slate
    base = isLight
      ? { h: 184, s: 36, l: 60 }
      : theme === 'edgerunner'
        ? { h: 180, s: 52, l: 38 }
        : { h: 184, s: 34, l: 42 };
  } else if (ageDays < 365) {
    // Aging (6–12 mo): warm amber/gold
    base = isLight
      ? { h: 42, s: 76, l: 58 }
      : theme === 'edgerunner'
        ? { h: 48, s: 86, l: 48 }
        : { h: 40, s: 68, l: 49 };
  } else if (ageDays < 730) {
    // Stale (1–2 yr): vivid orange/coral
    base = isLight
      ? { h: 20, s: 78, l: 56 }
      : theme === 'edgerunner'
        ? { h: 22, s: 88, l: 48 }
        : { h: 19, s: 70, l: 48 };
  } else {
    // Very stale (> 2 yr): deep crimson/rose
    base = isLight
      ? { h: 354, s: 68, l: 56 }
      : theme === 'edgerunner'
        ? { h: 346, s: 86, l: 48 }
        : { h: 354, s: 64, l: 46 };
  }

  const jitter = ((seed * 2654435761) >>> 0) % 100;
  const h = (base.h + ((jitter % 7) - 3) * 1.2 + 360) % 360;
  const s = Math.max(8, Math.min(96, base.s + ((jitter % 5) - 2) * 1.5));
  const l = Math.max(22, Math.min(78, base.l + ((Math.floor(jitter / 11) % 5) - 2) * 1.5));

  if (isLight) {
    return {
      top: `hsl(${h.toFixed(1)}, ${s}%, ${Math.min(84, l + 7)}%)`,
      bottom: `hsl(${h.toFixed(1)}, ${Math.min(86, s + 4)}%, ${Math.max(36, l - 5)}%)`,
      border: `hsla(${h.toFixed(1)}, ${Math.min(88, s + 8)}%, ${Math.max(22, l - 22)}%, 0.24)`,
      text: l > 58 ? 'rgba(15, 23, 42, 0.9)' : 'rgba(255, 255, 255, 0.96)',
      subtext: l > 58 ? 'rgba(15, 23, 42, 0.64)' : 'rgba(255, 255, 255, 0.8)',
    };
  }

  if (theme === 'edgerunner') {
    return {
      top: `hsla(${h.toFixed(1)}, ${Math.min(84, s)}%, ${Math.min(46, l * 0.92)}%, 0.88)`,
      bottom: `hsla(${h.toFixed(1)}, ${Math.min(86, s + 4)}%, ${Math.max(16, l * 0.45)}%, 0.94)`,
      border: `hsla(${h.toFixed(1)}, ${Math.min(96, s + 16)}%, ${Math.min(72, l + 22)}%, 0.86)`,
      text: 'rgba(242, 248, 252, 0.96)',
      subtext: 'rgba(210, 230, 240, 0.8)',
    };
  }

  return {
    top: `hsl(${h.toFixed(1)}, ${s}%, ${Math.min(64, l + 7)}%)`,
    bottom: `hsl(${h.toFixed(1)}, ${Math.min(78, s + 4)}%, ${Math.max(22, l - 7)}%)`,
    border: `hsla(${h.toFixed(1)}, ${Math.min(80, s + 10)}%, ${Math.min(82, l + 22)}%, 0.22)`,
    text: 'rgba(248, 250, 252, 0.95)',
    subtext: 'rgba(226, 232, 240, 0.76)',
  };
}

export function formatBytes(bytes: number, decimals = 1): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const k = 1024;
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(k)));
  const val = bytes / Math.pow(k, i);
  const d = i === 0 ? 0 : val >= 100 ? 0 : decimals;
  return `${val.toFixed(d)} ${units[i]}`;
}

export function formatSpeed(bytesPerSec: number): string {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '0 B/s';
  return `${formatBytes(bytesPerSec)}/s`;
}

export function formatCount(count: number): string {
  return count.toLocaleString('en-US');
}

export function formatCompactCount(count: number): string {
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1)}M`;
  if (count >= 1_000) return `${(count / 1_000).toFixed(count >= 100_000 ? 0 : 1)}k`;
  return String(count);
}

export function formatRelativeDate(ms: number): string {
  if (!ms) return '—';
  const diff = Date.now() - ms;
  const min = Math.floor(diff / 60_000);
  if (min < 2) return 'Just now';
  if (min < 60) return `${min}m ago`;
  const hrs = Math.floor(min / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 14) return `${days}d ago`;
  const d = new Date(ms);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.max(1, Math.round(ms))}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}
