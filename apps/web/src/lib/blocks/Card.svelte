<script module lang="ts">
  /** One card at a time says everything. The next one closes it. */
  let opened = $state.raw<object>();
</script>

<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { formatPlan, itemCard, itemIcon, itemMark, itemPhotos, priceChange, type Fact, type ViewRow } from "@repo/shared";
  import ItemIcon from "../ItemIcon.svelte";
  import UnitText from "../UnitText.svelte";
  import VoteScale from "../VoteScale.svelte";
  import Actions from "./Actions.svelte";
  import Facts from "./Facts.svelte";
  import { memberName, type BlockHost } from "./host.ts";
  import Wanted from "./Wanted.svelte";

  // A place as a tall photo with everything on it. At rest it says what people choose by: its name, its price or time, its
  // rating, and a line for how much the group wants it. Pointing at it, or the first tap, darkens the photo and brings the
  // rest into the same frame. The next click or tap opens the whole place.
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
  const me = {};
  const open = $derived(opened === me);
  const item = $derived(row.item);
  const card = $derived(item && itemCard(item, room, memberName(room)));
  let failed = $state<Record<string, boolean>>({}), element = $state<HTMLElement>();
  const photo = $derived(item ? itemPhotos(item).find(photo => !failed[photo]) : undefined);
  const mark = $derived(item && !photo ? itemMark(item) : undefined);
  const picked = $derived(item?.state === "pick");
  const moved = $derived(item && priceChange(item, room.currency, room.rates));
  const plan = $derived(card?.plan);
  const done = $derived(tracked ?? (item?.type === "task" ? { on: !!item.done, toggle: () => void room.setItemDone(item, !item.done) } : undefined));
  // Where a check box says what is done, picked is a word, so one check never means two things.
  const label = $derived(item?.state === "backup" ? "Backup" : picked && done ? "Picked" : tag);
  const facts = $derived<Fact[]>([...(card?.facts ?? []), ...(away ? [{ text: `${away} away`, says: away }] : [])]);

  // A finger can't point, so its first tap shows the rest and its second opens the place.
  let finger = false, was = false;
  function tapped(event: MouseEvent) {
    if (finger && !was) return void (event.preventDefault(), opened = me);
    if (item) room.open(item);
  }
  const close = () => { if (opened === me) opened = undefined; };
  $effect(() => close);
</script>

<!-- Inside agents' HTML this is in a shadow root, where the window only hears which block was pressed. The path says what in it. -->
<svelte:window onpointerdown={event => { if (open && element && !event.composedPath().includes(element)) close(); }}/>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="card" class:open class:bare={!photo} class:done={done?.on} bind:this={element}
  onpointerenter={event => { if (event.pointerType === "mouse") opened = me; }} onpointerleave={event => { if (event.pointerType === "mouse") close(); }}
  onpointerdowncapture={event => { finger = event.pointerType !== "mouse"; was = open; }}
  onfocusin={event => { if ((event.target as Element).matches(":focus-visible")) opened = me; }} onfocusout={event => { if (!finger && !element?.contains(event.relatedTarget as Node) && !element?.matches(":hover")) close(); }}
  {@attach feedback("ItemCard", () => ({ name: row.name, state: item?.state, votes: item?.votes, open, ...(done && { done: done.on }) }))}>
  {#if photo}<img src={room.photo(photo, true)} alt="" loading="lazy" decoding="async" draggable="false" onerror={() => (failed[photo] = true)}/>
  {:else if mark}<span class="mark">{#if mark.small}<small>{mark.small}</small>{/if}{mark.big}</span>
  {:else}<span class="ghost"><ItemIcon type={item ? itemIcon(item).icon : "place"} size={150}/></span>{/if}
  <span class="deep"></span>
  {#if item || !row.href}<button class="whole" aria-label={row.name} aria-expanded={open} disabled={!item} onclick={tapped}></button>
  {:else}<a class="whole" aria-label={row.name} href={row.href} target={/^https?:/.test(row.href) ? "_blank" : undefined} rel="noopener noreferrer" onclick={tapped}></a>{/if}

  <div class="says">
    <div class="name" class:long={row.name.length > 40} class:gone={row.gone}>{row.name}</div>
    {#if card && (card.first || card.rating || moved)}
      <div class="key">
        {#if card.first}<span>{card.first}</span>{/if}
        {#if moved}<span class="moved" class:up={moved.up}>{moved.text}</span>{/if}
        {#if card.rating}<span><i>★</i> {card.rating}</span>{/if}
      </div>
    {/if}
    {#each row.warnings as warning (warning)}<div class="warning">{warning}</div>{/each}
    <div class="more" inert={!open}><div>
      {#if facts.length}<p class="facts"><Facts {facts}/></p>{/if}
      {#if plan}<p class="plan" class:confirmed={plan.confirmed}>{formatPlan(plan)}{plan.confirmed ? ", confirmed" : ""}</p>{/if}
      {#if row.note}<p class="why"><UnitText {room} text={row.note}/></p>{:else if item?.summary}<p class="why">{item.summary}</p>{/if}
    </div></div>
    {#if item && item.type !== "task"}<div class="votes" inert={!open}><div><VoteScale {room} {item}/></div></div>{/if}
  </div>
  {#if !open}<Wanted mean={card?.wanted}/>{/if}

  {#if pin}<b class="tag" style:background={color} style:color={color === "var(--accent)" ? "var(--accent-ink)" : "#fff"}>{pin}</b>
  {:else if picked && !done}<b class="tag picked" title="Picked"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg></b>
  {:else if label}<b class="tag word" class:chosen={picked}>{label}</b>{/if}
  {#if item && item.type !== "task"}<div class="acts" class:pinned={!!pin} inert={!open}><Actions {room} {item} {suggestion}/></div>{/if}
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
  img { position:absolute; z-index:-2; inset:0; width:100%; height:100%; max-width:none; object-fit:cover; transition:scale 420ms var(--ease-out-fast); }
  .open img { scale:1.035; }
  .deep { position:absolute; z-index:-1; inset:0; background:linear-gradient(to top,rgb(8 4 8/.92) 36%,rgb(8 4 8/.66) 80%,rgb(8 4 8/.66)); opacity:0; transition:opacity 170ms; }
  .open .deep { opacity:1; }
  .whole { position:absolute; inset:0; outline-offset:-3px; }
  .ghost, .mark { position:absolute; z-index:-1; top:12px; right:12px; transition:opacity 150ms; }
  .ghost { top:-8px; right:-14px; line-height:0; opacity:.1; }
  .ghost :global(svg) { stroke-width:1; }
  .mark { font-size:31px; font-weight:640; line-height:1; letter-spacing:-.035em; text-align:end; font-variant-numeric:tabular-nums; }
  .card:has(.check) .mark { right:44px; }
  .mark small { display:block; margin-bottom:4px; color:var(--accent); font-size:13px; letter-spacing:0; }

  /* The fade is as tall as the words on it, so a long name on a bright sky still reads. */
  .says { position:absolute; inset:auto 0 0; display:flex; flex-direction:column; max-height:100%; padding:52px var(--x) 13px; background:linear-gradient(to top,rgb(8 4 8/.84),rgb(8 4 8/.6) calc(100% - 74px),transparent); pointer-events:none; }
  .name { flex:none; display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:3; line-clamp:3; overflow:hidden; font-size:18px; font-weight:640; line-height:1.18; letter-spacing:-.022em; text-wrap:balance; overflow-wrap:anywhere; }
  .name.long { font-size:16px; }
  .gone { opacity:.7; text-decoration:line-through; }
  .key { display:flex; flex:none; flex-wrap:wrap; gap:0 11px; margin-top:3px; font-size:13.5px; font-weight:580; font-variant-numeric:tabular-nums; }
  .key span { white-space:nowrap; }
  i { color:#ffc857; font-style:normal; }
  .moved { color:var(--accent); }
  .up, .warning { color:var(--warn); }
  /* The words give way before the votes do. */
  .more, .votes { display:grid; grid-template-rows:0fr; min-height:0; opacity:0; transition:grid-template-rows 200ms var(--ease-out-fast), opacity 140ms; }
  .more > div, .votes > div { min-height:0; }
  .more > div { overflow:hidden; }
  .votes { flex:none; height:0; transition:height 200ms var(--ease-out-fast), opacity 140ms; }
  .votes > div { container-type:inline-size; padding-top:7px; }
  .open .more { grid-template-rows:1fr; opacity:1; }
  .open .votes { height:44px; opacity:1; pointer-events:auto; }
  .open .says { padding-top:38px; }
  p { margin:0; padding-top:4px; color:var(--dim); }
  .facts { display:flex; flex-wrap:wrap; gap:0 12px; color:var(--ink); font-weight:540; }
  .facts > :global(span:not(:has(svg)) + span:not(:has(svg)))::before { content:"·"; margin-inline:-.35em .4em; }
  .confirmed { color:var(--accent); }
  .plan { overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }
  .why { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:4; line-clamp:4; overflow:hidden; text-wrap:pretty; overflow-wrap:anywhere; }
  .tag { position:absolute; top:0; left:0; display:grid; place-items:center; min-width:28px; height:28px; padding:0 7px; font-size:13px; font-weight:700; font-variant-numeric:tabular-nums; text-shadow:none; pointer-events:none; transition:opacity 110ms; }
  .picked { padding:0; background:var(--accent); color:var(--accent-ink); }
  .word { height:25px; background:rgb(12 8 12/.62); font-size:12px; font-weight:620; }
  .chosen { background:var(--accent); color:var(--accent-ink); }
  .open .tag:not([style]) { opacity:0; }
  .acts { position:absolute; top:0; left:0; opacity:0; translate:0 -4px; transition:opacity 130ms, translate 170ms var(--ease-out-fast); }
  .acts.pinned { left:28px; }
  .open .acts { opacity:1; translate:0; }
  .check { position:absolute; top:0; right:0; display:grid; place-items:center; width:38px; height:38px; }
  .check span { display:grid; place-items:center; width:19px; height:19px; border:2px solid #fff; background:rgb(12 8 12/.55); box-shadow:0 0 0 1px rgb(0 0 0/.3),0 0 5px rgb(0 0 0/.4); transition:background-color 130ms, border-color 130ms, scale 150ms var(--ease-settle); }
  .check:hover span { border-color:var(--accent); }
  .check:active span { scale:.86; }
  .check.on span { border-color:var(--accent); background:var(--accent); color:var(--accent-ink); }
  .done:not(.open) :is(img, .says, .mark) { opacity:.55; }

  .bare { background:color-mix(in srgb,var(--photo-accent) 7%,#221a23); }
  .bare .says { background:none; }
  .bare .deep { background:rgb(8 4 8/.34); }
  .bare.open .mark { opacity:0; }

  @container (min-width:430px) {
    .name { font-size:22px; letter-spacing:-.028em; }
    .name.long { font-size:19px; }
    .key { font-size:15px; }
    .more { max-width:620px; }
  }
  @container (max-width:235px) {
    .says { padding-inline:11px; padding-bottom:11px; }
    .name { font-size:15.5px; }
    .name.long { font-size:14px; }
    .key { gap:0 9px; font-size:12.5px; }
    p { padding-top:3px; font-size:12px; line-height:1.38; }
    .facts { gap:0 9px; }
  }
  @container (max-height:259px) {
    .votes > div { padding-top:4px; }
    .why { -webkit-line-clamp:2; line-clamp:2; }
    .plan + .why { -webkit-line-clamp:1; line-clamp:1; }
    .open .votes { height:40px; }
  }
</style>
