<script lang="ts">
  import { tick, untrack } from "svelte";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { ChevronRight, Menu, Plus } from "@whimsical-icons/lucide-svelte";
  import {
    addDays, dateParts, eventsOn, formatRange, formatTimes, groupLog, itemFacts, itemMapUrl, logText, rowLabels, tripLength,
    type Bar, type Day, type Entry, type ListItem, type Plan, type Row,
  } from "@repo/shared";
  import { useActive } from "./activity.svelte.ts";
  import Avatar from "./Avatar.svelte";
  import ItemIcon from "./ItemIcon.svelte";
  import type { Room } from "./room.svelte.ts";

  let {
    room,
    drawer,
    menu,
    menuButton = $bindable(),
  }: { room: Room; drawer: boolean; menu: () => void; menuButton?: HTMLButtonElement } = $props();
  const isActive = useActive();

  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const waitingShown = 8;
  const view = $derived(room.itinerary!);
  const dates = $derived(room.trip?.dates);
  const log = $derived(room.trip?.log ?? []);
  const changes = $derived(groupLog(log));
  const target = $derived(room.itineraryRoute?.[1] ?? "");
  let editing = $state(false);
  let start = $state("");
  let end = $state("");
  let startTime = $state("");
  let endTime = $state("");
  let unfolded = $state<Record<string, boolean>>({});
  let everything = $state(false);
  let dragging = $state.raw<{ item: ListItem; plan?: Plan; from?: string }>();
  let over = $state("");
  let landed = $state("");

  const waitingOpen = $derived(room.folds.isOpen("itinerary:waiting", true));
  const logOpen = $derived(room.folds.isOpen("itinerary:log", false));
  const next = $derived.by(() => {
    const now = new Date().toTimeString().slice(0, 5);
    return eventsOn(view, room.today).find(row => row.time && row.time >= now);
  });

  function editDates() {
    start = dates?.start ?? view.days[0]?.date ?? "";
    end = dates?.end ?? view.days.at(-1)?.date ?? "";
    startTime = dates?.startTime ?? "";
    endTime = dates?.endTime ?? "";
    editing = !editing;
  }
  async function saveDates(event: SubmitEvent) {
    event.preventDefault();
    if (await room.updateLists([{ op: "set-dates", dates: { start, end, ...(startTime && { startTime }), ...(endTime && { endTime }) } }])) editing = false;
  }
  function jump(date: string, behavior: ScrollBehavior = reduced ? "auto" : "smooth") {
    document.getElementById("day-" + date)?.scrollIntoView({ block: "start", behavior });
  }
  function open(entry: Entry) {
    room.planning = { item: entry.item.id, plan: entry.plan.id };
  }
  function drop(event: DragEvent, date: string) {
    event.preventDefault();
    const moved = dragging;
    dragging = undefined;
    over = "";
    if (!moved || moved.from === date) return;
    landed = moved.item.id;
    if (moved.plan) void room.editPlan(moved.item, moved.plan, { date });
    else void room.schedule(moved.item, date);
  }
  function drag(event: DragEvent, value: NonNullable<typeof dragging>) {
    dragging = value;
    event.dataTransfer!.effectAllowed = "move";
    event.dataTransfer!.setData("text/plain", value.item.name);
  }
  const dropzone = (date: string) => ({
    ondragover: (event: DragEvent) => { if (dragging) { event.preventDefault(); over = date; } },
    ondragleave: (event: DragEvent) => { if (!(event.currentTarget as Element).contains(event.relatedTarget as Node)) over = ""; },
    ondrop: (event: DragEvent) => drop(event, date),
  });
  const nights = (count: number) => `${count} night${count === 1 ? "" : "s"}`;
  const time = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

  // Open on what a link names, or on today while the trip is under way. Once, so a sync never moves the page.
  let shown = "";
  $effect(() => {
    if (!isActive()) return;
    const goal = target || "today";
    if (shown === goal) return;
    shown = goal;
    untrack(() => {
      const today = view.days.some(day => day.date === room.today) ? room.today : "";
      void tick().then(() => {
        if (target) document.querySelector(`[data-item="${target}"]`)?.scrollIntoView({ block: "center" });
        else if (today && today !== view.days[0]?.date) jump(today, "auto");
      });
    });
  });
</script>

{#snippet status(plan: Plan)}
  <span class="status" class:confirmed={plan.confirmed}>{plan.confirmed ? "Confirmed" : "Tentative"}</span>
{/snippet}

{#snippet lane(bars: Bar[], label: string)}
  {#each bars as bar (bar.entry.plan.id)}
    {@const { plan, item } = bar.entry}
    <button class="bar" class:city={item.type === "city"} class:confirmed={plan.confirmed} style:grid-column={`${bar.from + 1} / ${bar.to + 1}`}
      title={`${label}: ${item.name}, ${plan.confirmed ? "confirmed" : "tentative"}`} onclick={()=>open(bar.entry)}
      {@attach feedback("ItineraryBar", () => ({ name: item.name, confirmed: !!plan.confirmed, others: bar.rivals.length }))}>
      <span class="truncate">{item.name}</span>{#if bar.rivals.length}<small>+{bar.rivals.length}</small>{/if}
    </button>
  {/each}
{/snippet}

{#snippet line(row: Row, day: Day, option = false)}
  {@const { item, plan, warnings } = row.entry}
  {@const map = itemMapUrl(item)}
  {@const facts = itemFacts({ type: item.type, details: item.details })}
  {@const movable = !option && (row.kind === "event" || row.kind === "arrive") && !row.entry.continues}
  <article class="plan" class:option class:quiet={row.kind === "night" || row.entry.continues} class:target={target===item.id}
    class:landed={landed===item.id} class:next={!option && row === next} data-item={row.kind === "night" ? undefined : item.id} draggable={movable}
    ondragstart={movable ? e=>drag(e, { item, plan, from: day.date }) : undefined} ondragend={()=>{dragging=undefined;over="";}}
    {@attach feedback("ItineraryPlan", () => ({ name: item.name, kind: row.kind, confirmed: !!plan.confirmed, warnings }))}>
    <button class="open" onclick={()=>open(row.entry)} aria-label={`${item.name}, ${plan.confirmed ? "confirmed" : "tentative"}. Change`}></button>
    <span class="time num">{row.kind === "event" && row.time ? formatTimes(plan) : (row.time ?? "")}</span>
    <span class="glyph"><ItemIcon type={item.type} size={15}/></span>
    <div class="what">
      <div class="name">
        {#if rowLabels[row.kind]}<span class="kind">{rowLabels[row.kind]}</span>{/if}
        <span>{item.name}</span>
        {#if !option && row === next}<span class="kind now">Next</span>{/if}
      </div>
      {#if (row.kind === "event" || row.kind === "arrive") && !row.entry.continues && (map || facts.length)}
        <div class="facts">
          {#if map}<a href={map} target="_blank" rel="noopener noreferrer">{item.place ?? "Map"}</a>{/if}
          {#each facts as [label, value] (label)}<span><span class="fact-label">{label}</span> {value}</span>{/each}
        </div>
      {/if}
      {#each warnings as warning (warning)}<div class="warning">{warning}</div>{/each}
      {#if row.rivals.length}
        <button class="more" aria-expanded={!!unfolded[plan.id + day.date]} onclick={()=>unfolded[plan.id + day.date]=!unfolded[plan.id + day.date]}>
          {row.rivals.length} other option{row.rivals.length === 1 ? "" : "s"}
        </button>
      {/if}
    </div>
    {#if row.kind !== "depart"}{@render status(plan)}{/if}
  </article>
  {#if unfolded[plan.id + day.date]}
    {#each row.rivals as rival (rival.plan.id)}{@render line({ ...row, entry: rival, rivals: [] }, day, true)}{/each}
  {/if}
{/snippet}

<div class="view" {@attach feedback(undefined, () => ({ days: view.days.length, total: view.total, confirmed: view.confirmed }))}>
  <header class="top" {@attach feedback("ItineraryHeader")}>
    <button bind:this={menuButton} class="icon mobile" aria-label="Open sidebar" aria-expanded={drawer} onclick={menu}>
      <Menu size={21}/>{#if room.unread}<i></i>{/if}
    </button>
    <h1>Itinerary</h1>
    <button class="icon new" aria-label="Add to the itinerary" title="Add to the itinerary" onclick={()=>room.planning={ date: dates?.start ?? "" }}><Plus size={17}/></button>
  </header>
  <div class="body">
    <div class="sheet">
      <section class="dates" aria-label="Travel dates" {@attach feedback("TravelDates", () => ({ ...dates }))}>
        <div>
          <h2 class="display">{dates ? formatRange(dates.start, dates.end) : view.total ? "No travel dates yet" : "When are you going?"}</h2>
          <p class="muted">
            {#if dates}{tripLength(dates)}{:else}Everyone here plans on the same dates.{/if}
            {#if view.total} · {view.total} scheduled, {view.confirmed} confirmed{/if}
          </p>
        </div>
        <button class="btn" class:primary={!dates && !editing} aria-expanded={editing} onclick={editDates}>{editing ? "Cancel" : dates ? "Change dates" : "Set dates"}</button>
      </section>
      {#if editing}
        <form class="range" onsubmit={saveDates} {@attach feedback("TravelDatesEditor")}>
          <div class="edge">
            <label class="label">From<input class="field" type="date" bind:value={start} required/></label>
            <input class="field" type="time" aria-label="Start time, optional" bind:value={startTime}/>
          </div>
          <div class="edge">
            <label class="label">To<input class="field" type="date" bind:value={end} min={start} required/></label>
            <input class="field" type="time" aria-label="End time, optional" bind:value={endTime}/>
          </div>
          <button class="btn primary" disabled={!start || !end || end < start}>Save</button>
        </form>
      {/if}

      {#if view.days.length}
        <nav class="ribbon" aria-label="Days" {@attach feedback("ItineraryOverview", () => ({ days: view.days.length }))}>
          <div class="columns" style:--days={view.days.length}>
            {#each view.days as day (day.date)}
              {@const parts = dateParts(day.date)}
              {@const count = day.rows.filter(row => row.kind === "event").length}
              <button class="cell" class:today={day.date === room.today} class:outside={day.outside} class:over={over===day.date}
                aria-label={`${parts.weekday} ${parts.month} ${parts.day}, ${count} scheduled`} onclick={()=>jump(day.date)} {...dropzone(day.date)}>
                <small>{parts.weekday}</small><span class="num">{parts.day}</span>
                <span class="dots" aria-hidden="true">{#each day.rows.filter(row => row.kind === "event").slice(0, 4) as row (row.entry.plan.id)}<i class:confirmed={row.entry.plan.confirmed}></i>{/each}</span>
              </button>
            {/each}
          </div>
          {#if view.cities.length}<div class="columns lane" style:--days={view.days.length}>{@render lane(view.cities, "City")}</div>{/if}
          {#if view.stays.length}<div class="columns lane" style:--days={view.days.length}>{@render lane(view.stays, "Stay")}</div>{/if}
        </nav>
      {/if}

      {#each view.days as day, i (day.date)}
        {@const parts = dateParts(day.date)}
        {#if i && addDays(view.days[i - 1].date, 1) !== day.date}<div class="gap" aria-hidden="true">···</div>{/if}
        <section class="day" id={"day-" + day.date} class:today={day.date === room.today} class:past={day.date < room.today} class:over={over===day.date}
          aria-label={`${parts.weekday}, ${parts.month} ${parts.day}`} {...dropzone(day.date)}
          {@attach feedback("ItineraryDay", () => ({ date: day.date, rows: day.rows.length }))}>
          <header>
            <h3><span class="num">{parts.day}</span><span class="weekday">{parts.weekday}<small>{parts.month}</small></span></h3>
            <button class="icon tiny plus" aria-label={`Add to ${parts.month} ${parts.day}`} title="Add to this day" onclick={()=>room.planning={ date: day.date }}><Plus size={15}/></button>
          </header>
          <div class="rows">
            {#if day.cities.length || day.date === room.today || day.outside}
              <div class="where">
                {#if day.date === room.today}<b>Today</b>{/if}
                {#each day.cities as entry, c (entry.plan.id)}
                  {#if c}<span aria-hidden="true">→</span>{/if}<button onclick={()=>open(entry)} data-item={entry.plan.date === day.date ? entry.item.id : undefined}>{entry.item.name}</button>
                {/each}
                {#if day.outside}<span class="warning">Outside the travel dates</span>{/if}
              </div>
            {/if}
            {#each day.rows as row (row.entry.plan.id + row.kind)}{@render line(row, day)}{/each}
            {#if day.noStay}<p class="empty">Nowhere to stay yet</p>{:else if !day.rows.length}<p class="empty">Nothing scheduled</p>{/if}
          </div>
        </section>
      {/each}

      {#if view.waiting.length}
        <section class="tray" {@attach feedback("NotScheduled", () => ({ count: view.waiting.length, open: waitingOpen }))}>
          <h2><button class="fold" aria-expanded={waitingOpen} onclick={()=>room.folds.set("itinerary:waiting", !waitingOpen, true)}>
            <span class="turn" class:unfolded={waitingOpen}><ChevronRight size={13}/></span>Not scheduled<span class="count num">{view.waiting.length}</span>
          </button></h2>
          {#if waitingOpen}
            <div class="waiting">
              {#each everything ? view.waiting : view.waiting.slice(0, waitingShown) as { item, list } (item.id)}
                <article class="plan wait" class:target={target===item.id} data-item={item.id} draggable="true" ondragstart={e=>drag(e, { item })} ondragend={()=>{dragging=undefined;over="";}}
                  {@attach feedback("WaitingItem", () => ({ name: item.name, state: item.state }))}>
                  <button class="open" aria-label={`Schedule ${item.name}`} onclick={()=>room.planning={ item: item.id, date: dates?.start ?? "" }}></button>
                  <span class="glyph"><ItemIcon type={item.type} size={15}/></span>
                  <div class="what"><div class="name"><span>{item.name}</span></div></div>
                  <span class="status" class:confirmed={item.state === "pick"}>{item.state === "pick" ? "Picked" : ""}{item.state === "pick" && list ? " · " : ""}{list?.name ?? ""}</span>
                </article>
              {/each}
            </div>
            {#if view.waiting.length > waitingShown}
              <button class="link all" onclick={()=>everything=!everything}>{everything ? "Show fewer" : `Show all ${view.waiting.length}`}</button>
            {/if}
          {/if}
        </section>
      {/if}

      {#if log.length}
        <section class="tray" {@attach feedback("ItineraryChanges", () => ({ changes: log.length, open: logOpen }))}>
          <h2><button class="fold" aria-expanded={logOpen} onclick={()=>room.folds.set("itinerary:log", !logOpen, false)}>
            <span class="turn" class:unfolded={logOpen}><ChevronRight size={13}/></span>Changes
          </button></h2>
          {#if logOpen}
            <ol class="log">
              {#each changes as group (group.entries[0].n)}
                {@const id = "log" + group.entries.at(-1)!.n}
                <li>
                  <Avatar {room} member={room.member(group.by)} size={20}/>
                  <div class="what">
                    <b>{room.member(group.by).name}</b>
                    {#if group.entries.length === 1}{logText(group.entries[0])}
                    {:else}
                      <button class="more" aria-expanded={!!unfolded[id]} onclick={()=>unfolded[id]=!unfolded[id]}>made {group.entries.length} changes</button>
                      {#if unfolded[id]}<ul>{#each group.entries as entry (entry.n)}<li>{logText(entry)}</li>{/each}</ul>{/if}
                    {/if}
                  </div>
                  <time class="num" datetime={new Date(group.at).toISOString()}>{time.format(group.at)}</time>
                </li>
              {/each}
            </ol>
          {/if}
        </section>
      {/if}
    </div>
  </div>
</div>

<style>
  .view { display:flex; flex-direction:column; flex:1; min-height:0; }
  .top { display:flex; align-items:center; gap:10px; height:var(--header); flex:none; padding:0 20px 0 28px; border-bottom:1px solid var(--line); }
  .top h1 { flex:1; font-size:17px; }
  .new { color:var(--muted); }
  .mobile { display:none; position:relative; }
  .mobile i { position:absolute; top:5px; right:3px; width:9px; height:9px; border-radius:50%; background:var(--accent); border:1px solid var(--surface); }
  .body { flex:1; overflow:auto; overscroll-behavior:contain; padding:28px clamp(18px,4vw,44px) 84px; container-type:inline-size; }
  .sheet { max-width:860px; margin-inline:auto; }
  .num { font-variant-numeric:tabular-nums; }

  .dates { display:flex; align-items:flex-end; justify-content:space-between; gap:16px; }
  .display { font-family:var(--display); font-size:clamp(28px,6cqi,40px); font-weight:500; letter-spacing:-.025em; line-height:1.12; }
  .dates p { margin-top:5px; font-size:13px; }
  .range { display:flex; flex-wrap:wrap; align-items:flex-end; gap:10px 18px; margin-top:16px; animation:reveal 150ms var(--ease-out-fast); }
  .edge { display:flex; align-items:flex-end; gap:6px; }
  .edge .label { width:160px; }
  .edge > .field { width:142px; }
  .range .btn { min-height:43px; }

  .ribbon { margin:24px 0 8px; overflow-x:auto; scrollbar-width:thin; padding-bottom:4px; }
  .columns { display:grid; grid-template-columns:repeat(var(--days),minmax(46px,1fr)); gap:3px; }
  .cell { display:flex; flex-direction:column; align-items:center; gap:1px; min-width:0; padding:7px 2px 6px; border-radius:9px; font-size:16px; font-weight:560; line-height:1.3; }
  .cell small { color:var(--muted); font-size:11px; font-weight:500; }
  .cell:hover { background:var(--soft); }
  .cell.outside { opacity:.6; }
  .cell.today span:first-of-type { color:var(--accent); font-weight:700; }
  .dots { display:flex; gap:3px; height:5px; margin-top:3px; }
  .dots i { width:5px; height:5px; border-radius:50%; box-shadow:inset 0 0 0 1px var(--muted); }
  .dots i.confirmed { background:var(--accent); box-shadow:none; }
  .lane { margin-top:4px; }
  .bar {
    display:flex; align-items:center; gap:5px; min-width:0; height:26px; padding:0 9px; border-radius:6px; border:1px dashed var(--edge);
    color:var(--dim); font-size:12px; font-weight:540;
  }
  .bar small { flex:none; color:var(--muted); font-size:11px; }
  .bar.confirmed { border-style:solid; border-color:transparent; background:var(--accent-soft); color:var(--accent); }
  .bar:hover { color:var(--ink); border-color:var(--muted); }

  .day { display:grid; grid-template-columns:84px minmax(0,1fr); gap:0 18px; padding:18px 0; border-top:1px solid var(--line); scroll-margin-top:-1px; }
  .ribbon + .day { border-top:0; }
  .day > header { display:flex; align-items:flex-start; justify-content:space-between; }
  h3 { display:flex; align-items:center; gap:8px; font-size:24px; font-weight:560; line-height:1.1; }
  .weekday { font-size:12.5px; font-weight:600; letter-spacing:0; line-height:1.25; }
  .weekday small { display:block; color:var(--muted); font-size:11.5px; font-weight:460; }
  .day.today h3 .num { color:var(--accent); }
  .day.past .plan { opacity:.62; }
  .plus { color:var(--muted); opacity:0; transition:opacity 120ms, color 120ms; }
  .day:hover .plus, .plus:focus-visible { opacity:1; }
  .over { background:color-mix(in srgb, var(--accent-soft) 60%, transparent); border-radius:10px; }
  .gap { padding:4px 0 8px 8px; color:var(--muted); letter-spacing:.2em; }
  .where { display:flex; flex-wrap:wrap; align-items:center; gap:3px 9px; min-height:26px; color:var(--muted); font-size:12.5px; font-weight:560; }
  .where b { color:var(--accent); }
  .where button { color:var(--dim); font-weight:600; }
  .where button:hover { color:var(--accent); }
  .empty { padding:4px 0; color:var(--muted); font-size:13px; line-height:20px; }

  .plan { position:relative; display:grid; grid-template-columns:86px 18px minmax(0,1fr) auto; gap:2px 10px; align-items:start; padding:7px 10px; margin-inline:-10px; border-radius:9px; }
  .plan:hover { background:var(--soft); }
  .plan[draggable="true"] { cursor:grab; }
  .plan.wait { grid-template-columns:18px minmax(0,1fr) auto; }
  .plan.option { padding-left:34px; }
  .plan.quiet .name { color:var(--muted); font-weight:480; }
  .plan.target { box-shadow:inset 0 0 0 1.5px color-mix(in srgb, var(--accent) 55%, transparent); }
  /* The whole row opens. Its own links and buttons sit above. */
  .open { position:absolute; inset:0; border-radius:inherit; cursor:inherit; }
  .time { color:var(--dim); font-size:13px; line-height:21px; white-space:nowrap; }
  .glyph { color:var(--muted); line-height:21px; padding-top:3px; }
  .what { min-width:0; }
  .name { display:flex; flex-wrap:wrap; align-items:baseline; gap:0 7px; font-size:14.5px; font-weight:580; line-height:21px; letter-spacing:-.01em; overflow-wrap:anywhere; }
  .name > span { min-width:0; }
  .kind { color:var(--muted); font-size:12px; font-weight:520; letter-spacing:0; }
  .kind.now { color:var(--accent); font-weight:650; }
  .facts { display:flex; flex-wrap:wrap; gap:0 12px; color:var(--dim); font-size:12.5px; }
  .facts a { position:relative; color:var(--dim); }
  .facts a:hover { color:var(--accent); }
  .fact-label { color:var(--muted); }
  .warning { color:var(--danger); font-size:12.5px; font-weight:540; }
  .more { position:relative; color:var(--accent); font-size:12.5px; font-weight:540; }
  .more:hover { text-decoration:underline; }
  .status { color:var(--muted); font-size:12px; line-height:21px; white-space:nowrap; max-width:180px; overflow:hidden; text-overflow:ellipsis; }
  .status.confirmed { color:var(--accent); font-weight:600; }

  .tray { margin-top:14px; padding-top:20px; border-top:1px solid var(--line); }
  .fold {
    display:flex; align-items:center; gap:6px; padding:5px 6px; margin-left:-8px; border-radius:7px; color:var(--muted);
    font-size:10.5px; font-weight:620; letter-spacing:.09em; line-height:1.4; text-transform:uppercase;
  }
  .fold:hover { color:var(--ink); }
  .count { color:var(--ink); font-size:12px; letter-spacing:0; }
  .turn { display:inline-flex; transition:transform 150ms var(--ease-out-fast); }
  .turn.unfolded { transform:rotate(90deg); }
  .waiting, .log { margin-top:8px; animation:reveal 150ms var(--ease-out-fast); }
  .all { margin-top:8px; font-size:13px; }
  .log > li { display:flex; align-items:flex-start; gap:10px; padding:7px 0; font-size:13px; line-height:20px; color:var(--dim); }
  .log .what { flex:1; overflow-wrap:anywhere; }
  .log b { color:var(--ink); }
  .log ul { margin-top:3px; }
  .log ul li::first-letter { text-transform:uppercase; }
  .log time { flex:none; color:var(--muted); font-size:12px; }

  @media(prefers-reduced-motion:no-preference) {
    .landed { animation:land 420ms var(--ease-out-fast); }
    .cell, .day { transition:background-color 120ms; }
    .cell:active, .bar:active { scale:.95; }
  }
  @keyframes land { from { background:var(--accent-soft); translate:0 -4px; } }
  @media(hover:none) { .plus { opacity:.7; } }
  @container (max-width:560px) {
    .day { grid-template-columns:minmax(0,1fr); gap:6px; }
    .plan:not(.wait) { grid-template-columns:18px minmax(0,1fr) auto; }
    .plan:not(.wait) .glyph { grid-area:1 / 1 / span 2; }
    .plan:not(.wait) .what { grid-area:2 / 2; }
    .plan:not(.wait) .status { grid-area:2 / 3; }
    .plan:not(.wait) .time { grid-column:2 / -1; grid-row:1; font-size:12.5px; line-height:17px; }
    .plan:not(.wait) .time:empty { display:none; }
    .range { flex-wrap:wrap; }
    .weekday small { display:inline; margin-left:4px; }
  }
  @media(max-width:760px) {
    .mobile { display:flex; }
    .top { height:56px; gap:6px; padding:0 12px; }
    .body { padding:18px 14px 64px; }
    .plan { padding-block:9px; }
  }
</style>
