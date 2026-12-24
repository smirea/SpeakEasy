import { formatMinutes } from "./itemTypes.ts";

export type Point = { lat: number; lng: number };
/** How to get from one stop to the next. `line` is an encoded polyline. */
export type Leg = { mode: "walk" | "drive"; minutes: number; meters: number; line?: string };
export function legText({ mode, minutes }: Leg) {
  return `${formatMinutes(Math.max(1, minutes))} ${mode}`;
}

/** How far apart two places are, as the crow flies. */
export function metersBetween(a: Point, b: Point) {
  const rad = Math.PI / 180, dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}
/** A distance in the unit someone chose. Without one it is metric. */
export function formatMeters(meters: number, unit?: string) {
  if (unit === "mi") {
    const miles = meters / 1609.344;
    return miles < 0.19 ? `${Math.round((meters * 3.28084) / 50) * 50} ft` : `${miles.toFixed(miles < 10 ? 1 : 0)} mi`;
  }
  return meters < 950 ? `${Math.max(1, Math.round(meters / 50)) * 50} m` : `${(meters / 1000).toFixed(meters < 9500 ? 1 : 0)} km`;
}

/** The points of an encoded polyline. */
export function decodeLine(line: string): Point[] {
  const points: Point[] = [];
  let at = 0, lat = 0, lng = 0;
  const next = () => {
    let value = 0, shift = 0, byte: number;
    do {
      byte = line.charCodeAt(at++) - 63;
      value |= (byte & 31) << shift;
      shift += 5;
    } while (byte >= 32 && at < line.length);
    return value & 1 ? ~(value >> 1) : value >> 1;
  };
  while (at < line.length) {
    lat += next();
    lng += next();
    points.push({ lat: lat / 1e5, lng: lng / 1e5 });
  }
  return points;
}

/** The least time to allow between two places: a straight line, a detour, and the usual way to cover that distance. */
export function travelMinutes(meters: number) {
  if (meters < 1500) return Math.ceil(meters / 70);
  // Across a city, then between cities by a fast train.
  return Math.round(meters < 40_000 ? 8 + (meters * 1.3) / 450 : 45 + meters / 3000);
}
