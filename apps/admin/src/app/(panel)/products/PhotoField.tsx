"use client";

import { IMAGE_TYPES, MOST_IMAGE_BYTES, type UploadLink } from "@sc/shared";
import { useCallback, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { words } from "@/lib/catalogue";
import { useSession } from "@/lib/session";

const MEGABYTES = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/**
 * The photo. The panel asks the API for a one-time link, then sends the bytes
 * straight to it, so a 2 MB photo never travels through this page twice. The
 * API checks the size and the real file type again at its end, because a
 * browser can be told to say anything.
 */
export function PhotoField({ value, onChange }: { value: string; onChange: (imageUrl: string) => void }) {
  const { authAsk } = useSession();
  const picker = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const upload = useCallback(
    async (file: File) => {
      setProblem(null);
      if (!(IMAGE_TYPES as readonly string[]).includes(file.type)) {
        setProblem("Choose a jpg, png or webp.");
        return;
      }
      if (file.size > MOST_IMAGE_BYTES) {
        setProblem(`That photo is ${MEGABYTES(file.size)}. The most is ${MEGABYTES(MOST_IMAGE_BYTES)}.`);
        return;
      }

      setBusy(true);
      try {
        const link = await authAsk<UploadLink>("/admin/catalogue/uploads", { method: "PUT", body: { contentType: file.type, bytes: file.size } });
        const sent = await fetch(link.uploadUrl, { method: "PUT", headers: link.headers, body: file });
        if (!sent.ok) throw new Error(`The photo was not accepted (${sent.status}).`);
        onChange(link.imageUrl);
      } catch (failure) {
        setProblem(words(failure, "That photo could not be uploaded."));
      } finally {
        setBusy(false);
        if (picker.current !== null) picker.current.value = "";
      }
    },
    [authAsk, onChange],
  );

  return (
    <div className="sm:col-span-2">
      <Label htmlFor="product-image">Photo</Label>
      <div className="mt-1 flex flex-wrap items-start gap-4">
        {value === "" ? (
          <div className="flex size-24 items-center justify-center rounded-md border border-dashed text-xs text-muted-foreground">No photo</div>
        ) : (
          // The address can be anywhere (our own API, or a CDN), so this is a plain img.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={value} alt="" className="size-24 rounded-md border object-cover" />
        )}
        <div className="flex-1 space-y-2">
          <Input id="product-image" value={value} onChange={(event) => onChange(event.target.value)} placeholder="/images/product-house-blend.jpg" />
          <input
            ref={picker}
            type="file"
            accept={IMAGE_TYPES.join(",")}
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file !== undefined) void upload(file);
            }}
          />
          <div className="flex items-center gap-3">
            <Button type="button" variant="outline" disabled={busy} onClick={() => picker.current?.click()}>
              {busy ? "Uploading…" : "Upload a photo"}
            </Button>
            <span className="text-xs text-muted-foreground">jpg, png or webp, up to {MEGABYTES(MOST_IMAGE_BYTES)}</span>
          </div>
          {problem === null ? null : (
            <p role="alert" className="text-sm text-destructive">
              {problem}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
