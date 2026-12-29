import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { Inject, Injectable, Logger } from "@nestjs/common";
import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { IMAGE_EXTENSIONS, type ImageType, MOST_IMAGE_BYTES, type UploadAsk, type UploadLink } from "@sc/shared";
import { ENV, type Env } from "../../../config/env.js";
import { Clock } from "../../shop/clock.js";
import { BadUploadException } from "./catalogue.problems.js";

/** A link is good for this long, and once. */
const GOOD_FOR_SECONDS = 15 * 60;

/** The first bytes of each kind of photo we take. A browser's word is not enough. */
const SIGNATURES: { type: ImageType; matches: (bytes: Buffer) => boolean }[] = [
  { type: "image/jpeg", matches: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { type: "image/png", matches: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { type: "image/webp", matches: (b) => b.subarray(0, 4).toString("ascii") === "RIFF" && b.subarray(8, 12).toString("ascii") === "WEBP" },
];

/** What kind of photo these bytes really are, whatever the request claimed. */
export function sniff(bytes: Buffer): ImageType | null {
  return SIGNATURES.find((signature) => signature.matches(bytes))?.type ?? null;
}

interface Pending {
  key: string;
  contentType: ImageType;
  mostBytes: number;
  expiresAt: number;
}

/**
 * One-time upload links for product photos.
 *
 * With object storage set up, the link is a presigned PUT and the bytes never
 * touch the API. Without it, the link points back at the API, which takes the
 * bytes and keeps them on disk. Either way the API checks the size and the
 * real file type before the photo is kept, because a browser is easy to lie to
 * and the limits have to hold on the server (AC-4.5-4).
 */
@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private readonly pending = new Map<string, Pending>();
  private readonly s3: S3Client | null;

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly clock: Clock,
  ) {
    this.s3 =
      env.STORAGE_BUCKET === undefined || env.STORAGE_ENDPOINT === undefined || env.STORAGE_ACCESS_KEY === undefined || env.STORAGE_SECRET_KEY === undefined
        ? null
        : new S3Client({
            region: env.STORAGE_REGION,
            endpoint: env.STORAGE_ENDPOINT,
            forcePathStyle: true,
            credentials: { accessKeyId: env.STORAGE_ACCESS_KEY, secretAccessKey: env.STORAGE_SECRET_KEY },
          });
  }

  get keepsItsOwnFiles(): boolean {
    return this.s3 === null;
  }

  /** A link the panel may PUT one photo to. */
  async link(ask: UploadAsk): Promise<UploadLink> {
    if (ask.bytes > MOST_IMAGE_BYTES) throw new BadUploadException("That photo is over 2 MB", "TOO_LARGE");

    const key = `products/${new Date(this.clock.now()).getUTCFullYear()}/${randomUUID()}.${IMAGE_EXTENSIONS[ask.contentType]}`;
    const expiresAt = this.clock.now().getTime() + GOOD_FOR_SECONDS * 1_000;
    const headers = { "Content-Type": ask.contentType };

    if (this.s3 !== null && this.env.STORAGE_BUCKET !== undefined && this.env.STORAGE_PUBLIC_URL !== undefined) {
      const uploadUrl = await getSignedUrl(
        this.s3,
        new PutObjectCommand({ Bucket: this.env.STORAGE_BUCKET, Key: key, ContentType: ask.contentType, ContentLength: ask.bytes }),
        { expiresIn: GOOD_FOR_SECONDS },
      );
      // The signature covers the length and the type, so storage refuses anything else.
      return { uploadUrl, headers, imageUrl: `${this.env.STORAGE_PUBLIC_URL}/${key}`, expiresAt: new Date(expiresAt).toISOString(), mostBytes: ask.bytes };
    }

    const ticket = randomUUID();
    this.forgetOld();
    this.pending.set(ticket, { key, contentType: ask.contentType, mostBytes: ask.bytes, expiresAt });
    const base = this.env.API_PUBLIC_URL ?? `http://localhost:${this.env.PORT}`;
    return {
      uploadUrl: `${base}/v1/admin/catalogue/uploads/${ticket}`,
      headers,
      imageUrl: `${base}/v1/uploads/${key}`,
      expiresAt: new Date(expiresAt).toISOString(),
      mostBytes: ask.bytes,
    };
  }

  /**
   * Takes the bytes of a link made above, once. Refuses anything bigger than
   * the link promised, anything over 2 MB, and anything whose first bytes are
   * not a jpg, png or webp — whatever the request says it is.
   */
  async accept(ticket: string, contentType: string | undefined, bytes: Buffer): Promise<{ imageUrl: string }> {
    const waiting = this.take(ticket);
    if (waiting === null) throw new BadUploadException("That upload link has been used already, or has run out", "LINK_SPENT");
    if (bytes.length === 0) throw new BadUploadException("There was nothing in that upload", "EMPTY");
    if (bytes.length > Math.min(waiting.mostBytes, MOST_IMAGE_BYTES)) throw new BadUploadException("That photo is bigger than the link allowed", "TOO_LARGE");

    const real = sniff(bytes);
    if (real === null) throw new BadUploadException("That file is not a jpg, png or webp", "WRONG_TYPE");
    if (real !== waiting.contentType) throw new BadUploadException(`The link was for a ${waiting.contentType}, but that file is a ${real}`, "WRONG_TYPE");
    if (contentType !== undefined && contentType.split(";")[0]?.trim() !== real) {
      throw new BadUploadException("The Content-Type does not match the file", "WRONG_TYPE");
    }

    const where = resolve(this.env.STORAGE_LOCAL_DIR, waiting.key);
    if (!where.startsWith(resolve(this.env.STORAGE_LOCAL_DIR) + (process.platform === "win32" ? "\\" : "/"))) {
      throw new BadUploadException("That upload link is not valid", "LINK_SPENT");
    }
    await mkdir(dirname(where), { recursive: true });
    await writeFile(where, bytes);
    this.logger.log(`Kept ${bytes.length} bytes as ${waiting.key}`);

    const base = this.env.API_PUBLIC_URL ?? `http://localhost:${this.env.PORT}`;
    return { imageUrl: `${base}/v1/uploads/${waiting.key}` };
  }

  /** Where the API serves the photos it keeps itself. */
  get localRoot(): string {
    return join(process.cwd(), this.env.STORAGE_LOCAL_DIR);
  }

  /** A link is good once: taking it also spends it. */
  private take(ticket: string): Pending | null {
    const waiting = this.pending.get(ticket);
    if (waiting === undefined) return null;
    this.pending.delete(ticket);
    return waiting.expiresAt < this.clock.now().getTime() ? null : waiting;
  }

  private forgetOld(): void {
    const now = this.clock.now().getTime();
    for (const [ticket, waiting] of this.pending) if (waiting.expiresAt < now) this.pending.delete(ticket);
  }
}

/** Compares two secrets without giving away how much of one is right. */
export function sameSecret(a: string, b: string): boolean {
  const left = createHash("sha256").update(a).digest();
  const right = createHash("sha256").update(b).digest();
  return timingSafeEqual(left, right);
}
