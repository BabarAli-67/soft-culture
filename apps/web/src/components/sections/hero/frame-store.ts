/**
 * FrameStore — loads an image sequence for canvas scrubbing without blowing
 * GPU/CPU memory or stalling the main thread.
 *
 *  - All frames are fetched as compressed Blobs (~60–135 KB each), keyframes
 *    first (stride 16 → 8 → 4 → 2 → 1) so scrubbing works within moments of
 *    landing and sharpens as the rest streams in.
 *  - Only a small window around the playhead is decoded to ImageBitmap via
 *    createImageBitmap (off the main thread). Decoded frames live in an LRU
 *    sized from a memory budget; evicted bitmaps are .close()d immediately.
 *    250 decoded 2560px frames would be ~3.7 GB — this keeps it to ~300 MB.
 *  - If the exact frame isn't decoded yet, callers get the nearest one, so a
 *    fast flick never shows a blank canvas.
 */

export type FrameManifest = {
  count: number;
  tiers: number[];
  width: number;
  height: number;
  pattern: string;
  pad: number;
  portrait: { dir: string; width: number; height: number } | null;
};

export type FrameSet = {
  key: string;
  count: number;
  width: number;
  height: number;
  url: (index: number) => string;
};

export type Drawable = ImageBitmap | HTMLImageElement;

type ConnectionLike = { saveData?: boolean; effectiveType?: string };

export function readNetworkHints() {
  if (typeof navigator === "undefined") return { saveData: false, slow: false };
  const c = (navigator as Navigator & { connection?: ConnectionLike }).connection;
  return {
    saveData: Boolean(c?.saveData),
    slow: c?.effectiveType === "2g" || c?.effectiveType === "slow-2g",
  };
}

/** Pick the lightest frame set that still renders crisply for this viewport. */
export function chooseFrameSet(
  m: FrameManifest,
  viewport: { width: number; height: number; dpr: number },
  lowData: boolean,
): FrameSet {
  const pad = (i: number) => String(i + 1).padStart(m.pad, "0");
  const fromPattern = (dir: string) => (i: number) =>
    m.pattern.replace("{tier}", dir).replace("{index}", pad(i));

  const dpr = Math.min(viewport.dpr, 2);
  const portraitScreen = viewport.height > viewport.width * 1.05;

  if (portraitScreen && m.portrait) {
    return {
      key: m.portrait.dir,
      count: m.count,
      width: m.portrait.width,
      height: m.portrait.height,
      url: fromPattern(m.portrait.dir),
    };
  }

  // width the frame is actually drawn at when cover-fitted
  const aspect = m.width / m.height;
  const drawnCss = Math.max(viewport.width, viewport.height * aspect);
  const needed = drawnCss * dpr;
  const tiers = [...m.tiers].sort((a, b) => a - b);
  const tier = lowData ? tiers[0] : (tiers.find((t) => t >= needed * 0.92) ?? tiers[tiers.length - 1]);
  return {
    key: String(tier),
    count: m.count,
    width: tier,
    height: Math.round(tier / aspect),
    url: fromPattern(String(tier)),
  };
}

const supportsBitmap = typeof window !== "undefined" && "createImageBitmap" in window;

async function decodeBlob(blob: Blob): Promise<Drawable> {
  if (supportsBitmap) return createImageBitmap(blob);
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    // keep the URL alive until decoded; image data is retained by the element
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

function release(d: Drawable) {
  if ("close" in d) d.close();
}

export type FrameStoreOptions = {
  /** max decoded frames held at once */
  maxDecoded: number;
  /** only load every Nth frame (data saver) */
  stride?: number;
  fetchConcurrency?: number;
  decodeConcurrency?: number;
  onProgress?: (loaded: number, total: number) => void;
  onDecoded?: (index: number) => void;
};

export class FrameStore {
  readonly set: FrameSet;
  private blobs: (Blob | null)[];
  private decoded = new Map<number, Drawable>(); // Map preserves insertion order → LRU
  private decoding = new Set<number>();
  private decodeQueue: number[] = [];
  private abort = new AbortController();
  private loaded = 0;
  private total: number;
  private focus = 0;
  private dir = 1;
  private destroyed = false;
  private opts: Required<Omit<FrameStoreOptions, "onProgress" | "onDecoded">> &
    Pick<FrameStoreOptions, "onProgress" | "onDecoded">;

  constructor(set: FrameSet, opts: FrameStoreOptions) {
    this.set = set;
    this.blobs = new Array(set.count).fill(null);
    this.opts = { stride: 1, fetchConcurrency: 6, decodeConcurrency: 3, ...opts };
    this.total = Math.ceil(set.count / this.opts.stride);
  }

  /** Budget-based LRU size for a frame of the given dimensions. */
  static budgetFor(width: number, height: number) {
    const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 4;
    const budget = (mem >= 8 ? 340 : mem >= 4 ? 220 : 120) * 1024 * 1024;
    return Math.max(14, Math.min(96, Math.floor(budget / (width * height * 4))));
  }

  get progress() {
    return this.loaded / this.total;
  }

  /** Fetch order: first, last, then progressively denser keyframe passes. */
  private loadOrder(): number[] {
    const { count } = this.set;
    const stride = this.opts.stride;
    const seen = new Set<number>();
    const order: number[] = [];
    const push = (i: number) => {
      const snapped = Math.min(count - 1, Math.round(i / stride) * stride);
      if (!seen.has(snapped)) {
        seen.add(snapped);
        order.push(snapped);
      }
    };
    push(0);
    push(count - 1);
    for (const step of [32, 16, 8, 4, 2, 1]) {
      if (step < stride) break;
      for (let i = 0; i < count; i += step) push(i);
    }
    return order;
  }

  start() {
    const queue = this.loadOrder();
    const retried = new Set<number>();
    let cursor = 0;
    const worker = async () => {
      while (!this.destroyed && cursor < queue.length) {
        const i = queue[cursor++];
        try {
          const res = await fetch(this.set.url(i), { signal: this.abort.signal, priority: "low" } as RequestInit);
          if (!res.ok) throw new Error(`${res.status}`);
          const blob = await res.blob();
          if (this.destroyed) return;
          this.blobs[i] = blob;
          this.loaded++;
          this.opts.onProgress?.(this.loaded, this.total);
          // decode immediately if it's in the hot window
          if (Math.abs(i - this.focus) <= 10 || i === 0) this.enqueue(i, true);
        } catch (err) {
          if ((err as Error).name === "AbortError") return;
          // transient failure: retry once at the end of the queue
          if (!retried.has(i)) {
            retried.add(i);
            queue.push(i);
          }
        }
      }
    };
    for (let w = 0; w < this.opts.fetchConcurrency; w++) void worker();
  }

  /** Index of the nearest frame that has a downloaded blob. */
  private nearestLoaded(i: number): number {
    if (this.blobs[i]) return i;
    for (let d = 1; d < this.set.count; d++) {
      if (i - d >= 0 && this.blobs[i - d]) return i - d;
      if (i + d < this.set.count && this.blobs[i + d]) return i + d;
    }
    return -1;
  }

  private enqueue(i: number, front = false) {
    if (i < 0 || i >= this.set.count) return;
    if (this.decoded.has(i) || this.decoding.has(i) || !this.blobs[i]) return;
    const at = this.decodeQueue.indexOf(i);
    if (at !== -1) this.decodeQueue.splice(at, 1);
    if (front) this.decodeQueue.unshift(i);
    else this.decodeQueue.push(i);
    this.pump();
  }

  private pump() {
    while (this.decoding.size < this.opts.decodeConcurrency && this.decodeQueue.length) {
      const i = this.decodeQueue.shift()!;
      const blob = this.blobs[i];
      if (!blob || this.decoded.has(i)) continue;
      // skip work that has drifted far from the playhead
      if (Math.abs(i - this.focus) > 24 && i !== 0) continue;
      this.decoding.add(i);
      decodeBlob(blob)
        .then((d) => {
          if (this.destroyed) return release(d);
          this.decoded.set(i, d);
          this.evict();
          this.opts.onDecoded?.(i);
        })
        .catch(() => {})
        .finally(() => {
          this.decoding.delete(i);
          this.pump();
        });
    }
  }

  private evict() {
    const max = this.opts.maxDecoded;
    if (this.decoded.size <= max) return;
    // evict least-recently-used frames outside the protected window
    for (const [k, d] of this.decoded) {
      if (this.decoded.size <= max) break;
      const ahead = (k - this.focus) * this.dir;
      const protectedFrame = ahead >= -3 && ahead <= 10;
      if (protectedFrame || k === 0) continue;
      release(d);
      this.decoded.delete(k);
    }
  }

  /** Tell the store where the playhead is; schedules decodes ahead of it. */
  setFocus(i: number) {
    const idx = Math.max(0, Math.min(this.set.count - 1, Math.round(i)));
    if (idx !== this.focus) this.dir = idx > this.focus ? 1 : -1;
    this.focus = idx;

    this.enqueue(this.nearestLoaded(idx), true);
    const stride = this.opts.stride;
    const lookahead = 10;
    for (let k = 1; k <= lookahead; k++) this.enqueue(idx + k * stride * this.dir);
    for (let k = 1; k <= 3; k++) this.enqueue(idx - k * stride * this.dir);
  }

  /** Exact frame if decoded, otherwise the nearest decoded frame (or null). */
  get(i: number): { index: number; image: Drawable } | null {
    const idx = Math.max(0, Math.min(this.set.count - 1, Math.round(i)));
    const exact = this.decoded.get(idx);
    if (exact) {
      // refresh LRU position
      this.decoded.delete(idx);
      this.decoded.set(idx, exact);
      return { index: idx, image: exact };
    }
    let best = -1;
    let bestDist = Infinity;
    for (const k of this.decoded.keys()) {
      const dist = Math.abs(k - idx);
      if (dist < bestDist) {
        best = k;
        bestDist = dist;
      }
    }
    return best === -1 ? null : { index: best, image: this.decoded.get(best)! };
  }

  destroy() {
    this.destroyed = true;
    this.abort.abort();
    for (const d of this.decoded.values()) release(d);
    this.decoded.clear();
    this.blobs = [];
    this.decodeQueue = [];
  }
}
