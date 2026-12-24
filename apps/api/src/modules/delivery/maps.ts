export interface Point {
  lat: number;
  lng: number;
}

/** The map service did not answer, or refused to. Says nothing about the address. */
export class MapsUnavailableError extends Error {
  override readonly name = "MapsUnavailableError";
}

/** What the shop needs from a map service, so the company behind it can be swapped. */
export abstract class MapsProvider {
  /**
   * How far a rider travels, or null when no road goes there.
   * Throws MapsUnavailableError when the service cannot say.
   */
  abstract distanceKm(origin: Point, destination: Point): Promise<number | null>;

  /** Where a written address is, or null when nothing matches. Throws the same error. */
  abstract geocode(text: string): Promise<Point | null>;
}

const EARTH_RADIUS_KM = 6_371;

/** The straight line over the ground, which is always shorter than the road. */
export function straightLineKm(from: Point, to: Point): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const halfLat = Math.sin(radians(to.lat - from.lat) / 2);
  const halfLng = Math.sin(radians(to.lng - from.lng) / 2);
  const a = halfLat ** 2 + Math.cos(radians(from.lat)) * Math.cos(radians(to.lat)) * halfLng ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** For tests: plain maths, no network and no key. Knows only the addresses it is given. */
export class HaversineProvider extends MapsProvider {
  constructor(private readonly addresses: Readonly<Record<string, Point>> = {}) {
    super();
  }

  override distanceKm(origin: Point, destination: Point): Promise<number | null> {
    return Promise.resolve(straightLineKm(origin, destination));
  }

  override geocode(text: string): Promise<Point | null> {
    return Promise.resolve(this.addresses[text] ?? null);
  }
}
