"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { gsap } from "@/lib/gsap";
import { hexToVec, liquidFragment, liquidVertex } from "./liquid-shader";

type Props = {
  /** 0..1 fill level, written by the hero's ScrollTrigger */
  progress: RefObject<number>;
  className?: string;
};

const PALETTE = {
  deep: "#1a0f09",
  coffee: "#4a2c1a",
  caramel: "#b57a45",
  cream: "#eadbc4",
  final: "#efe8dc", // == --color-crema
};

/**
 * The only WebGL context on the page. three.js is loaded lazily, the canvas
 * renders at a reduced internal resolution (the liquid is soft by nature),
 * and the loop only runs while the liquid is actually on screen.
 */
export function LiquidPour({ progress, className }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fallbackRef = useRef<HTMLDivElement>(null);
  const [fallback, setFallback] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let disposed = false;
    let cleanup = () => {};

    (async () => {
      let THREE: typeof import("three");
      try {
        THREE = await import("three");
      } catch {
        setFallback(true);
        return;
      }
      if (disposed) return;

      let renderer: import("three").WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({
          canvas,
          alpha: true,
          antialias: false,
          premultipliedAlpha: true,
          powerPreference: "high-performance",
          depth: false,
          stencil: false,
        });
      } catch {
        setFallback(true);
        return;
      }

      const scene = new THREE.Scene();
      const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
      const uniforms = {
        uTime: { value: 0 },
        uProgress: { value: 0 },
        uRes: { value: new THREE.Vector2(1, 1) },
        uDeep: { value: new THREE.Vector3(...hexToVec(PALETTE.deep)) },
        uCoffee: { value: new THREE.Vector3(...hexToVec(PALETTE.coffee)) },
        uCaramel: { value: new THREE.Vector3(...hexToVec(PALETTE.caramel)) },
        uCream: { value: new THREE.Vector3(...hexToVec(PALETTE.cream)) },
        uFinal: { value: new THREE.Vector3(...hexToVec(PALETTE.final)) },
      };
      const material = new THREE.ShaderMaterial({
        vertexShader: liquidVertex,
        fragmentShader: liquidFragment,
        uniforms,
        transparent: true,
        depthTest: false,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
      scene.add(mesh);
      renderer.setClearColor(0x000000, 0);
      // compile the program now (while hidden) so the first visible frame
      // doesn't stall on shader compilation mid-scroll
      renderer.compile(scene, camera);

      const resize = () => {
        // soft liquid → render at ~60% resolution, upscaled by CSS
        const ratio = Math.min(window.devicePixelRatio || 1, 1.5) * 0.6;
        const { clientWidth: w, clientHeight: h } = canvas;
        renderer.setPixelRatio(ratio);
        renderer.setSize(w, h, false);
        uniforms.uRes.value.set(w * ratio, h * ratio);
      };
      const ro = new ResizeObserver(resize);
      ro.observe(canvas);
      resize();

      let visible = false;
      let settled = false;
      const start = performance.now();
      const tick = () => {
        const p = progress.current ?? 0;
        if (p <= 0.0005) {
          if (visible) {
            visible = false;
            canvas.style.visibility = "hidden";
          }
          return;
        }
        if (!visible) {
          visible = true;
          canvas.style.visibility = "visible";
        }
        // once fully settled the frame is static flat crema — draw once, then idle
        const isSettled = p >= 0.999;
        if (isSettled && settled) return;
        settled = isSettled;
        uniforms.uTime.value = (performance.now() - start) / 1000;
        uniforms.uProgress.value = p;
        renderer.render(scene, camera);
      };
      canvas.style.visibility = "hidden";
      gsap.ticker.add(tick);

      const onLost = (e: Event) => {
        e.preventDefault();
        setFallback(true);
      };
      canvas.addEventListener("webglcontextlost", onLost);

      cleanup = () => {
        gsap.ticker.remove(tick);
        ro.disconnect();
        canvas.removeEventListener("webglcontextlost", onLost);
        mesh.geometry.dispose();
        material.dispose();
        renderer.dispose();
      };
    })();

    return () => {
      disposed = true;
      cleanup();
    };
  }, [progress]);

  // CSS fallback: a crema tide with a soft wave edge
  useEffect(() => {
    if (!fallback) return;
    const el = fallbackRef.current;
    if (!el) return;
    const tick = () => {
      const p = progress.current ?? 0;
      el.style.transform = `translate3d(0, ${(1 - p) * 110}%, 0)`;
    };
    gsap.ticker.add(tick);
    return () => gsap.ticker.remove(tick);
  }, [fallback, progress]);

  return (
    <div aria-hidden className={className}>
      {!fallback ? (
        <canvas ref={canvasRef} className="h-full w-full" />
      ) : (
        <div ref={fallbackRef} className="absolute inset-0 translate-y-full will-change-transform">
          <svg viewBox="0 0 1440 80" preserveAspectRatio="none" className="absolute -top-[79px] h-20 w-full text-crema">
            <path
              fill="currentColor"
              d="M0 40c120-28 240-28 360 0s240 28 360 0 240-28 360 0 240 28 360 0v40H0z"
            />
          </svg>
          <div className="absolute inset-0 bg-crema" />
        </div>
      )}
    </div>
  );
}
