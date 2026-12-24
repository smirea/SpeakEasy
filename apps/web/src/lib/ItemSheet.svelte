<script lang="ts">
  import { onMount } from "svelte";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import {
    closedOn, docText, findItem, formatItemPrice, formatPlan, itemFacts, itemMapUrl, itemPhotos, itemTypes, localDate, hoursOn, messageSnippet, priceChange, voteLevels, weekdays, type ListItem, type Paid,
  } from "@repo/shared";
  import { day } from "./api.ts";
  import Avatar from "./Avatar.svelte";
  import Over from "./blocks/Over.svelte";
  import Photos from "./blocks/Photos.svelte";
  import ItemDialog from "./ItemDialog.svelte";
  import ItemHistory from "./ItemHistory.svelte";
  import type { Room } from "./room.svelte.ts";
  import UnitText from "./UnitText.svelte";
  import VoteScale from "./VoteScale.svelte";

  // Everything known about one place, so nobody has to look it up: beside the conversation on a computer, from below on a phone.
  let { room, item, close, discuss, source }: {
    room: Room;
    item: ListItem;
    close: () => void;
    discuss: (text: string) => void;
    /** Opens the page it was first added from. */
    source: (item: ListItem) => void;
  } = $props();
  let dialog: HTMLDialogElement, editing = $state(false), down = false, from = 0, pull = $state(0), held = $state(false);
  onMount(() => {
    dialog.showModal();
    return () => dialog.close();
  });
  const pictured = $derived(!!itemPhotos(item).length);
  const list = $derived(findItem(room.trip, item.id)?.list);
  const name = (id: string) => room.member(id).name;
  const prices = $derived(formatItemPrice(item, room.currency, room.rates));
  const facts = $derived(itemFacts(item, name).filter(([label, value]) => value !== item.details?.kind && !(item.open && (label === "Open" || label === "Hours"))));
  const map = $derived(itemMapUrl(item));
  const today = localDate();
  const closed = $derived([...new Set((item.plans ?? []).flatMap(plan => closedOn(item, plan.date) ?? []))]);
  const page = $derived(room.state.artifacts.find(({ id }) => id === item.source));
  const talk = $derived(room.messages.filter(message => !message.deleted && message.text.includes(item.id)).slice(-3).reverse());
  const site = $derived(item.href && URL.canParse(item.href) ? new URL(item.href).hostname.replace(/^www\./, "") : "");
  const siteName = $derived(site.includes("airbnb.") ? "Airbnb" : site.includes("google.") || site.endsWith("goo.gl") ? "Google" : "Website");
  const dayNames = { mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri", sat: "Sat", sun: "Sun" };

  function dismiss() {
    close();
    void room.removeWithUndo({ op: "remove-item", item: item.id }, `Dismissed ${item.name}`);
  }
  /** 1 to 5 vote from "No" to "Must", and the same key again takes the vote back. */
  function keyed(event: KeyboardEvent) {
    const level = voteLevels[Number(event.key) - 1];
    if (!level || event.repeat || event.metaKey || event.ctrlKey || event.altKey || editing || item.type === "task" || (event.target as Element).closest("input,select,textarea,[contenteditable]")) return;
    void room.vote(item, item.votes[room.user] === level ? null : level);
  }
  const chosen = $derived(item.state === "pick");
  const moved = $derived(priceChange(item, room.currency, room.rates));
  const people = $derived(room.members.filter(member => member.kind === "human"));
  const costs = $derived(people.length > 1 && !item.suggested && (item.price !== undefined || item.pricePerPerson !== undefined));
  const pay = (paid: Paid | null) => void room.setPaid(item, paid);
  // Someone who left can still have paid, or share something from before.
  const paying = $derived([...people, ...[...new Set([item.paid?.by, ...(item.paid?.for ?? [])])].flatMap(id => (id && !people.some(person => person.id === id) ? [room.member(id)] : []))]);
  /** Everyone shares it until someone is left out. */
  function share(id: string) {
    const everyone = people.map(person => person.id), sharing = item.paid!.for ?? everyone;
    const next = sharing.includes(id) ? sharing.filter(other => other !== id) : [...sharing, id];
    const all = next.length === everyone.length && everyone.every(person => next.includes(person));
    if (next.length) pay({ by: item.paid!.by, ...(!all && { for: next }) });
  }
</script>

<dialog bind:this={dialog} aria-label={item.name} oncancel={event => { event.preventDefault(); close(); }}
  class:held style:--pull={pull + "px"}
  onkeydown={keyed} onpointerdown={event => (down = event.target === dialog)} onclick={event => { if (down && event.target === dialog) close(); down = false; }}
  {@attach feedback(undefined, () => ({ item: item.name, type: item.type, state: item.state, suggested: item.suggested }))}>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="grip" onpointerdown={event => { from = event.clientY; held = true; event.currentTarget.setPointerCapture(event.pointerId); }}
    onpointermove={event => { if (held) pull = Math.max(0, event.clientY - from); }} onpointerup={() => { if (pull > 90) close(); pull = 0; held = false; }} onpointercancel={() => { pull = 0; held = false; }}><i></i></div>
  <button class="close" aria-label="Close" onclick={close}><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg></button>
  <div class="scroll">
    {#if pictured}
      <div class="gallery"><Photos {room} lead photos={itemPhotos(item).map(src => ({ src }))} cover={{ current: item.photo, set: photo => void room.updateLists([{ op: "edit-item", item: item.id, photo }]) }}/>
        <Over large name={item.name} rating={item.rating === undefined ? undefined : String(item.rating)} reviews={item.reviews?.toLocaleString("en-US")} price={prices.total ?? (prices.perPerson ? `${prices.perPerson} each` : item.priceLevel ? "$".repeat(item.priceLevel) : undefined)}/></div>
    {/if}
    <section class="top">
      {#if !pictured}<h2>{item.name}</h2>{/if}
      <p>
        {#if pictured}{#if prices.total && prices.perPerson}<span>{prices.perPerson} each</span>{/if}
        {:else if prices.total || prices.perPerson}<span><b>{prices.total ?? prices.perPerson}</b>{!prices.total ? " each" : prices.perPerson ? `, ${prices.perPerson} each` : item.type === "stay" ? " total" : ""}</span>{:else if item.priceLevel}<span><b>{"$".repeat(item.priceLevel)}</b></span>{/if}
        {#if !pictured && item.rating !== undefined}<span><i>★</i> {item.rating}{item.reviews === undefined ? "" : ` (${item.reviews.toLocaleString("en-US")})`}</span>{/if}
        <span>{item.details?.kind ?? itemTypes[item.type ?? "activity"]?.label}</span>
        {#if map}<a href={map} target="_blank" rel="noopener noreferrer">{item.place ?? "Map"}</a>{:else if item.place}<span>{item.place}</span>{/if}
      </p>
      {#if moved}<p class:warning={moved.up} class:down={!moved.up}>{moved.text} since {day(moved.at)}</p>{/if}
      {#if item.priceFor}<p class="quiet">Price for {formatPlan({ date: item.priceFor.from, end: item.priceFor.to })}, {item.priceFor.guests} {item.priceFor.guests === 1 ? "guest" : "guests"}</p>{/if}
      {#if item.open || item.details?.hours}
        <details class="hours">
          <summary>Today {hoursOn(item, today) ?? "closed"}</summary>
          {#if item.open}<dl>{#each weekdays as weekday (weekday)}<dt>{dayNames[weekday]}</dt><dd>{item.open[weekday] ?? "Closed"}</dd>{/each}</dl>{/if}
        </details>
      {/if}
      {#each closed as warning (warning)}<p class="warning">{warning}, when it is planned</p>{/each}
    </section>
    {#if item.suggested}
      <section class="suggested">
        <span>Suggested by {name(item.author)}{list ? ` for ${list.name}` : ""}</span>
        <button class="yes" onclick={() => void room.updateLists([{ op: "keep-item", item: item.id }])}>Keep</button><button onclick={dismiss}>Dismiss</button>
      </section>
    {/if}
    {#if item.type === "task"}
      <section><label class="task"><input type="checkbox" checked={!!item.done} onchange={() => void room.setItemDone(item, !item.done)}/>{item.done ? "Done" : "Mark as done"}</label></section>
    {:else}<section class="vote" title="Press 1 to 5 to vote"><VoteScale {room} {item}/></section>{/if}
    {#if item.summary || item.note || item.quotes?.length}
      <section class="words">
        {#if item.note}<p><UnitText {room} text={item.note}/></p>{/if}
        {#if item.summary}<p class:quiet={!!item.note}>{item.summary}</p>{/if}
        {#each item.quotes ?? [] as quote, i (i)}<blockquote>“{quote.text}”{#if quote.by}<cite>{quote.by}</cite>{/if}</blockquote>{/each}
      </section>
    {/if}
    {#if facts.length}<section><dl class="facts">{#each facts as [label, value], i (i)}<div>{#if label}<dt>{label}</dt>{/if}<dd><UnitText {room} text={value}/></dd></div>{/each}</dl></section>{/if}
    {#if costs}
      <section class="paid" {@attach feedback("WhoPaid", () => ({ paid: item.paid && name(item.paid.by), for: item.paid?.for?.map(name) }))}>
        <label>Paid by <select value={item.paid?.by ?? ""} onchange={event => pay(event.currentTarget.value ? { ...item.paid, by: event.currentTarget.value } : null)}>
          <option value="">nobody yet</option>{#each paying as person (person.id)}<option value={person.id}>{person.name}</option>{/each}
        </select></label>
        {#if item.paid}
          <span class="for">for {#each paying as person (person.id)}{@const on = !item.paid.for || item.paid.for.includes(person.id)}<button aria-label={person.name} title={person.name} aria-pressed={on} onclick={() => share(person.id)}><Avatar {room} member={person} size={26}/></button>{/each}</span>
        {/if}
      </section>
    {/if}
    {#if item.plans?.length}
      <section class="plans">
        {#each item.plans as plan (plan.id)}<button onclick={() => (room.planning = { item: item.id, plan: plan.id })}><b>{formatPlan(plan)}</b><span class:confirmed={plan.confirmed}>{plan.confirmed ? "Confirmed" : "Tentative"}{plan.ref ? `, ${plan.ref}` : ""}</span></button>{/each}
      </section>
    {/if}
    {#if page || talk.length}
      <section class="talk">
        {#if page}<button onclick={() => { close(); source(item); }}><b>{page.title}</b><span>Page</span></button>{/if}
        {#each talk as message (message.seq)}
          <a href={room.messagePath(message)} onclick={event => { event.preventDefault(); close(); room.openMessage({ seq: message.seq, thread: message.thread, channelId: message.channel }); }}><b>{name(message.author)}</b><span class="snippet">{messageSnippet(message)}</span><small>{day(message.at)}</small></a>
        {/each}
      </section>
    {/if}
    <section class="history">
      <ItemHistory {room} {item}/>
      {#if list && !item.suggested}<button onclick={() => { close(); void room.removeWithUndo({ op: "remove-item", item: item.id }, `Removed ${item.name}`); }}>Remove from {list.name}</button>{/if}
    </section>
  </div>
  <footer>
    <button onclick={() => room.plan(item)}>Plan</button>
    {#if list && !item.suggested && item.type !== "task"}<button class:on={chosen} aria-pressed={chosen} onclick={() => void room.setItemState(item, chosen ? "idea" : "pick")}>{chosen ? "Picked" : "Pick"}</button>{/if}
    <button onclick={() => { close(); discuss(`[${item.name}](?item=${item.id}) `); }}>Discuss</button>
    <button onclick={() => (editing = true)}>Edit</button>
    {#if item.href}<a href={item.href} target="_blank" rel="noopener noreferrer" title={site}>{siteName}</a>
    {:else if map}<a href={map} target="_blank" rel="noopener noreferrer">Maps</a>{/if}
  </footer>
</dialog>
{#if editing}<ItemDialog {room} {item} close={() => (editing = false)}/>{/if}

<style>
  dialog[open] { display:flex; flex-direction:column; }
  dialog {
    position:fixed; inset:0 0 0 auto; width:min(440px,100%); max-width:none; height:100dvh; max-height:none; margin:0; padding:0; border:0; border-left:1px solid var(--line);
    background:var(--surface); color:var(--ink); overflow:hidden; animation:from-side 190ms var(--ease-out-fast); --gutter-start:20px; --gutter-end:20px;
  }
  dialog::backdrop { background:rgb(10 8 10 / .36); animation:shade 140ms ease-out; }
  @keyframes from-side { from { translate:36px 0; opacity:0; } }
  @keyframes from-below { from { translate:0 60px; opacity:0; } }
  @keyframes shade { from { opacity:0; } }
  .grip { display:none; }
  .close { position:absolute; z-index:2; top:0; right:0; display:grid; place-items:center; width:42px; height:42px; background:rgb(12 10 12/.6); color:#fff; }
  .close:hover { background:var(--accent); color:var(--accent-ink); }
  .scroll { flex:1; min-height:0; overflow-y:auto; overscroll-behavior:contain; }
  .gallery { position:relative; container:block / inline-size; --lead-height:min(70cqi,44dvh); }
  section { padding:6px 20px; font-size:13.5px; line-height:1.45; }
  .top { padding-top:11px; }
  .scroll > .top:first-child { padding-right:52px; }
  h2 { font-size:21px; line-height:1.2; letter-spacing:-.028em; text-wrap:balance; overflow-wrap:anywhere; }
  .top p { margin-top:5px; color:var(--dim); }
  .top p > :not(:last-child)::after { content:"\a0· "; color:var(--muted); }
  .top p i { color:var(--accent); font-style:normal; }
  .top b { color:var(--ink); font-variant-numeric:tabular-nums; }
  .top a { text-decoration:none; }
  .quiet, .top .quiet { color:var(--muted); }
  .warning, .top .warning { color:var(--warn); }
  .top .down { color:var(--accent); }
  .paid { display:flex; flex-wrap:wrap; align-items:center; gap:4px 14px; color:var(--muted); }
  .paid select { padding:4px 0; border:0; background:none; color:var(--ink); font-weight:560; }
  .paid option { color:var(--ink); background:var(--surface); }
  .for { display:flex; align-items:center; gap:6px; }
  .for button { transition:opacity 120ms, scale 120ms; }
  .for button:active { scale:.9; }
  .for [aria-pressed="false"] { opacity:.28; filter:grayscale(1); }
  .hours { margin-top:5px; color:var(--dim); }
  .hours summary { width:max-content; cursor:pointer; list-style:none; }
  .hours summary::after { content:""; display:inline-block; width:6px; height:6px; margin:0 0 2px 8px; border:solid var(--muted); border-width:0 1.5px 1.5px 0; rotate:45deg; }
  dl { display:grid; grid-template-columns:auto 1fr; gap:3px 18px; margin:0; }
  .hours dl { margin-top:6px; font-variant-numeric:tabular-nums; }
  dt { color:var(--muted); }
  .facts { display:flex; flex-wrap:wrap; align-items:flex-end; gap:7px 24px; }
  .facts dt { font-size:12px; line-height:1.35; }
  .facts dd { line-height:1.35; }
  dd { margin:0; overflow-wrap:anywhere; }
  .suggested { display:flex; align-items:center; gap:18px; }
  .suggested span { flex:1; text-wrap:balance; color:var(--dim); }
  .suggested button { font-weight:560; color:var(--muted); }
  .suggested .yes { color:var(--accent); }
  .suggested button:hover { text-decoration:underline; }
  .vote { container-type:inline-size; }
  .task { display:flex; align-items:center; gap:9px; cursor:pointer; }
  .words { display:grid; gap:9px; }
  .words p { overflow-wrap:anywhere; text-wrap:pretty; }
  blockquote { margin:0; color:var(--dim); font-style:italic; }
  cite { margin-inline-start:8px; color:var(--muted); font-size:12.5px; font-style:normal; }
  .plans, .talk { padding-block:3px; }
  :is(.plans, .talk) :is(button, a) { display:flex; align-items:baseline; gap:10px; width:100%; padding-block:5px; color:var(--ink); text-align:start; text-decoration:none; }
  :is(.plans, .talk) :is(button, a):hover b { color:var(--accent); }
  :is(.plans, .talk) b { flex:none; max-width:70%; font-weight:560; overflow-wrap:anywhere; }
  :is(.plans, .talk) span { color:var(--muted); }
  .plans .confirmed { color:var(--accent); }
  .snippet { flex:1; min-width:0; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }
  .talk small { color:var(--muted); font-size:12px; }
  .history { padding-block:2px 16px; }
  .history button { margin-top:10px; color:var(--muted); font-size:12.5px; }
  .history button:hover { color:var(--danger); }
  footer { display:flex; flex:none; border-top:1px solid var(--line); padding-bottom:env(safe-area-inset-bottom); }
  footer > * { flex:1; padding:14px 4px 15px; color:var(--ink); font-size:13px; font-weight:540; text-align:center; text-decoration:none; transition:background-color 115ms, color 115ms; }
  footer > * + * { border-left:1px solid var(--line); }
  footer > :hover { background:var(--soft); }
  footer .on { color:var(--accent); }
  @media(max-width:720px) {
    dialog { inset:auto 0 0; width:100%; height:auto; max-height:92dvh; border-left:0; animation-name:from-below; translate:0 var(--pull); transition:translate 200ms var(--ease-out-fast); }
    dialog.held { transition:none; }
    .grip { position:absolute; z-index:1; inset:0 50px auto 0; display:grid; place-items:start center; height:34px; padding:7px 0 0 50px; touch-action:none; }
    .grip i { width:38px; height:4px; background:rgb(255 255 255/.88); box-shadow:0 1px 4px rgb(0 0 0/.5); }
    .scroll > .top:first-child { padding-top:26px; }
  }
</style>
