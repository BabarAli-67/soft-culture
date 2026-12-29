"use client";

import { useEffect, useState } from "react";

interface Props {
  lat: number;
  lng: number;
  updatedAt: string;
}

export function RiderMap({ lat, lng, updatedAt }: Props) {
  const src = `https://www.google.com/maps?q=${lat},${lng}&z=15&output=embed`;
  const [ageSeconds, setAgeSeconds] = useState<number | null>(null);
  useEffect(() => {
    const update = () => setAgeSeconds(Math.max(0, Math.floor((Date.now() - new Date(updatedAt).getTime()) / 1000)));
    update();
    const handle = window.setInterval(update, 5_000);
    return () => window.clearInterval(handle);
  }, [updatedAt]);
  return (
    <section className="mt-6 rounded-xl border border-ink/10 p-4">
      <h2 className="text-lg font-semibold">Your rider is on the way</h2>
      <p className="mt-1 text-xs text-ink/60">{ageSeconds === null ? "" : `Last ping ${ageSeconds}s ago`}</p>
      <iframe
        title="Rider on the map"
        src={src}
        className="mt-3 h-64 w-full rounded-md border-0"
        loading="lazy"
        referrerPolicy="no-referrer-when-downgrade"
      />
    </section>
  );
}
