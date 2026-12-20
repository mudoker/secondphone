<div align="center">

# Second Phone

**Turn any spare phone, tablet, or browser device into a wireless Always-On StandBy desk clock, collapsible calendar, and real-time system monitor for Linux, macOS, and Windows.**

Give your spare screen a second life on your desk — instant 1-second live telemetry, built-in OLED burn-in protection, and a **~20 MB** host footprint over local Wi-Fi. Zero cloud, zero accounts, zero subscriptions.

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
  <a href="#supported-platforms">Platforms</a> ·
  <a href="#installation">Installation</a> ·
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
| **Any Screen, Zero Cables** | Repurpose any spare phone, tablet, or browser display over local Wi-Fi as a sleek StandBy clock and live PC dashboard — no cables, no HDMI dummy plugs, no app-store hoops. |
| **Instant 1-Second Live Telemetry** | Track per-thread CPU load, RAM & swap allocation, GPU power & VRAM, disk I/O, network speed, Wi-Fi, thermals, fan RPM, battery, and running containers in real time. |
| **Works on Linux, macOS & Windows** | Monitor a gaming PC, MacBook, or Linux workstation seamlessly with accurate host hardware stats — never confused by Docker Desktop VMs. |
| **24/7 Desk-Safe (OLED & Battery Protection)** | Automatically dims after 45s idle, shifts pixels subtly to guard against burn-in, sleeps to pure black after 5 minutes, and wakes in a single tap. |
| **Whisper-Light on Host & Device** | Uses ~20 MB of host RAM and stays fluid even on older phones without draining battery or cluttering your desk. |
| **Private & Local-First** | Runs 100% on your local network with no login, no external servers, and calendar notes kept privately on your device. |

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
| `1` | **Admin** | `/` | CPU, Memory, GPU, Disk Tiles + Live Sparklines, Load Avg, Net, Thermal, Battery | Synced (`RT`–`5m`) |
| `2` | **Core & CPU** | `/telemetry/core` | CPU Area Chart, Load Average, Per-Thread Live Sparkline Grid (`T0`–`Tn`) | `RT · 10s · 30s · 1m · 5m` |
| `3` | **Memory & Swap** | `/telemetry/memory` | Memory Usage, Active/Cache/Available Breakdown, Auto-Scaled Swap Chart | `RT · 10s · 30s · 1m · 5m` |
| `4` | **Network & Disk** | `/telemetry/io` | Bandwidth, Disk I/O & Usage, TCP Connections, Wi-Fi | `RT · 10s · 30s · 1m · 5m` |
| `5` | **Thermal & Power** | `/telemetry/thermal` | Temperatures, Fan RPM, Battery Telemetry | `RT · 10s · 30s · 1m · 5m` |
| `6` | **Graphics & GPU** | `/telemetry/gpu` | GPU Power Draw, Utilization, Auto-Scaled VRAM | `RT · 10s · 30s · 1m · 5m` |
| `7` | **Apps & Workloads** | `/telemetry/apps` | Live App CPU/RAM Usage Bars, Container CPU/Memory/Net Charts | `RT · 10s · 30s · 1m · 5m` |
| `8` | **Settings** | `/settings` | Units, Preferences, Alerts & System Config | — |

---

## Supported Platforms

Monitor any desktop, laptop, or home server — Second Phone automatically reports real host hardware stats on every major OS.

| Platform | CPU & Load | Memory & Swap | GPU & VRAM | Thermals & Fans | Disk, Network & Wi-Fi | Battery & Containers |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Linux** | All threads & load avg | RAM & swap breakdown | AMD & NVIDIA | Full sensor & fan RPM | Fast I/O, TCP, Wi-Fi | Yes (ignores idle noise) |
| **macOS** | All threads & load avg | RAM & swap breakdown | Apple Silicon (optional `macmon`) | Sensors & fan RPM (when present) | Full I/O, TCP, Wi-Fi | Yes (real Mac stats, not VM) |
| **Windows** | All threads & smooth load | RAM & pagefile usage | NVIDIA & supported GPUs | Optional LibreHardwareMonitor | Full I/O, TCP, Wi-Fi | Yes (real PC stats, not VM) |

---

## Footprint & Performance

| Metric | Measured | Why It Matters |
| :--- | :---: | :--- |
| **Host RAM** | **~20 MB** | Zero noticeable impact on games, builds, or background workloads |
| **Smooth Responsiveness** | **120fps swipe** | Stays silky smooth even on older spare phones and tablets |
| **Live Refresh Rate** | **1 second** | Instant real-time charts with zero unnecessary disk wear |
| **Idle Battery Draw** | **Dramatically lower** | Auto-pauses live streaming and seconds after 45s idle |
| **Sleep Mode Pixels** | **0 mW (pure black)** | Protects OLED screens all day and wakes in a single tap |

---

## Installation

### Prerequisites

| Method | Requirements | Best For |
| :--- | :--- | :--- |
| **Docker Compose (Recommended)** | Docker Engine 24+ & Compose v2 | Linux hosts (auto-starts Hub + Agent with ~20 MB RAM cap) |
| **Native Build** | Go `1.27+`, Bun (or Node `20+`) | macOS, Windows, or bare-metal Linux without Docker |

### 1. Clone & Configure (`.env`)

```fish
git clone https://github.com/mudoker/secondphone.git
cd secondphone
cp .env.example .env
```

| Variable | Default | Description |
| :--- | :---: | :--- |
| `HUB_HOST` | `0.0.0.0` | Interface the web hub binds to (`0.0.0.0` allows LAN access) |
| `HUB_PORT` | `8090` | HTTP port for `/desk` StandBy view and admin API |
| `SYSTEM_NAME` | Host OS name | Label displayed for the auto-registered host |
| `AGENT_HOST` | `127.0.0.1` | Address the local telemetry agent listens on |
| `AGENT_PORT` | `45876` | SSH telemetry port between hub and agent |

### 2. Start the Host Stack

#### Option A — Docker Compose (Recommended · Linux)

```fish
# Build and start Hub + Local Agent containers in the background
docker compose up -d --build

# Verify both containers are healthy
docker compose ps

# Check live RAM footprint (~20 MB combined)
docker stats --no-stream second-phone-hub second-phone-agent
```

> **Non-NVIDIA hosts:** `docker-compose.yml` mounts `/usr/lib/libnvidia-ml.so.1` and `/dev/nvidia*` for NVIDIA NVML telemetry. If your host uses AMD or Intel graphics only, remove those lines from the `agent` service before running `docker compose up -d --build`.

**Everyday Container Lifecycle (`fish`):**

```fish
# Follow live logs
docker compose logs -f

# Apply .env changes
docker compose up -d

# Update to the latest commit
git pull
docker compose up -d --build

# Stop containers (preserves ./beszel_data)
docker compose down
```

<details>
<summary><strong>Option B — Native macOS (Apple Silicon & Intel)</strong></summary>

```fish
# 1. Build Hub (embeds web UI) and native macOS agent
make build

# 2. Start the Hub in the background
set -lx GOMEMLIMIT 64MiB
./build/beszel_darwin_(go env GOARCH) serve --http 0.0.0.0:8090 --dir ./beszel_data &

# 3. Fetch the Hub's public key and launch the macOS agent
set -l pub_key (curl -sf http://127.0.0.1:8090/api/beszel/info | sed -n 's/.*"key":"\([^"]*\)".*/\1/p')
set -lx GOMEMLIMIT 48MiB
set -lx KEY "$pub_key"
set -lx LISTEN 127.0.0.1:45876
./build/beszel-agent_darwin_(go env GOARCH)
```

- Reports real Mac CPU, RAM, disk, swap, and fan stats automatically (not Docker Desktop VM numbers).
- For Apple Silicon GPU power metrics, install [`macmon`](https://github.com/vladkens/macmon) or run the agent with `sudo`.

</details>

<details>
<summary><strong>Option C — Native Windows (PowerShell)</strong></summary>

```powershell
# 1. Build Hub (embeds web UI) and Windows agent (.NET SDK required for optional LHM sensors)
make OS=windows ARCH=amd64 build

# 2. Start the Hub in a terminal (or background job)
$env:GOMEMLIMIT = "64MiB"
Start-Process .\build\beszel_windows_amd64.exe -ArgumentList "serve --http 0.0.0.0:8090 --dir .\beszel_data"

# 3. Fetch the Hub's public key and launch the Windows agent
$info = Invoke-RestMethod http://127.0.0.1:8090/api/beszel/info
$env:GOMEMLIMIT = "48MiB"
$env:KEY = $info.key
$env:LISTEN = "127.0.0.1:45876"
# Optional: enable LibreHardwareMonitor fan/temperature sensors (requires Administrator)
# $env:LHM = "true"
.\build\beszel-agent_windows_amd64.exe
```

- Reports real Windows PC CPU, RAM, pagefile, disk, and smooth load stats automatically (not Docker Desktop VM numbers).

</details>

### 3. Connect Any Device (PWA Setup)

1. **Find your host's local LAN IP:**

   | Host OS | Command |
   | :--- | :--- |
   | **Linux** (`fish`) | `ip -4 -brief addr show \| awk '$1 != "lo" && $2 == "UP" { split($3, a, "/"); print a[1]; exit }'` |
   | **macOS** | `ipconfig getifaddr en0` |
   | **Windows** (PowerShell) | `(Get-NetIPAddress -AddressFamily IPv4 -InterfaceAlias "Wi-Fi*","Ethernet*").IPAddress` |

2. **Open on your secondary screen** (same Wi-Fi / LAN):
   `http://<your-lan-ip>:8090/desk`

3. **Install as a fullscreen PWA:**
   - **Mobile browsers:** Share / Menu → **Add to Home Screen** (or **Install App**).
   - **Desktop / tablet browsers:** Click the **Install** icon in the address bar.

4. **Quick controls:**
   - **Tap once** on the Clock to arm Always-On Display (prevents screen lock).
   - **Triple-tap** the clock background (or tap the **AOD badge**) to toggle AOD on/off.
   - **Tap the Calendar icon** in the top bar (or the collapse icon in the calendar header) to hide the calendar and center the timepiece.
   - **Swipe left/right** anywhere to glide across all 9 views; tap the floating **Clock FAB** to jump straight back to `/desk`.

### 4. Troubleshooting

| Symptom | Fix |
| :--- | :--- |
| Cannot open `http://<lan-ip>:8090/desk` from another device | Allow TCP `8090` in your firewall (`sudo ufw allow 8090/tcp`, `sudo firewall-cmd --add-port=8090/tcp --permanent && sudo firewall-cmd --reload`, or Windows Defender Inbound Rule). |
| Docker fails on `/dev/nvidia0` or `libnvidia-ml.so.1` | Remove the NVIDIA volume & `devices:` entries in `docker-compose.yml` on non-NVIDIA hosts, then run `docker compose up -d --build`. |
| Host shows `offline` on `/desk` or Admin | Confirm the agent is running (`docker compose logs -f agent`), `HUB_PORT` matches `8090`, and port `45876` is listening on `AGENT_HOST`. |
| Want a fresh local database | Stop the stack (`docker compose down`), remove `./beszel_data`, and start again (`docker compose up -d`). |

---

## FAQ

<details>
<summary><strong>How do I turn a spare phone or tablet into a wireless PC system monitor?</strong></summary>

Start the Second Phone Docker Compose stack on your host, then open `http://<your-lan-ip>:8090/desk` in any browser on a phone, tablet, or secondary screen connected to the same Wi-Fi network. Add it to your Home Screen or install it as a PWA for fullscreen landscape StandBy mode and tap once to arm Always-On Display.
</details>

<details>
<summary><strong>Does Second Phone support macOS and Windows hosts as well as Linux?</strong></summary>

Yes. You can monitor Linux workstations, Macs, and Windows PCs out of the box with accurate real-world host metrics — even when Docker Desktop is installed.
</details>

<details>
<summary><strong>How does Always-On Display prevent OLED burn-in?</strong></summary>

After 45 seconds of inactivity, the screen dims and pauses live updates to stay cool and save battery. A subtle pixel shift runs every 3 minutes, and after 5 minutes it switches to pure black so OLED pixels draw zero power — waking instantly on a single tap. Triple-tap the clock background (or tap the AOD badge) to toggle Always-On Display anytime.
</details>

<details>
<summary><strong>Does it require an account, cloud server, or subscription?</strong></summary>

No. Second Phone runs entirely on your local LAN with no login flow, no external telemetry, and no cloud dependency. Calendar notes and UI preferences (like collapsed calendar, time window, and AOD state) are stored locally on the device.
</details>

---

## Acknowledgements

Built on top of [**Beszel**](https://github.com/henrygd/beszel) by [Henry GD](https://github.com/henrygd) and [PocketBase](https://pocketbase.io), with icons by [Lucide](https://lucide.dev/). Second Phone adds a containerized Docker Compose workflow, cross-platform Linux/macOS/Windows host monitoring, and a landscape-first Always-On StandBy display and swipeable telemetry dashboard.

MIT License — see [LICENSE](LICENSE).
