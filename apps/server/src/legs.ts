import { metersBetween, type Leg, type Point } from "@repo/shared";
import { requireThat } from "./db.ts";
import type { Store } from "./store.ts";

const walkMinutes = 25, furthest = 300_000, most = 24, kept = 90 * 86_400_000;

/** `19.4326,-99.1332|19.4361,-99.1406`, the stops of one day in order. */
export function parsePoints(text: string): Point[] {
  const points = text.split("|").map(pair => {
    const [lat, lng, ...rest] = pair.split(",").map(Number);
    requireThat(!rest.length && Math.abs(lat) <= 90 && Math.abs(lng) <= 180, "Give each stop as lat,lng.");
    return { lat, lng };
  });
  requireThat(points.length > 1 && points.length <= most, `Give 2 to ${most} stops.`);
  return points;
}

/** How to get from each stop to the next. Nobody drives between continents, so those have no answer. */
export async function legs(store: Store, points: Point[], key: string | undefined, get: typeof fetch = fetch): Promise<(Leg | null)[]> {
  return Promise.all(points.slice(1).map(async (to, i) => {
    const from = points[i], meters = metersBetween(from, to);
    if (meters < 15 || meters > furthest) return null;
    // A few meters don't change the way there, so this also finds what someone else asked for.
    const path = [from, to].map(({ lat, lng }) => `${lat.toFixed(4)},${lng.toFixed(4)}`).join("|");
    const saved = store.sql<{ data: string }>("SELECT data FROM legs WHERE path=? AND at>?", path, store.now() - kept)[0];
    if (saved) return JSON.parse(saved.data) as Leg;
    const walk = meters < walkMinutes * 80 && key ? await route(from, to, "walk", key, get) : undefined;
    const leg = walk && walk.minutes <= walkMinutes ? walk : ((key && (await route(from, to, "drive", key, get))) || walk);
    if (!leg) return meters < 1500 ? { mode: "walk", meters: Math.round(meters * 1.3), minutes: Math.round((meters * 1.3) / 80) } : null;
    store.sql("INSERT INTO legs(path,data,at) VALUES(?,?,?) ON CONFLICT(path) DO UPDATE SET data=excluded.data,at=excluded.at", path, JSON.stringify(leg), store.now());
    return leg;
  }));
}

async function route(from: Point, to: Point, mode: Leg["mode"], key: string, get: typeof fetch): Promise<Leg | undefined> {
  const end = ({ lat, lng }: Point) => ({ location: { latLng: { latitude: lat, longitude: lng } } });
  try {
    const response = await get("https://routes.googleapis.com/directions/v2:computeRoutes", {
      method: "POST", signal: AbortSignal.timeout(8000),
      headers: { "content-type": "application/json", "x-goog-api-key": key, "x-goog-fieldmask": "routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline" },
      body: JSON.stringify({ origin: end(from), destination: end(to), travelMode: mode === "walk" ? "WALK" : "DRIVE" }),
    });
    if (!response.ok) throw new Error(`Routes answered ${response.status}`);
    const found = ((await response.json()) as { routes?: { duration: string; distanceMeters?: number; polyline?: { encodedPolyline?: string } }[] }).routes?.[0];
    return found && { mode, minutes: Math.round(parseFloat(found.duration) / 60), meters: found.distanceMeters ?? 0, line: found.polyline?.encodedPolyline };
  } catch (error) {
    console.error("Route failed", error);
  }
}
