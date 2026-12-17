# Second Phone

Turn an iPhone (or any phone/tablet) on your desk into a quiet-luxury, ultra-low-RAM, battery-friendly **Always-On StandBy Display & Live Linux Telemetry Monitor** over local Wi-Fi — powered by a single Go hub + agent binary.

## Preview (iPhone Landscape · OLED Dark)

| StandBy Clock & Calendar (`/desk`) | Admin Overview (`/`) |
| :---: | :---: |
| ![StandBy Clock & Calendar](docs/screenshots/desk.png) | ![Admin Overview](docs/screenshots/admin.png) |

| Core & CPU Telemetry (`/telemetry/core`) | Apps & Workloads (`/telemetry/apps`) |
| :---: | :---: |
| ![Core & CPU Telemetry](docs/screenshots/telemetry-core.png) | ![Apps & Workloads](docs/screenshots/telemetry-apps.png) |

## Highlights

- **Continuous Circular Swipe Navigation (No Nav Clutter):**
  - Velocity-preserving, critically damped spring carousel with zero outer page scroll:
    `Clock` ↔ `Admin` ↔ `Core & CPU` ↔ `Memory & Swap` ↔ `Network & Disk` ↔ `Thermal & Power` ↔ `Graphics & GPU` ↔ `Apps & Workloads` ↔ `Settings` → wraps seamlessly back to `Clock`.
  - Floating **Glassmorphism Clock FAB** on every non-clock page for one-tap return to the timepiece.
- **StandBy Desk (`/desk`):**
  - True edge-to-edge OLED black (`#000000`) monochrome aesthetic with warm ivory typography and a single champagne accent (`#d8c39e`) plus Night Crimson mode.
  - **Interactive Month Calendar & Day Notes:** Swipe between months, tap **Today** to jump back, and **double-tap any day** to open its slide-over notes drawer (`localStorage`).
  - **3-Stage OLED Screen Protection:** Full brightness (0–45s) → dimmed OLED AOD (45s–5m, seconds & 1s SSE paused so iPhone Wi-Fi enters deep power-save) → pure `#000000` OLED blackout (5m+) while keeping iOS awake so a single tap wakes straight back to the page instead of the Lock Screen.
  - **iOS Keep-Awake over LAN HTTP:** Uses Screen Wake Lock API on HTTPS and automatically falls back to a 30s 1fps silent-AAC baseline video loop on plain local Wi-Fi HTTP.
- **Admin Overview & Dedicated Telemetry Slides:**
  - Live in-memory `rt_metrics` streaming (~2s updates with zero SQLite writes) and lightweight inline SVG sparklines beside CPU, Memory, GPU, and Disk.
  - Table-free visual telemetry cockpit covering CPU, Load Average, Memory, Swap, Bandwidth, Disk I/O, TCP, Wi-Fi, Temperatures, Fans, Battery, GPU, and live per-app CPU/RAM usage bars.
- **Zero Auth & Auto-Reloading PWA:**
  - Instant local LAN access with automatic local host registration and zero login prompts.
  - `Cache-Control: no-store` HTML delivery and automatic bundle-hash update detection for iOS Home Screen PWAs.
- **Ultra-Low Footprint:**
  - Sliding 3-slide DOM window in Safari + `GOMEMLIMIT` caps (`64 MiB` hub / `48 MiB` agent) for minimal RAM and battery draw.

## Quick Start (Linux / Fish)

1. **Configure `.env`** (copy from `.env.example` if needed):
   ```fish
   cp .env.example .env
   ```
   ```env
   HUB_HOST=0.0.0.0
   HUB_PORT=8090
   SYSTEM_NAME=Arch Linux
   AGENT_HOST=127.0.0.1
   AGENT_PORT=45876
   ```

2. **Build the Hub & Agent binaries:**
   ```fish
   make build
   ```

3. **Launch both Hub & Local Agent together:**
   ```fish
   fish scripts/start.fish
   ```
   This automatically registers your local Linux machine, starts the Hub, connects the local Agent, and prints your local Wi-Fi URLs:
   - **iPhone StandBy Desk:** `http://<your-lan-ip>:8090/desk`
   - **Admin Overview:** `http://<your-lan-ip>:8090/`

4. **On your iPhone (same Wi-Fi):**
   - Open `http://<your-lan-ip>:8090/desk` in Safari.
   - Tap **Share → Add to Home Screen** for a full-screen, landscape standalone experience.
   - Tap once on the Clock screen to arm iOS keep-awake.
   - *(Optional)* To access from outside your home Wi-Fi, connect both devices via [Tailscale](https://tailscale.com/).

## Acknowledgements

This project is built on top of [**Beszel**](https://github.com/henrygd/beszel) by [Henry GD](https://github.com/henrygd), a lightweight, open-source server monitoring hub and agent powered by [PocketBase](https://pocketbase.io). Second Phone reuses Beszel's Go hub, agent, metric collection, and PocketBase backend while reimagining the frontend as a horizontal-first Always-On StandBy Desk display, circular swipe telemetry cockpit, and zero-auth local appliance.

Icons by [Lucide](https://lucide.dev/).

## License

MIT License — see [LICENSE](LICENSE).
