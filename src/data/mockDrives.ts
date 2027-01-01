import type { DiskNode, DriveInfo, ScanResult } from '../types/disk';
import { classifyExt } from '../lib/categories';
import { computeSubtreeStats } from '../lib/treeUtils';

const GB = 1024 ** 3;
const MB = 1024 ** 2;
const NOW = Date.now();
const DAY = 86_400_000;

let nextNodeId = 1;

function makeFile(
  name: string,
  sizeBytes: number,
  daysAgo: number,
  extraCount = 1,
): DiskNode {
  const dot = name.lastIndexOf('.');
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : undefined;
  const allocated = Math.ceil(sizeBytes / 4096) * 4096;
  return {
    id: nextNodeId++,
    name,
    isDir: false,
    size: Math.round(sizeBytes),
    allocated,
    files: extraCount,
    folders: 0,
    modified: NOW - daysAgo * DAY,
    ext,
    category: classifyExt(ext),
  };
}

function makeDir(name: string, children: DiskNode[], extraFolders = 0): DiskNode {
  const sorted = children.slice().sort((a, b) => b.size - a.size);
  let size = 0;
  let allocated = 0;
  let files = 0;
  let folders = extraFolders;
  let modified = 0;
  const catWeights = new Map<DiskNode['category'], number>();

  for (const ch of sorted) {
    size += ch.size;
    allocated += ch.allocated;
    files += ch.files;
    folders += ch.isDir ? ch.folders + 1 : 0;
    if (ch.modified > modified) modified = ch.modified;
    catWeights.set(ch.category, (catWeights.get(ch.category) ?? 0) + ch.size);
  }

  let dominantCategory: DiskNode['category'] = 'other';
  let bestWeight = 0;
  for (const [cat, weight] of catWeights.entries()) {
    if (weight > bestWeight) {
      bestWeight = weight;
      dominantCategory = cat;
    }
  }

  return {
    id: nextNodeId++,
    name,
    isDir: true,
    size,
    allocated,
    files,
    folders,
    modified,
    category: dominantCategory,
    children: sorted,
  };
}

function buildWindowsC(): ScanResult {
  nextNodeId = 1;
  const root = makeDir('C:\\', [
    makeDir('Users', [
      makeDir('Alex', [
        makeDir('Downloads', [
          makeFile('Windows11_24H2_x64.iso', 5.4 * GB, 6),
          makeFile('ubuntu-24.04.1-desktop-amd64.iso', 5.8 * GB, 19),
          makeFile('DaVinci_Resolve_19.1_Windows.zip', 3.1 * GB, 12),
          makeFile('cuda_12.6_win10_network.exe', 2.9 * GB, 27),
          makeFile('blender-4.3-windows-x64.msi', 340 * MB, 9),
          makeFile('tokyo-street-raw-pack.7z', 4.6 * GB, 34),
          makeFile('product-launch-keynote-v4.mov', 2.4 * GB, 3),
          makeFile('FigmaSetup.exe', 142 * MB, 14),
          makeFile('Q4-Board-Deck-Final.pdf', 38 * MB, 2),
          makeFile('quarterly-exports.csv', 94 * MB, 5),
        ], 12),
        makeDir('Videos', [
          makeDir('OBS Recordings', [
            makeFile('2026-12-28-gameplay-4k60.mkv', 14.2 * GB, 3),
            makeFile('2026-12-22-shader-walkthrough.mkv', 9.8 * GB, 9),
            makeFile('2026-12-14-tauri-build-stream.mp4', 7.4 * GB, 17),
            makeFile('2026-11-30-audio-master-review.mov', 5.1 * GB, 31),
          ], 4),
          makeDir('Exports', [
            makeFile('year-in-review-master.mp4', 8.6 * GB, 4),
            makeFile('product-reel-prores.mov', 12.1 * GB, 11),
            makeFile('teaser-vertical-9x16.mp4', 1.9 * GB, 7),
          ], 3),
        ], 8),
        makeDir('Pictures', [
          makeDir('Lightroom', [
            makeFile('Catalog-2026.lrcat', 1.4 * GB, 1),
            makeFile('SmartPreviews.dat', 6.8 * GB, 2),
            makeFile('DSC04812.arw', 4.2 * GB, 8, 92),
            makeFile('DSC05104.dng', 3.9 * GB, 16, 78),
            makeFile('kyoto-edit-master.psd', 2.1 * GB, 21),
            makeFile('studio-lookbook.png', 1.3 * GB, 14, 140),
          ], 16),
          makeDir('Screenshots', [
            makeFile('ui-captures.png', 1.1 * GB, 2, 620),
            makeFile('reference-boards.webp', 680 * MB, 10, 214),
          ], 6),
        ], 22),
        makeDir('AppData', [
          makeDir('Local', [
            makeDir('Docker', [
              makeFile('docker_data.vhdx', 34.6 * GB, 1),
              makeFile('wsl-swap.vhdx', 4.2 * GB, 2),
            ], 8),
            makeDir('Packages', [
              makeDir('CanonicalGroupLimited.Ubuntu', [
                makeFile('ext4.vhdx', 22.8 * GB, 1),
              ], 4),
              makeDir('Microsoft.WindowsTerminal', [
                makeFile('settings.json', 12 * MB, 2, 18),
              ], 3),
            ], 48),
            makeDir('NVIDIA', [
              makeFile('DXCache-shaders.bin', 5.6 * GB, 1, 214),
              makeFile('GLCache-compiled.bin', 1.8 * GB, 3, 98),
            ], 12),
            makeDir('npm-cache', [
              makeFile('content-v2-tarballs.gz', 4.1 * GB, 1, 4820),
              makeFile('index-v5.json', 420 * MB, 1, 1640),
            ], 312),
            makeDir('Google', [
              makeFile('Chrome-Cache.dat', 3.4 * GB, 1, 1840),
              makeFile('Code-Cache.js', 1.6 * GB, 1, 912),
            ], 84),
            makeDir('Programs', [
              makeFile('Cursor.exe', 1.2 * GB, 4, 340),
              makeFile('Notion.exe', 620 * MB, 6, 128),
              makeFile('Spotify.exe', 890 * MB, 2, 210),
            ], 46),
          ], 140),
          makeDir('Roaming', [
            makeDir('Adobe', [
              makeFile('MediaCache.pek', 7.4 * GB, 3, 412),
              makeFile('Common-LUTs.dat', 940 * MB, 18, 120),
            ], 26),
            makeDir('Code', [
              makeFile('extensions-bundle.js', 2.3 * GB, 1, 2810),
              makeFile('workspaceStorage.sqlite', 410 * MB, 1, 86),
            ], 95),
          ], 60),
        ], 120),
        makeDir('Documents', [
          makeFile('architecture-specs.pdf', 410 * MB, 5, 42),
          makeFile('tax-archives-2023-2026.zip', 1.8 * GB, 24),
          makeFile('client-contracts.docx', 280 * MB, 11, 84),
          makeFile('local-notes.md', 64 * MB, 1, 412),
          makeFile('financial-model.xlsx', 190 * MB, 3, 19),
        ], 28),
      ], 42),
    ], 14),
    makeDir('Program Files (x86)', [
      makeDir('Steam', [
        makeDir('steamapps', [
          makeDir('common', [
            makeDir('Cyberpunk 2077', [
              makeFile('basegame_4_gamedata.archive', 48.2 * GB, 5, 14),
              makeFile('ep1_phantom_liberty.pak', 26.8 * GB, 5, 8),
              makeFile('audio_2_soundbanks.wav', 6.4 * GB, 12, 19),
              makeFile('Cyberpunk2077.exe', 412 * MB, 5),
            ], 42),
            makeDir('Baldur\'s Gate 3', [
              makeFile('Textures.pak', 54.6 * GB, 11, 24),
              makeFile('Voice.pak', 38.2 * GB, 11, 18),
              makeFile('Models.pak', 29.4 * GB, 11, 16),
              makeFile('bg3_dx11.exe', 620 * MB, 11),
            ], 64),
            makeDir('Elden Ring', [
              makeFile('Data0.pak', 31.8 * GB, 22),
              makeFile('Data1.pak', 19.6 * GB, 22),
              makeFile('DLC_Shadow.pak', 15.2 * GB, 18),
              makeFile('eldenring.exe', 280 * MB, 22),
            ], 28),
            makeDir('Hades II', [
              makeFile('Packages-Content.pkg', 8.9 * GB, 4, 62),
              makeFile('Audio-Streams.ogg', 1.8 * GB, 4, 440),
            ], 18),
          ], 14),
          makeDir('shadercache', [
            makeFile('pipeline-cache.bin', 3.7 * GB, 2, 182),
          ], 24),
        ], 12),
      ], 34),
    ], 48),
    makeDir('Program Files', [
      makeDir('Adobe', [
        makeDir('Premiere Pro 2026', [
          makeFile('Adobe Premiere Pro.exe', 2.4 * GB, 8, 92),
          makeFile('runtime-libraries.dll', 4.6 * GB, 8, 610),
        ], 42),
        makeDir('Photoshop 2026', [
          makeFile('Photoshop.exe', 1.9 * GB, 10, 64),
          makeFile('NeuralFilters.bin', 3.8 * GB, 10, 44),
        ], 38),
      ], 24),
      makeDir('Epic Games', [
        makeDir('UE_5.5', [
          makeFile('Engine-Binaries.dll', 12.6 * GB, 15, 2140),
          makeFile('DerivedDataCache.pak', 16.4 * GB, 12, 812),
          makeFile('Content-Starter.uasset', 5.2 * GB, 15, 1120),
        ], 190),
      ], 44),
      makeDir('Microsoft Office', [
        makeFile('office-runtime.dll', 4.2 * GB, 14, 1420),
      ], 62),
      makeDir('JetBrains', [
        makeFile('rustrover-ide.jar', 3.1 * GB, 3, 620),
        makeFile('rider-dotnet.dll', 2.8 * GB, 9, 890),
      ], 52),
      makeDir('Blender Foundation', [
        makeFile('blender-core.exe', 1.4 * GB, 9, 320),
      ], 22),
    ], 110),
    makeDir('Windows', [
      makeDir('System32', [
        makeFile('kernel-drivers.dll', 11.4 * GB, 12, 4620),
        makeFile('DriverStore-FileRepository.sys', 13.8 * GB, 12, 2340),
        makeFile('winevt-logs.evtx', 1.2 * GB, 1, 218),
      ], 312),
      makeDir('WinSxS', [
        makeFile('component-store.dll', 18.2 * GB, 16, 14820),
        makeFile('amd64-manifests.cat', 3.1 * GB, 16, 6210),
      ], 4820),
      makeDir('Installer', [
        makeFile('cached-installers.msi', 8.7 * GB, 24, 164),
      ], 28),
      makeDir('Temp', [
        makeFile('update-staging.tmp', 2.6 * GB, 1, 812),
      ], 94),
      makeDir('SoftwareDistribution', [
        makeFile('cumulative-update.cab', 4.3 * GB, 4, 62),
      ], 18),
    ], 820),
    makeDir('System Files', [
      makeFile('pagefile.sys', 24.0 * GB, 0),
      makeFile('hiberfil.sys', 12.8 * GB, 0),
      makeFile('swapfile.sys', 256 * MB, 0),
    ], 0),
    makeDir('Music', [
      makeFile('vinyl-rips-collection.flac', 6.4 * GB, 18, 164),
      makeFile('podcast-offline.mp3', 1.2 * GB, 6, 48),
      makeFile('synth-project-stems.wav', 4.1 * GB, 9, 36),
    ], 14),
  ]);

  const totalBytes = 1000 * GB;
  const usedBytes = root.size;
  const drive: DriveInfo = {
    id: 'C',
    path: 'C:\\',
    label: 'Windows NVMe',
    fsType: 'NTFS',
    totalBytes,
    usedBytes,
    freeBytes: Math.max(0, totalBytes - usedBytes),
    supportsMft: true,
    isRemovable: false,
    driveKind: 'NVMe SSD',
  };

  const stats = computeSubtreeStats(root);
  return {
    drive,
    mode: 'mft',
    elapsedMs: 418,
    totalFiles: root.files,
    totalFolders: root.folders,
    root,
    extensions: stats.extensions,
    topFiles: stats.topFiles.slice(0, 250),
  };
}

function buildMediaD(): ScanResult {
  nextNodeId = 5000;
  const root = makeDir('D:\\', [
    makeDir('Film Projects', [
      makeDir('2026 Kyoto Documentary', [
        makeFile('A001_C001_BRAW_4K.braw', 142 * GB, 14, 18),
        makeFile('A002_C008_BRAW_4K.braw', 118 * GB, 12, 16),
        makeFile('B_Cam_Drone_ProRes.mov', 74 * GB, 11, 22),
        makeFile('kyoto-edit-v14.prproj', 480 * MB, 2),
        makeFile('field-audio-ambisonic.wav', 26 * GB, 12, 48),
        makeFile('color-grade-stills.exr', 18 * GB, 6, 86),
      ], 24),
      makeDir('Client Commercials', [
        makeFile('nordic-coffee-raw.r3d', 96 * GB, 28, 12),
        makeFile('solstice-launch-master.mov', 52 * GB, 19, 8),
        makeFile('motion-comps.aep', 3.4 * GB, 18, 14),
        makeFile('sound-design-pack.flac', 14 * GB, 24, 210),
      ], 32),
      makeDir('Render Cache', [
        makeFile('preview-frames.mp4', 84 * GB, 1, 612),
        makeFile('aftereffects-diskcache.bin', 62 * GB, 2, 1840),
      ], 14),
    ], 18),
    makeDir('Cinema Library', [
      makeDir('4K Remux', [
        makeFile('Blade.Runner.2049.2160p.mkv', 68 * GB, 42),
        makeFile('Dune.Part.Two.2160p.mkv', 74 * GB, 21),
        makeFile('Spirited.Away.1080p.mkv', 28 * GB, 60),
        makeFile('Interstellar.IMAX.2160p.mkv', 78 * GB, 85),
        makeFile('Planet.Earth.III.Collection.mkv', 112 * GB, 34, 8),
      ], 6),
    ], 12),
    makeDir('Photo Archive', [
      makeDir('2026', [
        makeFile('Iceland-Winter-RAW.cr3', 88 * GB, 38, 1420),
        makeFile('Patagonia-Expedition.dng', 64 * GB, 72, 980),
        makeFile('Exports-Print-Ready.tiff', 32 * GB, 19, 210),
      ], 24),
      makeDir('2025', [
        makeFile('Japan-Autumn.arw', 76 * GB, 210, 1240),
        makeFile('Studio-Portraits.psd', 48 * GB, 180, 96),
      ], 18),
    ], 36),
    makeDir('Backups', [
      makeFile('workstation-full-2026-12.vhdx', 340 * GB, 3),
      makeFile('nas-snapshot-fall.tar', 210 * GB, 44),
      makeFile('cold-archive-projects.7z', 124 * GB, 91),
    ], 6),
    makeDir('Audio Library', [
      makeFile('lossless-albums.flac', 92 * GB, 24, 2480),
      makeFile('synth-presets-samples.wav', 46 * GB, 15, 6820),
      makeFile('ableton-sessions.als', 12 * GB, 8, 94),
    ], 112),
  ]);

  const totalBytes = 4000 * GB;
  const usedBytes = root.size;
  const drive: DriveInfo = {
    id: 'D',
    path: 'D:\\',
    label: 'Media & Studio',
    fsType: 'NTFS',
    totalBytes,
    usedBytes,
    freeBytes: Math.max(0, totalBytes - usedBytes),
    supportsMft: true,
    isRemovable: false,
    driveKind: 'RAID HDD',
  };

  const stats = computeSubtreeStats(root);
  return {
    drive,
    mode: 'mft',
    elapsedMs: 692,
    totalFiles: root.files,
    totalFolders: root.folders,
    root,
    extensions: stats.extensions,
    topFiles: stats.topFiles.slice(0, 250),
  };
}

function buildDevE(): ScanResult {
  nextNodeId = 9000;
  const root = makeDir('E:\\', [
    makeDir('Workspace', [
      makeDir('spacelens', [
        makeDir('target', [
          makeFile('debug-deps.rlib', 6.4 * GB, 0, 1420),
          makeFile('spacelens-dev.pdb', 1.9 * GB, 0, 48),
          makeFile('release-bundle.exe', 280 * MB, 1, 14),
        ], 68),
        makeDir('node_modules', [
          makeFile('vite-react-chunks.js', 920 * MB, 1, 12840),
          makeFile('typescript-lib.map', 340 * MB, 1, 1840),
        ], 412),
        makeFile('src-bundle.tsx', 18 * MB, 0, 86),
      ], 22),
      makeDir('shader-lab', [
        makeFile('scene-assets.blend', 18.4 * GB, 2, 34),
        makeFile('hdr-environments.hdr', 9.2 * GB, 5, 48),
        makeFile('baked-lightmaps.exr', 14.6 * GB, 3, 112),
        makeFile('cargo-target.rlib', 11.2 * GB, 1, 1680),
      ], 94),
      makeDir('ml-experiments', [
        makeFile('training-corpus.parquet', 42.8 * GB, 4, 28),
        makeFile('feature-store.sqlite3', 16.4 * GB, 2, 6),
        makeFile('eval-notebooks.ipynb', 1.8 * GB, 1, 140),
        makeFile('venv-wheels.py', 14.2 * GB, 6, 18940),
        makeFile('checkpoints.bin', 56.4 * GB, 1, 12),
      ], 186),
      makeDir('web-monorepo', [
        makeFile('node_modules-packages.js', 12.6 * GB, 2, 48200),
        makeFile('storybook-builds.html', 1.4 * GB, 3, 840),
        makeFile('design-tokens.fig', 680 * MB, 1, 18),
      ], 1240),
    ], 110),
    makeDir('VMs & Containers', [
      makeFile('windows-sandbox-clean.vhdx', 38.4 * GB, 8),
      makeFile('fedora-dev-box.qcow2', 29.2 * GB, 5),
      makeFile('postgres-seed.sql', 6.8 * GB, 11),
      makeFile('container-layers.tar', 24.6 * GB, 2, 340),
    ], 12),
    makeDir('Datasets', [
      makeFile('osm-north-america.parquet', 28.4 * GB, 17),
      makeFile('telemetry-samples.csv', 9.6 * GB, 9, 44),
      makeFile('docs-corpus.json', 4.2 * GB, 14, 182),
    ], 16),
    makeDir('SDKs', [
      makeFile('android-ndk.zip', 8.4 * GB, 22),
      makeFile('rust-toolchains.rlib', 5.8 * GB, 3, 3840),
      makeFile('llvm-19-win64.lib', 7.2 * GB, 19, 1420),
    ], 94),
  ]);

  const totalBytes = 512 * GB;
  const usedBytes = root.size;
  const drive: DriveInfo = {
    id: 'E',
    path: 'E:\\',
    label: 'Dev Scratch',
    fsType: 'NTFS',
    totalBytes,
    usedBytes,
    freeBytes: Math.max(0, totalBytes - usedBytes),
    supportsMft: true,
    isRemovable: false,
    driveKind: 'NVMe SSD',
  };

  const stats = computeSubtreeStats(root);
  return {
    drive,
    mode: 'mft',
    elapsedMs: 284,
    totalFiles: root.files,
    totalFolders: root.folders,
    root,
    extensions: stats.extensions,
    topFiles: stats.topFiles.slice(0, 250),
  };
}

const CACHE = new Map<string, ScanResult>();

function ensureBuilt(): void {
  if (CACHE.size > 0) return;
  const c = buildWindowsC();
  const d = buildMediaD();
  const e = buildDevE();
  CACHE.set(c.drive.id, c);
  CACHE.set(d.drive.id, d);
  CACHE.set(e.drive.id, e);
}

export function getDemoDrives(): DriveInfo[] {
  ensureBuilt();
  return Array.from(CACHE.values()).map((r) => r.drive);
}

export function getDemoScan(driveId: string): ScanResult {
  ensureBuilt();
  return CACHE.get(driveId) ?? CACHE.get('C')!;
}
