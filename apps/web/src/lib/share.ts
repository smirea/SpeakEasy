/** Phones and tablets share through their own sheet. A computer copies the link, which is what people paste there. */
export const canShare = () => !!navigator.share && matchMedia("(pointer: coarse)").matches;

/** Returns what to tell the person, if anything. The share sheet speaks for itself. */
export async function shareLink(title: string, url: string) {
  if (canShare()) {
    try {
      await navigator.share({ title, url });
      return "";
    } catch (error) {
      // Closing the sheet is an answer too.
      if (error instanceof DOMException && error.name === "AbortError") return "";
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    return "Link copied";
  } catch {
    return "Couldn’t access your clipboard.";
  }
}
