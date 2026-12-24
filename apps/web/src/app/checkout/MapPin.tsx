"use client";

import { useEffect, useRef, useState } from "react";
import type { Point } from "./details";
import { type GoogleMap, loadMaps, MAPS_KEY } from "./google-maps";

/** About 15 metres. Closer than this counts as the same place. */
const SAME_PLACE = 0.00015;

const isSamePlace = (a: Point, b: Point) => Math.abs(a.lat - b.lat) < SAME_PLACE && Math.abs(a.lng - b.lng) < SAME_PLACE;

interface MapPinProps {
  /** Where the map opens: the shop. */
  center: Point;
  point: Point | null;
  onPoint: (point: Point | null) => void;
  error?: string;
}

/**
 * Where to deliver. The pin stays in the middle and the map moves under it,
 * which works with a finger, a mouse or the arrow keys. Nothing counts until the
 * customer confirms the spot, so an untouched map never becomes an address.
 */
export function MapPin({ center, point, onPoint, error }: MapPinProps) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<GoogleMap | null>(null);
  const [mapState, setMapState] = useState<"loading" | "ready" | "off">(MAPS_KEY ? "loading" : "off");
  const [locating, setLocating] = useState(false);
  const [note, setNote] = useState("");
  const latest = useRef({ point, onPoint });

  useEffect(() => {
    latest.current = { point, onPoint };
  });

  useEffect(() => {
    if (!MAPS_KEY) return;
    let gone = false;
    let listener: { remove(): void } | undefined;
    window.gm_authFailure = () => setMapState("off");
    loadMaps()
      .then(({ Map }) => {
        if (gone || !box.current) return;
        const made = new Map(box.current, {
          ...{ center: latest.current.point ?? center, zoom: 15, gestureHandling: "greedy", clickableIcons: false },
          ...{ streetViewControl: false, mapTypeControl: false, fullscreenControl: false },
        });
        map.current = made;
        // Moving the map away from a confirmed spot takes the confirmation back.
        listener = made.addListener("idle", () => {
          const { point: confirmed, onPoint: change } = latest.current;
          const middle = made.getCenter();
          if (!confirmed || !middle || isSamePlace(confirmed, { lat: middle.lat(), lng: middle.lng() })) return;
          change(null);
          setNote("You moved the map. Confirm the new spot.");
        });
        setMapState("ready");
      })
      .catch(() => {
        if (!gone) setMapState("off");
      });
    return () => {
      gone = true;
      listener?.remove();
      map.current = null;
    };
    // The map is made once; `center` is only where it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const confirm = () => {
    const middle = map.current?.getCenter();
    if (!middle) return;
    setNote("");
    onPoint({ lat: middle.lat(), lng: middle.lng() });
  };

  const locate = () => {
    if (!("geolocation" in navigator)) return setNote("This browser cannot share your location.");
    setLocating(true);
    setNote("");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const here = { lat: coords.latitude, lng: coords.longitude };
        setLocating(false);
        onPoint(here);
        map.current?.setCenter(here);
      },
      () => {
        setLocating(false);
        setNote(
          map.current
            ? "We could not read your location. Move the map to your door instead."
            : "We could not read your location. Allow it in your browser, or choose pickup.",
        );
      },
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  };

  const described = error ? "sc-pin-note sc-pin-error" : "sc-pin-note";

  return (
    <div>
      <p className="mb-2 font-bold" id="sc-pin-label">
        Where should we bring it?
      </p>
      {mapState !== "off" && (
        <div className="relative mb-3 h-72 overflow-hidden rounded-2xl bg-bark/15 ring-1 ring-ink/15">
          {/* Lenis would otherwise take the wheel and the fingers from the map. */}
          <div ref={box} data-lenis-prevent className="h-full w-full" role="application" aria-label="Map. Move it until the pin is at your door." />
          {mapState === "ready" ? (
            <svg viewBox="0 0 24 32" aria-hidden className="pointer-events-none absolute bottom-1/2 left-1/2 h-10 w-8 -translate-x-1/2 text-ink drop-shadow">
              <path fill="currentColor" d="M12 0a12 12 0 0 0-12 12c0 8.5 12 20 12 20s12-11.5 12-20A12 12 0 0 0 12 0Z" />
              <circle cx="12" cy="12" r="4.5" fill="#efe8dc" />
            </svg>
          ) : (
            <p className="absolute inset-0 grid place-items-center text-sm text-ink/70">Loading the map…</p>
          )}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {mapState === "ready" && (
          <button id="sc-pin" type="button" onClick={confirm} aria-describedby={described} className="btn btn-ink h-11 px-5 text-sm">
            {point ? "Pin set ✓" : "Deliver to this pin"}
          </button>
        )}
        <button
          id={mapState === "ready" ? undefined : "sc-pin"}
          type="button"
          onClick={locate}
          disabled={locating}
          aria-describedby={described}
          className="h-11 rounded-full px-5 text-sm font-bold ring-1 ring-ink/25 hover:bg-ink/5 disabled:opacity-60"
        >
          {locating ? "Finding you…" : "Use my current location"}
        </button>
      </div>
      <p id="sc-pin-note" role="status" className="mt-2 text-sm text-ink/70">
        {note || (point ? "Got it. We have your spot." : mapState === "ready" ? "Move the map until the pin is at your door, then confirm it." : "")}
      </p>
      {error && (
        <p id="sc-pin-error" className="mt-1 text-sm font-semibold text-[#9b2c1a]">
          {error}
        </p>
      )}
    </div>
  );
}
