# Soft Culture — Home Page (Phase 1)

Scroll-told landing page for the Soft Culture coffee storefront.
Next.js 16 (App Router) · TypeScript · Tailwind CSS v4 · GSAP ScrollTrigger · Lenis · Motion (Framer Motion) · three.js.

```powershell
npm install
npm run dev        # http://localhost:3000
npm run build      # static prerender
```

## Page flow

| # | Section | What happens | Tech |
|---|---------|--------------|------|
| 01 | **Hero film** (`#top`) | 250-frame sequence scrubbed on a `<canvas>` across 560vh; four copy chapters timed to the film's shots; at 80% the final pour frame holds while a liquid shader pours in and settles into crema | `FrameCanvas` + `FrameStore`, GSAP ScrollTrigger, `LiquidPour` (three.js) |
| 02 | **The Pour Edit** (`#pour`) | Pinned stage: tall photo cards dealt onto a stack (previous card sinks/dims), story index advances in sync | GSAP scrubbed timeline, `next/image` |
| 03 | **Pressed to order** (`#press`) | Crossing tape marquees; "PRESSED / T◯ ORDER." letters press in, the bean-cup emblem drops into the empty O, impact squash + shockwave + grounds, tamping photo irises open from the slot, numbers count up | GSAP, clip-path iris |
| 04 | **The Menu** (`#menu`) | Category pills (local state), 8 product cards, one sticky **Checkout** CTA | Motion layout / AnimatePresence |
| — | **Footer** (`#visit`) | CTA line, visit/hours/menu/social, full-width wordmark | — |

## File tree

```
soft-culture/
├─ hero-banner/hero-banner.mp4        source film (4K, 30 fps, 193 frames)
├─ brand/
│  ├─ logo-reference.jpg              logo sheet supplied in chat
│  └─ trace-preview.png               QA render of the vector trace
├─ scripts/
│  ├─ extract_frames.py               video → 250 WebP frames (+ portrait tier, manifest)
│  ├─ trace_logo.py                   logo sheet → per-glyph SVG paths
│  └─ fetch_images.py                 downloads section/product photography + CREDITS.md
├─ public/
│  ├─ frames/hero/{2560,1920,1280,p1080}/0001-0250.webp + manifest.json
│  └─ images/*.jpg + CREDITS.md
└─ src/
   ├─ app/  layout.tsx · page.tsx · globals.css (design tokens) · icon.svg
   ├─ content/  products.ts (catalogue + price formatting) · site.ts (nav, stories, venue)
   ├─ lib/gsap.ts                     plugin registration (client-only)
   ├─ hooks/usePrefersReducedMotion.ts
   └─ components/
      ├─ brand/       Wordmark.tsx (Wordmark / Emblem / BeanMark) · logo-paths.ts (generated)
      ├─ layout/      SiteHeader.tsx · SiteFooter.tsx
      ├─ motion/      SmoothScroll.tsx (Lenis ⇄ GSAP ticker) · StampText.tsx · Marquee.tsx
      └─ sections/
         ├─ hero/     HeroSequence.tsx · FrameCanvas.tsx · frame-store.ts · LiquidPour.tsx · liquid-shader.ts
         ├─ pour/     PourEditorial.tsx
         ├─ press/    PressMoment.tsx
         └─ products/ ProductShowcase.tsx · ProductCard.tsx · CheckoutButton.tsx
```

## Hero frame pipeline

```powershell
python scripts/extract_frames.py                     # defaults: 250 frames, tiers 2560/1920/1280, portrait 1080, WebP q90
python scripts/extract_frames.py --interp nearest    # no synthesised frames
python scripts/extract_frames.py --masters           # + lossless 4K PNG masters (~4 GB, git-ignored)
```

- The film only holds **193 native frames**. To reach 250 with even timing, the script samples the timeline uniformly and synthesises in-betweens with **DIS optical-flow interpolation** (58 native, 191 interpolated). It detects the hard cut at source frame 33 and never morphs across it.
- Every frame is decoded at full 4K and resampled once with Lanczos per tier. Sizes: 2560 → 34 MB, 1920 → 24 MB, 1280 → 14 MB, portrait 1080×1920 → 15 MB.
- **Portrait tier**: cover-fitting a 16:9 frame onto a phone shows only ~25% of it, upscaled. Phones get a centre-cropped 9:16 cut taken from the 4K source instead.
- No ffmpeg on this machine, so decoding uses OpenCV. The docstring has the equivalent ffmpeg one-liner.

## Performance choices

- **FrameStore**: every frame is kept in memory as a compressed Blob, fetched keyframes-first (stride 32→1), so scrubbing works within moments. Only a direction-aware window around the playhead is decoded to `ImageBitmap`, off the main thread. Those bitmaps sit in an LRU sized from `deviceMemory`, and evicted ones are `close()`d. (Decoding all 250 frames at 2560px would take about 3.7 GB.)
- Tier chosen from viewport × DPR (capped at 2). Data-saver and 2G use the smallest tier and load every second frame.
- One render loop: Lenis, ScrollTrigger, the canvas and the shader all run on `gsap.ticker`. The canvas repaints only when its drawable changes.
- **One WebGL context on the page.** three.js is lazy-loaded and renders at about 60% resolution. Its loop is idle until the liquid is on screen, and it draws a single frame once the liquid settles. The shader is pre-compiled while hidden.
- Measured in dev at 1440×900, 2560 tier: a full hero sweep ran 300 frames in 5 s, p99 16.9 ms, with no frames over 33 ms.
- Photography goes through `next/image` (AVIF/WebP, responsive sizes). Fonts load through `next/font`.

## Accessibility

Real `<h1>`/`<h2>` headings (animated glyphs are `aria-hidden`), a skip link, `role="img"` with a description on the canvas, `alt` and `title` on every photo, `aria-pressed` filter pills, and an `aria-live` checkout status. With **prefers-reduced-motion**, Lenis is off and the hero becomes a single static frame with its CTA. The pinned sections render as plain stacked content and CSS animations are neutralised.

## Phase 2 hooks

- `src/content/products.ts` is the only data source, priced in cents. Swap it for a typed fetch.
- `CheckoutButton.tsx` has a `TODO(phase-2)`: route to the cart/checkout. It currently shows a "checkout is brewing" notice.
- Venue/social details in `src/content/site.ts` are placeholders.
- `logo-paths.ts` is traced from the JPG logo sheet. Regenerate from the master vector logo when available (`scripts/trace_logo.py`, same component API).

## Notes and fallbacks used

- **Reference site**: hotpress.framer.website was inspected live with Claude in Chrome (pacing, Titan One + Archivo, words that stamp in, layer-press build, pill tabs, numbered cards). Only the motion ideas were adapted. No assets were copied.
- **Photography**: Unsplash's API refused automated requests, so candidates were read from the public search pages and chosen visually from a contact sheet. Shots showing third-party coffee brands were excluded. Everything is under the Unsplash License; see `public/images/CREDITS.md`.
- **21st.dev**: not queried, to protect your quota. All components are original.
- `AGENTS.md` is auto-written by `next dev` (Next.js 16 agent rules). Leave it.
