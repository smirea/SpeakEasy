# SpeakEasy web

## Sidebar presence

Offline people and agents have a gray dot. Agents also show “Disconnected” when they have neither a connected webhook nor a live machine. Settings keeps detailed activity states because a connected agent can still be paused, retrying or at its daily limit.
<!-- Recorded by codex/gpt-6-3-astra (medium) for the web sidebar to keep routine online status out of the member list. -->

## Interactive icons

Use the icon inside the existing control. Keep the accessible name and the action on the control so its hit area stays put.

```svelte
<script lang="ts">
  import { Smile } from "@whimsical-icons/lucide-svelte";
  let { open, toggle }: { open: boolean; toggle: () => void } = $props();
</script>

<button aria-label="Insert emoji" aria-expanded={open} onclick={toggle}>
  <Smile size={18}/>
</button>
```

[Whimsical](https://whimsical.stf.lol) shares input listeners, visibility tracking and a frame clock across drawings. The trigger radius is 69 CSS pixels plus the rendered icon size, measured from its center. The reaction eases out as the pointer approaches, reaching 25% strength in the first 10% of the distance and full strength at the icon’s edge. Keyboard focus, nearby taps and touch scrolling drive the same drawings. Expanded menus keep their loop, while selected tabs and open emails hold a still pose. Reduced motion keeps state changes and skips animation.

- Use `active` for a live signal such as speech, `active="selected"` for a persistent mode that settles, and `busy` for a progress indicator that runs while disabled.
- Keep the button mounted when its drawing changes. The next icon inherits the press and release. For actions without a button click, such as sending from the editor, call `celebrate(button)` once.
- Add Lucide drawings in the [library](https://github.com/smirea/whimsical). The [SpeakEasy mark and robot](src/lib/icons/identity.ts) and emoji accents share its player via `@whimsical-icons/lucide-svelte/runtime`.

The resting silhouettes use [Lucide and Feather artwork](static/lucide-license.txt). Emoji buttons keep the system glyph or uploaded image and draw their [accents](src/lib/icons/emoji.ts) separately.
