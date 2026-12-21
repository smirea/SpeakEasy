# SpeakEasy visuals and themes

Include `<script type="module" src="/theme.js"></script>` in inline HTML visuals and artifact pages. It loads Tailwind CSS, the reader’s active SpeakEasy theme, editorial layout classes, and `<speakeasy-strip>`.

## Contexts

- **Inline visuals** (`send_message` `card`) sit seamlessly and borderless inside a chat message (up to ~780 px wide, narrower in threads). The host displays `title` above the frame, blends the background with the chat stream, and auto-fits height up to viewport scroll. Start edge-to-edge at `0,0`, skip outer card wrappers and duplicate titles, and let content take its natural height.
- **Artifact pages** (`publish_artifact`) fill a resizable side panel (~420 px split to full-width, full-screen on mobile). Open with clear hierarchy, generous breathing room, and responsive spacing across widths.

## Craft principles

- **No boxes on boxes.** Use negative space, alignment, and `1px` `border-line` hairlines for structure. Do not wrap every group in rounded `bg-soft` cards or drop shadows. Keep pill badges rare; set metadata in quiet typographic lines.
- **Typographic contrast.** Pair `.display` (`font-display`) at bold editorial scale (`clamp(22px, 5vw, 44px)`) with `.eyebrow` micro-labels, `.num` (`tabular-nums`) for prices/ratings/stats, and `text-muted` secondary lines.
- **Full-bleed media.** Let photos, maps, tables, and strips bleed to the frame edges.
- **Direct, fluid interaction.** Prefer horizontal scroll-snap strips (`<speakeasy-strip>`), inline expansion, and live filtering over single-item next/prev slideshows or nested modals.

## Built-in primitives

### `<speakeasy-strip>`
Native horizontal scroll-snap container with peeking neighbors, automatic edge fades, keyboard arrow support, and floating prev/next scroll controls that hide at the ends.

- Optional attributes: `gap="16px"`, `item-width="clamp(240px, 72%, 340px)"` (or `item-width="auto"`), `align="start" | "center"`, `label="Top stays"`.
- Direct children default to `min(280px, 78%)` wide; any Tailwind width class (`w-64`, `w-[72%]`, `w-auto`) overrides it.

```html
<speakeasy-strip gap="16px" item-width="clamp(240px, 68%, 320px)" label="Highlights">
  <article>
    <div class="figure aspect-[4/3]">
      <img src="https://example.com/photo.jpg" alt="View">
      <div class="scrim">
        <span class="eyebrow text-white/75">Roma Norte</span>
        <h3 class="display text-xl text-white">Casa Roma</h3>
      </div>
    </div>
    <p class="mt-2 text-xs text-muted num">★ 4.9 · $184/night · Quiet courtyard</p>
  </article>
</speakeasy-strip>
```

### Editorial classes (`@layer components`)
Tailwind utilities override any of these cleanly:

- `.display` — theme display face (`var(--display)`), tight tracking, balanced wrap.
- `.eyebrow` — `11px` uppercase tracked micro-label in `var(--muted)`.
- `.num` — `tabular-nums` for aligned numbers, ratings, and prices.
- `.rows` — separates direct children with crisp `1px` `var(--line)` hairlines and vertical rhythm instead of cards.
- `.figure` — full-bleed rounded media container (`overflow: hidden`) with `object-fit: cover` on `> img`.
- `.scrim` — smooth bottom gradient overlay for legible white copy over photography.
- `.no-scrollbar` — hides scrollbars on custom scroll containers.

```html
<header class="mb-5">
  <div class="eyebrow">April 12 – 21 · 9 nights</div>
  <h1 class="display text-[clamp(28px,6vw,44px)] mt-1">Ten days in Japan</h1>
</header>
<div class="rows">
  <div class="flex items-baseline justify-between gap-4">
    <div>
      <div class="font-semibold">Tokyo</div>
      <p class="text-sm text-muted">Shinjuku base, fish market, Yanaka</p>
    </div>
    <span class="num text-sm text-muted shrink-0">3 nights</span>
  </div>
</div>
```

## Theme tokens

Available as Tailwind colors (`bg-surface`, `text-ink`, `border-line`, etc.) and CSS variables (`var(--surface)`, etc.):

- **Canvas & ink:** `surface` (transparent in inline visuals), `side`, `ink`, `dim`, `muted`
- **Structure:** `line` (1px dividers), `edge` (stronger borders/inputs), `soft` & `hover` (controls or a single focal callout — not default wrappers)
- **Accent & status:** `accent` paired with `accent-ink`, `accent-soft` paired with `accent-strong`, `danger`, `warn` on `warning-bg`
- **Type & motion:** `font-sans` (`--font`), `font-display` (`--display`), `font-mono` (`--mono`), `--ease-out-fast`, `--ease-settle`
