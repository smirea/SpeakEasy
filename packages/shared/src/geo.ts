export type Point = { lat: number; lng: number };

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
