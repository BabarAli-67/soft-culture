import { Inject, Injectable, Logger, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import { deliveryFee, type DeliveryQuoteResponse, type DeliverySettings, DomainError, isInRange } from "@sc/shared";
import type { Redis } from "ioredis";
import { ENV, type Env } from "../../config/env.js";
import { PrismaService } from "../../database/prisma.service.js";
import { REDIS } from "../../redis/redis.module.js";
import { MapsProvider, MapsUnavailableError, type Point, straightLineKm } from "./maps.js";

const CACHE_SECONDS = 24 * 60 * 60;
/** Stored when no road goes there, so that answer is not paid for twice either. */
const NO_ROUTE = "none";

/** A box around Pakistan. It takes in some of its neighbours: the radius does the exact work. */
const PAKISTAN = { south: 23.5, north: 37.1, west: 60.8, east: 77.9 };

export class DeliveryPointError extends DomainError<"OUTSIDE_PAKISTAN" | "NO_ROUTE"> {
  override readonly name = "DeliveryPointError";
}

/** To 4 decimals, about 11 metres: close enough for a fee, and it lets neighbours share an answer. */
const rounded = ({ lat, lng }: Point): Point => ({ lat: Number(lat.toFixed(4)), lng: Number(lng.toFixed(4)) });
const written = ({ lat, lng }: Point) => `${lat.toFixed(4)},${lng.toFixed(4)}`;

@Injectable()
export class DeliveryService {
  private readonly logger = new Logger(DeliveryService.name);
  /** Lookups in progress, so two requests at the same moment make one call. */
  private readonly asking = new Map<string, Promise<number | null>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly maps: MapsProvider,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** For one address, before anything is in the cart, so free delivery over an amount is not applied. */
  async quote(branch: string, point: Point): Promise<DeliveryQuoteResponse> {
    const { distanceKm, settings } = await this.measure(branch, point);
    const { maxRadiusKm } = settings;
    if (!isInRange(distanceKm, settings)) return { inRange: false, feePaisa: null, distanceKm, maxRadiusKm };
    return { inRange: true, feePaisa: deliveryFee(distanceKm, 0, settings), distanceKm, maxRadiusKm };
  }

  /** What this cart pays for delivery. Throws a DeliveryError when the address is out of range. */
  async fee(branch: string, point: Point, subtotalPaisa: number): Promise<number> {
    const { distanceKm, settings } = await this.measure(branch, point);
    return deliveryFee(distanceKm, subtotalPaisa, settings);
  }

  private async measure(branch: string, point: Point): Promise<{ distanceKm: number; settings: DeliverySettings }> {
    const { lat, lng } = point;
    if (lat < PAKISTAN.south || lat > PAKISTAN.north || lng < PAKISTAN.west || lng > PAKISTAN.east) {
      throw new DeliveryPointError("OUTSIDE_PAKISTAN", "We only deliver inside Pakistan");
    }
    const { position, settings } = await this.shop(branch);
    const distanceKm = await this.distance(rounded(position), rounded(point));
    if (distanceKm === null) {
      throw new DeliveryPointError("NO_ROUTE", "We cannot find a road to that point. Move the pin, or choose pickup");
    }
    return { distanceKm, settings };
  }

  private async shop(slug: string): Promise<{ position: Point; settings: DeliverySettings }> {
    const branch = await this.prisma.branch.findUnique({
      where: { slug },
      select: {
        lat: true,
        lng: true,
        settings: {
          select: { deliveryRatePaisa: true, maxRadiusKm: true, minDeliveryFeePaisa: true, freeDeliveryOverPaisa: true },
        },
      },
    });
    if (!branch?.settings) throw new NotFoundException("No such branch");
    if (branch.lat === null || branch.lng === null) {
      this.logger.warn(`Branch "${slug}" has no map position, so it cannot quote a delivery`);
      throw this.unavailable();
    }
    const { deliveryRatePaisa, maxRadiusKm, minDeliveryFeePaisa, freeDeliveryOverPaisa } = branch.settings;
    return {
      position: { lat: Number(branch.lat), lng: Number(branch.lng) },
      settings: {
        ratePaisa: Number(deliveryRatePaisa),
        maxRadiusKm: Number(maxRadiusKm),
        minFeePaisa: minDeliveryFeePaisa === null ? null : Number(minDeliveryFeePaisa),
        freeOverPaisa: freeDeliveryOverPaisa === null ? null : Number(freeDeliveryOverPaisa),
      },
    };
  }

  private async distance(from: Point, to: Point): Promise<number | null> {
    // The shop is part of the key: if it moves, old distances no longer count.
    const key = `delivery:distance:${written(from)}:${written(to)}`;
    let lookup = this.asking.get(key);
    if (!lookup) {
      lookup = this.lookUp(key, from, to).finally(() => this.asking.delete(key));
      this.asking.set(key, lookup);
    }
    try {
      return await lookup;
    } catch (error) {
      if (!(error instanceof MapsUnavailableError)) throw error;
      // In whole metres, as Google answers.
      if (this.env.MAPS_FAILURE_POLICY === "STRAIGHT_LINE") return Math.round(straightLineKm(from, to) * 1_000) / 1_000;
      throw this.unavailable();
    }
  }

  private async lookUp(key: string, from: Point, to: Point): Promise<number | null> {
    const held = await this.cached(() => this.redis.get(key));
    if (held === NO_ROUTE) return null;
    if (held) return Number(held);

    const km = await this.maps.distanceKm(from, to);
    await this.cached(() => this.redis.set(key, km === null ? NO_ROUTE : String(km), "EX", CACHE_SECONDS));
    return km;
  }

  /** Without Redis every lookup is paid for, but customers can still order. */
  private async cached<T>(command: () => Promise<T>): Promise<T | null> {
    try {
      return await command();
    } catch (error) {
      this.logger.warn(`Distance cache skipped: ${(error as Error).message}`);
      return null;
    }
  }

  private unavailable(): ServiceUnavailableException {
    return new ServiceUnavailableException("Delivery quote unavailable - choose pickup");
  }
}
