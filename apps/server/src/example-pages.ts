// What the agents of the example workspaces made: pages and notes. Between them they use every block there is.

/** The items these pages point at, by a short name. */
export type Ids = Record<
  | "stays" | "machiya" | "kamogawa" | "guesthouse" | "things" | "inari" | "uji" | "yanaka" | "temple" | "bamboo" | "food" | "market"
  | "okonomiyaki" | "ramen" | "nishiki" | "canal" | "ryokan" | "lakeside" | "jazz", string>;

export const firstPlan = "# Ten days in Japan\n\n- **Days 1–4** · Tokyo\n- **Days 5–8** · Kyoto\n- **Days 9–10** · Osaka\n\n## Still open\n\nCan we fit in a night at a hot spring?";

export const itinerary = (ids: Ids, cover: string, poll: string) => `![Mount Fuji over Lake Ashi](${cover})

Tokyo, a night in the mountains, four slow days in Kyoto and one loud one in Osaka. The flights and Hakone are booked. Kyoto isn’t.

| Nights | People | Flights | Still to book |
| --- | --- | --- | --- |
| 9 | 5 | ¥540,000 | 2 |

> [!IMPORTANT]
> The ryokan serves dinner at six. Be on the 10:00 train from Shinjuku, or we eat convenience store sandwiches.

## Day by day

:::items days
:::

## Everything on a map

:::items map
### Tokyo
- [Tsukiji outer market](?item=${ids.market}) — breakfast, before ten
- [Walk through Yanaka](?item=${ids.yanaka}) — old streets, cats, no rush
### Kyoto
- [Fushimi Inari at sunrise](?item=${ids.inari}) — empty until seven
- [Tea in Uji](?item=${ids.uji}) — 25 minutes by train
- [Arashiyama bamboo grove](?item=${ids.bamboo}) — pair it with the river
- [Nishiki market](?item=${ids.nishiki}) — lunch on foot
### Osaka
- [Okonomiyaki in Namba](?item=${ids.okonomiyaki}) — sit at the counter
- [Dotonbori after dark](?item=${ids.canal}) — five minutes from dinner
:::

## Still open

:::poll one id=${poll}
Which day do we do nothing?
- April 14, before Hakone
- April 18, middle of Kyoto
- No day off, we sleep on the plane
:::

> [!NOTE]- Getting around
> Load a Suica card on your phone at the airport. It works on every train and bus we take, except the Shinkansen.
>
> - Shinjuku to Hakone is 85 min
> - Odawara to Kyoto is 2 h 5 min

> [!NOTE]- What to pack
> Expect 17°C in the afternoon and 9°C at night. Bring socks without holes, shoes come off everywhere.`;

export const kyotoStays = (ids: Ids, photos: string[]) => `${photos.map(photo => `![Gion](${photo})`).join(" ")}

All three are within 2 km of Gion. I’d take the machiya: it’s the only one with a kitchen, and five futons in one room is a story.

:::items compare list=${ids.stays} show=price,pricePerPerson,rating,bedrooms,beds,baths,place,votes
- [Machiya by the canal](?item=${ids.machiya})
- [Hotel Kamogawa](?item=${ids.kamogawa})
- [Higashiyama guesthouse](?item=${ids.guesthouse})
:::

## Where they are

:::items map
### Stays
- [Machiya by the canal](?item=${ids.machiya}) — quiet street, 4 min to the river
- [Hotel Kamogawa](?item=${ids.kamogawa}) — on the river, next to two train lines
- [Higashiyama guesthouse](?item=${ids.guesthouse}) — uphill with suitcases
### Close by
- [Nishiki market](?item=${ids.nishiki}) — breakfast
- [Night at a jazz kissa](?item=${ids.jazz})
:::

## The two sides of the river

:::html key=HTML title="East is old, west is easy" height=220
:::

## What a night costs

:::chart bar unit=JPY
| Stay | Per night |
|---|---|
| Machiya by the canal | 43000 |
| Hotel Kamogawa | 37000 |
| Higashiyama guesthouse | 24000 |
:::`;

/** What only HTML can do: a drawing, with live items inside it. */
export const river = (ids: Ids) => `<script type="module" src="/theme.js"></script>
<div class="grid grid-cols-[1fr_auto_1fr] gap-3 sm:gap-8">
  <section class="min-w-0"><p class="eyebrow">West bank</p><h3 class="display mt-1 text-2xl">Easy</h3>
    <speakeasy-items view="rows">- [Hotel Kamogawa](?item=${ids.kamogawa}) — trains at the door</speakeasy-items></section>
  <svg width="28" height="100%" viewBox="0 0 28 200" preserveAspectRatio="none"><path d="M14 0C2 50 26 90 14 130S8 180 14 200" fill="none" stroke="var(--accent)" stroke-width="10" stroke-linecap="round" opacity=".35"/></svg>
  <section class="min-w-0"><p class="eyebrow">East bank</p><h3 class="display mt-1 text-2xl">Old</h3>
    <speakeasy-items view="rows">- [Machiya by the canal](?item=${ids.machiya}) — lanterns and stone</speakeasy-items></section>
</div>`;

export const costs = `Five people, everything in one place. Flights are paid. The rest is what we expect.

| Total | Each | Paid | Left |
| --- | --- | --- | --- |
| ¥1,160,000 | ¥232,000 | ¥628,000 | ¥532,000 |

:::chart bar unit=JPY
| What | Cost |
|---|---|
| Flights | 540000 |
| Trains | 176000 |
| Kyoto stay | 172000 |
| Tokyo hotel | 96000 |
| Hakone | 88000 |
| Food | 88000 |
:::

## Hotels get dearer the longer we wait

:::chart line unit=JPY
| Week | Kyoto | Osaka |
|---|---|---|
| Jan 4 | 148000 | 21000 |
| Jan 18 | 151000 | 22000 |
| Feb 1 | 163000 | 22500 |
| Feb 15 | 172000 | 26000 |
| Mar 1 | 191000 | 31000 |
:::`;

export const board = `<script type="module" src="/theme.js"></script>
<main class="mx-auto max-w-3xl p-6">
  <h1 class="text-2xl font-semibold tracking-tight">Demo night board</h1>
  <div class="mt-5 grid gap-6 sm:grid-cols-3">
    <section><h2 class="border-b border-border pb-2 text-sm font-medium text-muted-foreground">To do</h2>
      <p class="py-3">Record a backup of the demo</p><p class="border-t border-border py-3">Find an HDMI adapter</p></section>
    <section><h2 class="border-b border-border pb-2 text-sm font-medium text-muted-foreground">Doing</h2>
      <p class="py-3">Three-minute script</p><p class="border-t border-border py-3">Live invite flow</p></section>
    <section><h2 class="border-b border-border pb-2 text-sm font-medium text-muted-foreground">Done</h2>
      <p class="py-3">Pick a name</p><p class="border-t border-border py-3">Local build</p></section>
  </div>
</main>`;

export const interviews = `# What five customers told us

| Person | Group | Invited someone alone | Where they got stuck |
| --- | --- | :---: | --- |
| Ana | Ski trip, 6 people | Yes | — |
| Ben | Startup, 4 people | No | Looked for the link under **Profile** |
| Chidi | Hackathon, 5 people | Yes | — |
| Dana | Family, 9 people | No | Expected to type an email address |
| Eli | Book club, 7 people | Yes | Thought the link worked once |

## What to change

1. Put **Invite people** where the names are.
2. Say how long the link works, next to the link.
3. Ask again in two weeks.

> “I just want to paste something into our group chat.” — Dana

- [x] Share these notes
- [ ] Try the new place with Ben
- [ ] Write to Dana when it ships`;

export const guide = `# How we work here

Write things down where everyone can find them. Ask in the channel, not in private.

- \`#general\` is for everyone
- \`#japan-trip\` is for April
- \`#founders\` is for decisions

\`\`\`sh
bun install
bun run dev
\`\`\``;
