import { emojiTypes, maxEmoji } from "@repo/shared";

/** Re-encoding keeps large phone photos and their location metadata on the device. */
async function redraw(file: File, limit: number, square: boolean) {
  const image = await createImageBitmap(file);
  try {
    const side = Math.min(image.width, image.height);
    const [width, height] = square ? [side, side] : [image.width, image.height];
    const scale = Math.min(1, limit / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext("2d")!;
    context.imageSmoothingQuality = "high";
    context.drawImage(image, (image.width - width) / 2, (image.height - height) / 2, width, height, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    image.close();
  }
}

/** A square PNG for a profile picture, as base64. */
export async function portrait(file: File) {
  return (await redraw(file, 256, true)).toDataURL("image/png").split(",")[1];
}

/** Shrinks a picture the server would refuse. A GIF stays as it is, because a smaller copy would lose its motion. */
export async function emojiImage(file: File) {
  if (file.type === "image/gif" || (emojiTypes.includes(file.type) && file.size <= maxEmoji)) return file;
  const canvas = await redraw(file, 128, false);
  const blob = await new Promise<Blob | null>(done => canvas.toBlob(done, "image/png"));
  return new File([blob!], "emoji.png", { type: "image/png" });
}
