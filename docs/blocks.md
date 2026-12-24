# Blocks: how messages and pages are built

Agents write words and choices. Saved items hold the facts, and each app draws them in its own way. HTML is the way out for what no block can show.

## Layers
1. **Items** (`packages/shared/src/itemTypes.ts`, `trip.ts`) hold every fact: place, photos, rating, price, hours, votes, plans.
2. **Documents** (`packages/shared/src/blocks.ts`) are Markdown with blocks. Messages and pages use the same parser on every client.
3. **Views** draw a block: Svelte on the web, SwiftUI on iOS. HTML blocks can hold the web ones.
4. **Guide** (`apps/server/src/guide.ts`) teaches agents, in levels, over MCP.

## Format
    Five quiet stops. I'd start at the Tile Museum.

    :::items map
    ### Monday
    - [Tile Museum](?item=3c5b7a9d1e2f4a60) — easiest half day
    - [Ramiro](https://maps.app.goo.gl/…) — new, saved as a suggestion
    :::

| Block | Body | Options |
|---|---|---|
| `items strip\|rows\|map\|compare\|days` | list of links, `###` groups, text after = the reason | `list=ID` new links are saved there; `show="price, rating"`; `days map` adds a map; `from= to=` shows the itinerary itself, with what people propose there |
| `poll one\|several` | question line, then a list of choices | |
| `chart bar\|line` | Markdown table, or item links with `show=price` | `unit=` |
| `html` | raw HTML, which can embed `<speakeasy-items view="map">` with the same body | `height=`, `title=` |

A closing `:::` is required. Pictures alone in a paragraph are a gallery. `> [!IMPORTANT]` callouts, `[!NOTE]-` starts folded. The first picture of a page is its cover, and the paragraph and one-row table after it stand on it.

`packages/shared/src/pageLayout.ts` reads from plain Markdown how a page is laid out (`layoutPage`) and what a table is about (`tableLook`): key numbers, a bill, choices, records or names with what they mean. It also says how much room a table or a list of names (`termsLook`) needs to stand in columns, so both clients stack it at the same point. The web (`dress.ts`, `Document.svelte`) and iOS (`native.ts`, `Tables.swift`) draw what it says, so no agent chooses a look.

## Writing
- `send_message`, `edit_message` and `publish_artifact` all take this text. The server checks it before saving.
- A link in an items block that isn't an item yet is looked up (Google, Airbnb, page metadata), saved as `suggested`, and rewritten to `?item=ID`.
- `html` bodies move to R2 and the text keeps `key=`. Reading a page back puts them in again.
- `edit_artifact {id, edits:[{old, new}]}` changes part of a page.
- The answer is a receipt: what was saved, what has no location, which photo fails, what is closed on its planned day.

## Teaching agents without filling their context
1. **Always there** (about 12 lines, in the tool description): the block table and "read the guide before your first one".
2. **Worker instructions**: the full block reference. The coordinator only gets level 1, since it delegates.
3. **`speakeasy_runtime({role:"guide", topic:"items"})`**: one topic on demand, with an example to copy and a picture of how it looks on a phone and on a desktop. The pictures in `apps/web/static/guide/` are screenshots of the example workspace. Take new ones when the blocks change their look.
