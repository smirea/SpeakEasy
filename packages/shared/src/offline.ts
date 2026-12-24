/** What the frame origins serve next to every page. */
export type FrameAssets = { script: string; style: string; blocks: string };

const dataUrl = (type: string, text: string) =>
  `data:${type};charset=utf-8,${encodeURIComponent(text).replaceAll("'", "%27")}`;

/**
 * Turns a saved copy of a page or card (`/api/page/<key>?copy`) into one document that needs no connection to open.
 * It runs without an origin of its own, so storage that would throw there works for as long as the page is open.
 */
export function standalonePage(copy: string, { script, style, blocks }: FrameAssets) {
  // Email copies carry their own nonced CSP and load no app scripts, so keep them untouched.
  if (!/\/(?:theme|blocks)\.js\b/.test(copy)) return copy;
  const urls = {
    theme: dataUrl("text/javascript", script.replaceAll("/theme.css", dataUrl("text/css", style))),
    blocks: dataUrl("text/javascript", blocks),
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
</script><script type="importmap">${JSON.stringify({ imports: { "/theme.js": urls.theme, "/blocks.js": urls.blocks } })}</script>`;
  return copy
    .replace(/(\bsrc\s*=\s*)(["']?)\/(theme|blocks)\.js(?:\?[^"'\s>]*)?\2/g, (_, src: string, __, name: "theme" | "blocks") => `${src}"${urls[name]}"`)
    .replace(/<meta charset="utf-8">/i, meta => meta + setup);
}
