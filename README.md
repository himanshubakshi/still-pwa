# Still

A minimalist breathing app. One circle. One breath. Five minutes.

## What it is

Still guides a 5-minute breathing session. Tap once to begin, tap again to stop.
Three presets: 4-0-4-0 (coherent, default), 4-4-4-4 (box), 4-2-6-2 (long exhale).

No audio in v1 — the silence is intentional on iOS Safari (audio requires user gesture per-page-load; the standalone PWA version is the intended experience).

## Deploy to Cloudflare Pages

1. Go to https://pages.cloudflare.com → **Create a project** → **Connect to Git**
2. Select **himanshubakshi/still-pwa**
3. Build command: *(leave empty)*
4. Build output directory: `/`
5. Click **Save and Deploy**

Done. Your app will be live at `still-pwa.pages.dev` (or a custom domain).

## Run locally

```
npx serve .
```

## PWA install

- **Android/Chrome**: tap the "Add to home screen" banner or menu option.
- **iOS Safari**: tap Share → Add to Home Screen. Wake Lock requires the installed (standalone) version.

## Technical notes

- Zero dependencies, zero build step.
- `app.js` + `aura.js` — ~17 KB uncompressed text.
- State machine: Idle → Inhale → HoldIn → Exhale → HoldOut → loop.
- MonasticMetrics constants match the Android Compose app exactly.
- Service worker: cache-first, version key `still-v1.0.0`.
- Icons generated programmatically via Canvas 2D (no Figma/PNG assets needed at runtime).
- Presets: coherent 4-0-4-0 (default, 38 cycles ≈ 5 min), box 4-4-4-4 (18 cycles), long exhale 4-2-6-2 (21 cycles).
