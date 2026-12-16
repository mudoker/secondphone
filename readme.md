# Second Phone

Turn an old iPhone (or any phone/tablet) on your desk into a sleek, lightweight, battery-friendly **Always-On StandBy Display & Linux Admin View** over local Wi-Fi — powered by a single low-RAM Go binary.

## Highlights

- **Horizontal-First StandBy Desk (`/desk`):**
  - True edge-to-edge OLED black (`#000000`) layout engineered for landscape phone stands with zero vertical overlap.
  - **4 Curated Color Palettes:** *Obsidian Cyan*, *Aurora Violet*, *Solar Amber*, and *Night Crimson* (low-glare OLED dim mode).
  - **Smart Minute-Aligned Clock:** Per-digit rolling transitions with only 1 timer wake per minute when seconds are off.
  - **Interactive Month Calendar & Day Notes:** 1:1 rubber-banded swipe navigation, ISO week numbers, and local checkable notes (`localStorage`).
  - **Live Host Telemetry:** Real-time CPU, RAM, GPU, Disk, Temperature, Uptime, and inline SVG sparklines streamed directly from the local agent.
  - **Battery & OLED Care:** Screen Wake Lock API (when served over HTTPS/secure context), GPU-composited `±2px` pixel-shift burn-in protection, and `prefers-reduced-motion` support.
- **Zero Auth Flow:** Instant local LAN access with no login, sign-up, or password prompts.
- **Resilient Failure Handling:** Dedicated 404 page, auto-retrying Hub Unreachable screen, runtime Error Boundary, and live offline indicator.
- **Ultra-Low Footprint:** Single Go hub + agent binaries (~15–25 MB RAM total).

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
   - **Full Admin Dashboard:** `http://<your-lan-ip>:8090/`

4. **On your iPhone (same Wi-Fi):**
   - Open `http://<your-lan-ip>:8090/desk` in Safari.
   - Tap **Share → Add to Home Screen** for a full-screen, landscape standalone experience.
   - *(Optional)* To access from outside your home Wi-Fi, connect both devices via [Tailscale](https://tailscale.com/).

## Acknowledgements

This project is built on top of [**Beszel**](https://github.com/henrygd/beszel) by [Henry GD](https://github.com/henrygd), a lightweight, open-source server monitoring hub and agent powered by [PocketBase](https://pocketbase.io). Second Phone reuses Beszel's Go hub, agent, metric collection, and PocketBase backend while extending the web experience with a horizontal-first Always-On StandBy Desk display, clock, calendar, curated themes, and a zero-auth local workflow.

Icons by [Lucide](https://lucide.dev/).

## License

MIT License — see [LICENSE](LICENSE).
