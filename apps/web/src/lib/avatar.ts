import type { Member } from "@repo/shared";

const colors = [
  ["#c8eae6", "#17695e"],
  ["#ffd9be", "#9a4629"],
  ["#dcdbf7", "#534f9a"],
  ["#cde2fc", "#245590"],
  ["#f6d2df", "#953e63"],
  ["#d8e8b9", "#526b2c"],
  ["#ffe3a6", "#8e571b"],
];

/** The initials and colors that stand in for a missing picture, the same everywhere a member appears. */
export function avatarFallback({ name, handle }: Pick<Member, "name" | "handle">) {
  const tint = [...handle].reduce((n, c) => (n * 17 + c.charCodeAt(0)) >>> 0, 0) % colors.length;
  const [background, color] = colors[tint];
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map(word => Array.from(word)[0])
    .join("")
    .toUpperCase();
  return { initials, background, color };
}
