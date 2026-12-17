# Тихо вдома: App Art

The square icon and all splash sizes are offline renders of the same original Blender room. A warm four-pane walnut window, a two-tone tea mug and a lit sill carry the artwork without text or a character. The home-grid image is a **mockup**, not an iPhone screenshot. It uses the delivered square art at 60 pt with a rounded tile over original Blender vector glyphs.

## Rebuild

From the repository root, with Blender 4.3 or later and either Noto Sans or DejaVu Sans installed for the mockup's Ukrainian labels:

```sh
blender -b -t 10 --python assets-src/app-art/create_app_art.py -- --root .
```

Add `--only icon`, `--only launch`, or `--only grid` to rebuild a single set. Add `--draft /tmp/quiet-app-design` to make separate low-resolution previews without touching the deliverables. The square icon is rendered at 1024 px, then downsampled using Blender's image tools. Portrait assets are rendered natively at their individual dimensions; the room composition is not stretched. Scenes, models, materials, evening sky, review wallpaper and glyphs are recreated by the source script; no image-generation, downloads, stock graphics or packaged fonts are used.

| File | Dimensions |
| --- | ---: |
| `public/icon-1024.png` | 1024 × 1024 |
| `public/icon-512.png` | 512 × 512 |
| `public/icon-192.png` | 192 × 192 |
| `public/apple-touch-icon.png` | 180 × 180 |
| `public/splash/iphone-13.png` | 1170 × 2532 |
| `public/splash/iphone-se.png` | 750 × 1334 |
| `public/splash/iphone-se-1.png` | 640 × 1136 |
| `status/review/app-art/ios-home-grid.webp` | 1170 × 2532 |
