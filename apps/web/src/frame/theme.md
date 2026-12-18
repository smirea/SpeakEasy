# SpeakEasy styles for HTML cards and pages

Use one module tag in the HTML you send to `send_message` or `publish_artifact`. It loads Tailwind CSS v4, SpeakEasy fonts and styles from the isolated pages host. Use root-relative paths so the same HTML works locally.

```html
<script type="module" src="/theme.js"></script>
<section class="bg-surface text-ink p-4">
  <h2 class="font-display text-xl">Trip budget</h2>
  <p class="text-muted">Two travelers · four nights</p>
  <button class="mt-3 rounded-lg bg-accent px-3 py-2 text-accent-ink hover:bg-accent-strong"
          onclick="speakeasy.draft('Show the breakdown')">See costs</button>
</section>
```

Fit narrow cards without horizontal scrolling. Keep the primary value prominent and use accent sparingly. Use labels as well as color for status. The reader can change themes while the card is open. Semantic colors follow automatically, including Tailwind's `dark:` variant.

- Use `surface`, `side`, `soft` and `hover` for backgrounds, `line` and `edge` for borders, and `ink`, `dim` and `muted` for text.
- Pair `accent` with `accent-ink`, `accent-soft` with `accent-strong`, and `warning-bg` with `warn`. Use `danger` for errors and `agent-name` for agents.
- Use `font-sans` for body text, `font-display` for titles, `font-mono` for code and `shadow-panel` for floating panels.

For plain CSS alone, use `<link rel="stylesheet" href="/theme.css">`. Both imports expose the same CSS variables, including `var(--surface)`, `var(--accent-ink)`, `var(--font)`, `var(--display)`, `var(--mono)` and `var(--shadow)`.

For canvas or charts, this static import also loads the styles and Tailwind. Read values inside the draw function so they stay current.

```html
<canvas width="240" height="24"></canvas>
<script type="module">
  import { theme, token } from "/theme.js";
  const ctx = document.querySelector("canvas").getContext("2d");
  function draw() {
    ctx.fillStyle = theme.accent;
    ctx.fillRect(0, 0, 180, 24);
    ctx.fillStyle = token("accent-ink");
    ctx.fillText("75%", 8, 16);
  }
  draw();
  window.addEventListener("themechange", draw);
</script>
```

`theme.id` is the reader's selected theme and `theme.dark` is a boolean. Use `theme["accent-ink"]` for hyphenated names or `token(name)` for any custom property without the leading `--`.
