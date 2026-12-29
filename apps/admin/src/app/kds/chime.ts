/**
 * A short two-note chime for a new ticket, made with the browser's own sound
 * rather than a file, so the kitchen screen loads nothing extra and never
 * waits on a download during a rush.
 *
 * Browsers refuse to make a sound until somebody has touched the page, which
 * is why the screen asks the kitchen to switch it on with a tap.
 */
export class Chime {
  private context: AudioContext | null = null;

  /** Must be called from a real tap. Returns false where the browser has no sound at all. */
  async enable(): Promise<boolean> {
    type WithLegacy = typeof globalThis & { webkitAudioContext?: typeof AudioContext };
    const Maker = window.AudioContext ?? (globalThis as WithLegacy).webkitAudioContext;
    if (!Maker) return false;
    this.context ??= new Maker();
    // Started inside the tap, so the browser counts it as allowed from now on.
    if (this.context.state === "suspended") await this.context.resume();
    return this.context.state === "running";
  }

  get on(): boolean {
    return this.context?.state === "running";
  }

  play(): void {
    const context = this.context;
    if (!context || context.state !== "running") return;
    const start = context.currentTime;
    // Two short notes, a fifth apart: carries over a coffee machine without being shrill.
    for (const [at, hertz] of [
      [0, 880],
      [0.16, 1_320],
    ] as const) {
      const tone = context.createOscillator();
      const level = context.createGain();
      tone.type = "sine";
      tone.frequency.value = hertz;
      level.gain.setValueAtTime(0.0001, start + at);
      level.gain.exponentialRampToValueAtTime(0.25, start + at + 0.02);
      level.gain.exponentialRampToValueAtTime(0.0001, start + at + 0.15);
      tone.connect(level).connect(context.destination);
      tone.start(start + at);
      tone.stop(start + at + 0.18);
    }
  }

  close(): void {
    void this.context?.close();
    this.context = null;
  }
}
