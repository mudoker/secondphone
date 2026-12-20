<div align="center">

# Second Phone

**Turn any spare phone, tablet, or browser device into a wireless Always-On StandBy desk clock, collapsible calendar, and real-time system monitor for Linux, macOS, and Windows.**

Self-hosted over local Wi-Fi as a containerized Go + React **PWA** using **~20 MB of host RAM** — runs in any modern browser with zero cloud, zero login, and zero subscription.

![Go](https://img.shields.io/badge/Go-1.27-0d0d12?style=for-the-badge&logo=go&logoColor=f5f4f0)
![React](https://img.shields.io/badge/React-19-0d0d12?style=for-the-badge&logo=react&logoColor=d8c39e)
![OS](https://img.shields.io/badge/OS-Linux_%7C_macOS_%7C_Windows-0d0d12?style=for-the-badge&labelColor=050507&color=d8c39e)
![Docker](https://img.shields.io/badge/Docker-Compose-0d0d12?style=for-the-badge&logo=docker&logoColor=f5f4f0)
![PWA](https://img.shields.io/badge/PWA-Any_Browser-0d0d12?style=for-the-badge&logo=pwa&logoColor=f5f4f0)
![RAM](https://img.shields.io/badge/Host_RAM-~20_MB-0d0d12?style=for-the-badge&labelColor=050507&color=d8c39e)
![License](https://img.shields.io/badge/License-MIT-0d0d12?style=for-the-badge&labelColor=050507)

<p>
  <a href="#live-preview-landscape--2x-oled-dark-mode">Preview</a> ·
  <a href="#key-highlights">Features</a> ·
  <a href="#system-architecture">Architecture</a> ·
  <a href="#3-stage-oled-screen--battery-protection">OLED Protection</a> ·
  <a href="#circular-swipe-cockpit-9-views">Views</a> ·
  <a href="#cross-platform-telemetry-linux-macos--windows-strategy-pattern">Cross-Platform</a> ·
  <a href="#quick-start-with-docker-fish">Quick Start</a> ·
  <a href="#faq">FAQ</a>
</p>

</div>

---

## Live Preview (Landscape · 2× OLED Dark Mode)

| StandBy Clock & Calendar | Admin Overview + Live Sparklines |
| :---: | :---: |
| ![Second Phone StandBy desk clock, collapsible month calendar, and live PC telemetry strip in OLED dark mode](docs/screenshots/desk.png) | ![Second Phone admin overview dashboard showing real-time CPU, RAM, GPU, and disk SVG sparklines in landscape mode](docs/screenshots/admin.png) |

| Core & CPU + 16 Threads | Memory Allocation & Dynamic Swap |
| :---: | :---: |
| ![Second Phone CPU telemetry screen with live area chart, load average, and 16-thread sparkline grid](docs/screenshots/telemetry-core.png) | ![Second Phone memory and swap telemetry displaying active RAM allocation breakdown and dynamically scaled swap graph](docs/screenshots/telemetry-memory.png) |

| Graphics & Dynamic VRAM | Apps & Workloads |
| :---: | :---: |
| ![Second Phone GPU telemetry monitor with live power draw, utilization, and auto-scaled VRAM chart](docs/screenshots/telemetry-gpu.png) | ![Second Phone Docker container and app workload monitor displaying live CPU, memory, and network usage](docs/screenshots/telemetry-apps.png) |

---

## Key Highlights

| Feature | Benefit |
| :--- | :--- |
| **Wireless Secondary Display (Any Device)** | Repurpose any spare phone, tablet, or browser-capable screen over local Wi-Fi as a landscape-first Always-On StandBy desk clock and server dashboard — no cables, no HDMI dummy plug. |
| **Real-Time 1s System Telemetry** | Live CPU per-thread sparklines, RAM/Swap breakdown, GPU power & VRAM, disk I/O, network bandwidth, Wi-Fi, thermals, fan RPM, battery, and Docker containers via in-memory SSE. |
| **Cross-Platform (Linux · macOS · Windows)** | Clean OS Strategy Pattern under `agent/telemetry/` with dedicated Linux, macOS, and Windows collectors, including native macOS `ioreg` fan speeds and smooth Windows EWMA load averages. |
| **3-Stage OLED Burn-In & Battery Protection** | Automatic full-brightness → dimmed AOD (pauses 1s SSE) → pure `#000000` OLED blackout with ±2px pixel shift and instant 1-tap wake (triple-tap toggles AOD). |
| **Ultra-Low ~20 MB Docker Footprint** | Multi-stage root `Dockerfile` + `docker-compose.yml` with `GOMEMLIMIT` caps and a 3-slide sliding-window DOM budget for smooth mobile browser performance. |

---

## System Architecture

![Second Phone system architecture diagram showing Go hub, cross-platform telemetry agent, SSE live stream, and browser StandBy PWA over local Wi-Fi](docs/diagrams/architecture.png)

---

## 3-Stage OLED Screen & Battery Protection

![Second Phone 3-stage OLED burn-in protection state machine showing awake, dimmed always-on display, and pure black screen-off modes](docs/diagrams/oled-power-states.png)

---

## Circular Swipe Cockpit (9 Views)

Every view is reachable by continuous 1:1 horizontal swipe (wrapping seamlessly from **Settings** back to **Clock**). A floating **Glassmorphism Clock FAB** returns to the timepiece in one tap.

| # | Slide | Route | Key Instruments | Live Window |
| :-: | :--- | :--- | :--- | :---: |
| `0` | **Clock** | `/desk` | StandBy Timepiece, Collapsible Calendar Icon & Centered Clock Mode, `Today` + Double-Tap Notes, Live Host Strip, 3-Stage AOD | `1s` / Auto-Sleep |
| `1` | **Admin** | `/` | CPU, Memory, GPU, Disk Tiles + Seeded SVG Sparklines, Load Avg, Net, Thermal, Battery | Synced (`RT`–`5m`) |
| `2` | **Core & CPU** | `/telemetry/core` | CPU Area Chart, Load Average, Per-Thread Live Sparkline Grid (`T0`–`Tn`) | `RT · 10s · 30s · 1m · 5m` |
| `3` | **Memory & Swap** | `/telemetry/memory` | Memory Usage, Active/Cache/Available Breakdown, Auto-Scaled Swap Chart | `RT · 10s · 30s · 1m · 5m` |
| `4` | **Network & Disk** | `/telemetry/io` | Bandwidth, Disk I/O & Usage, TCP Connections, Wi-Fi | `RT · 10s · 30s · 1m · 5m` |
| `5` | **Thermal & Power** | `/telemetry/thermal` | Temperatures, Fan RPM, Battery Telemetry | `RT · 10s · 30s · 1m · 5m` |
| `6` | **Graphics & GPU** | `/telemetry/gpu` | GPU Power Draw, Utilization, Auto-Scaled VRAM | `RT · 10s · 30s · 1m · 5m` |
| `7` | **Apps & Workloads** | `/telemetry/apps` | Live App CPU/RAM Usage Bars, Container CPU/Memory/Net Charts | `RT · 10s · 30s · 1m · 5m` |
| `8` | **Settings** | `/settings` | Units, Preferences, Alerts & System Config | — |

---

## Cross-Platform Telemetry (Linux, macOS & Windows Strategy Pattern)

Platform-specific host telemetry is isolated behind the `telemetry.Strategy` interface in [`agent/telemetry/strategy.go`](agent/telemetry/strategy.go) with build-tagged default selection:

| Platform | Strategy File | Host & CPU | Load Avg | Swap / Pagefile | TCP / Disk I/O | Fans & Sensors | Docker Host Info |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :---: |
| **Linux** | [`agent/telemetry/linux.go`](agent/telemetry/linux.go) | `/etc/os-release`, `/proc/cpuinfo` fallback, x86 sockets, excludes guest CPU | Native `load.Avg()` | `VirtualMemory` (`/proc/meminfo`) | `/proc/self` fast TCP, 32-bit I/O wraparound, `/sysroot` immutable root | sysfs hwmon + optional GPU shadow | Host |
| **macOS** | [`agent/telemetry/macos.go`](agent/telemetry/macos.go) | `macOS <ver>`, `sysctl` brand string & packages | Native `load.Avg()` | `SwapMemory` fallback | Standard TCP, 64-bit I/O delta, `/` root | `ioreg` `AppleSMCFan` RPM + UTF-8 sensor guard | Ignored (VM) |
| **Windows** | [`agent/telemetry/windows.go`](agent/telemetry/windows.go) | Strips `Microsoft `, package count | 1m/5m/15m EWMA from CPU% × threads | `SwapMemory` pagefile fallback | Standard TCP, 64-bit I/O delta, `SystemDrive` (`C:`) | LHM helper (`LHM=true`) | Ignored (VM) |

---

## Footprint & Performance

| Metric | Target / Measured | Mechanism |
| :--- | :---: | :--- |
| **Host RAM (Hub + Agent)** | **~20 MB** | Docker `mem_limit: 96m` + `GOMEMLIMIT` (`64MiB` / `48MiB`) |
| **Browser DOM Budget** | **3 slides max** | Sliding-window mount (active + immediate neighbors) |
| **Realtime Telemetry** | **1s SSE** | In-memory `rt_metrics` (zero SQLite writes) |
| **Dimmed Wi-Fi Power** | **~90% lower** | Auto-pauses 1s SSE & seconds after 45s idle |
| **OLED Blackout** | **0 mW pixels** | Pure `#000000` capture overlay after 5m idle (1-tap wake) |

---

## Quick Start with Docker (`fish`)

```fish
# 1. Configure local .env
cp .env.example .env

# 2. Build and start Hub + Local Agent containers
docker compose up -d --build

# 3. Check container health and logs
docker compose ps
docker compose logs -f
```

### Container Lifecycle (`fish`)

```fish
# Restart after updating .env
docker compose up -d

# Stop and remove containers (preserves ./beszel_data)
docker compose down

# Check live RAM footprint
docker stats --no-stream second-phone-hub second-phone-agent
```

### Native macOS & Windows Agents (`fish`)

```fish
# Build macOS agent (Apple Silicon or Intel)
env GOOS=darwin GOARCH=arm64 go build -o build/second-phone-agent_darwin_arm64 ./internal/cmd/agent

# Build Windows agent (requires .NET SDK for optional LHM hardware sensors)
make OS=windows ARCH=amd64 build-agent
```

Open `http://<your-lan-ip>:8090/desk` in any browser on your spare phone, tablet, or secondary screen (same Wi-Fi) → **Add to Home Screen / Install App** for fullscreen PWA mode → tap once on the Clock to arm keep-awake.

---

## FAQ

<details>
<summary><strong>How do I turn a spare phone or tablet into a wireless PC system monitor?</strong></summary>

Start the Second Phone Docker Compose stack on your host, then open `http://<your-lan-ip>:8090/desk` in any browser on a phone, tablet, or secondary screen connected to the same Wi-Fi network. Add it to your Home Screen or install it as a PWA for fullscreen landscape StandBy mode and tap once to arm Always-On Display.
</details>

<details>
<summary><strong>Does Second Phone support macOS and Windows hosts as well as Linux?</strong></summary>

Yes. Host telemetry uses a modular Strategy Pattern under `agent/telemetry/` with dedicated collectors for **Linux**, **macOS**, and **Windows** (plus a Unix fallback). On macOS and Windows, Docker Desktop VM totals are automatically ignored in favor of real host metrics.
</details>

<details>
<summary><strong>How does Always-On Display prevent OLED burn-in?</strong></summary>

After 45 seconds of inactivity, the display dims and pauses 1s SSE polling to save battery and Wi-Fi radio power. A subtle ±2px pixel shift runs every 3 minutes, and after 5 minutes it enters a pure `#000000` OLED blackout layer that wakes instantly on a single tap. Triple-tap the clock background (or tap the AOD badge) to toggle AOD anytime.
</details>

<details>
<summary><strong>Does it require an account, cloud server, or subscription?</strong></summary>

No. Second Phone runs entirely on your local LAN with no login flow, no external telemetry, and no cloud dependency. Calendar notes and UI preferences (like collapsed calendar, time window, and AOD state) are stored locally on the device.
</details>

---

## Acknowledgements

Built on top of [**Beszel**](https://github.com/henrygd/beszel) by [Henry GD](https://github.com/henrygd) and [PocketBase](https://pocketbase.io). Second Phone reuses Beszel's Go hub, monitoring agent core, and telemetry pipeline while adding a containerized Docker Compose workflow, a cross-platform `agent/telemetry/` Strategy Pattern layer, and a horizontal-first Always-On StandBy display and swipeable telemetry cockpit. Icons by [Lucide](https://lucide.dev/).

MIT License — see [LICENSE](LICENSE).
