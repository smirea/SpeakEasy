<script lang="ts">
  import { onMount } from "svelte";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import {
    docText, findItem, formatItemPrice, formatPlan, formatRating, itemFacts, itemMapUrl, itemPhotos, itemTypes, linkName, hoursOn, planOrder, priceChange, saidByTimes, voteLevels, weekdayHours, weekdays, type ListItem,
  } from "@repo/shared";
  import { day } from "./api.ts";
  import Avatar from "./Avatar.svelte";
  import Over from "./blocks/Over.svelte";
  import Photos from "./blocks/Photos.svelte";
  import ItemDialog from "./ItemDialog.svelte";
  import ItemHistory from "./ItemHistory.svelte";
  import ItemRefs from "./ItemRefs.svelte";
  import PlanView from "./PlanView.svelte";
  import Clock from "./Clock.svelte";
  import Decide from "./Decide.svelte";
  import ProposalLine from "./ProposalLine.svelte";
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
  const facts = $derived(itemFacts(item, name, undefined, room.timeFormat).filter(([label, value]) => value !== item.details?.kind && !(item.open && (label === "Open" || label === "Hours")) &&
    !saidByTimes(plans, label)));
  const map = $derived(itemMapUrl(item));
  const today = $derived(room.today);
  // Opened from one of its times it shows that one, and otherwise the next.
  const plans = $derived(room.itinerary ? planOrder(room.itinerary, item, today, room.shownPlan) : []);
  const focus = $derived(plans[0]);
  const proposed = $derived(room.itinerary?.proposed.filter(({ entry }) => entry.item.id === item.id) ?? []);
  /** Once it is booked, nobody needs to vote on it first. */
  const settled = $derived(plans.some(({ plan }) => plan.confirmed));
  const page = $derived(room.state.artifacts.find(({ id }) => id === item.source && !item.refs?.some(ref => ref.page === id)));
  const talk = $derived(item.discussion?.recent ?? []);
  const site = $derived(item.href && URL.canParse(item.href) ? new URL(item.href).hostname.replace(/^www\./, "") : "");
  const dayNames = { mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri", sat: "Sat", sun: "Sun" };

  /** Closes, then goes on with the item. Closing empties the `item` prop, so nothing may read it afterwards. */
  function leave(next: (item: ListItem) => void) {
    const shown = item;
    close();
    next(shown);
  }
  const remove = (said: string) => leave(({ id, name }) => void room.removeWithUndo({ op: "remove-item", item: id }, `${said} ${name}`));
  /** 1 to 5 vote from "No" to "Must", and the same key again takes the vote back. */
  function keyed(event: KeyboardEvent) {
    const level = voteLevels[Number(event.key) - 1];
    if (!level || event.repeat || event.metaKey || event.ctrlKey || event.altKey || editing || item.type === "task" || (event.target as Element).closest("input,select,textarea,[contenteditable]")) return;
    void room.vote(item, item.votes[room.user] === level ? null : level);
  }
  const chosen = $derived(item.state === "pick");
  const moved = $derived(priceChange(item, room.currency, room.rates));
</script>

{#snippet votes()}<section class="vote" title="Press 1 to 5 to vote"><VoteScale {room} {item}/></section>{/snippet}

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
        <Over large name={item.name} rating={item.rating === undefined ? undefined : formatRating(item.rating)} reviews={item.reviews?.toLocaleString("en-US")} price={prices.total ?? (prices.perPerson ? `${prices.perPerson} each` : item.priceLevel ? "$".repeat(item.priceLevel) : undefined)}/></div>
    {/if}
    <section class="top">
      {#if !pictured}<h2>{item.name}</h2>{/if}
      <p>
        {#if pictured}{#if prices.total && prices.perPerson}<span>{prices.perPerson} each</span>{/if}
        {:else if prices.total || prices.perPerson}<span><b>{prices.total ?? prices.perPerson}</b>{!prices.total ? " each" : prices.perPerson ? `, ${prices.perPerson} each` : item.type === "stay" ? " total" : ""}</span>{:else if item.priceLevel}<span><b>{"$".repeat(item.priceLevel)}</b></span>{/if}
        {#if !pictured && item.rating !== undefined}<span><i>★</i> {formatRating(item.rating)}{item.reviews === undefined ? "" : ` (${item.reviews.toLocaleString("en-US")})`}</span>{/if}
        <span>{item.details?.kind ?? itemTypes[item.type ?? "activity"]?.label}</span>
        {#if map}<a href={map} target="_blank" rel="noopener noreferrer">{item.place ?? "Map"}</a>{:else if item.place}<span>{item.place}</span>{/if}
      </p>
      {#if moved}<p class:warning={moved.up} class:down={!moved.up}>{moved.text} since {day(moved.at)}</p>{/if}
      {#if item.priceFor}<p class="quiet">Price for {formatPlan({ date: item.priceFor.from, end: item.priceFor.to })}, {item.priceFor.guests} {item.priceFor.guests === 1 ? "guest" : "guests"}</p>{/if}
      {#if item.open || item.details?.hours}
        <details class="hours">
          <summary>Today {hoursOn(item, today, room.timeFormat) ?? "closed"}</summary>
          {#if item.open}<dl>{#each weekdays as weekday (weekday)}<dt>{dayNames[weekday]}</dt><dd><Clock text={weekdayHours(item, weekday, room.timeFormat) ?? "Closed"}/></dd>{/each}</dl>{/if}
        </details>
      {/if}
    </section>
    {#if proposed.length}
      <section class="proposed">{#each proposed as one (one.proposal.id)}<ProposalLine {room} proposed={one} several={plans.length > 1} leave={close}/>{/each}</section>
    {/if}
    {#if focus}
      <section class="plans">
        {#key focus.plan.id}<PlanView {room} entry={focus}/>{/key}
        {#each plans.slice(1) as { plan } (plan.id)}<button class="other" onclick={() => (room.shownPlan = plan.id)}><b>{formatPlan(plan, room.timeFormat)}</b><span class:confirmed={plan.confirmed}>{plan.confirmed ? "Booked" : "Planned"}</span></button>{/each}
      </section>
    {/if}
    {#if focus || item.refs?.length}<section class="refs"><ItemRefs {room} {item} edit leave={close}/></section>{/if}
    {#if item.trashed}
      <section class="suggested">
        <span>{list ? `In dumpster on ${list.name}` : "Deleted"}</span>
        <button class="yes" onclick={() => void room.setItemTrashed(item, false)}>Restore</button>
        {#if list}<button onclick={() => remove("Deleted")}>Delete</button>{/if}
      </section>
    {:else if item.suggested && !proposed.length}
      <section class="suggested">
        <Avatar {room} member={room.member(item.author)} size={20}/><span>{list?.name ?? name(item.author)}</span>
        <Decide accept={() => room.updateLists([{ op: "keep-item", item: item.id }])} reject={() => remove("Dismissed")}/>
      </section>
    {/if}
    {#if item.type === "task"}
      <section><label class="task"><input type="checkbox" checked={!!item.done} onchange={() => void room.setItemDone(item, !item.done)}/>{item.done ? "Done" : "Mark as done"}</label></section>
    {:else if !settled}{@render votes()}{/if}
    {#if item.summary || item.note || item.compactDescription || item.quotes?.length}
      <section class="words">
        {#if item.note}<p><UnitText {room} text={item.note}/></p>{/if}
        {#if item.summary}<p class:quiet={!!item.note}>{item.summary}</p>
        {:else if !item.note && item.compactDescription}<p><UnitText {room} text={item.compactDescription}/></p>{/if}
        {#each item.quotes ?? [] as quote, i (i)}<blockquote>“{quote.text}”{#if quote.by}<cite>{quote.by}</cite>{/if}</blockquote>{/each}
      </section>
    {/if}
    {#if facts.length}<section><dl class="facts">{#each facts as [label, value], i (i)}<div>{#if label}<dt>{label}</dt>{/if}<dd><UnitText {room} text={value}/></dd></div>{/each}</dl></section>{/if}
    {#if settled && item.type !== "task"}{@render votes()}{/if}
    {#if page || talk.length}
      <section class="talk">
        {#if page}<button onclick={() => leave(source)}><b>{page.title}</b><span>Page</span></button>{/if}
        {#each talk as message (message.seq)}
          <a href={room.messagePath(message)} onclick={event => { event.preventDefault(); close(); room.openMessage({ seq: message.seq, thread: message.thread, channelId: message.channel }); }}><b>{name(message.author)}</b><span class="snippet">{message.snippet}</span><small>{day(message.at)}</small></a>
        {/each}
      </section>
    {/if}
    <section class="history">
      <ItemHistory {room} {item}/>
      {#if !item.suggested && !item.trashed}<button class="remove" onclick={() => list ? leave(shown => void room.setItemTrashed(shown, true)) : remove("Deleted")}>{list ? "Move to dumpster" : "Delete"}</button>{/if}
    </section>
  </div>
  <footer>
    <button onclick={() => room.plan(item)}>Plan</button>
    {#if list && !item.suggested && item.type !== "task"}<button class:on={chosen} aria-pressed={chosen} onclick={() => void room.setItemState(item, chosen ? "idea" : "pick")}>{chosen ? "Picked" : "Pick"}</button>
      {#if list.kind === "one"}<button class:on={item.state === "backup"} aria-pressed={item.state === "backup"} onclick={() => void room.setItemState(item, item.state === "backup" ? "idea" : "backup")}>Backup</button>{/if}{/if}
    <button onclick={() => leave(({ id, name }) => discuss(`[${name}](?item=${id}) `))}>Discuss</button>
    <button onclick={() => (editing = true)}>Edit</button>
    {#if item.href}<a href={item.href} target="_blank" rel="noopener noreferrer" title={site}>{linkName(item.href)}</a>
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
  .plans { padding-block:10px 4px; }
  .proposed { padding-block:8px 4px; }
  .refs { padding-block:2px 8px; }
  .talk { padding-block:3px; }
  :is(.other, .talk button, .talk a) { display:flex; align-items:baseline; gap:10px; width:100%; padding-block:5px; color:var(--ink); text-align:start; text-decoration:none; }
  :is(.other, .talk button, .talk a):hover b { color:var(--accent); }
  :is(.other, .talk) b { flex:none; max-width:70%; font-weight:560; overflow-wrap:anywhere; }
  :is(.other, .talk) span { color:var(--muted); }
  .other .confirmed { color:var(--accent); }
  .snippet { flex:1; min-width:0; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }
  .talk small { color:var(--muted); font-size:12px; }
  .history { padding-block:2px 16px; }
  .remove { margin-top:8px; color:var(--muted); font-size:12.5px; }
  .remove:hover { color:var(--danger); }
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
