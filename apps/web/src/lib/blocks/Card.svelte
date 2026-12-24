<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { formatClockText, formatPlan, itemCard, itemIcon, itemMark, itemPhotos, priceChange, type Fact, type ViewRow } from "@repo/shared";
  import ItemIcon from "../ItemIcon.svelte";
  import { touchTip } from "../touchTip.ts";
  import UnitText from "../UnitText.svelte";
  import VoteScale from "../VoteScale.svelte";
  import Decide from "../Decide.svelte";
  import Actions from "./Actions.svelte";
  import Facts from "./Facts.svelte";
  import { memberName, type BlockHost } from "./host.ts";

  // A place as a tall photo with everything people choose by on it: its name, its price or time, its rating, what it is,
  // why it is here and everyone's votes. When a compact description is present on a photo card, it shows as a crisp single line
  // at rest and morphs smoothly to the full description on hover or keyboard focus, while keeping the vote bar steady at the bottom.
  let { room, row, pin, color = "var(--accent)", tag, done: tracked, suggestion, trash, dumpster, away }: {
    room: BlockHost;
    row: ViewRow;
    /** What its pin says, in the color of its group. */
    pin?: string;
    color?: string;
    /** One word about it, such as that it is new. */
    tag?: string;
    /** On a list that keeps track of what is done. */
    done?: { on: boolean; toggle: () => void };
    suggestion?: { accept: () => void; reject: () => void };
    trash?: () => void;
    dumpster?: { restore: () => void; remove: () => void };
    /** How far it is from the person looking. */
    away?: string;
  } = $props();
  const item = $derived(row.item);
  const card = $derived(item && itemCard(item, room, memberName(room), row.plan));
  let failed = $state<Record<string, boolean>>({});
  const photo = $derived(item ? itemPhotos(item).find(photo => !failed[photo]) : undefined);
  const mark = $derived(item && !photo ? itemMark(item) : undefined);
  // What someone would put on a day is settled here too.
  const proposed = $derived(room.accept && room.dismiss && row.proposed ? row.proposed : undefined);
  const picked = $derived(item?.state === "pick");
  const moved = $derived(item && priceChange(item, room.currency, room.rates));
  const plan = $derived(card?.plan);
  const done = $derived(tracked ?? (item?.type === "task" ? { on: !!item.done, toggle: () => void room.setItemDone(item, !item.done) } : undefined));
  // Where a check box says what is done, picked is a word, so one check never means two things.
  const label = $derived(item?.state === "backup" ? "Backup" : picked && done ? "Picked" : tag);
  const cardFacts = $derived<Fact[]>(card?.facts ?? []);
  const awayFacts = $derived<Fact[]>(away ? [{ text: `${away} away`, says: away }] : []);
  const facts = $derived<Fact[]>([...cardFacts, ...awayFacts]);
  const compact = $derived(item?.compactDescription?.trim() || undefined);
  const full = $derived((row.note ?? item?.summary)?.trim() || undefined);
  const compactText = $derived(compact ?? full);
  const hasMorph = $derived(!!photo && !!compactText);
  const hasAnyWhy = $derived(!!(full || compact));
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

<div class="card" class:bare={!photo} class:done={done?.on} class:trashed={!!dumpster} class:pinned-pick={picked && !done && !item?.suggested && !dumpster && item?.type !== "task"} class:suggested={proposed || (item?.suggested && suggestion)} class:morphs={hasMorph}
  {@attach feedback("ItemCard", () => ({ name: row.name, state: item?.state, votes: item?.votes, ...(done && { done: done.on }) }))}>
  {#if photo}<img src={room.photo(photo, true)} alt="" loading="lazy" decoding="async" draggable="false" onerror={() => (failed[photo] = true)}/>
  {:else if mark}<span class="mark">{#if mark.small}<small>{mark.small}</small>{/if}{mark.big}</span>
  {:else if !hasAnyWhy}<span class="ghost"><ItemIcon type={item ? itemIcon(item).icon : "place"} size={150}/></span>{/if}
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
    {#each row.warnings as warning (warning)}<div class="warning">{formatClockText(warning, room.timeFormat)}</div>{/each}
    {#if awayFacts.length}<p class="facts"><Facts facts={awayFacts}/></p>{/if}
    {#if cardFacts.length}
      {#if photo}
        <div class="facts-reveal"><div class="facts-slot"><p class="facts"><Facts facts={cardFacts}/></p></div></div>
      {:else}
        <p class="facts"><Facts facts={cardFacts}/></p>
      {/if}
    {/if}
    {#if plan}<p class="plan" class:confirmed={plan.confirmed} title={plan.confirmed ? "Booked" : "Planned"}>{plan.confirmed ? "✓ " : ""}{formatPlan(plan, room.timeFormat)}</p>{/if}
    {#if hasMorph}
      <div class="why-morph">
        <div class="why-slot compact-slot"><div class="why-inner"><p class="why compact"><UnitText {room} text={compactText!}/></p></div></div>
        <div class="why-slot full-slot"><div class="why-inner"><p class="why full">{#if row.note}<UnitText {room} text={row.note}/>{:else if item?.summary}{item.summary}{:else}<UnitText {room} text={compact!}/>{/if}</p></div></div>
      </div>
    {:else if hasAnyWhy}
      <p class="why" {@attach fill(row, item, facts)}>
        {#if row.note}<UnitText {room} text={row.note}/>{:else if item?.summary}{item.summary}{:else if compact}<UnitText {room} text={compact}/>{/if}
      </p>
    {/if}
    {#if item && item.type !== "task"}<div class="votes"><VoteScale {room} {item}/></div>{/if}
  </div>

  {#if pin && row.proposed}<b class="tag dashed">{pin}</b>
  {:else if pin}<b class="tag" style:background={color} style:color={color === "var(--accent)" ? "var(--accent-ink)" : "#fff"}>{pin}</b>
  {:else if label}<b class="tag word" class:chosen={picked}>{label}</b>{/if}
  {#if item && item.type !== "task" && trash && !dumpster && !item.suggested}
    <button type="button" class="trash-btn" aria-label="Move to dumpster" {@attach touchTip} onclick={trash}>
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
    </button>
  {/if}
  {#if item && item.type !== "task"}<div class="acts">{#if proposed}<Decide accept={() => room.accept?.([proposed])} reject={() => room.dismiss?.([proposed])}/>{:else}<Actions {room} {item} {suggestion} {dumpster}/>{/if}</div>{/if}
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
    transition:scale 160ms var(--ease-settle), box-shadow 180ms var(--ease-out-fast), opacity 160ms var(--ease-out-fast);
  }
  .card:has(.whole:active) { scale:.988; transition-duration:65ms; }
  .trashed img { filter:saturate(.25) brightness(.65); transition:filter 180ms var(--ease-out-fast); }
  .trashed .says { opacity:.76; transition:opacity 180ms var(--ease-out-fast); }
  .trashed:hover img, .trashed:has(:global(:focus-visible)) img { filter:saturate(.65) brightness(.85); }
  .trashed:hover .says, .trashed:has(:global(:focus-visible)) .says { opacity:1; }
  img { position:absolute; z-index:-2; inset:0; width:100%; height:100%; max-width:none; object-fit:cover; }
  .deep {
    position:absolute; z-index:-1; inset:0;
    background:linear-gradient(rgb(8 4 8/.66),transparent 82px);
    opacity:0; transition:opacity 190ms var(--ease-out-fast);
  }
  .whole { position:absolute; inset:0; outline-offset:-3px; transition:box-shadow 180ms var(--ease-out-fast); }
  .ghost, .mark { position:absolute; z-index:-1; top:12px; right:12px; transition:opacity 160ms var(--ease-out-fast), translate 180ms var(--ease-out-fast); }
  .ghost { top:-8px; right:-14px; line-height:0; opacity:.1; }
  .ghost :global(svg) { stroke-width:1; }
  .mark { font-size:31px; font-weight:640; line-height:1; letter-spacing:-.035em; text-align:end; font-variant-numeric:tabular-nums; }
  .card:has(.check) .mark, .pinned-pick .mark { right:44px; }
  .mark small { display:block; margin-bottom:4px; color:var(--accent); font-size:13px; letter-spacing:0; }

  /* The fade is as tall as the words on it, so a long name on a bright sky still reads. */
  .says {
    position:absolute; inset:auto 0 0; display:flex; flex-direction:column; justify-content:flex-end; max-height:100%;
    padding:52px var(--x) 13px;
    background:linear-gradient(to top,rgb(8 4 8/.86),rgb(8 4 8/.62) calc(100% - 74px),transparent);
    pointer-events:none;
  }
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
  .facts-reveal {
    flex:none; display:grid; grid-template-rows:0fr;
    transition:grid-template-rows 200ms var(--ease-out-fast);
  }
  .facts-slot { overflow:hidden; min-height:0; }
  .facts-slot > .facts {
    opacity:0; translate:0 4px;
    transition:opacity 170ms var(--ease-out-fast), translate 190ms var(--ease-out-fast);
  }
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
  .why.compact { -webkit-line-clamp:1; line-clamp:1; }
  /* Two independent single-row grids interpolate smoothly without jumping to the taller track on frame 1. */
  .why-morph { flex:none; }
  .why-slot {
    display:grid; grid-template-rows:0fr; overflow:hidden;
    transition:grid-template-rows 200ms var(--ease-out-fast);
  }
  .why-slot.compact-slot { grid-template-rows:1fr; }
  .why-inner { min-height:0; overflow:hidden; }
  .why.compact { transition:opacity 140ms var(--ease-out-fast), translate 180ms var(--ease-out-fast); }
  .why.full { opacity:0; translate:0 4px; transition:opacity 190ms var(--ease-out-fast), translate 200ms var(--ease-out-fast); }

  .tag {
    position:absolute; top:0; left:0; display:grid; place-items:center; min-width:28px; height:28px; padding:0 7px;
    font-size:13px; font-weight:700; font-variant-numeric:tabular-nums; text-shadow:none; pointer-events:none;
    transition:opacity 140ms var(--ease-out-fast), translate 170ms var(--ease-out-fast), scale 170ms var(--ease-out-fast);
  }
  .dashed { background:rgb(12 8 12/.62); color:var(--accent); outline:1.5px dashed; outline-offset:-1.5px; }
  .word { height:25px; background:rgb(12 8 12/.62); font-size:12px; font-weight:620; }
  .chosen { background:var(--accent); color:var(--accent-ink); }
  .acts {
    position:absolute; top:6px; right:6px; visibility:hidden; opacity:0; translate:0 -6px; scale:.95;
    transition:opacity 160ms var(--ease-out-fast), translate 185ms var(--ease-out-fast), scale 185ms var(--ease-out-fast), visibility 160ms;
  }
  .trash-btn {
    position:absolute; top:6px; left:6px; display:flex; align-items:center; justify-content:center; width:32px; height:32px; color:inherit;
    visibility:hidden; opacity:0; translate:0 -6px; scale:.95;
    transition:opacity 160ms var(--ease-out-fast), translate 185ms var(--ease-out-fast), scale 185ms var(--ease-out-fast), visibility 160ms, color 120ms;
  }
  .trash-btn svg { flex:none; transition:scale 150ms var(--ease-settle); }
  .trash-btn:hover { color:var(--danger); }
  .trash-btn:active svg { scale:.84; }
  .trashed .acts { top:0; right:0; background:rgb(12 8 12/.82); text-shadow:none; }
  .card:has(.check) .acts { right:38px; }
  /* A picked card keeps its checkmark pinned in the top-right corner so it never jumps across the card on hover. */
  .pinned-pick .acts { visibility:visible; opacity:1; translate:0 0; scale:1; pointer-events:none; }
  .pinned-pick .acts :global(.pick) { pointer-events:auto; }
  .pinned-pick .acts :global(.aux) { visibility:hidden; opacity:0; translate:8px 0; pointer-events:none; }
  .pinned-pick:has(:global(:focus-visible)) .acts, .pinned-pick:has(:global(:focus-visible)) .acts :global(.aux) { visibility:visible; opacity:1; translate:0 0; pointer-events:auto; }
  /* A yes or no is what a suggestion is there for, and dumpster cards keep Restore visible. */
  .suggested :is(.deep, .acts), .trashed :is(.deep, .acts), .card:has(:global(:focus-visible)) :is(.deep, .acts, .trash-btn) { visibility:visible; opacity:1; translate:0 0; scale:1; }
  /* Hide top-left word badges only when the card has a top-left trash button; map pin numbers always stay visible. */
  .card:has(.trash-btn):has(:global(:focus-visible)) .tag.word { opacity:0; translate:0 -4px; scale:.92; }
  .card:has(:global(:focus-visible)) .mark { opacity:0; translate:0 -4px; }
  .card:has(:global(:focus-visible)) .why-slot.compact-slot { grid-template-rows:0fr; }
  .card:has(:global(:focus-visible)) .why-slot.full-slot { grid-template-rows:1fr; }
  .card:has(:global(:focus-visible)) .why.compact { opacity:0; translate:0 -3px; }
  .card:has(:global(:focus-visible)) .why.full { opacity:1; translate:0 0; }
  .card:has(:global(:focus-visible)) .facts-reveal { grid-template-rows:1fr; }
  .card:has(:global(:focus-visible)) .facts-slot > .facts { opacity:1; translate:0 0; }
  @media (hover:hover) {
    .card:hover { --vote-nudge:1.12; --vote-ring:100%; }
    .card:hover .whole { box-shadow:inset 0 0 0 1px rgb(255 255 255 / .28); }
    .card:hover :is(.deep, .acts, .trash-btn) { visibility:visible; opacity:1; translate:0 0; scale:1; }
    .pinned-pick:hover .acts, .pinned-pick:hover .acts :global(.aux) { visibility:visible; opacity:1; translate:0 0; pointer-events:auto; }
    .bare:hover .mark { opacity:0; translate:0 -4px; }
    .card:has(.trash-btn):hover .tag.word { opacity:0; translate:0 -4px; scale:.92; }
    .card:hover .why-slot.compact-slot { grid-template-rows:0fr; transition-delay:60ms; }
    .card:hover .why-slot.full-slot { grid-template-rows:1fr; transition-delay:60ms; }
    .card:hover .why.compact { opacity:0; translate:0 -3px; transition-delay:60ms; }
    .card:hover .why.full { opacity:1; translate:0 0; transition-delay:60ms; }
    .card:hover .facts-reveal { grid-template-rows:1fr; transition-delay:60ms; }
    .card:hover .facts-slot > .facts { opacity:1; translate:0 0; transition-delay:60ms; }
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
    .why:not(.compact, .single) { -webkit-line-clamp:2; line-clamp:2; }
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
