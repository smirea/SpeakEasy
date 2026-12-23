/** What the frame origins serve next to every page. */
export type FrameAssets = { script: string; style: string; units: string };

const dataUrl = (type: string, text: string) =>
  `data:${type};charset=utf-8,${encodeURIComponent(text).replaceAll("'", "%27")}`;

/**
 * Turns a saved copy of a page or card (`/api/page/<key>?copy`) into one document that needs no connection to open.
 * It runs without an origin of its own, so storage that would throw there works for as long as the page is open.
 */
export function standalonePage(copy: string, { script, style, units }: FrameAssets) {
  const urls = {
    theme: dataUrl("text/javascript", script.replaceAll("/theme.css", dataUrl("text/css", style))),
    units: dataUrl("text/javascript", units),
  };
  const setup = `<script>
for (const name of ["localStorage", "sessionStorage"]) {
  try { window[name]; } catch {
    const saved = new Map();
    Object.defineProperty(window, name, { value: {
      getItem: key => saved.get(String(key)) ?? null,
      setItem: (key, value) => void saved.set(String(key), String(value)),
      removeItem: key => void saved.delete(String(key)),
      clear: () => saved.clear(),
      key: index => [...saved.keys()][index] ?? null,
      get length() { return saved.size; },
    } });
  }
}
</script><script type="importmap">${JSON.stringify({ imports: { "/theme.js": urls.theme, "/units.js": urls.units } })}</script>`;
  return copy
    .replace(/(\bsrc\s*=\s*)(["']?)\/(theme|units)\.js(?:\?[^"'\s>]*)?\2/g, (_, src: string, __, name: "theme" | "units") => `${src}"${urls[name]}"`)
    .replace(/<meta charset="utf-8">/i, meta => meta + setup);
}
