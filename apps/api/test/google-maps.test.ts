import { describe, expect, test, vi } from "vitest";
import { GoogleMapsProvider } from "../src/modules/delivery/google-maps.provider.js";
import { HaversineProvider, MapsUnavailableError } from "../src/modules/delivery/maps.js";

const shop = { lat: 31.52, lng: 74.35 };
const customer = { lat: 31.55, lng: 74.33 };

const answering = (body: unknown, status = 200) => {
  const send = vi.fn<typeof fetch>(() => Promise.resolve(new Response(JSON.stringify(body), { status })));
  return { send, maps: new GoogleMapsProvider("server-key", { fetch: send }) };
};

describe("distance", () => {
  test("asks for the road distance, with the key in a header and never in the address", async () => {
    const { send, maps } = answering({ routes: [{ distanceMeters: 4_210 }] });
    expect(await maps.distanceKm(shop, customer)).toBe(4.21);

    const [url, init] = send.mock.calls[0] ?? [];
    expect(String(url)).toBe("https://routes.googleapis.com/directions/v2:computeRoutes");
    expect(init?.headers).toMatchObject({ "X-Goog-Api-Key": "server-key", "X-Goog-FieldMask": "routes.distanceMeters" });
    expect(JSON.parse(String(init?.body))).toEqual({
      origin: { location: { latLng: { latitude: 31.52, longitude: 74.35 } } },
      destination: { location: { latLng: { latitude: 31.55, longitude: 74.33 } } },
      travelMode: "DRIVE",
      routingPreference: "TRAFFIC_UNAWARE",
    });
  });

  test.each([[{}], [{ routes: [] }]])("no road there: %j", async (body) =>
    expect(await answering(body).maps.distanceKm(shop, customer)).toBeNull(),
  );

  test("a missing distance is 0 at the shop's door and a fault anywhere else", async () => {
    const { maps } = answering({ routes: [{}] });
    expect(await maps.distanceKm(shop, shop)).toBe(0);
    await expect(maps.distanceKm(shop, customer)).rejects.toThrow(MapsUnavailableError);
  });
});

describe("address", () => {
  test("looks only inside Pakistan", async () => {
    const { send, maps } = answering({ status: "OK", results: [{ geometry: { location: customer } }] });
    expect(await maps.geocode("12 Main Boulevard, Gulberg")).toEqual(customer);
    const url = new URL(String(send.mock.calls[0]?.[0]));
    expect(Object.fromEntries(url.searchParams)).toEqual({
      address: "12 Main Boulevard, Gulberg",
      components: "country:PK",
      key: "server-key",
    });
  });

  test("nothing found is not a fault, a refused key is", async () => {
    expect(await answering({ status: "ZERO_RESULTS", results: [] }).maps.geocode("nowhere")).toBeNull();
    await expect(answering({ status: "REQUEST_DENIED" }).maps.geocode("anywhere")).rejects.toThrow(MapsUnavailableError);
  });
});

describe("when Google cannot answer", () => {
  const failing = (send: typeof fetch, key: string | undefined = "server-key") => new GoogleMapsProvider(key, { fetch: send, timeoutMs: 20 });

  test("a slow call is given up on", async () => {
    const slow: typeof fetch = (_url, init) =>
      new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal?.reason as Error)));
    await expect(failing(slow).distanceKm(shop, customer)).rejects.toThrow("no answer within 20 ms");
  });

  test.each([403, 429, 500])("status %i", async (status) =>
    expect(answering({}, status).maps.distanceKm(shop, customer)).rejects.toThrow(MapsUnavailableError),
  );

  test("an answer that is not what was agreed", async () => {
    await expect(answering({ routes: [{ distanceMeters: "far" }] }).maps.distanceKm(shop, customer)).rejects.toThrow(MapsUnavailableError);
    const html: typeof fetch = () => Promise.resolve(new Response("<html>"));
    await expect(failing(html).distanceKm(shop, customer)).rejects.toThrow(MapsUnavailableError);
  });

  test("the error never carries the key or the address", async () => {
    const offline: typeof fetch = (url) => Promise.reject(new Error(`connect failed: ${String(url)}`));
    const error = await failing(offline).geocode("12 Main Boulevard").catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(MapsUnavailableError);
    expect(String(error)).not.toMatch(/server-key|Boulevard/);
  });

  test("without a key nothing is sent", async () => {
    const send = vi.fn<typeof fetch>();
    await expect(new GoogleMapsProvider(undefined, { fetch: send }).distanceKm(shop, customer)).rejects.toThrow(MapsUnavailableError);
    expect(send).not.toHaveBeenCalled();
  });
});

test("the test provider measures a straight line", async () => {
  const maps = new HaversineProvider({ Gulberg: customer });
  // One degree of latitude is 111.19 km.
  expect(await maps.distanceKm({ lat: 31, lng: 74 }, { lat: 32, lng: 74 })).toBeCloseTo(111.19, 1);
  expect(await maps.distanceKm(shop, shop)).toBe(0);
  expect(await maps.geocode("Gulberg")).toEqual(customer);
  expect(await maps.geocode("elsewhere")).toBeNull();
});
