# Cubiomes Studio

<p align="center">
  <a href="README.md">简体中文</a> · <strong>English</strong>
</p>

[![License: MIT](https://img.shields.io/badge/License-MIT-34d399.svg)](LICENSE)
[![Release](https://img.shields.io/github/v/release/stoneorwater/cubiomes-studio?color=38bdf8)](https://github.com/stoneorwater/cubiomes-studio/releases)
[![Minecraft Java](https://img.shields.io/badge/Minecraft%20Java-Beta%201.7.3%20%E2%80%93%2026.1.2-a78bfa.svg)](profiles/)
[![Build](https://img.shields.io/github/actions/workflow/status/stoneorwater/cubiomes-studio/ci.yml?label=Windows%20CI)](https://github.com/stoneorwater/cubiomes-studio/actions)

**Cubiomes Studio** is a modern, offline **Minecraft: Java Edition** seed map viewer and high-speed seed finder built on [Cubitect/cubiomes](https://github.com/Cubitect/cubiomes). Powered by a multi-threaded **Rust + C/AVX2** compute engine and a **WebGL2** shaded-relief map renderer, it bundles the UI, engine, and all **44 version profiles** into a single ~**4 MB** portable Windows executable — extract and run.

---

## Showcase

| Overworld Shaded Relief, Custom Icons & Quad Seed Finder | The End Outer Islands (160 FPS · Gateways & End Ships) |
| :---: | :---: |
| ![Overworld Shaded Relief & Seed Finder](docs/screenshots/overworld-relief-finder.png) | ![The End Outer Islands, Gateways & End Ships](docs/screenshots/end-ships-gateways.png) |

| Grouped 37-Version / 44-Profile Picker (incl. Large Biomes) | 1:1 Lossless Proportional HD PNG & Pure Vector SVG Export |
| :---: | :---: |
| ![Grouped Version & Large Biomes Picker](docs/screenshots/versions-26-picker.png) | ![Uncompressed Proportional HD PNG & Vector SVG Export](docs/screenshots/hd-export-studio.png) |

---

## Quick Start

1. Download `CubiomesStudio-v1.1.0-win64-portable.zip` from **[Releases](https://github.com/stoneorwater/cubiomes-studio/releases)**.
2. Extract and double-click **`CubiomesStudio.exe`** to launch the standalone desktop window (no Node, Rust, or Python required).
3. Closing the window automatically pauses active searches, flushes progress to `%LOCALAPPDATA%\CubiomesStudio\studio.db`, and exits the local backend cleanly.

---

## Key Features

- **37 Java Versions · 44 World Profiles**
  - **2026 / 1.21.x**: `26.1.2`, `26.1.1`, `26.1`, `1.21.11`–`1.21.1` (including `1.21.4` Pale Garden)
  - **1.18 – 1.20**: `1.20.6`, `1.20.4`, `1.20.1`, `1.19.4`, `1.19.2`, `1.18.2`
  - **Beta 1.7.3 – 1.17.1**: `1.17.1`, `1.16.5`, `1.16.1`, `1.12.2`, `1.8.9`, `1.7.10`, `1.6.4`, `1.0.0`, `b1.8.1`, `b1.7.3`, and more
  - **7 Large Biomes presets**, switchable directly from the top version picker
- **WebGL2 Shaded-Relief Map & Progressive Loading**
  - Real-time directional hillshade, topographic contour lines, 6D multi-noise climate heatmaps, 3D Y-level slicing, and zero-refetch GPU biome highlighting (all 65 vanilla biomes + a dedicated hide/show biome variants toggle)
  - Coarse-first progressive loading with instant structure pins and bidirectional parent/child LOD fallback for flicker-free zooming
- **Handcrafted Vector Structure Icons & Variant Detection**
  - Covers Villages, Ancient Cities, Trial Chambers, Woodland Mansions, Ocean Monuments, Strongholds, Witch Huts, Mineshafts, Ruined Portals (with Giant variant), Large Iron/Copper Ore Veins (with estimated Y), End Gateways, and more
  - **Distinguishes End Cities with End Ships (golden Elytra badge) and Igloos with Basements (golden Ladder badge)**, plus 10 persistent custom icon waypoints per seed
- **High-Throughput Multi-Threaded Seed Finder**
  - One-click presets (Pale Garden Spawn, Cherry Village & Trials, Spawn Mushroom Island, Ancient City & Mansion, Quad Witch Hut) and card-based condition builder
  - Pure 48-bit integer pre-filtering + exact geometric corner pruning for structure clusters, SQLite WAL pause/resume, millisecond cancellation, and NDJSON / CSV export
- **Cartography Tools, Lossless HD Export & Settings Center**
  - Multi-point route distance ruler (total length, Nether 1:8 equivalent, Elytra time) and polygon area measurement (blocks², chunks, perimeter)
  - Region biome distribution & structure export (CSV / JSON / Markdown), plus native tile-stitched **lossless HD PNG (`1:1 / 1:2 / 1:4 / 1:8`, up to 8192×8192 px)** and **scalable vector SVG** map export
  - Dedicated Settings Center (⚙️): 6 themes (including Cartographic Light), FPS cap, up to 4 GB tile cache, workspace JSON backup/restore, and batch seed-list import

---

## Performance Highlights

Measured on Windows 11 x64 · Intel Core Ultra 7 270K Plus (24T / AVX2) · 32 GB DDR5. See [tile benchmarks](benchmarks/REPORT.zh-CN.md) and [seed-finder benchmarks](benchmarks/UPGRADE_REPORT.zh-CN.md) for full methodology and raw timings.

| Workload | Baseline / Scalar | Optimized / AVX2 | Speedup |
|---|---:|---:|---:|
| Temperature LOD 2 cold tile | 74.55 ms | **8.30 ms** | **9.0×** |
| Elevation LOD 2 cold tile | 74.22 ms | **22.64 ms** | **3.3×** |
| Warm tile HTTP P95 latency | — | **0.08–0.12 ms** | — |
| Quad Witch Hut (24T sustained) | 58.5K seeds/s | **23.76M seeds/s** | **406×** |
| Search pause / cancel latency | — | **4.3–4.7 ms** | — |

---

## Building from Source

Requires Windows x64 PowerShell, Python 3, Node.js, Git, Rust (`stable-x86_64-pc-windows-gnu`), and MinGW-w64 GCC:

```powershell
# Install build toolchains (requires Python 3)
.\scripts\install.ps1

# Build frontend, backend, and portable ZIP into dist-release/
.\scripts\package-release.ps1
```

CLI server usage (see `cubiomes-server.exe --help` for all options):

```powershell
# Headless / console server
.\backend\target\release\cubiomes-server.exe --bind 127.0.0.1:0 --interactive-workers 8 --tile-cache-mb 1024

# Local development server
.\scripts\start.ps1 --bind 127.0.0.1:18420 --no-auth-dev --static-dir frontend/dist --profiles-dir profiles
```

---

## License & Credits

- Released under the **[MIT License](LICENSE)**.
- Built on **[Cubitect/cubiomes](https://github.com/Cubitect/cubiomes)** (MIT License). See **[THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md)** for full upstream and dependency notices.

> Not an official Minecraft product. Not approved by or associated with Mojang or Microsoft.
