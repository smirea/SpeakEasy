import { crc32, deflateSync } from "node:zlib";

// Attachments for the example workspaces, made here so the repository holds no sample media.

type Color = [red: number, green: number, blue: number, alpha?: number];
const mix = (from: Color, to: Color, share: number): Color => ([0, 1, 2] as const).map(i => from[i] + (to[i] - from[i]) * share) as Color;

function png(width: number, height: number, color: (x: number, y: number) => Color) {
  const rows = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const [red, green, blue, alpha = 255] = color(x / width, y / height);
      rows.set([red, green, blue, alpha], y * (width * 4 + 1) + 1 + x * 4);
    }
  const chunk = (type: string, data: Uint8Array) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const size = Buffer.alloc(4), check = Buffer.alloc(4);
    size.writeUInt32BE(data.length);
    check.writeUInt32BE(crc32(body));
    return Buffer.concat([size, body, check]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 6], 8);
  return Buffer.concat([
    Buffer.from("\x89PNG\r\n\x1a\n", "latin1"), chunk("IHDR", header), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0)),
  ]);
}

export type Scene = { sky: Color; glow: Color; land: Color; sun: [x: number, y: number] };
export const scenes = {
  dusk: { sky: [72, 58, 130], glow: [255, 170, 120], land: [38, 30, 66], sun: [0.68, 0.42] },
  morning: { sky: [120, 190, 220], glow: [255, 240, 200], land: [44, 110, 100], sun: [0.3, 0.3] },
  autumn: { sky: [240, 190, 130], glow: [255, 235, 190], land: [140, 60, 40], sun: [0.5, 0.36] },
  night: { sky: [14, 22, 52], glow: [60, 90, 150], land: [8, 12, 26], sun: [0.76, 0.2] },
} satisfies Record<string, Scene>;

/** Ridges fading into the distance under a low sun. */
export function landscape({ sky, glow, land, sun }: Scene, width: number, height: number) {
  return png(width, height, (x, y) => {
    for (let ridge = 3; ridge > 0; ridge--) {
      const top = 1.02 - ridge * 0.14 + Math.sin(x * (5 + ridge * 3) + ridge * 2) * 0.045 + Math.sin(x * 23 + ridge) * 0.012;
      if (ridge === 1 ? y > top : y > top && y < top + 0.2) return mix(land, glow, (ridge - 1) * 0.24);
    }
    if (Math.hypot((x - sun[0]) * (width / height), y - sun[1]) < 0.09) return mix(glow, [255, 255, 255], 0.5);
    return mix(sky, glow, Math.min(1, y * 1.3));
  });
}

/** A round face, for custom emoji. */
export function smiley(color: Color) {
  return png(128, 128, (x, y) => {
    const [dx, dy] = [x - 0.5, y - 0.5], from = Math.hypot(dx, dy);
    if (from > 0.48) return [0, 0, 0, 0];
    const eye = Math.hypot(Math.abs(dx) - 0.16, dy + 0.1) < 0.055;
    const mouth = dy > 0.06 && from > 0.24 && from < 0.31;
    return eye || mouth ? [40, 30, 30] : color;
  });
}

/** A few falling notes, to stand in for a recording. */
export function recording(seconds: number) {
  const rate = 8000, samples = rate * seconds;
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + samples * 2, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) {
    const at = i / rate, note = [523, 440, 392, 330][Math.floor(at * 2) % 4];
    wav.writeInt16LE(Math.sin(at * note * 2 * Math.PI) * 6000 * Math.exp(-(at * 2 % 1) * 3), 44 + i * 2);
  }
  return wav;
}

/** One page with one line on it. */
export function pdf(line: string) {
  const text = `BT /F1 24 Tf 72 700 Td (${line.replace(/[()\\]/g, "\\$&")}) Tj ET`;
  const objects = [
    "<</Type/Catalog/Pages 2 0 R>>",
    "<</Type/Pages/Kids[3 0 R]/Count 1>>",
    "<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>",
    `<</Length ${text.length}>>stream\n${text}\nendstream`,
    "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
  ];
  let file = "%PDF-1.4\n";
  const offsets = objects.map((object, i) => {
    const at = file.length;
    file += `${i + 1} 0 obj${object}endobj\n`;
    return String(at).padStart(10, "0") + " 00000 n \n";
  });
  const table = file.length;
  return Buffer.from(
    `${file}xref\n0 6\n0000000000 65535 f \n${offsets.join("")}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${table}\n%%EOF`, "latin1",
  );
}
