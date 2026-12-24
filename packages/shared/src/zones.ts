// Everything on an itinerary is written in the time of the place it happens at. A zone says which time that is.

const formats = new Map<string, Intl.DateTimeFormat>();
function formatIn(zone: string) {
  let format = formats.get(zone);
  if (!format) formats.set(zone, format = new Intl.DateTimeFormat("en-US", {
    timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }));
  return format;
}
export function isZone(zone: string) {
  try {
    return !!formatIn(zone);
  } catch {
    return false;
  }
}
/** The date and time somewhere at one moment. Without a zone it is wherever this person is. */
export function clockIn(zone: string | undefined, at = Date.now()): { date: string; time: string } {
  if (!zone) {
    const now = new Date(at);
    return {
      date: [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(part => String(part).padStart(2, "0")).join("-"),
      time: now.toTimeString().slice(0, 5),
    };
  }
  const { year, month, day, hour, minute } = Object.fromEntries(formatIn(zone).formatToParts(at).map(part => [part.type, part.value]));
  return { date: `${year}-${month}-${day}`, time: `${hour}:${minute}` };
}
const asUtc = ({ date, time }: { date: string; time: string }) => Date.parse(`${date}T${time}:00Z`);
const offsets = new Map<string, number>();
/** Minutes a place is ahead of UTC on a date, at a time there. */
export function zoneOffset(zone: string, date: string, time = "12:00") {
  const id = `${zone} ${date} ${time}`;
  let offset = offsets.get(id);
  if (offset === undefined) {
    const wall = asUtc({ date, time });
    const ahead = (at: number) => asUtc(clockIn(zone, at)) - at;
    // The offset at the moment itself, which on a day the clocks change isn't the one at the first guess.
    offset = ahead(wall - ahead(wall)) / 60_000;
    if (offsets.size > 2000) offsets.clear();
    offsets.set(id, offset);
  }
  return offset;
}
/** How many minutes the clock at `to` is ahead of the one at `from`. */
export function zoneGap(from: string | undefined, to: string | undefined, date: string, time?: string) {
  return !from || !to || from === to ? 0 : zoneOffset(to, date, time) - zoneOffset(from, date, time);
}
/** The moment the clock at a place shows this, in minutes. Clocks nobody knows the zone of all count as the same one. */
export const momentAt = (zone: string | undefined, date: string, time = "00:00") => asUtc({ date, time }) / 60_000 - (zone ? zoneOffset(zone, date, time) : 0);
/** What the clock at a place shows at a moment from `momentAt`. */
export function clockAt(zone: string | undefined, moment: number): { date: string; time: string } {
  if (zone) return clockIn(zone, moment * 60_000);
  const text = new Date(moment * 60_000).toISOString();
  return { date: text.slice(0, 10), time: text.slice(11, 16) };
}
/** The city a zone is named after, such as `Mexico City`. */
export const zoneCity = (zone: string) => zone.split("/").at(-1)!.replaceAll("_", " ");
const names = new Map<string, Intl.DateTimeFormat>();
/** As short as tickets write it, such as `EST` or `GMT+9`, at a time there. */
export function zoneShort(zone: string, date: string, time = "12:00") {
  let format = names.get(zone);
  if (!format) names.set(zone, format = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "short" }));
  return format.formatToParts(momentAt(zone, date, time) * 60_000).find(part => part.type === "timeZoneName")!.value;
}
/** What the clock at a place is to someone whose own zone is another one. Nothing where both read the same. */
export function zoneNote(zone: string | undefined, own: string, date: string) {
  const gap = zone ? zoneGap(own, zone, date) : 0;
  if (!zone || !gap) return;
  const size = Math.abs(gap), hours = [size >= 60 && `${Math.floor(size / 60)} h`, size % 60 && `${size % 60} min`].filter(Boolean).join(" ");
  return `${zoneCity(zone)} time, ${hours} ${gap > 0 ? "ahead of" : "behind"} you`;
}
