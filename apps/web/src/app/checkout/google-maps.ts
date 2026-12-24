import type { Point } from "./details";

/** The few parts of the Maps JavaScript API the pin needs. */
export interface GoogleMap {
  getCenter(): { lat(): number; lng(): number } | undefined;
  setCenter(point: Point): void;
  addListener(event: "idle", listener: () => void): { remove(): void };
}

interface MapsLibrary {
  Map: new (element: HTMLElement, options: Record<string, unknown>) => GoogleMap;
}

declare global {
  interface Window {
    google?: { maps?: { importLibrary(name: "maps"): Promise<MapsLibrary> } };
    /** Google calls this by name when it refuses the key. */
    gm_authFailure?: () => void;
    scMapsReady?: () => void;
  }
}

/** The browser's own key, locked to our address. Never the server's. */
export const MAPS_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY ?? "";

const TIMEOUT = 10_000;
let loading: Promise<MapsLibrary> | undefined;

/** Loads Google's script once, and only when a customer wants delivery. */
export function loadMaps(): Promise<MapsLibrary> {
  loading ??= new Promise<void>((resolve, reject) => {
    if (window.google?.maps) return resolve();
    window.scMapsReady = resolve;
    const script = document.createElement("script");
    script.async = true;
    script.src = `https://maps.googleapis.com/maps/api/js?${new URLSearchParams({ key: MAPS_KEY, loading: "async", callback: "scMapsReady" })}`;
    script.onerror = () => reject(new Error("Google Maps did not load"));
    document.head.append(script);
    setTimeout(() => reject(new Error("Google Maps took too long")), TIMEOUT);
  })
    .then(() => {
      if (!window.google?.maps) throw new Error("Google Maps did not start");
      return window.google.maps.importLibrary("maps");
    })
    .catch((error: unknown) => {
      loading = undefined;
      throw error;
    });
  return loading;
}
