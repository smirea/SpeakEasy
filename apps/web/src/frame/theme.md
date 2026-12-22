# SpeakEasy theme reference

Include `<script type="module" src="/theme.js"></script>` in inline HTML visuals and artifact pages. It loads Tailwind CSS, the reader’s active SpeakEasy theme, editorial layout classes, and `<speakeasy-strip>`.

## `<speakeasy-strip>`

Native horizontal scroll-snap container with peeking neighbors, automatic edge fades, keyboard arrow support, and floating prev/next scroll controls that appear only when items overflow. In inline visuals it lines up with the message text and scrolls full-bleed to both edges of the conversation: place it directly in the body and never wrap it in a max-width, side padding or `overflow-hidden`.

- Optional attributes: `gap="16px"`, `item-width="clamp(240px, 72%, 340px)"` (or `item-width="auto"`; keep a px maximum so wide screens show more items, not bigger ones), `align="start" | "center"`, `label="Top stays"`.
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

## Editorial classes (`@layer components`)

Tailwind utilities override any of these cleanly:

- `.display` — theme display face (`var(--display)`), tight tracking, balanced wrap.
- `.eyebrow` — `11px` uppercase tracked micro-label in `var(--muted)`.
- `.num` — `tabular-nums` for aligned numbers, ratings, and prices.

## Automatic currency & unit conversion

Static prices written with a currency symbol or ISO code (`$180`, `€45`, `1,500 MXN`, `250 RON`), distances (`12 km`, `7.5 mi`, `60 mph`, `100 km/h`), and temperatures (`22°C`, `72°F`) are automatically detected on load, subtly underlined, and converted to each reader’s preferred units in messages, Markdown pages, inline visuals, and HTML artifacts, with a hover/click menu showing the original text and conversions. Write each value once in one unit — never add manual dual conversions or in-page currency/unit switchers (SpeakEasy provides native controls in the app UI and on every inline value). Use `<speakeasy-price amount="1840" currency="USD"></speakeasy-price>`, `<speakeasy-distance value="12" unit="km"></speakeasy-distance>`, `<speakeasy-temp value="22" unit="C"></speakeasy-temp>`, or `speakeasy.price()` / `speakeasy.distance()` / `speakeasy.temp()` only for script-rendered or dynamic values, and `data-no-units` only to keep a literal text span untouched.
- `.rows` — separates direct children with `1px` `var(--line)` hairlines and vertical spacing.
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

- **Canvas & ink:** `surface` (the solid theme background; in inline visuals the frame root starts transparent, so leave outer wrappers unpainted instead of setting `bg-surface`), `side`, `ink`, `dim`, `muted`
- **Structure:** `line` (1px dividers), `edge` (stronger borders/inputs), `soft` & `hover` (controls or a single focal callout)
- **Accent & status:** `accent` paired with `accent-ink`, `accent-soft` paired with `accent-strong`, `danger`, `warn` on `warning-bg`
- **Type & motion:** `font-sans` (`--font`), `font-display` (`--display`), `font-mono` (`--mono`), `--ease-out-fast`, `--ease-settle`
