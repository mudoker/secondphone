<div align="center">

# Second Phone

**Quiet-luxury Always-On StandBy Display & Live Linux Telemetry Cockpit for iPhone**

![Go](https://img.shields.io/badge/Go-1.27-0d0d12?style=for-the-badge&logo=go&logoColor=f5f4f0)
![React](https://img.shields.io/badge/React-19-0d0d12?style=for-the-badge&logo=react&logoColor=d8c39e)
![iOS PWA](https://img.shields.io/badge/iOS_PWA-Landscape_First-0d0d12?style=for-the-badge&logo=apple&logoColor=f5f4f0)
![RAM](https://img.shields.io/badge/Host_RAM-~44_MB-0d0d12?style=for-the-badge&labelColor=050507&color=d8c39e)
![License](https://img.shields.io/badge/License-MIT-0d0d12?style=for-the-badge&labelColor=050507)

</div>

---

## Live Preview (iPhone Landscape · 2× OLED Dark)

| StandBy Clock & Calendar | Admin Overview + Live Sparklines |
| :---: | :---: |
| ![StandBy Desk](docs/screenshots/desk.png) | ![Admin Overview](docs/screenshots/admin.png) |

| Core & CPU + 16 Threads | Memory Allocation & Dynamic Swap |
| :---: | :---: |
| ![Core & CPU](docs/screenshots/telemetry-core.png) | ![Memory & Swap](docs/screenshots/telemetry-memory.png) |

| Graphics & Dynamic VRAM | Apps & Workloads |
| :---: | :---: |
| ![GPU Telemetry](docs/screenshots/telemetry-gpu.png) | ![Apps & Workloads](docs/screenshots/telemetry-apps.png) |

---

## System Architecture

![Second Phone System Architecture](docs/diagrams/architecture.png)

---

## 3-Stage OLED Screen & Battery Protection

![3-Stage OLED Screen Protection](docs/diagrams/oled-power-states.png)

---

## Circular Swipe Carousel

Every page is reachable by continuous 1:1 horizontal swipe (wrapping seamlessly from the last slide back to **Clock**). A floating **Glassmorphism Clock FAB** returns to the timepiece in one tap.

| # | Slide | Route | Key Instruments | Live Window |
| :-: | :--- | :--- | :--- | :---: |
| `0` | **Clock** | `/desk` | StandBy Timepiece, Month Calendar (`Today` + Double-Tap Notes), Live Host Strip, 3-Stage AOD | `1s` / Auto-Sleep |
| `1` | **Admin** | `/` | CPU, Memory, GPU, Disk Tiles + Seeded SVG Sparklines, Load Avg, Net, Thermal, Battery | Synced (`RT`–`5m`) |
| `2` | **Core & CPU** | `/telemetry/core` | CPU Area Chart, Load Average, Per-Thread Live Sparkline Grid (`T0`–`Tn`) | `RT · 10s · 30s · 1m · 5m` |
| `3` | **Memory & Swap** | `/telemetry/memory` | Memory Usage, Active/Cache/Available Breakdown, Auto-Scaled Swap Chart | `RT · 10s · 30s · 1m · 5m` |
| `4` | **Network & Disk** | `/telemetry/io` | Bandwidth, Disk I/O & Usage, TCP Connections, Wi-Fi | `RT · 10s · 30s · 1m · 5m` |
| `5` | **Thermal & Power** | `/telemetry/thermal` | Temperatures, Fan RPM, Battery Telemetry | `RT · 10s · 30s · 1m · 5m` |
| `6` | **Graphics & GPU** | `/telemetry/gpu` | GPU Power Draw, Utilization, Auto-Scaled VRAM | `RT · 10s · 30s · 1m · 5m` |
| `7` | **Apps & Workloads** | `/telemetry/apps` | Live App CPU/RAM Usage Bars, Container CPU/Memory/Net Charts | `RT · 10s · 30s · 1m · 5m` |
| `8` | **Settings** | `/settings` | Units, Preferences, Alerts & System Config | — |

---

## Footprint & Performance

| Metric | Target / Measured | Mechanism |
| :--- | :---: | :--- |
| **Host RAM (Hub + Agent)** | **~44 MB** | `GOMEMLIMIT=64MiB` (hub) + `48MiB` (agent) |
| **Safari DOM Budget** | **3 slides max** | Sliding-window mount (active + immediate neighbors) |
| **Realtime Telemetry** | **1s SSE** | In-memory `rt_metrics` (zero SQLite writes) |
| **Dimmed Wi-Fi Power** | **~90% lower** | Auto-pauses 1s SSE & seconds after 45s idle |
| **OLED Blackout** | **0 mW pixels** | Pure `#000000` capture overlay after 5m idle (1-tap wake) |

---

## Quick Start (`fish`)

```fish
# 1. Configure local .env
cp .env.example .env

# 2. Build Go Hub & Agent (embeds frontend)
make build

# 3. Run in foreground, OR install as a permanent background systemd user service:
fish scripts/start.fish
```

### Always-On Background Service (`systemd --user`)

```fish
systemctl --user enable --now second-phone.service
systemctl --user status second-phone.service
```

Open `http://<your-lan-ip>:8090/desk` on your iPhone (same Wi-Fi) → **Share → Add to Home Screen** → tap once on the Clock to arm iOS keep-awake.

---

## Acknowledgements

Built on top of [**Beszel**](https://github.com/henrygd/beszel) by [Henry GD](https://github.com/henrygd) and [PocketBase](https://pocketbase.io). Second Phone reuses Beszel's Go hub, local monitoring agent, and telemetry pipeline while redesigning the interface as a horizontal-first Always-On StandBy display and swipeable telemetry cockpit. Icons by [Lucide](https://lucide.dev/).

MIT License — see [LICENSE](LICENSE).
