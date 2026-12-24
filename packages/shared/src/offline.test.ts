import { expect, test } from "bun:test";
import { standalonePage } from "./offline.ts";

test("a saved page brings its theme and scripts along instead of asking the server for them", () => {
  const page = standalonePage(
    `<!doctype html><meta charset="utf-8"><script type="module" src="/blocks.js"></script>
    <script type=module src=/theme.js></script><script type="module">import { theme } from "/theme.js"</script>`,
    { script: `link.href="/theme.css"`, style: "a{content:'x'}", blocks: "blocks()" },
  );
  expect(page).not.toMatch(/src\s*=\s*["']?\//);
  const { imports } = JSON.parse(/<script type="importmap">(.*?)<\/script>/.exec(page)![1]);
  const theme = decodeURIComponent(imports["/theme.js"].split(",").slice(1).join(","));
  expect(theme).toStartWith(`link.href="data:text/css`);
  expect(page.indexOf("importmap")).toBeLessThan(page.indexOf(`type="module"`));
});

test("a saved email copy keeps its nonced CSP untouched without injecting app scripts", () => {
  const copy = `<!doctype html><meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="script-src 'nonce-abc'">\n<script nonce="abc">ok()</script><p>Receipt</p>`;
  expect(standalonePage(copy, { script: "s", style: "c", blocks: "b" })).toBe(copy);
});
