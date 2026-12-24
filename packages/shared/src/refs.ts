import { docText } from "./blocks.ts";
import type { FileRef, Message } from "./index.ts";
import { messageSnippet } from "./references.ts";
import type { ListItem, Trip } from "./trip.ts";

/**
 * Something people need at hand for an item, such as its booking email, a boarding pass or the page that explains it.
 * A `file` can be one of the files of `message`.
 */
export type ItemRef = { message?: number; file?: FileRef; page?: string; href?: string; label?: string };

export function refKey({ message, file, page, href }: ItemRef) {
  return file ? `file:${file.key}` : message ? `message:${message}` : page ? `page:${page}` : href ?? "";
}
export type RefView = {
  key: string;
  kind: "email" | "message" | "image" | "file" | "page" | "link";
  title: string;
  /** Who it is from, or which site it is on. */
  from?: string;
  message?: Message;
  /** What a message says after its title. */
  body?: string;
  file?: FileRef;
  page?: string;
  href?: string;
};
export const isPicture = (file: FileRef) => /^image\/(jpeg|png|webp|gif|avif)\b/.test(file.type);
/**
 * An email's first line is its subject. What a forward repeats above the letter says nothing new, but each of those lines
 * comes once: a second `Date:` is the ticket's own.
 */
export function emailParts(text: string) {
  const [first, ...rest] = text.split("\n"), subject = first.replace(/^((fwd?|re)\s*:\s*)+/i, "") || "Email";
  const body = rest.join("\n").trim(), seen = new Set<string>();
  let letter = body;
  if (/^(re\s*:\s*)*fwd?\s*:/i.test(first)) for (;;) {
    const [line, name] = /^(From|Date|Sent|To|Cc|Subject|Reply-To):.*\n+/i.exec(letter) ?? [];
    if (!line || seen.has(name!.toLowerCase())) break;
    seen.add(name!.toLowerCase());
    letter = letter.slice(line.length);
  }
  return { subject, body: letter.trim() || body };
}
/** A letter in pieces, with its addresses apart. A mail app writes them out in full, sometimes in angle brackets behind the words they were on. */
export function letterParts(text: string): { text: string; href?: string }[] {
  return text.split(/(<https?:\/\/[^\s<>]+>|https?:\/\/[^\s<>]*[^\s<>.,;:!?)\]])/).filter(Boolean).map(piece => {
    const href = piece.replace(/^<|>$/g, "");
    return /^https?:/.test(href) && URL.canParse(href) ? { text: new URL(href).hostname.replace(/^www\./, ""), href } : { text: piece };
  });
}
/** What an item points at, ready to show. What was deleted since is left out. */
export function itemRefs(item: Pick<ListItem, "refs">, trip: Pick<Trip, "messages"> | undefined, pages: readonly { id: string; title: string }[], name: (id: string) => string): RefView[] {
  return (item.refs ?? []).flatMap((ref): RefView[] => {
    const key = refKey(ref), message = ref.message ? trip?.messages?.find(({ seq }) => seq === ref.message) : undefined;
    if (ref.file) return [{ key, kind: isPicture(ref.file) ? "image" : "file", title: ref.label ?? ref.file.name, file: ref.file, ...(message && { message }) }];
    if (ref.message) {
      if (!message) return [];
      if (message.origin === "email") {
        const { subject, body } = emailParts(message.text);
        return [{ key, kind: "email", title: ref.label ?? subject, body, message, ...(message.sender && { from: message.sender }) }];
      }
      return [{ key, kind: "message", title: ref.label ?? (messageSnippet(message, 90) || "Message"), from: name(message.author), body: docText(message.text), message }];
    }
    if (ref.page) {
      const page = pages.find(({ id }) => id === ref.page);
      return page ? [{ key, kind: "page", title: ref.label ?? page.title, page: page.id }] : [];
    }
    const site = ref.href && URL.canParse(ref.href) ? new URL(ref.href).hostname.replace(/^www\./, "") : "";
    return ref.href ? [{ key, kind: "link", title: ref.label ?? site, href: ref.href, ...(ref.label && { from: site }) }] : [];
  });
}
