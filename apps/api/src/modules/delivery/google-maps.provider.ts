import { Logger } from "@nestjs/common";
import { z } from "zod";
import { MapsProvider, MapsUnavailableError, type Point, straightLineKm } from "./maps.js";

const ROUTES_URL = "https://routes.googleapis.com/directions/v2:computeRoutes";
const GEOCODE_URL = "https://maps.googleapis.com/maps/api/geocode/json";

const routesSchema = z.object({
  routes: z.array(z.object({ distanceMeters: z.int().nonnegative().optional() })).optional(),
});

const geocodeSchema = z.object({
  status: z.string(),
  results: z.array(z.object({ geometry: z.object({ location: z.object({ lat: z.number(), lng: z.number() }) }) })).default([]),
});

/** Answers that mean "fix the account", not "try again": the key, the billing or the quota. */
const ACCOUNT_PROBLEMS = new Set(["401", "403", "429", "OVER_DAILY_LIMIT", "OVER_QUERY_LIMIT", "REQUEST_DENIED"]);

/** Without a road distance in the answer, only a pin this close to the shop can really be 0 km. */
const AT_THE_DOOR_KM = 0.5;

interface Options {
  timeoutMs?: number;
  fetch?: typeof fetch;
}

/**
 * Google Maps: the Routes API for distances and the Geocoding API for addresses.
 * Routes replaces the Distance Matrix API, which Google keeps off for new projects.
 *
 * The key stays on the server. Neither it nor an address may reach a log, so no
 * message here carries a URL, a response body or the original error.
 */
export class GoogleMapsProvider extends MapsProvider {
  private readonly logger = new Logger(GoogleMapsProvider.name);
  private readonly timeoutMs: number;
  private readonly fetch: typeof fetch;

  constructor(
    private readonly key: string | undefined,
    { timeoutMs = 2_000, fetch: send = fetch }: Options = {},
  ) {
    super();
    this.timeoutMs = timeoutMs;
    this.fetch = send;
  }

  override async distanceKm(origin: Point, destination: Point): Promise<number | null> {
    const waypoint = ({ lat, lng }: Point) => ({ location: { latLng: { latitude: lat, longitude: lng } } });
    const { routes = [] } = await this.ask("Distance", routesSchema, ROUTES_URL, (key) => ({
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key, "X-Goog-FieldMask": "routes.distanceMeters" },
      // Without traffic: the same address must cost the same all day.
      body: JSON.stringify({
        origin: waypoint(origin),
        destination: waypoint(destination),
        travelMode: "DRIVE",
        routingPreference: "TRAFFIC_UNAWARE",
      }),
    }));

    const [route] = routes;
    if (!route) return null;
    if (route.distanceMeters !== undefined) return route.distanceMeters / 1_000;
    // Google leaves out a distance of 0. Anywhere else, a missing one is a fault, not a free delivery.
    if (straightLineKm(origin, destination) <= AT_THE_DOOR_KM) return 0;
    throw this.unavailable("Distance", "the answer has no distance");
  }

  override async geocode(text: string): Promise<Point | null> {
    const url = new URL(GEOCODE_URL);
    url.searchParams.set("address", text);
    url.searchParams.set("components", "country:PK");
    const { status, results } = await this.ask("Address", geocodeSchema, url, (key) => {
      url.searchParams.set("key", key);
      return {};
    });
    if (status === "ZERO_RESULTS") return null;
    if (status !== "OK") throw this.unavailable("Address", status);
    return results[0]?.geometry.location ?? null;
  }

  private async ask<T extends z.ZodType>(what: string, schema: T, url: string | URL, request: (key: string) => RequestInit): Promise<z.output<T>> {
    if (!this.key) throw new MapsUnavailableError("GOOGLE_MAPS_SERVER_KEY is not set");
    const init = { ...request(this.key), signal: AbortSignal.timeout(this.timeoutMs) };

    let response: Response;
    let body: unknown;
    try {
      response = await this.fetch(url, init);
      body = response.ok ? await response.json() : undefined;
    } catch {
      throw this.unavailable(what, init.signal.aborted ? `no answer within ${this.timeoutMs} ms` : "the request failed");
    }
    if (!response.ok) throw this.unavailable(what, String(response.status));

    const parsed = schema.safeParse(body);
    if (!parsed.success) throw this.unavailable(what, "the answer has an unexpected shape");
    return parsed.data;
  }

  private unavailable(what: string, reason: string): MapsUnavailableError {
    const message = `${what} lookup failed: ${reason}`;
    // An error, so it can raise an alert: nobody can order delivery until someone fixes it.
    if (ACCOUNT_PROBLEMS.has(reason)) this.logger.error(`Google Maps key, billing or quota problem. ${message}`);
    else this.logger.warn(message);
    return new MapsUnavailableError(message);
  }
}
