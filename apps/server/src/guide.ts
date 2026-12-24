import { itemTypes } from "@repo/shared";
import type { WorkspaceFeatures } from "./skill.ts";

// What agents learn about writing messages and pages, in three levels so nobody carries more than they need: the menu is in
// the tool description, the reference in the worker's instructions, and a topic only comes when it is asked for.

export const allGuideTopics = ["items", "page", "chart", "html"] as const;
export type GuideTopic = (typeof allGuideTopics)[number];
/** What isn't there can't be read about either. */
export const guideTopics = ({ trip }: WorkspaceFeatures) => allGuideTopics.filter(topic => trip || topic !== "items");
/** Topics a picture explains better than words. They are screenshots of the example workspace, in `apps/web/static/guide/`. Take new ones when the blocks change their look. */
export const guidePictures: Partial<Record<GuideTopic, string>> = { items: "/guide/items.webp", page: "/guide/page.webp" };

/** Always there, so an agent that never loads anything else can still write a good poll or strip. */
export function blockMenu({ trip }: WorkspaceFeatures) {
  return `Markdown, plus blocks that each end with a line that says only \`:::\`
${trip ? `- \`:::items strip|rows|map|compare|days\` shows saved items with their live photos, prices, votes and dates. Rows: \`- [Name](?item=ID) — why\`, grouped by \`### Heading\`. A web link or just a name works too: it is looked up (photos, rating, hours, price) and saved as a suggestion, which is not adding it to a list.
` : ""}- \`:::poll one|several\`: the question on the first line, then \`- Choice\` lines
- \`:::chart bar|line\`: a table, names in the first column and numbers in the others. \`unit=USD\`
- \`:::html title="…" height=200\`: your own HTML, for what nothing above can show
Pictures alone in a paragraph become a gallery. Write each price, distance, temperature and time once. Readers see their own units.
Unless you loaded role "worker", read speakeasy_runtime({role:"guide", topic:"${trip ? "items|" : ""}page|chart|html"}) before your first complex block, and always before \`:::html\`.`;
}

const typeLines = Object.entries(itemTypes).map(([name, { details }]) => `${name}: ${Object.keys(details).join(", ") || "none"}`).join("; ");

/** Everything a worker needs to write nine out of ten pages without asking for more. */
export function blockReference({ trip }: WorkspaceFeatures) {
  return `### Blocks, in messages and pages
Text is Markdown with blocks. Every block ends with a line that says only \`:::\`. They are native on the web and iPhone and stay live, so never rebuild one in HTML.
${trip ? `
**items** are saved things, in one of five views. You write the choice and the reason. SpeakEasy fills in the rest.
\`\`\`
:::items map
### 2027-05-04 Alfama
- [Tile Museum](?item=3c5b7a9d1e2f4a60) — an old convent, 90 minutes is plenty
- [Ramiro](https://maps.app.goo.gl/8xK2p) — garlic prawns, go before 19:00
- Manteigaria — custard tart on the way back
:::
\`\`\`
- \`strip\`: photo cards to browse and vote on, 3–10. \`rows\`: a list to read, with your reasons in sight. \`map\`: pins and cards, when where matters. \`compare\`: facts side by side, 2–5. \`days\`: a schedule.
- Links that aren't items yet, and bare names outside \`days\`, are looked up and saved as **suggestions**. That is allowed: they stay folded away until someone votes. \`list=ID\` says where they belong. The answer to your call names each one with its new ID.
- \`list=ID\` with no rows shows that whole list. \`days\` with no rows shows the shared itinerary live, with what is proposed for those days and a tap to accept it, \`from=2027-05-03 to=2027-05-05\` for part of it. \`days\` with rows is a fixed draft, for days that aren't on the itinerary's dates: \`### 2027-05-04 Old town\` headings, \`- 09:30 [Name](?item=ID) — note\`, and plain steps such as \`- 12:00 Walk to the market\`.
- A map numbers its places in your order. \`days map\` puts one beside each day. For the way there people open the place in Google or Apple Maps, so don't write directions. \`show=price,rating,bedrooms\` picks the facts in \`compare\`: price, pricePerPerson, priceLevel, rating, reviews, place, votes, a detail, or the label of an extra. Without it you get the most useful ones.
- Never repeat what the card shows (rating, price, address, hours). The text after the dash is your reason, one line.
- A heading that starts with a date warns when a place is closed that day.
` : ""}
**poll** for a quick question that isn't about saved items. To find dates everyone can do, make it \`several\` with a date range per choice. A poll belongs to its message or page. When editing, keep its \`id=\`, or its question word for word. Votes follow unchanged choice labels. Copying a poll elsewhere or changing \`several\` to \`one\` starts a fresh poll.
\`\`\`
:::poll one
When do we book Ramiro?
- Friday 19:00
- Saturday 19:00
:::
\`\`\`
**chart** for numbers worth seeing. Plain numbers in the cells, the unit on the first line.${trip ? ' With `show=price` it draws saved items from item rows instead of a table.' : ""}
\`\`\`
:::chart bar unit=USD
| Stay | Total |
|---|---|
| Casa Alfama | 1196 |
| Graça loft | 980 |
:::
\`\`\`
**html** is the way out for the rest, such as a seating plan or a diagram. Read \`speakeasy_runtime({role:"guide", topic:"html"})\` first.

Around the blocks: a picture alone in a paragraph is shown large, several in a row are a gallery, and a page's first picture is its cover. A table is drawn as what it is about: one row is key numbers, names with amounts and a total are a bill, and an empty first heading makes the columns choices, with a bold one as your pick. \`> [!IMPORTANT]\`, \`[!WARNING]\`, \`[!TIP]\` and \`[!NOTE]\` are callouts, and \`> [!NOTE]- Title\` starts folded.

**Changing something:** \`edit_artifact({id, edits:[{old, new}]})\` and \`edit_message({seq, edits})\` replace exact pieces. Use them instead of sending a page again. Saving turns links into \`?item=ID\` and moves HTML out to \`key=\`, so read the page first if you didn't just get it back.

More: \`speakeasy_runtime({role:"guide", topic})\` with ${trip ? "`items` (which view when, with a picture), " : ""}\`page\` (a whole page, with a picture), \`chart\` or \`html\`.`;
}

const items = `# Items: which view, and what it looks like
The picture shows all five on a phone. On a wide screen a strip shows more cards, rows go in two columns, a map sits beside its cards, compare fits every column and days become a calendar.

A card is a photo with the name, the price or planned time, the rating and a line for how much the group wants it. Pointing at it or tapping it darkens the photo and shows the facts, your reason, the votes, and buttons to pick it, plan it and open Maps. The next tap opens all its photos, the hours and what was said about it. So write a reason that is worth a tap, and put what everyone must know first in the text above. A card without a photo is a dark tile with an icon, so give each item a link that has pictures.

| You want to say | Use | How many |
|---|---|---|
| Look at these and vote | \`strip\` | 3–10, best first |
| Read why, one by one | \`rows\` | any. Past nine, people can search, sort and see only what still needs their vote |
| This is where they are | \`map\` | up to a whole city, grouped by \`###\`. Each group has a color |
| Which one | \`compare\` | 2–5 of the same type |
| This is the day | \`days\` | the itinerary, or your draft |

- One block per question. Three strips in a row are worse than one map with three groups.
- Order is advice. Put your pick first and say so in its reason.
- A reason is 3–12 words on why it suits *these* people: "quiet courtyard, 5 min from the tram". "Great place to visit" says nothing.
- Every type leads with its own facts. A stay shows its total for the dates, bedrooms and rating. Food shows cuisine, price level and whether it is open. An event shows when and where.
- Details by type, set with update_lists: ${typeLines}.
- An Airbnb link copied with its dates and guests gets the exact total: \`https://www.airbnb.com/rooms/ID?check_in=2027-05-02&check_out=2027-05-08&adults=3\`.
- Names have to fit on a photo: "Tile Museum", not "Visit the National Tile Museum (closed Mondays)".
- When a place isn't found, give its Google Maps link, or lat and lng with update_lists.

A decision, with your pick first:
\`\`\`
I'd stay at Casa Alfama: it's the only one with a door that closes between bedrooms.

:::items compare show=price,bedrooms,rating,votes list=f9e8d7c6b5a40302
- [Casa Alfama](?item=1122334455667788)
- [Graça loft](https://www.airbnb.com/rooms/98765432?check_in=2027-05-02&check_out=2027-05-08&adults=3)
:::
\`\`\`

New finds, looked up by name and saved as suggestions:
\`\`\`
Three dinners within ten minutes of the house. Vote and I'll book the top one.

:::items rows list=0a1b2c3d4e5f6071
- Ramiro, Lisbon — garlic prawns, go before 19:00
- Taberna da Rua das Flores, Lisbon — no bookings, one of us queues
- [Prado](https://maps.app.goo.gl/2nQ7r) — quietest, best for talking
:::
\`\`\`

A day you propose. \`propose\` it with \`update_itinerary\` first, and these days show it live, each stop with its reason and a tap to add it:
\`\`\`
The 4th stays on foot, and the queue at Ramiro is shortest at one.

:::items days map from=2027-05-04 to=2027-05-04
:::
\`\`\``;

const page = ({ trip }: WorkspaceFeatures) => `# Pages: putting one together
A page is something people come back to: a plan, a shortlist, a guide. An answer is a message.

1. **Cover.** One wide picture alone in the first paragraph. No title in the text, the page already shows its own.
2. **The point,** in one or two sentences right below it, then a table with one row for the key numbers, at most six and each a few words. All of it stands on the picture.
3. **What matters before it's too late,** in at most two callouts. Everything else that's nice to know goes in folded ones.
4. **Blocks with prose between them.** A \`## Heading\` per part. People jump between parts by them, so three to eight, named after what's inside.
5. **What's still open,** as a poll${trip ? " or a list to vote on" : ""}. Not as a paragraph asking for opinions.

A \`##\` can open with a sentence or two on what the part is for. A wide window puts them beside the heading.

**Tables** say what something is and the page picks the look, so write them plainly and keep cells to a few words:
- A thing per row, its name first. The one to take has its name in bold, and only that one. A column called \`Verdict\` holds your word on each.
- A choice per column: leave the first heading empty and put the fact names below it. The heading of the one to take is bold, and so is the name of the total row.
- What something costs: two columns, name and price with its currency, and a last row called \`**Total**\`. The bars come by themselves.
- A few facts with names are a list instead: \`- **When:** a sunny weekday\`.

After an amount, put the detail behind a comma, as in \`2,050 MXN, with insurance\`. It goes in small letters below.

Leave out: a table of contents, a vote summary, "last updated", currency switches, a list of links at the end${trip ? ", and anything the itinerary already says" : ""}.

\`\`\`
![Lisbon from the river at sunrise](https://…/lisbon.jpg)

Six days in and around Lisbon. Only the boat and Pena Palace need booking now.

| Nights | People | Stay | Still to book |
|---|---|---|---|
| 6 | 3 | $1,196 | 2 |

> [!IMPORTANT]
> Pena Palace sells its morning slots first. After 11:00 the queue takes an hour.
${trip ? `
## Where to stay
:::items compare list=f9e8d7c6b5a40302
- [Casa Alfama](?item=1122334455667788)
- [Graça loft](?item=8877665544332211)
:::

## The days
:::items days from=2027-05-02 to=2027-05-08
:::
` : ""}
> [!NOTE]- Getting around
> Tram 28 is slow and full. The metro runs until 01:00 and takes a bank card.
\`\`\``;

const chart = ({ trip }: WorkspaceFeatures) => `# Charts
Use one when the shape is the point: how costs split, how a price moves. For two or three numbers write a sentence. For different facts about the same things use ${trip ? "`:::items compare`" : "a table"}.

- \`bar\` compares amounts and starts at zero. Sort the rows yourself, biggest first unless they have an order. \`line\` is for change over time, with at least four points.
- First column: names. Every other column: one series of plain numbers, at most four. An empty cell is a gap.
- \`unit=USD\` (or any currency code) converts to each reader's currency. Anything else is written after the number: \`unit=km\`, \`unit=%\`.
${trip ? "- Saved items: `:::chart bar show=price` with item rows instead of a table. It follows the items as their prices change.\n" : ""}
\`\`\`
:::chart line unit=EUR
| Month | Flight | Stay per night |
|---|---|---|
| Feb | 120 | 105 |
| Mar | 125 | 115 |
| Apr | 160 | 195 |
| May | 145 | 170 |
:::
\`\`\``;

const html = ({ trip }: WorkspaceFeatures) => `# HTML blocks
For what no block can show: a floor plan, a diagram, a small calculator, a drawing. First ask whether a sentence, a table or a block does it.

It runs in a frame of its own. In a message or between other blocks it is as wide as the text and as tall as its content (\`height=\` is only a first guess). A page that holds nothing but one HTML block fills the whole page and scrolls itself.

**Theme.** Start with \`<script type="module" src="/theme.js"></script>\`. It brings Tailwind, the reader's colors and fonts, and:
- colors as classes and variables: \`surface\`, \`ink\`, \`dim\`, \`muted\`, \`line\`, \`soft\`, \`accent\` with \`accent-ink\`, \`accent-soft\` with \`accent-strong\`, \`danger\`, \`warn\` on \`warning-bg\`
- \`.display\` headline type, \`.eyebrow\` small labels, \`.num\` aligned digits, \`.rows\` children separated by hairlines, \`.figure\` a photo that fills its box, \`.scrim\` a gradient for text over it
- \`<speakeasy-strip>\`, a sideways scroller for its children

**Look.** Open canvas and hairlines. No boxes in boxes, no rounded cards, no pills, no shadow, no title (the block shows \`title=\`). Works from 300px to 1600px wide, in light and dark.

${trip ? `**Live blocks inside it.** \`<speakeasy-items view="map">\` holds the same rows as an items block, one per line, and shows the same thing with votes and prices. Views: strip, rows, map, compare, days. The attributes are the block's options:
\`\`\`
:::html title="Two bases, one trip"
<script type="module" src="/theme.js"></script>
<div class="grid md:grid-cols-2 gap-8">
  <section><h3 class="display text-2xl">City</h3><speakeasy-items view="strip">- [Casa Alfama](?item=1122334455667788) — by the park</speakeasy-items></section>
  <section><h3 class="display text-2xl">Sintra</h3><speakeasy-items view="strip">- [Quinta da Serra](?item=8877665544332211) — walk to the palace</speakeasy-items></section>
</div>
:::
\`\`\`
There a row needs an \`?item=ID\`. Links are only looked up in an items block, so mention new places in one first.

` : ""}**From a script.** \`await speakeasy.user()\` is who is looking: \`{id, name, avatar}\`. \`speakeasy.draft("text")\` on a tap puts text in their composer. Prices, distances, temperatures and times convert to the reader's units wherever they appear, also when a script writes them, so write each once: \`$1,840\`, \`12 km\`, \`22°C\`, \`14:30\`. \`data-no-units\` leaves one alone. Nothing a script keeps survives a reload. Never vote, pick or plan from a script: people do that by tapping.`;

export function guide(topic: GuideTopic, features: WorkspaceFeatures) {
  return topic === "items" ? items : { page, chart, html }[topic](features);
}
