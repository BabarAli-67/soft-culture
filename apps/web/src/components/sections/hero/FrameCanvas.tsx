"use client";

import { useEffect, useRef, type RefObject } from "react";
import { gsap } from "@/lib/gsap";
import {
  chooseFrameSet,
  FrameStore,
  readNetworkHints,
  type Drawable,
  type FrameManifest,
} from "./frame-store";

type Props = {
  manifest: FrameManifest;
  /** 0..1 playhead, written by ScrollTrigger (a ref, so no React re-renders per frame) */
  progress: RefObject<number>;
  /** element whose textContent shows the current frame number (optional HUD) */
  counterRef?: RefObject<HTMLElement | null>;
  onLoadProgress?: (ratio: number) => void;
  onReady?: () => void;
  label: string;
  className?: string;
};

/**
 * Scroll-scrubbed image-sequence canvas.
 * Renders on GSAP's ticker (shared with Lenis + ScrollTrigger) and only
 * repaints when the drawable actually changes or the canvas resizes.
 */
export function FrameCanvas({ manifest, progress, counterRef, onLoadProgress, onReady, label, className }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // keep latest callbacks without re-running the effect
  const cb = useRef({ onLoadProgress, onReady });
  useEffect(() => {
    cb.current = { onLoadProgress, onReady };
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) return;

    const { saveData, slow } = readNetworkHints();
    const lowData = saveData || slow;
    let store: FrameStore | null = null;
    let lastImage: Drawable | null = null;
    let lastIndex = -1;
    let dirty = true;
    let readyFired = false;

    const build = () => {
      const rect = canvas.getBoundingClientRect();
      const set = chooseFrameSet(
        manifest,
        { width: rect.width, height: rect.height, dpr: window.devicePixelRatio || 1 },
        lowData,
      );
      if (store && store.set.key === set.key) return;
      store?.destroy();
      lastImage = null;
      store = new FrameStore(set, {
        maxDecoded: FrameStore.budgetFor(set.width, set.height),
        stride: lowData ? 2 : 1,
        onProgress: (loaded, total) => cb.current.onLoadProgress?.(loaded / total),
        onDecoded: () => {
          dirty = true;
        },
      });
      store.setFocus(Math.round((progress.current ?? 0) * (set.count - 1)));
      store.start();
    };

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.round(rect.width * dpr));
      const h = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        dirty = true;
      }
      build();
    };

    const draw = (img: Drawable) => {
      const cw = canvas.width;
      const ch = canvas.height;
      const iw = img.width;
      const ih = img.height;
      // cover-fit by cropping the *source* rect (cheaper than overdrawing)
      const scale = Math.max(cw / iw, ch / ih);
      const sw = cw / scale;
      const sh = ch / scale;
      const sx = (iw - sw) / 2;
      const sy = (ih - sh) / 2;
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, cw, ch);
    };

    const tick = () => {
      if (!store) return;
      const count = store.set.count;
      const target = Math.round((progress.current ?? 0) * (count - 1));
      if (target !== lastIndex) {
        lastIndex = target;
        store.setFocus(target);
        if (counterRef?.current) counterRef.current.textContent = String(target + 1).padStart(3, "0");
      }
      const hit = store.get(target);
      if (!hit) return;
      if (hit.image === lastImage && !dirty) return;
      dirty = hit.index !== target; // keep trying until the exact frame lands
      lastImage = hit.image;
      draw(hit.image);
      if (!readyFired) {
        readyFired = true;
        cb.current.onReady?.();
      }
    };

    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    resize();
    gsap.ticker.add(tick);

    return () => {
      ro.disconnect();
      gsap.ticker.remove(tick);
      store?.destroy();
    };
  }, [manifest, progress, counterRef]);

  return <canvas ref={canvasRef} role="img" aria-label={label} className={className} />;
}
