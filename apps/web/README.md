# SpeakEasy web

## Interactive icons

Use the icon inside the existing control. Keep the accessible name and the action on the control so its hit area stays put.

```svelte
<script lang="ts">
  import { Icon, Smile } from "#lib/icons/index.ts";
  let { open, toggle }: { open: boolean; toggle: () => void } = $props();
</script>

<button aria-label="Insert emoji" aria-expanded={open} onclick={toggle}>
  <Icon draw={Smile} size={18}/>
</button>
```

The [player](src/lib/icons/player.ts) shares input listeners, visibility tracking and a frame clock across drawings. The trigger radius is 69 CSS pixels plus the rendered icon size, measured from its center. The reaction eases out as the pointer approaches, reaching 25% strength in the first 10% of the distance and full strength at the icon’s edge. Keyboard focus, nearby taps and touch scrolling drive the same drawings. Expanded menus keep their loop, while selected tabs and open emails hold a still pose. Reduced motion keeps state changes and skips animation.

- Use `active` for a live signal such as speech, `active="selected"` for a persistent mode that settles, and `busy` for a progress indicator that runs while disabled.
- Keep the button mounted when its drawing changes. The next icon inherits the press and release. For actions without a button click, such as sending from the editor, call `celebrate(button)` once.
- To add a glyph, export a `Drawing` through [index.ts](src/lib/icons/index.ts). Build the SVG parts once, then paint their geometry from the [pose](src/lib/icons/art.ts). [Smile](src/lib/icons/smile.ts) shows how gaze, a looping expression, pressure and a wink blend together.

The resting silhouettes use [Lucide and Feather artwork](static/lucide-license.txt). Emoji buttons keep the system glyph or uploaded image and draw their [accents](src/lib/icons/emoji.ts) separately.
