# Raspberry Pi wall kiosk (Chromium)

FamilyBoard itself runs on TrueNAS (`https://app.lutin.org`). The wall display is a **separate** Raspberry Pi that only opens Chromium in kiosk mode against that URL. Sign in once as the shared wall Google account (`teslaziggy@gmail.com`).

This page is for Pi4 Chromium launch noise and a known-good flag set. It is **not** about TrueNAS / Docker deploy.

## Recommended launch line (Pi 4)

Use the distro `chromium` (or `chromium-browser`) binary. Prefer ANGLE/GLES over Vulkan; FamilyBoard does not need WebGPU.

```bash
chromium \
  --kiosk \
  --noerrdialogs \
  --disable-infobars \
  --disable-session-crashed-bubble \
  --disable-restore-session-state \
  --no-first-run \
  --fast-start \
  --password-store=basic \
  --autoplay-policy=no-user-gesture-required \
  --check-for-update-interval=31536000 \
  --disable-features=TranslateUI,Vulkan,WebGPU,OptimizationHints,MediaRouter,InterestFeedContentSuggestions,AudioServiceOutOfProcess \
  --disable-vulkan \
  --use-gl=angle \
  --use-angle=gles \
  --ozone-platform=x11 \
  https://app.lutin.org
```

Notes:

- On some images the binary is `chromium-browser`; either works.
- If the board paints but feels soft / compositor-flaky, try `--use-gl=egl` instead of the two ANGLE lines.
- Only if GLES still fails to bring up a usable surface, fall back to software: drop the ANGLE/`egl` flags and add `--disable-gpu` (slower; last resort on a Pi4 wall).
- Autostart (labwc / Wayland / LXDE) should run the same argv; keep the display awake with the desktop power settings, not with Chromium flags.

## Common stderr on Pi 4 (severity)

| Message | Severity for FamilyBoard wall | What it is |
| --- | --- | --- |
| `GLib-GObject-WARNING`: signal `selection-changed` invalid for `AXPlatformNodeAuraLinux` | **Noise** | Chromium’s Linux ATK/a11y bridge; harmless; ignore or redirect stderr |
| `Vulkan` / `VK_ERROR_INCOMPATIBLE_DRIVER` / Dawn init / “dynamic buffer limits reduced” | **Noise** (unless the page never paints) | Pi VideoCore Vulkan path is a poor fit for Chromium Dawn/WebGPU; board does not use WebGPU — flags above skip that path |
| `on_device_model` service disconnect / “Error loading backend” | **Noise** | Chromium on-device ML helper (Optimization Guide etc.); unrelated to Gemini / FamilyBoard AI |
| Process exit after Ctrl+C | **Expected** | Manual stop, not a crash |

If the board is **blank, stuck on unlock, or repeatedly reloading**, that is a real problem — check network/`app.lutin.org`, Sign-In cookie, and GPU fallback — not these three log lines alone.

## What not to change in the app

FamilyBoard does not call WebGPU / Dawn. The a11y and on-device-model warnings come from Chromium on Linux, not from board widgets. Prefer fixing the **kiosk launch line** on the Pi before changing board code for these messages.
