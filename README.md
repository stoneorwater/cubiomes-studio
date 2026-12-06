# Cubiomes Studio

[![License: MIT](https://img.shields.io/badge/License-MIT-34d399.svg)](LICENSE)
[![Release](https://img.shields.io/github/v/release/stoneorwater/cubiomes-studio?color=38bdf8)](https://github.com/stoneorwater/cubiomes-studio/releases)
[![Minecraft Java](https://img.shields.io/badge/Minecraft%20Java-Beta%201.7.3%20%E2%80%93%2026.1.2-a78bfa.svg)](profiles/)
[![Build](https://img.shields.io/github/actions/workflow/status/stoneorwater/cubiomes-studio/ci.yml?label=Windows%20CI)](https://github.com/stoneorwater/cubiomes-studio/actions)

**Cubiomes Studio** 是一款现代化的离线 Minecraft Java 版种子地图查看器与高速寻种工具。基于 [Cubitect/cubiomes](https://github.com/Cubitect/cubiomes) 核心，采用 **Rust + C/AVX2** 多线程计算引擎与 **WebGL2** 立体浮雕地图渲染，前端、引擎与全部 **44 个版本配置** 打包为一个约 **4 MB** 的 Windows 单文件绿色版 EXE，解压即用。

> **English** — An offline Minecraft: Java Edition seed map viewer & high-speed seed finder supporting **37 versions (Beta 1.7.3 – 26.1.2) / 44 profiles** including 7 Large Biomes presets, built with Rust + C/AVX2 + WebGL2 and shipped as a ~4 MB portable Windows executable.

---

## 界面预览

| 主世界立体浮雕、手绘图标与千万级四联寻种 | 末地外岛（160 FPS · 折跃门 & 含船鞘翅标识） |
| :---: | :---: |
| ![Overworld Shaded Relief & Seed Finder](docs/screenshots/overworld-relief-finder.png) | ![The End Outer Islands, Gateways & End Ships](docs/screenshots/end-ships-gateways.png) |

| 全时代 37 版本 / 44 配置分组切换（含大型生物群系） | 1:1 无损按比例高清 PNG & 纯矢量 SVG 导出 |
| :---: | :---: |
| ![Grouped Version & Large Biomes Picker](docs/screenshots/versions-26-picker.png) | ![Uncompressed Proportional HD PNG & Vector SVG Export](docs/screenshots/hd-export-studio.png) |

---

## 快速开始

1. 前往 **[Releases](https://github.com/stoneorwater/cubiomes-studio/releases)** 下载 `CubiomesStudio-v1.1.0-win64-portable.zip`。
2. 解压后双击 **`CubiomesStudio.exe`** 即可打开独立桌面窗口（无需安装 Node、Rust 或 Python）。
3. 关闭窗口时自动暂停寻种、保存进度并退出后台进程；任务数据库保存在 `%LOCALAPPDATA%\CubiomesStudio\studio.db`。

---

## 主要功能

- **37 个 Java 版本 · 44 个世界配置**
  - **2026 / 1.21.x**：`26.1.2`、`26.1.1`、`26.1`、`1.21.11`–`1.21.1`（含 1.21.4 苍白花园）
  - **1.18 – 1.20**：`1.20.6`、`1.20.4`、`1.20.1`、`1.19.4`、`1.19.2`、`1.18.2`
  - **Beta 1.7.3 – 1.17.1**：`1.17.1`、`1.16.5`、`1.16.1`、`1.12.2`、`1.8.9`、`1.7.10`、`1.6.4`、`1.0.0`、`b1.8.1`、`b1.7.3` 等
  - **7 个大型生物群系（Large Biomes）预设**，顶部一键切换
- **WebGL2 立体浮雕地图 & 丝滑加载**
  - 实时法线光照浮雕、等高线、六维气候热力图、3D Y 轴高度切片、零重拉瓦片 GPU 群系高亮（完整 65 原版群系，支持一键隐藏/显示变种群系）
  - 粗模优先渐进加载 + 标点即显 + 双向父子 LOD 无闪烁缩放
- **手绘矢量结构图标 & 变体区分**
  - 支持村庄、远古城市、试炼密室、林地府邸、海底神殿、要塞、女巫小屋、废弃矿井、废弃传送门（含巨型）、大型铁/铜矿脉、末地折跃门等
  - **自动区分含船末地城（金边鞘翅图标）与含地下室雪屋（金边木梯图标）**，支持 10 款自定义图标标点持久化保存
- **高速多线程寻种器**
  - 内置热门一键模板（苍白花园开局、樱花村庄+试炼密室、出生点蘑菇岛、远古城市+林地府邸、四联女巫小屋）与卡片式条件组合
  - 48 位纯整数预筛 + 四联几何剪枝，支持 SQLite 断点续跑、毫秒级暂停/取消与 NDJSON / CSV 导出
- **测绘工具、高清导出与设置中心**
  - 多路径点折线测距（总路程 / 下界 1:8 / 鞘翅耗时）、多边形面积测量（方块² / 区块数 / 周长）
  - 区域群系占比与结构清单导出（CSV / JSON / Markdown），以及按 `1:1 / 1:2 / 1:4 / 1:8` 直接拼接原生瓦片的**无损高清 PNG（最高 8192×8192）**与**纯矢量 SVG**
  - 独立设置中心（⚙️）：6 套主题配色（含浅色模式）、帧率上限、最高 4 GB 瓦片缓存、进度 JSON 备份恢复与批量导入种子列表

---

## 性能实测

实测平台：Windows 11 x64 · Intel Core Ultra 7 270K Plus (24T / AVX2) · 32 GB DDR5。详细数据见 [瓦片基准](benchmarks/REPORT.zh-CN.md) 与 [寻种基准](benchmarks/UPGRADE_REPORT.zh-CN.md)。

| 测试项 | 优化前 / 标量 | 优化后 / AVX2 | 提速 |
|---|---:|---:|---:|
| 温度层 LOD 2 冷瓦片 | 74.55 ms | **8.30 ms** | **9.0×** |
| 高程层 LOD 2 冷瓦片 | 74.22 ms | **22.64 ms** | **3.3×** |
| 热缓存瓦片 HTTP P95 | — | **0.08–0.12 ms** | — |
| 四联女巫小屋（24T 持续吞吐） | 58.5K seeds/s | **23.76M seeds/s** | **406×** |
| 搜索暂停 / 取消响应 | — | **4.3–4.7 ms** | — |

---

## 从源码构建

需要 Windows x64 PowerShell、Python 3、Node.js、Git、Rust (`stable-x86_64-pc-windows-gnu`) 与 MinGW-w64 GCC：

```powershell
# 安装编译工具链（Python 需已安装）
.\scripts\install.ps1

# 一键编译前后端并打包便携 ZIP 至 dist-release/
.\scripts\package-release.ps1
```

命令行启动参数示例（更多见 `cubiomes-server.exe --help`）：

```powershell
# 服务端模式
.\backend\target\release\cubiomes-server.exe --bind 127.0.0.1:0 --interactive-workers 8 --tile-cache-mb 1024

# 本地开发联调
.\scripts\start.ps1 --bind 127.0.0.1:18420 --no-auth-dev --static-dir frontend/dist --profiles-dir profiles
```

---

## 开源许可与致谢

- 本项目基于 **[MIT License](LICENSE)** 开源。
- 核心世界生成与结构算法基于 **[Cubitect/cubiomes](https://github.com/Cubitect/cubiomes)**（MIT License），完整第三方许可清单见 **[THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md)**。

> Not an official Minecraft product. Not approved by or associated with Mojang or Microsoft.
