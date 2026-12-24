<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { formatPlan, itemCard, itemIcon, itemMark, itemPhotos, priceChange, type Fact, type ViewRow } from "@repo/shared";
  import ItemIcon from "../ItemIcon.svelte";
  import UnitText from "../UnitText.svelte";
  import VoteScale from "../VoteScale.svelte";
  import Actions from "./Actions.svelte";
  import Facts from "./Facts.svelte";
  import { memberName, type BlockHost } from "./host.ts";

  // A place as a tall photo with everything people choose by on it: its name, its price or time, its rating, what it is, why it is
  // here and everyone's votes. Nothing on it moves or hides. Pointing at it only adds the shortcuts, and a click or tap opens the whole place.
  let { room, row, pin, color = "var(--accent)", tag, done: tracked, suggestion, away }: {
    room: BlockHost;
    row: ViewRow;
    /** Its number on the map, in the color of its group. */
    pin?: number;
    color?: string;
    /** One word about it, such as that it is new. */
    tag?: string;
    /** On a list that keeps track of what is done. */
    done?: { on: boolean; toggle: () => void };
    suggestion?: { keep: () => void; dismiss: () => void };
    /** How far it is from the person looking. */
    away?: string;
  } = $props();
  const item = $derived(row.item);
  const card = $derived(item && itemCard(item, room, memberName(room)));
  let failed = $state<Record<string, boolean>>({});
  const photo = $derived(item ? itemPhotos(item).find(photo => !failed[photo]) : undefined);
  const mark = $derived(item && !photo ? itemMark(item) : undefined);
  const picked = $derived(item?.state === "pick");
  const moved = $derived(item && priceChange(item, room.currency, room.rates));
  const plan = $derived(card?.plan);
  const done = $derived(tracked ?? (item?.type === "task" ? { on: !!item.done, toggle: () => void room.setItemDone(item, !item.done) } : undefined));
  // Where a check box says what is done, picked is a word, so one check never means two things.
  const label = $derived(item?.state === "backup" ? "Backup" : picked && done ? "Picked" : tag);
  const facts = $derived<Fact[]>([...(card?.facts ?? []), ...(away ? [{ text: `${away} away`, says: away }] : [])]);
  // Without a photo the description takes all the room there is. CSS cannot end a text of any height on a whole line with an ellipsis.
  const fill = (..._changes: unknown[]) => (why: HTMLElement) => {
    if (photo) return;
    const measure = () => {
      why.style.webkitLineClamp = "none";
      const { lineHeight, paddingTop } = getComputedStyle(why);
      why.style.webkitLineClamp = String(Math.max(1, Math.floor((why.clientHeight - parseFloat(paddingTop) + 1) / parseFloat(lineHeight))));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(why.parentElement!);
    return () => {
      observer.disconnect();
      why.style.webkitLineClamp = "";
    };
  };
</script>

<div class="card" class:bare={!photo} class:done={done?.on} class:suggested={item?.suggested && suggestion}
  {@attach feedback("ItemCard", () => ({ name: row.name, state: item?.state, votes: item?.votes, ...(done && { done: done.on }) }))}>
  {#if photo}<img src={room.photo(photo, true)} alt="" loading="lazy" decoding="async" draggable="false" onerror={() => (failed[photo] = true)}/>
  {:else if mark}<span class="mark">{#if mark.small}<small>{mark.small}</small>{/if}{mark.big}</span>
  {:else if !row.note && !item?.summary}<span class="ghost"><ItemIcon type={item ? itemIcon(item).icon : "place"} size={150}/></span>{/if}
  <span class="deep"></span>
  {#if item || !row.href}<button class="whole" aria-label={row.name} disabled={!item} onclick={() => { if (item) room.open(item); }}></button>
  {:else}<a class="whole" aria-label={row.name} href={row.href} target={/^https?:/.test(row.href) ? "_blank" : undefined} rel="noopener noreferrer"></a>{/if}

  <div class="says">
    <div class="name" class:long={row.name.length > 40} class:gone={row.gone}>{row.name}</div>
    {#if card && (card.first || card.rating || moved)}
      <div class="key">
        {#if card.first}<span>{card.first}</span>{/if}
        {#if moved}<span class="moved" class:up={moved.up}>{moved.text}</span>{/if}
        {#if card.rating}<span><i>★</i> {card.rating}{#if card.reviews}{" "}<small>({card.reviews})</small>{/if}</span>{/if}
      </div>
    {/if}
    {#each row.warnings as warning (warning)}<div class="warning">{warning}</div>{/each}
    {#if facts.length}<p class="facts"><Facts {facts}/></p>{/if}
    {#if plan}<p class="plan" class:confirmed={plan.confirmed} title={plan.confirmed ? "Confirmed" : "Tentative"}>{plan.confirmed ? "✓ " : ""}{formatPlan(plan)}</p>{/if}
    {#if row.note || item?.summary}<p class="why" {@attach fill(row, item, facts)}>{#if row.note}<UnitText {room} text={row.note}/>{:else}{item?.summary}{/if}</p>{/if}
    {#if item && item.type !== "task"}<div class="votes"><VoteScale {room} {item}/></div>{/if}
  </div>

  {#if pin}<b class="tag" style:background={color} style:color={color === "var(--accent)" ? "var(--accent-ink)" : "#fff"}>{pin}</b>
  {:else if picked && !done}<b class="tag picked" title="Picked"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg></b>
  {:else if label}<b class="tag word" class:chosen={picked}>{label}</b>{/if}
  {#if item && item.type !== "task"}<div class="acts"><Actions {room} {item} {suggestion}/></div>{/if}
  {#if done}
    <button class="check" class:on={done.on} role="checkbox" aria-checked={done.on} aria-label={`${row.name}: done`} title={done.on ? "Done" : "Mark as done"} onclick={done.toggle}>
      <span>{#if done.on}<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>{/if}</span>
    </button>
  {/if}
</div>

<style>
  .card {
    /* On a photo every theme is dark, and so is the vote line drawn there. */
    --ink:#fff; --dim:rgb(255 255 255/.88); --muted:rgb(255 255 255/.74); --line:rgb(255 255 255/.3); --edge:rgb(255 255 255/.72); --behind:rgb(26 19 25); --warn:#ffd987; --danger:#ff958e;
    --accent:var(--photo-accent); --accent-ink:var(--photo-accent-ink); --x:14px;
    position:relative; isolation:isolate; width:100%; height:100%; min-width:0; overflow:hidden; container-type:size; background:#1d151c; color:var(--ink); font-size:13px; line-height:1.42;
    text-align:start; text-shadow:0 1px 2px rgb(0 0 0/.4); -webkit-tap-highlight-color:transparent; user-select:none;
  }
  img { position:absolute; z-index:-2; inset:0; width:100%; height:100%; max-width:none; object-fit:cover; }
  .deep { position:absolute; z-index:-1; inset:0; background:linear-gradient(rgb(8 4 8/.62),transparent 76px); opacity:0; transition:opacity 170ms; }
  .whole { position:absolute; inset:0; outline-offset:-3px; }
  .ghost, .mark { position:absolute; z-index:-1; top:12px; right:12px; transition:opacity 150ms; }
  .ghost { top:-8px; right:-14px; line-height:0; opacity:.1; }
  .ghost :global(svg) { stroke-width:1; }
  .mark { font-size:31px; font-weight:640; line-height:1; letter-spacing:-.035em; text-align:end; font-variant-numeric:tabular-nums; }
  .card:has(.check) .mark { right:44px; }
  .mark small { display:block; margin-bottom:4px; color:var(--accent); font-size:13px; letter-spacing:0; }

  /* The fade is as tall as the words on it, so a long name on a bright sky still reads. */
  .says { position:absolute; inset:auto 0 0; display:flex; flex-direction:column; justify-content:flex-end; max-height:100%; padding:52px var(--x) 13px; background:linear-gradient(to top,rgb(8 4 8/.84),rgb(8 4 8/.6) calc(100% - 74px),transparent); pointer-events:none; }
  .name { flex:none; display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:3; line-clamp:3; overflow:hidden; font-size:18px; font-weight:640; line-height:1.18; letter-spacing:-.022em; text-wrap:balance; overflow-wrap:anywhere; }
  .name.long { font-size:16px; }
  .gone { opacity:.7; text-decoration:line-through; }
  .key { display:flex; flex:none; flex-wrap:wrap; gap:0 11px; margin-top:3px; font-size:13.5px; font-weight:580; font-variant-numeric:tabular-nums; }
  .key > span { white-space:nowrap; }
  small { font-size:.92em; font-weight:450; opacity:.8; }
  i { color:#ffc857; font-style:normal; }
  .moved { color:var(--accent); }
  .up, .warning { color:var(--warn); }
  .votes { flex:none; container-type:inline-size; height:44px; padding-top:7px; pointer-events:auto; }
  p { margin:0; padding-top:4px; color:var(--dim); }
  /* One line. A last word with no room for a few letters drops out. */
  .facts { display:flex; flex:none; flex-wrap:wrap; max-height:calc(1.42em + 4px); overflow:hidden; color:var(--dim); font-weight:520; }
  .facts > :global(span) { flex:none; max-width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .facts > :global(span:last-child:not(:first-child, :has(svg))) { flex:1 1 4.5em; min-width:0; }
  .facts > :global(span + span) { margin-inline-start:12px; }
  .facts > :global(span:not(:has(svg)) + span:not(:has(svg))) { margin-inline-start:0; }
  .facts > :global(span:not(:has(svg)) + span:not(:has(svg)))::before { content:"·"; margin-inline:.4em; }
  .confirmed { color:var(--accent); }
  .plan { flex:none; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }
  .why { flex:none; display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:3; line-clamp:3; overflow:hidden; text-wrap:pretty; overflow-wrap:anywhere; }
  .tag { position:absolute; top:0; left:0; display:grid; place-items:center; min-width:28px; height:28px; padding:0 7px; font-size:13px; font-weight:700; font-variant-numeric:tabular-nums; text-shadow:none; pointer-events:none; transition:opacity 110ms; }
  .picked { padding:0; background:var(--accent); color:var(--accent-ink); }
  .word { height:25px; background:rgb(12 8 12/.62); font-size:12px; font-weight:620; }
  .chosen { background:var(--accent); color:var(--accent-ink); }
  .acts { position:absolute; top:6px; right:6px; visibility:hidden; opacity:0; transition:opacity 130ms, visibility 130ms; }
  .card:has(.check) .acts { right:38px; }
  /* A yes or no is what a suggestion is there for. */
  .suggested :is(.deep, .acts), .card:has(:focus-visible) :is(.deep, .acts) { visibility:visible; opacity:1; }
  .card:has(:focus-visible) .mark { opacity:0; }
  @media (hover:hover) {
    .card:hover :is(.deep, .acts) { visibility:visible; opacity:1; }
    .bare:hover .mark { opacity:0; }
    /* Pick among the shortcuts says the same. */
    .card:hover :is(.picked, .chosen) { opacity:0; }
  }
  .check { position:absolute; top:0; right:0; display:grid; place-items:center; width:38px; height:38px; }
  .check span { display:grid; place-items:center; width:19px; height:19px; border:2px solid #fff; background:rgb(12 8 12/.55); box-shadow:0 0 0 1px rgb(0 0 0/.3),0 0 5px rgb(0 0 0/.4); transition:background-color 130ms, border-color 130ms, scale 150ms var(--ease-settle); }
  .check:hover span { border-color:var(--accent); }
  .check:active span { scale:.86; }
  .check.on span { border-color:var(--accent); background:var(--accent); color:var(--accent-ink); }
  /* Done or not, the votes stay readable. */
  .done :is(img, .mark, .says > :not(.votes)) { opacity:.55; }

  .bare { background:color-mix(in srgb,var(--photo-accent) 7%,#221a23); }
  .bare .says { top:0; padding-top:38px; background:none; }
  .bare:has(.mark) .says { padding-top:64px; }
  .bare .why { flex:0 1 auto; min-height:calc(1lh + 4px); }

  @container (min-width:430px) {
    .name { font-size:22px; letter-spacing:-.028em; }
    .name.long { font-size:19px; }
    .key { font-size:15px; }
    p { max-width:620px; }
  }
  @container (max-width:235px) {
    .says { padding-inline:11px; padding-bottom:11px; }
    .name { font-size:15.5px; }
    .name.long { font-size:14px; }
    .key { gap:0 9px; font-size:12.5px; }
    p { padding-top:3px; font-size:12px; line-height:1.38; }
    .facts > :global(span + span) { margin-inline-start:9px; }
  }
  @container (max-height:259px) {
    .votes { height:40px; padding-top:4px; }
    .why { -webkit-line-clamp:2; line-clamp:2; }
    /* The more there is to say, the shorter each part, so the name never runs into what stands at the top. */
    .says:has(.plan, .warning) .why { -webkit-line-clamp:1; line-clamp:1; }
    .says:has(.plan):has(.warning) .name { -webkit-line-clamp:2; line-clamp:2; }
  }
  @container (max-height:219px) {
    .why { -webkit-line-clamp:1; line-clamp:1; }
    .says:has(.plan, .warning) .name { -webkit-line-clamp:2; line-clamp:2; }
    .says:has(.plan):has(.warning) .facts { display:none; }
  }
</style>
