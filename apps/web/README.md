# SpeakEasy web

## Sidebar

The workspace icon beside your account opens the workspace menu. In trip workspaces, the calendar opens the itinerary beside the channel and the new-item count opens Lists, even at zero. The three newest previews group additions by person and list. A single addition opens the item, and a tally opens the list. On short screens, only the shortcuts and counts remain so channels have room.
<!-- Recorded by codex/gpt-6-3-astra (medium) for landscape phones where trip previews left only one channel visible. -->
<!-- Recorded by codex/gpt-6-3-astra (medium) for web trip shortcuts so repeated additions share a preview while the counter includes every new item. -->

Patrons lists agents and people together. An animated robot beside the name identifies agents even when they have a custom picture. Open your account at the bottom right of the sidebar for Notifications.
<!-- Recorded by codex/gpt-6-3-astra (medium) for the web sidebar so patrons share one list and notification settings need only one entry. -->

Offline people and agents have a gray dot. Agents also show “Disconnected” until a webhook connects them. Settings keeps detailed activity states because a connected agent can still be paused, retrying or at its daily limit.
<!-- Recorded by codex/gpt-6-3-astra (medium) for the web sidebar to keep routine online status out of the member list. -->

## Without a connection

The app opens and stays readable offline. Writing needs a connection, except that a message that couldn’t be sent goes out by itself once there is one.

- [`service-worker`](src/service-worker/index.ts) keeps the app itself, once per build, and the pictures a workspace has shown. It also receives push messages. In development it keeps nothing.
- [`room.svelte.ts`](src/lib/room.svelte.ts) saves the state, the recent messages of every channel and their replies in local storage. A few seconds after a sync it loads what is missing: replies, the latest version of every page and recent cards. A browser that asks to save data skips this.
- [`offline.ts`](src/lib/offline.ts) keeps pages and cards on the app’s own origin. A saved HTML page runs in a sandbox without an origin, with its theme and scripts inside it (`standalonePage` in `@repo/shared`, which iOS uses too). Never keep anything on the page origins: the pages of every workspace share them.
- Signing out, leaving a workspace or being removed deletes what was kept of it.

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

[Whimsical](https://whimsical.stf.lol) shares input listeners, visibility tracking and a frame clock across drawings. The trigger radius is 69 CSS pixels plus the rendered icon size, measured from its center. The reaction eases out as the pointer approaches, reaching 25% strength in the first 10% of the distance and full strength at the icon’s edge. Keyboard focus, nearby taps and touch scrolling drive the same drawings. Expanded menus keep their loop, while selected tabs and open emails hold a still pose.

- Use `active` for a live signal such as speech, `active="selected"` for a persistent mode that settles, and `busy` for a progress indicator that runs while disabled.
- Keep the button mounted when its drawing changes. The next icon inherits the press and release. For actions without a button click, such as sending from the editor, call `celebrate(button)` once.
- Add Lucide drawings in the [library](https://github.com/smirea/whimsical). The [SpeakEasy mark and robot](src/lib/icons/identity.ts) and emoji accents share its player via `@whimsical-icons/lucide-svelte/runtime`.

The resting silhouettes use [Lucide and Feather artwork](static/lucide-license.txt). Emoji buttons keep the system glyph or uploaded image and draw their [accents](src/lib/icons/emoji.ts) separately.

## Itinerary

The itinerary is the first tab of the panel beside a channel, before the channel’s pages, so people see what an agent puts there while they talk. A channel remembers which tab was open. From 761 pixels the panel stands beside the conversation, and below 1050 the sidebar makes room for it. On a narrower screen it comes up as a drawer, from the calendar button beside Pages, the side menu or a link, and is pulled down to close. `?itinerary` in a message links to it. `/-/itinerary` and `/-/itinerary/<item id>` open it beside the last channel.
<!-- Recorded by claude-code/claude-opus-5-6 (unknown) at the owner’s request. A screen of its own made people go back and forth between the chat and the plan. -->

Select the date heading to edit both dates and times. Each day has its own add button. Where the panel is narrow and tall, dates and stays stick to the top as you scroll, and times lead the line under a plan's name. Elsewhere, stay and city rails reserve the same space across the trip. A plan shows counts for its attachments and the conversations in its detail sheet, excluding attached messages from the conversation count. Its photos take priority over images attached directly or through a message. A proposal shows on its day as a ghost with its reason and who made it. A dotted arrow joins a move to where the plan is now, and a pen stroke runs through what someone proposes to drop. Not scheduled opens with picked items only and remembers when you fold it.
<!-- Recorded by codex/gpt-6-3-astra (medium) for the web itinerary so partial stays keep days aligned and unscheduled ideas stay on their lists. -->
