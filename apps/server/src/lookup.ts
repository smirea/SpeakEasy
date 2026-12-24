import { airbnbId, isMapUrl, metersBetween, stayDates, weekdays, type ItemFields, type ItemType, type LinkPreview } from "@repo/shared";
import { hasImageSignature } from "./files.ts";
import type { Found } from "./lists.ts";
import { linkPreview, previewImage, readPage, webUrl } from "./preview.ts";

export type Wanted = {
  name: string;
  href?: string;
  /** Where the trip is, to tell apart places that share a name. */
  near?: { lat: number; lng: number };
  /** Only a match with this listing counts, once one is known. */
  origin?: string;
};
type Fetch = typeof fetch;
type Json = Record<string, any>;

// Airbnb and Google Maps answer an unknown client with an empty page.
const browser = {
  "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
  "accept-language": "en-US,en",
};
export const maxPhotos = 8;
const timeout = () => AbortSignal.timeout(12_000);
/** The answer, or nothing when there is no such page or place. Throws on anything else, which says nothing about it. */
async function answered(response: Response) {
  if (response.ok) return response;
  // A Worker has six connections at once, and an unread body keeps one.
  await response.body?.cancel();
  if ([400, 404, 410].includes(response.status)) return;
  throw new Error(`${response.url} answered ${response.status}`);
}

/** Finds out what a link or a name stands for. Null when nothing matches, undefined when it couldn't ask and should try again later. */
export async function lookup(wanted: Wanted, key: string | undefined, get: Fetch = fetch): Promise<Found | null | undefined> {
  try {
    const url = wanted.href ? webUrl(wanted.href) : undefined;
    const listing = wanted.origin?.startsWith("airbnb:") ? wanted.origin.slice(7) : url && airbnbId(url);
    if (listing) return await airbnb(listing, url, get);
    if (wanted.origin?.startsWith("google:")) return key ? await place(wanted.origin.slice(7), key, get) : null;
    if (url && isMapUrl(url)) {
      const link = await mapLink(url, get);
      const known = link.placeId ?? (link.cid && cidPlaceId(link.cid)), exactly = key && known ? await place(known, key, get, link.cid) : null;
      if (exactly || link.placeId) return exactly;
      return key ? await search({ ...wanted, ...link, name: link.name ?? wanted.name }, key, get) : { fields: link.near ?? {}, photos: [] };
    }
    const [page, spot] = await Promise.all([
      url ? linkPreview(url.href, get) : null,
      // A restaurant's own site has no rating or hours. Google does, and says whose site it is.
      key ? search({ ...wanted, site: url?.hostname }, key, get) : null,
    ]);
    if (spot) return { ...spot, fields: { ...spot.fields, ...(url && { href: url.href }) } };
    return page && fromPage(page);
  } catch (error) {
    console.error("Lookup failed", error);
  }
}

function fromPage({ title, description, image }: LinkPreview): Found {
  return { ...(title && { name: title.slice(0, 120) }), fields: { ...(description && { summary: brief(description) }) }, photos: image ? [image] : [] };
}
function brief(text: string, limit = 280) {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= limit) return clean;
  const cut = clean.slice(0, limit), end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "));
  return end > limit / 2 ? cut.slice(0, end + 1) : cut.slice(0, cut.lastIndexOf(" ")) + "…";
}

// Google Maps

type MapLink = { name?: string; near?: { lat: number; lng: number }; cid?: string; placeId?: string; exact?: boolean };
/** What a map link names. A short one only says so by where it leads. */
export async function mapLink(url: URL, get: Fetch): Promise<MapLink> {
  let next = url;
  for (let hop = 0; hop < 4 && next.hostname.endsWith("goo.gl"); hop++) {
    const response = await get(next.href, { redirect: "manual", headers: browser, signal: timeout() });
    if (response.status >= 400) await answered(response);
    else await response.body?.cancel();
    const to = webUrl(response.headers.get("location") ?? "", next);
    if (!to) break;
    next = to;
  }
  return readMapUrl(next);
}
export function readMapUrl(url: URL): MapLink {
  const { href, pathname, searchParams } = url;
  const words = /\/maps\/(?:place|search)\/([^/@]+)/.exec(pathname)?.[1] ?? searchParams.get("query") ?? searchParams.get("q") ?? undefined;
  const pin = /!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/.exec(href) ?? /@(-?\d+\.\d+),(-?\d+\.\d+)/.exec(href);
  const hex = /!1s0x[a-f0-9]+:0x([a-f0-9]+)/.exec(href)?.[1];
  const placeId = searchParams.get("query_place_id") ?? searchParams.get("place_id") ?? /^place_id:(.+)$/.exec(words ?? "")?.[1] ??
    /!1s(ChI[\w-]+)/.exec(href)?.[1];
  const cid = searchParams.get("cid") ?? (hex && BigInt("0x" + hex).toString());
  let name: string | undefined;
  try { name = words && decodeURIComponent(words.replace(/\+/g, " ")).trim(); } catch { /* A broken escape names nothing. */ }
  const point = name && /^(-?\d+\.\d+),\s*(-?\d+\.\d+)$/.exec(name);
  if (point) name = undefined;
  const at = point || pin;
  return { ...(name && { name }), ...(at && { near: { lat: Number(at[1]), lng: Number(at[2]) }, exact: true }), ...(cid && { cid }), ...(placeId && { placeId }) };
}
/**
 * The place ID for the number in a map link. An ID is two numbers, where a place is and which one it is, and Google
 * answers without the first. Searching for its name instead misses places Google calls something else.
 */
function cidPlaceId(cid: string) {
  if (!/^\d{1,20}$/.test(cid)) return;
  const bytes = new DataView(new ArrayBuffer(20));
  bytes.setUint16(0, 0x0a12);
  bytes.setUint8(2, 0x09);
  bytes.setUint8(11, 0x11);
  bytes.setBigUint64(12, BigInt(cid), true);
  return btoa(String.fromCharCode(...new Uint8Array(bytes.buffer))).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

const placeFields = [
  "id", "displayName", "primaryType", "primaryTypeDisplayName", "types", "location", "addressComponents", "googleMapsUri", "websiteUri", "rating",
  "userRatingCount", "priceLevel", "regularOpeningHours", "photos", "editorialSummary", "reviewSummary", "reviews", "businessStatus",
];
const api = "https://places.googleapis.com/v1/";
// Requests that carry the key use `redirect: "manual"`, so it never follows one. The deployed Worker throws on "error", which local Wrangler accepts.

async function place(id: string, key: string, get: Fetch, cid?: string) {
  const response = await answered(await get(`${api}places/${encodeURIComponent(id)}`, { redirect: "manual", headers: { "x-goog-api-key": key, "x-goog-fieldmask": placeFields.join(",") }, signal: timeout() }));
  if (!response) return null;
  const found = await response.json() as Json;
  return (cid ? matchesCid(found, cid) : found.id === id) ? fromGoogle(found) : null;
}
async function search({ name, near, cid, exact, site }: Wanted & MapLink & { site?: string }, key: string, get: Fetch) {
  const response = await answered(await get(`${api}places:searchText`, {
    method: "POST", redirect: "manual", signal: timeout(),
    headers: { "content-type": "application/json", "x-goog-api-key": key, "x-goog-fieldmask": placeFields.map(field => "places." + field).join(",") },
    body: JSON.stringify({
      textQuery: name, pageSize: 5,
      ...(near && { locationBias: { circle: { center: { latitude: near.lat, longitude: near.lng }, radius: exact ? 500 : 50_000 } } }),
    }),
  }));
  if (!response) return null;
  const { places = [] } = await response.json() as { places?: Json[] };
  const match = pickPlace(places, { name, near, cid, exact, site });
  return match ? fromGoogle(match) : null;
}
const words = (text: string) =>
  text.normalize("NFKD").replace(/\p{Mark}/gu, "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(word => word.length > 2 && !/^(the|and|del|las|los|bar)$/.test(word));
const host = (url: string | undefined) => (url && URL.canParse(url) ? new URL(url).hostname.replace(/^www\./, "") : undefined);
function matchesCid(place: Json, cid: string) {
  return webUrl(place.googleMapsUri)?.searchParams.get("cid") === cid;
}
/** An explicit ID wins. A shared website still needs a matching name and location. */
export function pickPlace(places: Json[], { name, near, cid, exact, site, placeId }: Wanted & MapLink & { site?: string }) {
  if (cid || placeId) return places.find(one => (!cid || matchesCid(one, cid)) && (!placeId || one.id === placeId));
  const own = site && host(`https://${site}`), asked = words(name);
  return places.find(one => {
    const theirs = words(one.displayName?.text ?? ""), shared = asked.filter(word => theirs.includes(word)).length;
    const sameSite = own && host(one.websiteUri) === own;
    // One word in common says little, unless both names start with it.
    const telling = shared > 1 || asked.length === 1 || asked[0] === theirs[0];
    const alike = shared > 0 && telling && shared >= Math.min(asked.length, theirs.length) * (exact ? 0.5 : 0.75);
    if (!alike || (own && !sameSite && (!near || shared !== asked.length))) return false;
    if (!near) return true;
    if (!one.location) return false;
    const away = metersBetween(near, { lat: one.location.latitude, lng: one.location.longitude });
    return away < (exact ? 1000 : 60_000);
  });
}

const levels: Record<string, number> = { PRICE_LEVEL_INEXPENSIVE: 1, PRICE_LEVEL_MODERATE: 2, PRICE_LEVEL_EXPENSIVE: 3, PRICE_LEVEL_VERY_EXPENSIVE: 4 };
export function googleType(types: string[] = [], primary = ""): ItemType | undefined {
  const any = (...names: string[]) => [primary, ...types].some(type => names.includes(type));
  if (any("lodging", "hotel")) return "stay";
  if (/restaurant|cafe|coffee|bakery|bar$|pub$|food|ice_cream/.test(primary) || any("restaurant", "cafe", "bar", "bakery")) return "food";
  if (/park$|store$|shop$|market|mall|neighborhood|plaza|garden|library/.test(primary) || any("neighborhood", "park", "store", "market", "shopping_mall")) return "place";
  if (any("airport", "train_station", "bus_station", "transit_station")) return "travel";
  if (any("locality")) return "city";
  if (any("tourist_attraction", "museum", "event_venue", "performing_arts_theater", "art_gallery", "historical_landmark", "amusement_park", "stadium")) return "activity";
}
const pad = (value = 0) => String(value).padStart(2, "0");
export function openHours(periods: Json[] | undefined): ItemFields["open"] {
  if (!periods?.length) return;
  // One period without an end is a place that never closes.
  if (!periods[0].close) return Object.fromEntries(weekdays.map(day => [day, "24 hours"]));
  const days: Record<string, string[]> = {};
  for (const { open, close } of periods.toSorted((a, b) => a.open.hour * 60 + a.open.minute - b.open.hour * 60 - b.open.minute))
    (days[weekdays[(open.day + 6) % 7]] ??= []).push(`${pad(open.hour)}:${pad(open.minute)}–${pad(close.hour)}:${pad(close.minute)}`);
  return Object.fromEntries(weekdays.filter(day => days[day]).map(day => [day, days[day].join(", ")]));
}
export function fromGoogle(found: Json): Found {
  // The full name, as the short one can be "Roma Nte.". Small towns number their districts, which tells nobody where a place is.
  const part = (type: string) => found.addressComponents?.find((one: Json) => one.types?.includes(type) && /\p{L}/u.test(one.longText))?.longText as string | undefined;
  const type = googleType(found.types, found.primaryType);
  const area = part("neighborhood") ?? part("sublocality_level_1") ?? part("sublocality") ?? part("locality");
  const open = openHours(found.regularOpeningHours?.periods);
  const kind = found.primaryTypeDisplayName?.text as string | undefined;
  const summary = found.editorialSummary?.text ?? found.reviewSummary?.text?.text;
  const quotes = (found.reviews as Json[] ?? []).filter(one => one.rating >= 4 && one.text?.text?.length > 40)
    .slice(0, 3).map(one => ({ text: brief(one.text.text, 200), ...(one.authorAttribution?.displayName && { by: String(one.authorAttribution.displayName).slice(0, 60) }) }));
  const known: Record<string, unknown> = {
    ...(type === "food" && kind && { cuisine: kind.replace(/ restaurant$/i, "") }), ...(type === "place" && kind && { kind }),
  };
  return {
    name: found.displayName?.text, type, photos: (found.photos as Json[] ?? []).slice(0, maxPhotos).map(photo => `${api}${photo.name}/media?maxWidthPx=1200`),
    fields: {
      origin: `google:${found.id}`, mapsUrl: found.googleMapsUri?.replace(/&g_mp=.*/, ""),
      ...(found.location && { lat: found.location.latitude, lng: found.location.longitude }),
      ...(area && { place: area.slice(0, 120) }), ...(found.rating && { rating: found.rating, reviews: found.userRatingCount ?? 0 }),
      ...(levels[found.priceLevel] && { priceLevel: levels[found.priceLevel] }), ...(open && { open }), ...(summary && { summary: brief(summary) }),
      ...(quotes.length && { quotes }), ...(Object.keys(known).length && { details: known as ItemFields["details"] }),
      ...(found.businessStatus === "CLOSED_PERMANENTLY" && { note: "Permanently closed" }),
    },
  };
}

// Airbnb

// airbnb.com sends Cloudflare to a form that only a browser submits. The Canadian site has the same listings.
const airbnbSite = "https://www.airbnb.ca";
async function airbnb(id: string, from: URL | undefined, get: Fetch): Promise<Found | null> {
  const ask = (path: string, query: Record<string, string>) =>
    get(`${airbnbSite}${path}?${new URLSearchParams(query)}`, { headers: { ...browser, accept: "text/html" }, signal: timeout() }).then(answered).then(response => response?.text() ?? "");
  const stay = stayDates(from);
  const [room, book] = await Promise.all([
    ask(`/rooms/${id}`, { currency: "USD" }),
    stay ? ask(`/book/stays/${id}`, {
      checkin: stay.from, checkout: stay.to, numberOfAdults: String(stay.guests), numberOfGuests: String(stay.guests), currency: "USD",
    }).catch(() => "") : "",
  ]);
  const found = room && await readRoom(room, id);
  if (!found) return null;
  const total = stay && readTotal(book);
  if (stay && total) Object.assign(found.fields, { price: total, currency: "USD", priceFor: stay, ...(stay.guests > 1 && { pricePerPerson: Math.round(total / stay.guests) }) });
  return found;
}
const script = (html: string, start: RegExp) => {
  const at = start.exec(html);
  if (!at) return;
  const from = at.index + at[0].length;
  try { return JSON.parse(html.slice(from, html.indexOf("</script>", from))) as Json; } catch { return; }
};
export async function readRoom(html: string, id: string): Promise<Found | null> {
  const blocks = [...html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].flatMap(([, text]) => {
    try { return JSON.parse(text) as Json; } catch { return []; }
  });
  const rental = blocks.find(one => one["@type"] === "VacationRental"), product = blocks.find(one => one["@type"] === "Product");
  const page = await readPage(html, new URL(airbnbSite));
  if (!rental && !page) return null;
  const title = page?.title ?? "", count = (word: string) => Number(new RegExp(`(\\d+(?:\\.\\d)?) ${word}\\b`).exec(title)?.[1]) || undefined;
  const rating = product?.aggregateRating ?? rental?.aggregateRating;
  const pictures = [...new Set([...(rental?.image ?? []), ...(html.match(/https:\/\/a0\.muscache\.com\/im\/pictures\/[^"\\?\s]+/g) ?? [])]
    .map(one => String(one).split("?")[0]))].filter(one => !/\/(user|User|airbnb-platform-assets|mediaverse)/.test(one));
  const area = /in ([^·]+?)(?: ·|$)/.exec(title)?.[1].trim();
  const beds = count("beds?"), bedrooms = count("bedrooms?"), baths = count("(?:shared |private )?baths?");
  return {
    name: String(rental?.name ?? page?.title ?? "").slice(0, 120) || undefined, type: "stay",
    photos: pictures.slice(0, maxPhotos).map(one => `${one}?im_w=1200`),
    fields: {
      origin: `airbnb:${id}`, href: `https://www.airbnb.com/rooms/${id}`,
      ...(rental?.latitude && { lat: Number(rental.latitude), lng: Number(rental.longitude) }), ...(area && { place: area.slice(0, 120) }),
      ...(rating && { rating: Number(rating.ratingValue), reviews: Number(rating.ratingCount) || 0 }),
      ...(rental?.description && { summary: brief(String(rental.description).replace(/<[^>]+>/g, " ")) }),
      details: { ...(bedrooms && { bedrooms }), ...(beds && { beds }), ...(baths && { baths }) },
    },
  };
}
/** The whole amount people would pay, fees and taxes included. */
export function readTotal(html: string): number | undefined {
  const state = script(html, /<script[^>]*id="data-deferred-state-0"[^>]*>/);
  const checkout = state?.niobeClientData?.find(([key]: [string]) => key.startsWith("stayCheckout"))?.[1]?.data?.presentation?.stayCheckout;
  const total = checkout?.sections?.temporaryQuickPayData?.bootstrapPayments?.productPriceBreakdown?.priceBreakdown?.total?.total;
  return total?.currency && total.currency !== "USD" ? undefined : Number(total?.amountMicros) / 1e6 || undefined;
}

/** Copies a picture, so it stays when a listing goes away. Returns nothing for anything that isn't one. */
export async function copyPhoto(bucket: R2Bucket, space: string, address: string, key: string | undefined, get: Fetch = fetch) {
  try {
    const google = address.startsWith(api);
    if (google && !key) return;
    const response = await previewImage(address, get, 10 * 1024 * 1024, google ? { "x-goog-api-key": key! } : undefined);
    if (!response.ok) return;
    const type = response.headers.get("content-type")!, bytes = new Uint8Array(await response.arrayBuffer());
    if (!hasImageSignature(bytes, type)) return;
    const id = crypto.randomUUID();
    await bucket.put(`${space}/${id}`, bytes, { customMetadata: { name: "photo", type, kind: "photo" } });
    return `file:${id}`;
  } catch (error) {
    console.error("Photo copy failed", error);
  }
}
