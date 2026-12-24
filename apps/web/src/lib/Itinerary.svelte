<script lang="ts">
  import { tick, untrack } from "svelte";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { ChevronRight, Menu, Plus } from "@whimsical-icons/lucide-svelte";
  import {
    addDays, dateParts, eventsOn, formatMeters, formatRange, freeTime, itemIcon, itemLead, itemMapUrl, legText, located, rowLabels, tripLength,
    type Bar, type Day, type Entry, type ListItem, type Plan, type Row, type ViewGroup, type ViewRow,
  } from "@repo/shared";
  import { useActive } from "./activity.svelte.ts";
  import Cover from "./blocks/Cover.svelte";
  import { memberName } from "./blocks/host.ts";
  import { useLegs } from "./blocks/legs.svelte.ts";
  import MapCanvas, { type Pin } from "./blocks/MapCanvas.svelte";
  import ChangeLog from "./ChangeLog.svelte";
  import Costs from "./Costs.svelte";
  import ItemIcon from "./ItemIcon.svelte";
  import NextUp from "./NextUp.svelte";
  import type { Room } from "./room.svelte.ts";

  let {
    room,
    drawer,
    menu,
    menuButton = $bindable(),
  }: { room: Room; drawer: boolean; menu: () => void; menuButton?: HTMLButtonElement } = $props();
  const isActive = useActive();

  const waitingShown = 12;
  const view = $derived(room.itinerary!);
  const dates = $derived(room.trip?.dates);
  const heading = $derived(dates ? formatRange(dates.start, dates.end) : view.total ? "No travel dates yet" : "When are you going?");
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
  const clock = () => new Date().toTimeString().slice(0, 5);
  let now = $state(clock());
  $effect(() => {
    const timer = setInterval(() => (now = clock()), 30_000);
    return () => clearInterval(timer);
  });
  const next = $derived(eventsOn(view, room.today).find(row => row.time && row.time >= now));
  const free = $derived(freeTime(room.trip!, view, room.today, now));
  /** How many nights in a row have no stay, on the first of them. */
  const homeless = $derived.by(() => {
    const runs: Record<string, number> = {};
    let first = "";
    view.days.forEach((day, i) => {
      if (!day.noStay) first = "";
      else if (first && view.days[i - 1].date === addDays(day.date, -1)) runs[first]++;
      else runs[(first = day.date)] = 1;
    });
    return runs;
  });

  // The map beside the days shows the one being read, with the way from each stop to the next.
  let body = $state<HTMLDivElement>(), width = $state(0), failed = $state(false), read = $state(""), active = $state(""), mapped = $state("");
  const rowId = (day: Day, row: Row) => `${day.date}:${row.entry.plan.id}:${row.kind}`;
  const groups = $derived(view.days.map((day): ViewGroup & { date: string } => {
    const pins = new Map<string, number>();
    return {
      date: day.date,
      rows: day.rows.filter(row => !row.entry.continues).map((row): ViewRow => {
        const { item } = row.entry;
        if (located(item) && !pins.has(item.id)) pins.set(item.id, pins.size + 1);
        return { id: rowId(day, row), item, name: item.name, warnings: [], pin: pins.get(item.id) };
      }),
    };
  }));
  const byId = $derived(new Map(groups.flatMap(group => group.rows.map(row => [row.id, row] as const))));
  const legs = useLegs(() => room, () => groups, () => true);
  const somewhere = $derived(!failed && groups.some(group => group.rows.some(row => row.pin)));
  const wide = $derived(width >= 1000 && somewhere);
  const pinsOf = (date: string) => {
    const seen = new Map<string, Pin>();
    for (const row of groups.find(group => group.date === date)?.rows ?? []) if (row.pin && row.item && !seen.has(row.item.id))
      seen.set(row.item.id, { id: row.item.id, lat: row.item.lat!, lng: row.item.lng!, label: String(row.pin), name: row.name, color: "var(--accent)" });
    return [...seen.values()];
  };
  const pathsOf = (date: string) => groups.filter(group => group.date === date).flatMap(group => legs.path(group, "var(--accent)"));
  // A day without places keeps the map of the last one that had some.
  let kept: Pin[] = [], keptDate = "";
  const beside = $derived.by(() => {
    const date = read || groups.find(group => group.rows.some(row => row.pin))?.date || "", pins = pinsOf(date);
    if (pins.length && JSON.stringify(pins) !== JSON.stringify(kept)) kept = pins;
    if (pins.length) keptDate = date;
    return { date: keptDate, pins: kept };
  });
  let settle: ReturnType<typeof setTimeout> | undefined;
  function scrolled() {
    if (!wide || !body) return;
    clearTimeout(settle);
    settle = setTimeout(() => {
      if (!body) return;
      const top = body.getBoundingClientRect().top + 120;
      read = [...body.querySelectorAll<HTMLElement>(".day")].find(day => day.getBoundingClientRect().bottom > top)?.dataset.date ?? read;
    }, 160);
  }
  $effect(() => () => clearTimeout(settle));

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
  function jump(date: string, behavior: ScrollBehavior = "smooth") {
    read = date;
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
  {@const starts = (row.kind === "event" || row.kind === "arrive") && !row.entry.continues}
  {@const movable = !option && starts}
  {@const shown = option ? undefined : byId.get(rowId(day, row))}
  {@const leg = shown && legs.after(shown)}
  {@const facts = starts ? itemLead({ ...item, place: undefined }, room, memberName(room)).facts : []}
  <article class="plan" class:option class:quiet={row.kind === "night" || row.entry.continues} class:target={target===item.id} class:active={!!active && active === item.id}
    class:landed={landed===item.id} data-item={row.kind === "night" ? undefined : item.id} draggable={movable}
    ondragstart={movable ? e=>drag(e, { item, plan, from: day.date }) : undefined} ondragend={()=>{dragging=undefined;over="";}}
    onpointerenter={event => { if (event.pointerType === "mouse" && shown?.pin && day.date === beside.date) active = item.id; }} onpointerleave={() => (active = "")}
    {@attach feedback("ItineraryPlan", () => ({ name: item.name, kind: row.kind, confirmed: !!plan.confirmed, warnings }))}>
    <button class="open" onclick={()=>open(row.entry)} aria-label={`${item.name}, ${plan.confirmed ? "confirmed" : "tentative"}. Change`}></button>
    <span class="time num">{row.time ?? ""}</span>
    <div class="what">
      <div class="name">
        {#if starts && !item.photo}<span class="glyph"><ItemIcon type={itemIcon(item).icon} size={15}/></span>{/if}
        {#if rowLabels[row.kind]}<span class="kind">{rowLabels[row.kind]}</span>{/if}
        <span>{item.name}</span>
        {#if wide && shown?.pin && row.kind !== "night"}<b class="pin num" class:shown={day.date === beside.date}>{shown.pin}</b>{/if}
        {#if !option && row === next}<span class="kind now">Next</span>{/if}
      </div>
      {#if starts}
        <div class="facts">
          {#if row.kind === "event" && plan.endTime}<span>until {plan.endTime}</span>{/if}
          {#if map}<a href={map} target="_blank" rel="noopener noreferrer">{item.place ?? "Map"}</a>{/if}
          {#each facts as fact, i (i)}<span>{fact}</span>{/each}
          {#if item.details?.number}<span>{item.details.number}</span>{/if}
          {#if plan.confirmed}<span class="confirmed">Confirmed{plan.ref ? ` ${plan.ref}` : ""}</span>{/if}
        </div>
      {/if}
      {#each warnings as warning (warning)}<div class="warning">{warning}</div>{/each}
      {#if row.rivals.length}
        <button class="more" aria-expanded={!!unfolded[plan.id + day.date]} onclick={()=>unfolded[plan.id + day.date]=!unfolded[plan.id + day.date]}>
          {row.rivals.length} other option{row.rivals.length === 1 ? "" : "s"}
        </button>
      {/if}
    </div>
    {#if starts && item.photo && (option || row !== next)}<div class="picture"><Cover {room} row={{ id: item.id, item, name: item.name, warnings: [] }} show="rating" quick={false}/></div>{/if}
  </article>
  {#if unfolded[plan.id + day.date]}
    {#each row.rivals as rival (rival.plan.id)}{@render line({ ...row, entry: rival, rivals: [] }, day, true)}{/each}
  {/if}
  {#if leg}<p class="leg" title={formatMeters(leg.meters, room.distance)}>{legText(leg)}</p>{/if}
{/snippet}

<div class="view" {@attach feedback(undefined, () => ({ days: view.days.length, total: view.total, confirmed: view.confirmed }))}>
  <div class="actions" {@attach feedback("ItineraryActions")}>
    <button bind:this={menuButton} class="icon bubble start" aria-label="Open sidebar" aria-expanded={drawer} onclick={menu}>
      <Menu size={21}/>{#if room.unread}<i aria-hidden="true"></i>{/if}
    </button>
    <h1>{heading}</h1>
    <button class="btn bubble end" aria-label="Add to the itinerary" onclick={()=>room.planning={ date: dates?.start ?? "" }}><Plus size={19}/></button>
  </div>
  <div class="body" bind:this={body} bind:clientWidth={width} onscroll={scrolled}>
    <section class="dates" aria-label="Travel dates" {@attach feedback("TravelDates", () => ({ ...dates }))}>
      <div>
        <h1 class="display">{heading}</h1>
        <p class="muted">
          {#if dates}{tripLength(dates)}{:else}Everyone here plans on the same dates.{/if}
          {#if view.total} · {view.total} scheduled, {view.confirmed} confirmed{/if}
        </p>
      </div>
      <button class="text-btn" class:lead={!dates && !editing} aria-expanded={editing} onclick={editDates}>{editing ? "Cancel" : dates ? "Change dates" : "Set dates"}</button>
      <button class="text-btn desktop" onclick={()=>room.planning={ date: dates?.start ?? "" }}>Add a plan</button>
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
            <button class="cell" class:today={day.date === room.today} class:read={wide && day.date === beside.date} class:outside={day.outside} class:over={over===day.date}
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

    <div class="both" class:wide>
      <div class="sheet">
        {#each view.days as day, i (day.date)}
          {@const parts = dateParts(day.date)}
          {@const spare = free[day.date]}
          {#if i && addDays(view.days[i - 1].date, 1) !== day.date}<div class="gap" aria-hidden="true">···</div>{/if}
          <section class="day" id={"day-" + day.date} data-date={day.date} class:today={day.date === room.today} class:past={day.date < room.today} class:over={over===day.date}
            aria-label={`${parts.weekday}, ${parts.month} ${parts.day}`} {...dropzone(day.date)}
            {@attach feedback("ItineraryDay", () => ({ date: day.date, rows: day.rows.length }))}>
            <header>
              <h3>{parts.weekday}, {parts.month} <span class="num">{parts.day}</span></h3>
              <div class="where">
                {#each day.cities as entry, c (entry.plan.id)}
                  {#if c}<span aria-hidden="true">→</span>{/if}<button onclick={()=>open(entry)} data-item={entry.plan.date === day.date ? entry.item.id : undefined}>{entry.item.name}</button>
                {/each}
                {#if day.date === room.today}<b>Today</b>{/if}
                {#if day.outside}<span class="warning">Outside the travel dates</span>{/if}
              </div>
              {#if !wide && somewhere && pinsOf(day.date).length > 1}<button class="show" aria-expanded={mapped === day.date} onclick={()=>mapped = mapped === day.date ? "" : day.date}>{mapped === day.date ? "Hide map" : "Map"}</button>{/if}
              <button class="icon tiny plus" aria-label={`Add to ${parts.month} ${parts.day}`} title="Add to this day" onclick={()=>room.planning={ date: day.date }}><Plus size={16}/></button>
            </header>
            {#if !wide && mapped === day.date && somewhere}<div class="inline"><MapCanvas pins={pinsOf(day.date)} paths={pathsOf(day.date)} {active} pick={id => (active = id)} fail={() => (failed = true)}/></div>{/if}
            {#if day.date === room.today}<NextUp {room} {view} {now}/>{/if}
            {#each day.rows as row (row.entry.plan.id + row.kind)}{@render line(row, day)}{/each}
            {#if !day.rows.length && !spare && !homeless[day.date]}<p class="empty">Nothing scheduled</p>{/if}
            {#if homeless[day.date]}<p class="empty">Nowhere to stay yet{homeless[day.date] > 1 ? ` for ${homeless[day.date]} nights` : ""}</p>{/if}
            {#if spare}
              <div class="spare" {@attach feedback("FreeTime", () => ({ date: day.date, from: spare.from, to: spare.to }))}>
                <p class="empty">Free {spare.from}–{spare.to}. Close by and open:</p>
                {#each spare.ideas as { item, meters } (item.id)}
                  <button class="idea" title={`Plan ${item.name} at ${spare.from}`} onclick={()=>room.planning={ item: item.id, date: day.date, time: spare.from }}>
                    {#if item.photo}<img src={room.photo(item.photo, true)} alt="" loading="lazy"/>{:else}<ItemIcon type={itemIcon(item).icon} size={15}/>{/if}
                    <span>{item.name}<small>{formatMeters(meters, room.distance)}</small></span>
                  </button>
                {/each}
              </div>
            {/if}
          </section>
        {/each}

        <Costs {room}/>

        {#if view.waiting.length}
          <section class="tray" {@attach feedback("NotScheduled", () => ({ count: view.waiting.length, open: waitingOpen }))}>
            <h2><button class="fold" aria-expanded={waitingOpen} onclick={()=>room.folds.set("itinerary:waiting", !waitingOpen, true)}>
              <span class="turn" class:unfolded={waitingOpen}><ChevronRight size={16}/></span>Not scheduled<span class="count num">{view.waiting.length}</span>
            </button></h2>
            {#if waitingOpen}
              <div class="waiting">
                {#each everything ? view.waiting : view.waiting.slice(0, waitingShown) as { item, list } (item.id)}
                  <!-- svelte-ignore a11y_no_static_element_interactions -->
                  <div class="wait" class:target={target===item.id} data-item={item.id} draggable="true" ondragstart={e=>drag(e, { item })} ondragend={()=>{dragging=undefined;over="";}}
                    {@attach feedback("WaitingItem", () => ({ name: item.name, state: item.state, list: list?.name }))}>
                    <Cover {room} row={{ id: item.id, item, name: item.name, warnings: [] }}/>
                  </div>
                {/each}
              </div>
              {#if view.waiting.length > waitingShown}
                <button class="link all" onclick={()=>everything=!everything}>{everything ? "Show fewer" : `Show all ${view.waiting.length}`}</button>
              {/if}
            {/if}
          </section>
        {/if}

        <div class="log"><ChangeLog {room} log={room.trip?.log ?? []} name="itinerary"/></div>
      </div>
      {#if wide && beside.pins.length}
        <aside><MapCanvas pins={beside.pins} paths={pathsOf(beside.date)} {active} pick={id => { active = id; body?.querySelector(`#day-${beside.date} [data-item="${id}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" }); }} fail={() => (failed = true)}/></aside>
      {/if}
    </div>
  </div>
</div>

<style>
  .view { position:relative; display:flex; flex-direction:column; flex:1; min-height:0; }
  .actions { display:none; align-items:center; gap:6px; padding:8px 10px; }
  .actions .btn { padding:8px; }
  .actions h1 { flex:1; justify-content:center; font-size:17px; text-align:center; }
  .actions .icon { position:relative; }
  .actions i { position:absolute; top:5px; right:3px; width:9px; height:9px; border-radius:50%; background:var(--accent); border:1px solid var(--surface); }
  .body { flex:1; min-height:0; overflow:auto; overscroll-behavior:contain; --pad:28px; container:body / size; }
  .num { font-variant-numeric:tabular-nums; }

  .dates { display:flex; align-items:baseline; gap:4px 22px; padding:22px var(--pad) 0; }
  .dates > div { flex:1; min-width:0; }
  .display { font-family:var(--display); font-size:clamp(28px,4cqi,40px); font-weight:500; letter-spacing:-.025em; line-height:1.12; }
  .dates p { margin-top:4px; font-size:13px; }
  .text-btn { flex:none; padding:6px 0; color:var(--muted); font-size:13px; font-weight:560; }
  .text-btn:hover, .text-btn.lead, .desktop { color:var(--accent); }
  .range { display:flex; flex-wrap:wrap; align-items:flex-end; gap:10px 18px; padding:16px var(--pad) 0; animation:reveal 150ms var(--ease-out-fast); }
  .edge { display:flex; align-items:flex-end; gap:6px; }
  .edge .label { width:160px; }
  .edge > .field { width:142px; }
  .range .btn { min-height:43px; }

  .ribbon { padding:20px var(--pad) 18px; overflow-x:auto; scrollbar-width:none; }
  .columns { display:grid; grid-template-columns:repeat(var(--days),minmax(46px,1fr)); gap:2px; }
  .cell { display:flex; flex-direction:column; align-items:center; gap:1px; min-width:0; padding:7px 2px 6px; font-size:17px; font-weight:560; line-height:1.3; }
  .cell small { color:var(--muted); font-size:11px; font-weight:500; }
  .cell:hover, .cell.read { background:var(--soft); }
  .cell.outside { opacity:.6; }
  .cell.today span:first-of-type { color:var(--accent); font-weight:700; }
  .dots { display:flex; gap:3px; height:5px; margin-top:3px; }
  .dots i { width:5px; height:5px; border-radius:50%; box-shadow:inset 0 0 0 1px var(--muted); }
  .dots i.confirmed { background:var(--accent); box-shadow:none; }
  .lane { margin-top:2px; }
  .bar { display:flex; align-items:center; gap:5px; min-width:0; height:27px; padding:0 9px; background:color-mix(in srgb,var(--soft) 70%,transparent); color:var(--dim); font-size:12px; font-weight:560; }
  .bar small { flex:none; color:var(--muted); font-size:11px; }
  .bar.confirmed { background:var(--accent-soft); color:var(--accent); }
  .bar:hover { color:var(--ink); }

  .both { max-width:860px; }
  .wide { display:grid; grid-template-columns:minmax(440px,44%) minmax(0,1fr); max-width:none; }
  .sheet { min-width:0; padding-bottom:84px; }
  aside { position:sticky; top:0; height:100cqh; }
  .inline { height:clamp(220px,62cqi,320px); margin-bottom:2px; }

  .day { padding-bottom:12px; border-top:1px solid var(--line); scroll-margin-top:-1px; transition:background-color 120ms; }
  .day > header { display:flex; align-items:center; gap:12px; min-height:50px; padding:6px calc(var(--pad) - 6px) 4px var(--pad); }
  h3 { flex:none; font-size:16px; font-weight:640; letter-spacing:-.016em; }
  .day.today h3 { color:var(--accent); }
  .day.past .plan { opacity:.62; }
  .where { display:flex; flex:1; flex-wrap:wrap; align-items:center; gap:0 8px; min-width:0; color:var(--muted); font-size:13px; }
  .where b { color:var(--accent); }
  .where button { color:var(--dim); font-weight:540; }
  .where button:hover, .show:hover { color:var(--accent); }
  .show { flex:none; padding:6px 0; color:var(--muted); font-size:13px; font-weight:560; }
  .plus { color:var(--muted); opacity:.55; transition:opacity 120ms, color 120ms; }
  .day:hover .plus, .plus:focus-visible { opacity:1; }
  .over { background:color-mix(in srgb, var(--accent-soft) 60%, transparent); }
  .gap { padding:4px 0 8px var(--pad); color:var(--muted); letter-spacing:.2em; }
  .empty { padding:3px var(--pad) 3px calc(var(--pad) + 58px); color:var(--muted); font-size:13px; line-height:20px; }

  .plan { position:relative; display:flex; align-items:stretch; min-height:64px; padding-inline-start:var(--pad); }
  .plan + .plan { margin-top:2px; }
  .plan:hover, .plan.active { background:var(--soft); }
  .plan[draggable="true"] { cursor:grab; }
  .plan.option { padding-inline-start:calc(var(--pad) + 20px); }
  .plan.quiet { min-height:32px; }
  .plan.quiet .name { color:var(--muted); font-size:13.5px; font-weight:480; }
  .target { box-shadow:inset 3px 0 0 var(--accent); }
  /* The whole row opens. Its own links and buttons sit above. */
  .open { position:absolute; inset:0; cursor:inherit; }
  .time { flex:none; align-self:center; width:58px; color:var(--dim); font-size:13px; font-weight:560; white-space:nowrap; }
  .what { flex:1; align-self:center; min-width:0; padding:8px 14px 8px 0; font-size:13px; line-height:1.42; }
  .name { display:flex; flex-wrap:wrap; align-items:baseline; gap:0 7px; font-size:15px; font-weight:620; line-height:21px; letter-spacing:-.014em; overflow-wrap:anywhere; }
  .name > span { min-width:0; }
  .glyph { align-self:center; color:var(--muted); line-height:0; }
  .kind { color:var(--muted); font-size:12.5px; font-weight:520; letter-spacing:0; }
  .kind.now { color:var(--accent); font-weight:650; }
  .pin { min-width:17px; padding:0 4px; background:var(--soft); color:var(--dim); font-size:11px; font-weight:680; line-height:17px; text-align:center; }
  .pin.shown { background:var(--accent); color:var(--accent-ink); }
  .facts { display:flex; flex-wrap:wrap; column-gap:.32em; color:var(--muted); }
  .facts > :not(:last-child)::after { content:"\a0·"; }
  .facts a { position:relative; color:var(--dim); text-decoration:none; }
  .facts a:hover, .confirmed { color:var(--accent); }
  .warning { color:var(--warn); }
  .more { position:relative; color:var(--accent); font-size:12.5px; font-weight:540; }
  .more:hover { text-decoration:underline; }
  .picture { position:relative; flex:none; width:clamp(108px,26%,170px); }
  .leg { padding:4px var(--pad) 4px calc(var(--pad) + 58px); color:var(--muted); font-size:12.5px; }

  .spare { display:flex; flex-wrap:wrap; align-items:center; gap:2px 18px; padding:4px var(--pad) 4px calc(var(--pad) + 58px); }
  .spare .empty { width:100%; padding:0; }
  .idea { display:flex; align-items:center; gap:9px; min-height:40px; color:var(--dim); font-size:13px; font-weight:560; text-align:start; }
  .idea img { width:44px; height:34px; object-fit:cover; }
  .idea small { display:block; color:var(--muted); font-size:12px; font-weight:450; }
  .idea:hover { color:var(--accent); }

  .tray { border-top:1px solid var(--line); }
  .fold { display:flex; align-items:center; gap:6px; width:100%; padding:17px var(--pad) 12px calc(var(--pad) - 4px); font-size:16px; font-weight:640; letter-spacing:-.016em; text-align:start; }
  .fold:hover { color:var(--accent); }
  .count { color:var(--muted); font-size:14px; font-weight:560; letter-spacing:0; }
  .turn { display:inline-flex; transition:transform 150ms var(--ease-out-fast); }
  .turn.unfolded { transform:rotate(90deg); }
  .waiting { display:grid; grid-template-columns:repeat(auto-fill,minmax(168px,1fr)); gap:2px; animation:reveal 150ms var(--ease-out-fast); }
  .wait { height:138px; cursor:grab; }
  .all { padding:12px var(--pad); font-size:13px; }
  .log { padding-inline:var(--pad); }

  .landed { animation:land 420ms var(--ease-out-fast); }
  .cell { transition:background-color 120ms; }
  .cell:active, .bar:active { scale:.95; }
  @keyframes land { from { background:var(--accent-soft); translate:0 -4px; } }
  @container body (max-width:560px) {
    .dates { flex-wrap:wrap; padding-top:6px; }
    .edge { max-width:100%; }
    .edge .label { min-width:0; }
    .edge .field { padding-inline:6px; }
    .waiting { grid-template-columns:repeat(2,minmax(0,1fr)); }
    .time { width:52px; }
    .empty, .leg, .spare { padding-inline-start:calc(var(--pad) + 52px); }
  }
  @media(max-width:760px) {
    .actions { display:flex; }
    .display, .desktop { display:none; }
    .body { --pad:14px; }
    .ribbon { padding-top:10px; }
    .dates p { margin:0; }
  }
</style>
