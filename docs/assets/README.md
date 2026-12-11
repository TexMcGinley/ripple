# Ripple logo (E3): files and how to add them

The letters are converted to shapes, so no file depends on Manrope loading.

## Files
- `RippleLogo.tsx`: React component for the app. `variant="dark"` for the ink top bar, `size="small"` below 32 px tall.
- `ripple-logo.svg`, `ripple-logo-on-dark.svg`: full wordmark (two rings), for 32 px tall and up.
- `ripple-logo-small.svg`, `ripple-logo-small-on-dark.svg`: one ring, for small sizes.
- `ripple-mark.svg`, `ripple-mark-on-dark.svg`: dot and rings only (avatars, slide corners).
- `ripple-logo.png`, `ripple-logo-on-dark.png`: 1600 px wide, transparent background (slides, Devpost, README).
- `favicon.svg` (switches colors in dark mode), `favicon.ico` (16, 32, 48), `favicon-16.png`, `favicon-32.png`.
- `apple-touch-icon.png` (180 px) and `icon-512.png`, on the paper background.

## Adding it to the app (`app/`, Vite)
1. Copy `favicon.svg`, `favicon.ico` and `apple-touch-icon.png` into `app/public/`.
2. In `app/index.html`, inside `<head>`:
   ```html
   <link rel="icon" href="/favicon.ico" sizes="any">
   <link rel="icon" href="/favicon.svg" type="image/svg+xml">
   <link rel="apple-touch-icon" href="/apple-touch-icon.png">
   ```
3. Copy `RippleLogo.tsx` into `app/src/components/`.
4. In the top bar, replace the "Ripple" text with:
   ```tsx
   <RippleLogo variant="dark" size="small" height={22} />
   ```
