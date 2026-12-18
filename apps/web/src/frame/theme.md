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

For CSS only, use `<link rel="stylesheet" href="/theme.css">`. All theme variables are also available in `/theme.js`.
