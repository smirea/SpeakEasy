<script lang="ts">
  import { tick, untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { ChevronRight, Menu, Paperclip, Plus } from "@whimsical-icons/lucide-svelte";
  import {
    addDays, changesClock, choicesOf, dateParts, dayWith, entryTimes, formatClock, formatRange, holdOrder, isPicture, itemIcon, itemLead, itemMapUrl, itemPhotos, landZone, located, moveText, nextUp, planFacts, railRows, rowLabels,
    startZone, tripLength, upNext, zoneCity, zoneGap, zoneNote,
    type Bar, type Choice, type Day, type DayLine, type Entry, type ListItem, type Plan, type ProposalGroup, type Proposed, type Row, type ViewGroup, type ViewRow,
  } from "@repo/shared";
  import { useActive } from "./activity.svelte.ts";
  import Card from "./blocks/Card.svelte";
  import Cover from "./blocks/Cover.svelte";
  import Facts from "./blocks/Facts.svelte";
  import { memberName } from "./blocks/host.ts";
  import MapCanvas from "./blocks/MapCanvas.svelte";
  import { pinsOf, type Pin } from "./blocks/pins.ts";
  import Avatar from "./Avatar.svelte";
  import ChangeLog from "./ChangeLog.svelte";
  import ItemIcon from "./ItemIcon.svelte";
  import ItemRefs from "./ItemRefs.svelte";
  import Modal from "./Modal.svelte";
  import MoveArrows from "./MoveArrows.svelte";
  import ProposalActions from "./ProposalActions.svelte";
  import RichText from "./RichText.svelte";
  import { ownZone, type Room } from "./room.svelte.ts";
  import { touchTip } from "./touchTip.ts";
  import Warnings from "./Warnings.svelte";

  let {
    room,
    drawer,
    menu,
    menuButton = $bindable(),
  }: { room: Room; drawer: boolean; menu: () => void; menuButton?: HTMLButtonElement } = $props();
  const isActive = useActive();
  const portrait = new MediaQuery("(max-width: 760px) and (orientation: portrait)");
  const narrow = new MediaQuery("(max-width: 760px)");
  let ribbon = $state<HTMLElement>();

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

  const picked = $derived(view.waiting.filter(({ item }) => item.state === "pick"));
  const waitingOpen = $derived(room.folds.isOpen("itinerary:picked", true));
  const next = $derived(nextUp(view, room.there));
  // While people are away, where to be next stands out with its picture and the booking to show at the door.
  const lead = $derived(upNext(view, room.there));
  // Every time on the page is by the clock there, which only needs saying where it isn't this person's own.
  const clock = $derived.by(() => {
    const day = view.days.find(({ date }) => date === room.today), zone = day?.zone ?? room.trip?.zone ?? view.days[0]?.zone;
    return zoneNote(zone, ownZone, day?.date ?? view.days[0]?.date ?? room.today);
  });
  /** The zone of a day that isn't on the time of the one before. */
  const changed = (day: Day, i: number) => (day.zone && zoneGap(view.days[i - 1]?.zone, day.zone, day.date) ? day.zone : undefined);
  /** The end of something with the zone it ends in, where people have to set their watch. */
  const until = (entry: Entry) => [formatClock(entry.plan.endTime, room.timeFormat), changesClock(entry) && landZone(entry)].filter(Boolean).join(" ");
  const zoneMark = ({ entry }: Row, day: Day) =>
    entry.plan.time && (zoneGap(day.zone, entry.zone, entry.plan.date, entry.plan.time) || entry.plan.endTime && changesClock(entry)) ? startZone(entry) : "";
  let lost = $state<Record<string, boolean>>({});
  async function copy(ref: string) {
    await navigator.clipboard.writeText(ref);
    room.toast("Copied the booking number");
  }
  // Sorted once, when the page opens, so a vote moves nothing. What starts waiting later follows at the end. The same cards as on the lists, and a task needs only a line.
  let found: string[] = [];
  const waiting = $derived.by(() => {
    found = holdOrder(found, picked.map(({ item }) => item.id));
    const held = picked.toSorted((a, b) => found.indexOf(a.item.id) - found.indexOf(b.item.id));
    const task = ({ item }: (typeof view.waiting)[number]) => item.type === "task", shown = everything ? held : held.slice(0, waitingShown);
    return { cards: shown.filter(one => !task(one)), tasks: shown.filter(task) };
  });
  const lanes = $derived(view.lanes);
  const shownByDay = $derived(view.days.map(day => railRows(view, day)));
  const shownItemIds = $derived(new Set(shownByDay.flatMap(rows => rows.map(row => row.entry.item.id))));
  // What people propose: ghosts on the days they are meant for, joined by an arrow to what they would move.
  const choices = $derived(choicesOf(view.proposed));
  const planned = $derived(view.days.map((day, i) => dayWith(view.proposed, day, shownByDay[i], choices)));
  let chosen = $state<Record<string, string>>({}), pointed = $state(""), previewed = $state.raw<string[]>([]);
  const optionOf = (choice: Choice) => choice.options.find(({ name }) => name === chosen[choice.id]) ?? choice.options[0];
  const named = (ids: string[]) => view.proposed.filter(({ proposal }) => ids.includes(proposal.id));
  // Three fit on a day without burying it.
  const isOpen = ({ id, proposed }: ProposalGroup) => room.folds.isOpen("proposed:" + id, proposed.length <= 3);
  const isShown = (line: DayLine, groups: ProposalGroup[]) => !("ghost" in line) ||
    (line.choice ? optionOf(choices.find(({ id }) => id === line.choice)!).proposals.includes(line.ghost.proposal.id) : !line.group || isOpen(groups.find(({ id }) => id === line.group)!));
  const visible = $derived(planned.flatMap(({ lines, groups }) => lines.filter(line => isShown(line, groups))));
  const moves = $derived(visible.flatMap(line => "ghost" in line && line.ghost.kind === "move" ? [{ id: line.ghost.proposal.id, from: line.ghost.from!.plan.id }] : []));
  const preview = (proposed: Proposed[]) => (on: boolean) => (previewed = on ? proposed.map(({ proposal }) => proposal.id) : []);
  function follow(id: string) {
    pointed = id;
    body?.querySelector(`[data-ghost="${id}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
  }
  // Each day takes two rows, so a bar can start or end halfway through it.
  const timeline = $derived.by(() => {
    const rows: number[] = [];
    const gaps: number[] = [];
    let row = 1;
    view.days.forEach((day, i) => {
      if (i && addDays(view.days[i - 1].date, 1) !== day.date) {
        gaps.push(row);
        row++;
      }
      rows.push(row);
      row += 2;
    });
    const line = (at: number) => (Number.isInteger(at) ? rows[at] : rows[Math.floor(at)] + 1);
    return { rows, gaps, span: ({ from, to }: Bar) => `${line(from)} / ${Number.isInteger(to) ? rows[to - 1] + 2 : line(to)}` };
  });
  const summary = $derived(
    [dates && tripLength(dates, room.timeFormat), view.total && `${view.total} planned, ${view.confirmed} booked`, clock].filter(Boolean).join(" · "),
  );

  // The map beside the days shows the one being read. Ongoing located stays keep a pin on middle nights too.
  let body = $state<HTMLDivElement>(), width = $state(0), failed = $state(false), read = $state(""), active = $state(""), mapped = $state("");
  const rowId = (day: Day, row: Row) => `${day.date}:${row.entry.plan.id}:${row.kind}`;
  const groups = $derived(view.days.map((day, i): ViewGroup & { date: string } => {
    const pins = new Map<string, number>();
    const add = (row: Row): ViewRow => {
      const { item } = row.entry;
      if (located(item) && !pins.has(item.id)) pins.set(item.id, pins.size + 1);
      return { id: rowId(day, row), item, name: item.name, warnings: [], pin: pins.get(item.id) };
    };
    const visible = shownByDay[i].filter(row => !row.entry.continues).map(add);
    const nights = day.rows.filter(row => row.kind === "night" && located(row.entry.item) && !pins.has(row.entry.item.id)).map(add);
    return { date: day.date, rows: [...visible, ...nights] };
  }));
  const byId = $derived(new Map(groups.flatMap(group => group.rows.map(row => [row.id, row] as const))));
  const somewhere = $derived(!failed && groups.some(group => group.rows.some(row => row.pin)));
  const wide = $derived(width >= 1000 && somewhere);
  const pinsOn = (date: string) => pinsOf((groups.find(group => group.date === date)?.rows ?? []).map(row => ({ row })));
  /** The pin number of an ongoing stay on the currently mapped day, when that day has no row for it. */
  const barPin = (bar: Bar) => {
    const date = wide ? beside.date : mapped;
    if (!date) return undefined;
    const dayIndex = view.days.findIndex(day => day.date === date);
    if (dayIndex < bar.from || dayIndex >= bar.to) return undefined;
    const group = groups[dayIndex];
    if (!group || shownByDay[dayIndex].some(row => row.entry.item.id === bar.entry.item.id)) return undefined;
    return group.rows.find(row => row.item?.id === bar.entry.item.id)?.pin;
  };
  // A day without places keeps the map of the last one that had some.
  let kept: Pin[] = [], keptDate = "";
  const beside = $derived.by(() => {
    const date = read || groups.find(group => group.rows.some(row => row.pin))?.date || "", pins = pinsOn(date);
    if (pins.length && JSON.stringify(pins) !== JSON.stringify(kept)) kept = pins;
    if (pins.length) keptDate = date;
    return { date: keptDate, pins: kept };
  });
  /** Whether the map in sight has this pin. A place keeps its color on every day where it has the same number. */
  const onMap = (day: Day, row?: ViewRow) =>
    !!row?.pin && (wide ? beside.pins.some(pin => pin.id === row.item?.id && pin.label === String(row.pin)) : mapped === day.date);
  let settle: ReturnType<typeof setTimeout> | undefined;
  function scrolled() {
    if ((!wide && !portrait.current) || !body) return;
    clearTimeout(settle);
    settle = setTimeout(() => {
      if (!body) return;
      const bounds = body.getBoundingClientRect();
      // Near the end a tapped day can be fully visible without ever reaching the top.
      if (portrait.current && body.scrollTop + body.clientHeight >= body.scrollHeight - 1) {
        const selected = document.getElementById("day-" + read)?.getBoundingClientRect();
        if (selected && selected.top >= bounds.top && selected.top < bounds.bottom) return;
      }
      const top = bounds.top + (portrait.current ? 8 : 120);
      read = [...body.querySelectorAll<HTMLElement>(".day")].find(day => day.getBoundingClientRect().bottom > top)?.dataset.date ?? read;
    }, 160);
  }
  $effect(() => () => clearTimeout(settle));
  // Only move the ribbon when the day being read has scrolled out of sight.
  $effect(() => {
    if (!portrait.current || !ribbon || !read) return;
    const cell = ribbon.querySelector<HTMLElement>(`[data-date="${read}"]`);
    if (!cell) return;
    const left = cell.offsetLeft - ribbon.scrollLeft;
    if (left < 0 || left + cell.offsetWidth > ribbon.clientWidth)
      ribbon.scrollTo({ left: cell.offsetLeft - (ribbon.clientWidth - cell.offsetWidth) / 2, behavior: "smooth" });
  });

  function editDates() {
    start = dates?.start ?? view.days[0]?.date ?? "";
    end = dates?.end ?? view.days.at(-1)?.date ?? "";
    startTime = dates?.startTime ?? "";
    endTime = dates?.endTime ?? "";
    editing = true;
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
    room.open(entry.item, entry.plan.id);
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
  const held = (item: ListItem) => ({
    "data-item": item.id, draggable: true,
    ondragstart: (event: DragEvent) => drag(event, { item }), ondragend: () => { dragging = undefined; over = ""; },
  });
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
        if (target) {
          const element = document.querySelector<HTMLElement>(`[data-item="${target}"]`);
          if (element?.dataset.start) jump(element.dataset.start, "auto");
          else element?.scrollIntoView({ block: "center" });
        } else if (today && today !== view.days[0]?.date) jump(today, "auto");
      });
    });
  });
</script>

{#snippet lane(bars: Bar[])}
  {#each bars as bar (bar.entry.plan.id)}
    {@const { plan, item } = bar.entry}
    {@const pin = portrait.current && barPin(bar)}
    <button class="bar" class:target={portrait.current && target === item.id}
      data-item={portrait.current && !shownItemIds.has(item.id) ? item.id : undefined} data-start={view.days[Math.floor(bar.from)].date}
      {@attach touchTip} class:city={bar.kind === "city"} class:confirmed={plan.confirmed} style:grid-column={`${bar.from * 2 + 1} / ${bar.to * 2 + 1}`}
      title={`${bar.label}: ${item.name}, ${plan.confirmed ? "booked" : "planned"}`} onclick={()=>open(bar.entry)}
      {@attach feedback("ItineraryBar", () => ({ name: item.name, confirmed: !!plan.confirmed, others: bar.rivals.length }))}>
      {#if pin}<b class="vpin num">{pin}</b>{/if}<span class="truncate">{item.name}</span>{#if bar.rivals.length}<small>+{bar.rivals.length}</small>{/if}
    </button>
  {/each}
{/snippet}

{#snippet ghost(proposed: Proposed, day: Day, alone: boolean)}
  {@const { entry, kind, proposal } = proposed}
  {@const { item, plan } = entry}
  {@const member = room.member(proposal.by)}
  {@const photo = itemPhotos(item).find(src => !lost[src])}
  {@const facts = planFacts(item, memberName(room))}
  <article class="plan ghost" class:removes={kind === "remove"} class:accepting={previewed.includes(proposal.id)} class:target={target === item.id} data-item={item.id} data-ghost={proposal.id}
    onpointerenter={() => (pointed = proposal.id)} onpointerleave={() => (pointed = "")}
    {@attach feedback("ItineraryProposal", () => ({ name: item.name, kind, by: member.name, option: proposal.option, warnings: entry.warnings }))}>
    <button class="open" onclick={() => room.open(item)} aria-label={`${item.name}, proposed by ${member.name}`}></button>
    <span class="time num">{formatClock(plan.time, room.timeFormat)}</span>
    <span class="thumb">{#if photo}<img src={room.photo(photo, true)} alt="" loading="lazy" decoding="async" draggable="false" onerror={() => (lost[photo] = true)}/>{:else}<i><ItemIcon type={itemIcon(item).icon} size={18}/></i>{/if}</span>
    <div class="what">
      <div class="name"><span class:struck={kind === "remove"}>{item.name}</span></div>
      <div class="facts">
        {#if kind === "move"}<span>from {moveText(proposed, false, room.timeFormat)}</span>{/if}
        {#if kind === "add"}<Facts {facts}/>{#if plan.endTime}<span>until {formatClock(plan.endTime, room.timeFormat)}</span>{/if}{#if item.place}<span>{item.place}</span>{/if}{/if}
      </div>
      {#if proposal.note}<div class="why">{proposal.note}</div>{/if}
    </div>
    {#if entry.warnings.some(warning => warning !== "Outside the travel dates" || !day.outside)}<Warnings {room} {entry} settles={false}/>{/if}
    {#if alone}<span class="who" title={`Proposed by ${member.name}`} {@attach touchTip}><Avatar {room} {member} size={22}/></span>{/if}
    <ProposalActions {room} proposed={[proposed]} preview={preview([proposed])}/>
  </article>
{/snippet}

{#snippet together(by: string, proposed: Proposed[], group?: ProposalGroup, choice?: Choice)}
  {@const member = room.member(by)}
  <div class="together" {@attach feedback("ProposedTogether", () => ({ by: member.name, count: proposed.length, options: choice?.options.map(({ name }) => name) }))}>
    <Avatar {room} {member} size={22}/>
    {#if choice}
      <div class="ways" role="tablist" aria-label={`What ${member.name} proposes`}>
        {#each choice.options as { name } (name)}<button role="tab" aria-selected={optionOf(choice).name === name} onclick={() => (chosen[choice.id] = name)}>{name}</button>{/each}
      </div>
    {:else if group}
      <button class="says" aria-expanded={isOpen(group)} onclick={() => room.folds.set("proposed:" + group.id, !isOpen(group), group.proposed.length <= 3)}>
        <span class="turn" class:unfolded={isOpen(group)}><ChevronRight size={14}/></span>{member.name} proposes {proposed.length}{#if !isOpen(group)}<small>{proposed.map(({ entry }) => entry.item.name).join(", ")}</small>{/if}
      </button>
    {/if}
    <button class="yes" onpointerenter={() => preview(proposed)(true)} onpointerleave={() => preview(proposed)(false)} onclick={() => { previewed = []; void room.accept(proposed); }}>{choice ? (choice.options.length > 1 ? "Choose" : "Add all") : "Add all"}</button>
    <button class="no" onclick={() => void room.dismiss(choice ? named(choice.options.flatMap(({ proposals }) => proposals)) : proposed)}>Turn down</button>
  </div>
{/snippet}

{#snippet line(row: Row, day: Day, option = false, first = false, changes: Proposed[] = [])}
  {@const { item, plan, warnings } = row.entry}
  {@const map = itemMapUrl(item)}
  {@const starts = (row.kind === "event" || row.kind === "arrive") && !row.entry.continues}
  {@const movable = !option && starts}
  {@const shown = option ? undefined : byId.get(rowId(day, row))}
  {@const refs = room.refs(item)}
  {@const messages = item.discussion?.count ?? 0}
  {@const hasMetadata = starts && (refs.length > 0 || messages > 0)}
  {@const pictures = refs.flatMap(ref => ref.file ? [ref.file] : ref.message?.files ?? []).filter(isPicture)}
  {@const photos = [...itemPhotos(item), ...pictures.map(file => "file:" + file.key)]}
  {@const photo = photos.find(src => !lost[src])}
  {@const facts = starts ? planFacts(item, memberName(room)) : []}
  {@const place = item.place && (item.type !== "travel" || !facts.length) ? item.place : undefined}
  {@const ends = !first && row.kind === "event" && plan.endTime ? until(row.entry) : ""}
  {@const moving = changes.filter(({ kind }) => kind === "move")}
  {@const removal = changes.find(({ kind }) => kind === "remove")}
  {@const hasFacts = starts && (!!ends || !!place || facts.length > 0 || (first && (!!item.details?.number || !!plan.ref || !!map)))}
  <article class="plan" class:option class:first class:plain={first && !photo} class:quiet={row.entry.continues || row.kind === "depart"} class:target={target===item.id} class:active={!!active && active === item.id}
    class:landed={landed===item.id} class:moving={moving.length > 0 && !removal} class:removes={!!removal} class:leaving={changes.some(({ proposal }) => previewed.includes(proposal.id))} data-origin={starts ? plan.id : undefined} data-item={item.id} draggable={movable}
    ondragstart={movable ? e=>drag(e, { item, plan, from: day.date }) : undefined} ondragend={()=>{dragging=undefined;over="";}}
    onpointerenter={event => { if (event.pointerType === "mouse" && onMap(day, shown)) active = item.id; }} onpointerleave={() => (active = "")}
    {@attach feedback("ItineraryPlan", () => ({ name: item.name, kind: row.kind, confirmed: !!plan.confirmed, warnings }))}>
    <button class="open" onclick={()=>open(row.entry)} aria-label={`${item.name}, ${plan.confirmed ? "booked" : "planned"}`}></button>
    {#if first && photo}<div class="hero"><Cover {room} row={{ id: item.id, item: { ...item, photo, photos }, name: item.name, warnings: [] }} show="name" quick={false}/></div>
    {:else if !first}
      <span class="time num">{formatClock(row.time, room.timeFormat)}{#if row.time && zoneMark(row, day)}<small>{zoneMark(row, day)}</small>{/if}</span>
      <span class="thumb" {@attach feedback("PlanThumbnail", () => ({ name: item.name }))}>{#if photo}<img src={room.photo(photo, true)} alt="" loading="lazy" decoding="async" draggable="false" onerror={() => (lost[photo] = true)}/>{:else}<i><ItemIcon type={itemIcon(item).icon} size={starts ? 19 : 14}/></i>{/if}</span>
    {/if}
    <div class="what">
      {#if first}
        <div class="soon num">
          {lead?.soon}{#if row.time}<span>{rowLabels[row.kind]} {row.kind === "event" ? entryTimes(row.entry, day.zone, room.timeFormat) : formatClock(row.time, room.timeFormat)}</span>{/if}
          {#if (wide || mapped === day.date) && shown?.pin}<b class="pin num" class:shown={onMap(day, shown)}>{shown.pin}</b>{/if}
        </div>
      {/if}
      {#if !first || !photo}<div class="name">
        {#if !first && rowLabels[row.kind]}<span class="kind">{rowLabels[row.kind]}</span>{/if}
        <span class:struck={!!removal}>{item.name}</span>
        {#if !option && !first && row === next?.row}<span class="kind now">Next</span>{/if}
      </div>{/if}
      {#if hasFacts || hasMetadata}
        <div class="details">
          {#if hasFacts}<div class="facts">
            <Facts {facts}/>
            {#if ends}<span>until {ends}</span>{/if}
            {#if place}{#if map}<a href={map} target="_blank" rel="noopener noreferrer">{place}</a>{:else}<span>{place}</span>{/if}
            {:else if first && map}<a href={map} target="_blank" rel="noopener noreferrer">Map</a>{/if}
            {#if first && item.details?.number}<span>{item.details.number}</span>{/if}
            {#if first && plan.ref}<button class="ref num" title="Copy the booking number" onclick={()=>copy(plan.ref!)}>{plan.ref}</button>{/if}
          </div>{/if}
          {#if hasMetadata}
            <span class="metadata num" {@attach feedback("PlanMetadata", () => ({ attachments: refs.length, messages }))}>
              {#if refs.length}<span aria-label={`${refs.length} attachments`}>{refs.length}<Paperclip size={13}/></span>{/if}
              {#if messages}<span aria-label={`${messages} messages`}>{messages}<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a3 3 0 0 1-3 3H8l-5 4V6a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3Z"/></svg></span>{/if}
            </span>
          {/if}
        </div>
      {/if}
      {#if first && starts}
        {#if plan.info}<div class="info"><RichText text={plan.info} {room}/></div>{/if}
        {#if refs.length}<div class="needs"><ItemRefs {room} {item}/></div>{/if}
      {/if}
      {#each moving as change (change.proposal.id)}
        {@const member = room.member(change.proposal.by)}
        <button class="change" onpointerenter={() => (pointed = change.proposal.id)} onpointerleave={() => (pointed = "")} onclick={() => follow(change.proposal.id)}>
          <Avatar {room} {member} size={18}/><span>{member.name} proposes <b>{moveText(change, true, room.timeFormat)}</b></span>
        </button>
      {/each}
      {#if removal}
        {@const member = room.member(removal.proposal.by)}
        <div class="change skip"><div><Avatar {room} {member} size={18}/><span>{member.name} proposes to skip this{#if removal.proposal.note}: {removal.proposal.note}{/if}</span></div><ProposalActions {room} proposed={[removal]} preview={preview([removal])}/></div>
      {/if}
      {#if row.rivals.length}
        <button class="more" aria-expanded={!!unfolded[plan.id + day.date]} onclick={()=>unfolded[plan.id + day.date]=!unfolded[plan.id + day.date]}>
          {row.rivals.length} other option{row.rivals.length === 1 ? "" : "s"}
        </button>
      {/if}
    </div>
    {#if warnings.some(warning => warning !== "Outside the travel dates" || !day.outside)}<Warnings {room} entry={row.entry}/>{/if}
    {#if starts && plan.confirmed && !first}<span class="lock" title="Booked. Changing it asks first." {@attach touchTip}><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 11h14v10H5zM8 11V7.5a4 4 0 0 1 8 0V11"/></svg></span>{/if}
    {#if !first && (wide || mapped === day.date) && shown?.pin}
      <b class="pin num" class:shown={onMap(day, shown)}>{shown.pin}</b>
    {/if}
  </article>
  {#if unfolded[plan.id + day.date]}
    {#each row.rivals as rival (rival.entry.plan.id)}{@render line(rival, day, true)}{/each}
  {/if}
{/snippet}

{#snippet overview()}
  {#if view.days.length}
    <nav class="ribbon" bind:this={ribbon} aria-label="Days" {@attach feedback("ItineraryOverview", () => ({ days: view.days.length }))}>
      <div class="columns" style:--days={view.days.length}>
        {#each view.days as day (day.date)}
          {@const parts = dateParts(day.date)}
          {@const count = day.rows.filter(row => row.kind === "event").length}
          <button class="cell" data-date={day.date} class:today={day.date === room.today} class:read={portrait.current ? day.date === (read || view.days[0].date) : wide && day.date === beside.date} class:outside={day.outside} class:over={over===day.date}
            aria-label={`${parts.weekday} ${parts.month} ${parts.day}, ${count} scheduled`} onclick={()=>jump(day.date)} {...dropzone(day.date)}>
            <small>{parts.weekday}</small><span class="num">{parts.day}</span>
            <span class="dots" aria-hidden="true">{#each day.rows.filter(row => row.kind === "event").slice(0, 4) as row (row.entry.plan.id)}<i class:confirmed={row.entry.plan.confirmed}></i>{/each}{#if view.proposed.some(({ entry, kind }) => kind !== "remove" && entry.plan.date === day.date)}<i class="proposed"></i>{/if}</span>
          </button>
        {/each}
      </div>
      {#each lanes as track, l (l)}
        <div class="columns lane" style:--days={view.days.length * 2}>{@render lane(track.bars)}</div>
      {/each}
    </nav>
  {/if}
{/snippet}

<div class="view" class:portrait={portrait.current} {@attach feedback(undefined, () => ({ days: view.days.length, total: view.total, confirmed: view.confirmed }))}>
  <div class="actions" {@attach feedback("ItineraryActions")}>
    <button bind:this={menuButton} class="icon bubble start" aria-label="Open sidebar" aria-expanded={drawer} onclick={menu}>
      <Menu size={21}/>{#if room.unread}<i aria-hidden="true"></i>{/if}
    </button>
    <h1><button onclick={editDates} aria-haspopup="dialog">{heading}</button></h1>
  </div>
  {#if portrait.current}{@render overview()}{/if}
  <div class="body" bind:this={body} bind:clientWidth={width} onscroll={scrolled}>
    <section class="dates" aria-label="Travel dates" {@attach feedback("TravelDates", () => ({ ...dates }))}>
      <h1 class="display"><button onclick={editDates} aria-haspopup="dialog">{heading}</button></h1>
      {#if !dates}<button class="btn primary" onclick={editDates} aria-haspopup="dialog">Set dates</button>{/if}
      {#if summary}<p class="muted">{summary}</p>{/if}
    </section>
    {#if editing}
      <Modal title="Travel dates" close={() => editing = false}>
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
      </Modal>
    {/if}

    {#if !portrait.current}{@render overview()}{/if}

    <div class="both" class:wide>
      <div class="sheet">
        <div class="timeline" class:railed={!portrait.current && lanes.length > 0} style:--lanes={lanes.length}>
          {#each portrait.current ? [] : lanes as track, l (l)}
            {#each track.bars as bar (bar.entry.plan.id)}
              {@const { plan, item } = bar.entry}
              {@const pin = barPin(bar)}
              <button
                class="vbar"
                class:city={bar.kind === "city"}
                class:confirmed={plan.confirmed}
                class:target={target === item.id}
                class:active={!!active && active === item.id}
                style:grid-column={l + 1}
                style:grid-row={timeline.span(bar)}
                data-item={shownItemIds.has(item.id) ? undefined : item.id}
                title={`${bar.label}: ${item.name}, ${plan.confirmed ? "booked" : "planned"}`}
                {@attach touchTip}
                onclick={() => open(bar.entry)}
                onpointerenter={event => { if (event.pointerType === "mouse" && located(item)) active = item.id; }}
                onpointerleave={() => (active = "")}
                {@attach feedback("ItinerarySpan", () => ({ name: item.name, kind: bar.kind, confirmed: !!plan.confirmed, others: bar.rivals.length }))}>
                <span class="vlabel">
                  <!-- It reads upwards, so what comes last stands on top. -->
                  <span class="vname">{item.name}</span>{#if bar.rivals.length}<small>+{bar.rivals.length}</small>{/if}
                  {#if pin}<b class="vpin num">{pin}</b>{/if}
                </span>
              </button>
            {/each}
          {/each}

          {#each timeline.gaps as gapRow (gapRow)}
            <div class="gap" style:grid-row={gapRow} aria-hidden="true">···</div>
          {/each}

          {#each view.days as day, i (day.date)}
            {@const parts = dateParts(day.date)}
            {@const rows = shownByDay[i]}
            <section class="day" id={"day-" + day.date} data-date={day.date} class:today={day.date === room.today} class:past={day.date < room.today} class:over={over===day.date}
              style:grid-row={`${timeline.rows[i]} / span 2`}
              aria-label={`${parts.weekday}, ${parts.month} ${parts.day}`} {...dropzone(day.date)}
              {@attach feedback("ItineraryDay", () => ({ date: day.date, rows: rows.length }))}>
              <header>
                <h3>{day.date === room.today ? "Today" : parts.weekday}</h3>
                <div class="where">
                  {#if i && changed(day, i)}<span class="zone">{zoneCity(changed(day, i)!)} time</span>{/if}
                  {#if day.outside}<span class="warning">Outside the travel dates</span>{/if}
                </div>
                {#if !wide && somewhere && pinsOn(day.date).length > 1}<button class="show" aria-expanded={mapped === day.date} onclick={()=>mapped = mapped === day.date ? "" : day.date}>{mapped === day.date ? "Hide map" : "Map"}</button>{/if}
                <span class="date num">{parts.month} {parts.day}</span>
                <button class="icon tiny plus" aria-label={`Add to ${parts.month} ${parts.day}`} title="Add to this day" onclick={()=>room.planning={ date: day.date }}><Plus size={16}/></button>
              </header>
              {#if !wide && mapped === day.date && somewhere}<div class="inline"><MapCanvas pins={pinsOn(day.date)} {active} pick={id => (active = id)} fail={() => (failed = true)}/></div>{/if}
              <!-- Last night's bar can still be going. -->
              {#if day.date === room.today && lead && lead.date < day.date}{@render line(lead.row, day, false, true)}{/if}
              {#each planned[i].choices as choice (choice.id)}{@render together(choice.by, named(optionOf(choice).proposals), undefined, choice)}{/each}
              {#each planned[i].groups as group (group.id)}{@render together(group.by, group.proposed, group)}{/each}
              {#each planned[i].lines.filter(line => isShown(line, planned[i].groups)) as one ("ghost" in one ? one.ghost.proposal.id : one.row.entry.plan.id + one.row.kind)}
                {#if "ghost" in one}{@render ghost(one.ghost, day, !one.group && !one.choice)}
                <!-- What started yesterday and leads the day needs no second line. -->
                {:else if day.date !== room.today || !one.row.entry.continues || one.row.entry.plan.id !== lead?.row.entry.plan.id}{@render line(one.row, day, false, one.row === lead?.row && day.date >= room.today, one.changes)}{/if}
              {/each}
            </section>
          {/each}
          {#if moves.length}<MoveArrows {moves} active={pointed} width={portrait.current || narrow.current ? 14 : 28}/>{/if}
        </div>


        {#if picked.length}
          <section class="tray" {@attach feedback("NotScheduled", () => ({ count: picked.length, open: waitingOpen }))}>
            <h2><button class="fold" aria-expanded={waitingOpen} onclick={()=>room.folds.set("itinerary:picked", !waitingOpen, true)}>
              <span class="turn" class:unfolded={waitingOpen}><ChevronRight size={16}/></span>Not scheduled<span class="count num">{picked.length}</span>
            </button></h2>
            {#if waitingOpen}
              {#if waiting.cards.length}
                <div class="waiting">
                  {#each waiting.cards as { item, list } (item.id)}
                    <!-- svelte-ignore a11y_no_static_element_interactions -->
                    <div class="wait" {...held(item)} class:target={target===item.id} {@attach feedback("WaitingItem", () => ({ name: item.name, state: item.state, list: list?.name }))}>
                      <Card {room} row={{ id: item.id, item, name: item.name, note: item.note, warnings: [] }}/>
                    </div>
                  {/each}
                </div>
              {/if}
              {#if waiting.tasks.length}
                <div class="lines">
                  {#each waiting.tasks as { item, list } (item.id)}
                    {@const about = itemLead(item, room, memberName(room))}
                    <!-- svelte-ignore a11y_no_static_element_interactions -->
                    <div class="wait" {...held(item)} class:target={target===item.id} {@attach feedback("WaitingItem", () => ({ name: item.name, state: item.state, list: list?.name }))}>
                      <button class="open" aria-label={item.name} onclick={()=>room.open(item)}></button>
                      <ItemIcon type={itemIcon(item).icon} size={16}/>
                      <span>{item.name}{#if about.facts.length}<small class="facts"><Facts facts={about.facts}/></small>{/if}</span>
                      {#if about.price}<b class="num">{about.price}</b>{/if}
                      <button class="icon tiny plus" aria-label={`Plan ${item.name}`} title="Plan" onclick={()=>room.planning={ item: item.id }}><Plus size={16}/></button>
                    </div>
                  {/each}
                </div>
              {/if}
              {#if picked.length > waitingShown}
                <button class="link all" onclick={()=>everything=!everything}>{everything ? "Show fewer" : `Show all ${picked.length}`}</button>
              {/if}
            {/if}
          </section>
        {/if}

        <div class="log"><ChangeLog {room} log={room.trip?.log ?? []} name="itinerary"/></div>
      </div>
      {#if wide && beside.pins.length}
        <aside><MapCanvas pins={beside.pins} {active} pick={id => { active = id; body?.querySelector(`#day-${beside.date} [data-item="${id}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" }); }} fail={() => (failed = true)}/></aside>
      {/if}
    </div>
  </div>
</div>

<style>
  .view { --pad:28px; position:relative; display:flex; flex-direction:column; flex:1; min-height:0; }
  .actions { display:none; align-items:center; gap:6px; padding:8px 10px; }
  .actions h1 { flex:1; margin-inline-end:42px; font-size:17px; text-align:center; }
  .actions .icon { position:relative; }
  .actions i { position:absolute; top:5px; right:3px; width:9px; height:9px; border-radius:50%; background:var(--accent); border:1px solid var(--surface); }
  .body { flex:1; min-height:0; overflow:auto; overscroll-behavior:contain; container:body / size; }
  .num { font-variant-numeric:tabular-nums; }

  .dates { display:flex; flex-wrap:wrap; align-items:baseline; gap:4px 22px; padding:16px var(--pad) 0; }
  h1 button { font:inherit; letter-spacing:inherit; transition:color 150ms; }
  h1 button:hover, h1 button:focus-visible { color:var(--accent); }
  .display { max-width:100%; font-family:var(--display); font-size:clamp(28px,4cqi,40px); font-weight:500; letter-spacing:-.025em; line-height:1.12; }
  .dates p { font-size:13px; }
  .range { display:grid; gap:16px; }
  .edge { display:grid; grid-template-columns:minmax(0,1.2fr) minmax(0,1fr); align-items:end; gap:10px; }
  .edge :is(.label, .field) { min-width:0; width:100%; }
  .range .btn { min-height:43px; }

  .ribbon { padding:14px var(--pad) 12px; overflow-x:auto; scrollbar-width:none; }
  .columns { display:grid; grid-template-columns:repeat(var(--days),minmax(var(--day,46px),1fr)); gap:2px; }
  .cell { display:flex; flex-direction:column; align-items:center; gap:1px; min-width:0; padding:7px 2px 6px; font-size:17px; font-weight:560; line-height:1.3; }
  .cell small { color:var(--muted); font-size:11px; font-weight:500; }
  .cell:hover, .cell.read { background:var(--soft); }
  .cell.outside { opacity:.6; }
  .cell.today span:first-of-type { color:var(--accent); font-weight:700; }
  .dots { display:flex; gap:3px; height:5px; margin-top:3px; }
  .dots i { width:5px; height:5px; border-radius:50%; box-shadow:inset 0 0 0 1px var(--muted); }
  .dots i.confirmed { background:var(--accent); box-shadow:none; }
  /* Two columns a day, so a bar can start or end halfway through it. */
  .lane { --day:22px; margin-top:2px; }
  .bar { display:flex; align-items:center; gap:5px; min-width:0; height:27px; padding:0 9px; background:color-mix(in srgb,var(--soft) 70%,transparent); color:var(--dim); font-size:12px; font-weight:560; }
  .bar small { flex:none; color:var(--muted); font-size:11px; }
  .bar.confirmed { background:var(--accent-soft); color:var(--accent); }
  .bar:hover { color:var(--ink); }

  .both { max-width:860px; }
  .wide { display:grid; grid-template-columns:minmax(460px,45%) minmax(0,1fr); max-width:none; }
  .sheet { min-width:0; padding-bottom:84px; container:sheet / inline-size; }
  aside { position:sticky; top:0; height:100cqh; }
  .inline { min-width:0; height:clamp(220px,62cqi,320px); margin:0 var(--pad) 4px var(--day-start); overflow:hidden; }

  .timeline { position:relative; --day-start:var(--pad); display:grid; grid-template-columns:minmax(0,1fr); }
  /* The bars start at the edge of the pane. One fits in the page's own padding, so the days only move over for a second. */
  .timeline.railed { --day-start:4px; grid-template-columns:repeat(var(--lanes), 22px) minmax(0,1fr); column-gap:2px; }
  .timeline :is(.day, .gap) { grid-column:-2 / -1; }

  .vbar {
    position:relative; display:flex; justify-content:center; align-items:center;
    /* A long name never makes its days taller. */
    contain:size; min-height:0; margin-block:3px; padding:8px 0;
    border-inline-start:2px solid var(--line);
    background:color-mix(in srgb,var(--soft) 70%,transparent); color:var(--dim);
    font-size:12px; font-weight:560; text-align:start; overflow:clip;
    transition:background-color 120ms, color 120ms;
  }
  .vbar.confirmed { border-inline-start-color:var(--accent); background:var(--accent-soft); color:var(--accent); }
  .vbar.city { background:color-mix(in srgb,var(--soft) 55%,transparent); color:var(--muted); }
  .vbar.city.confirmed { background:var(--accent-soft); color:var(--accent); }
  .vbar:hover, .vbar.active { color:var(--ink); }
  .vbar:active { scale:.98; }
  .vbar.target { box-shadow:inset 2px 0 0 var(--accent); }
  /* In the middle of its bar, or as close to it as the part in sight allows. */
  .vlabel {
    position:sticky; top:10px; bottom:10px; display:flex; align-items:center; gap:5px;
    writing-mode:sideways-lr; max-height:100%; min-height:0; overflow:hidden; line-height:1;
  }
  .vname { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .vlabel small { flex:none; color:var(--muted); font-size:11px; }
  .vpin { flex:none; writing-mode:horizontal-tb; min-width:17px; padding:0 4px; background:var(--accent); color:var(--accent-ink); font-size:10.5px; font-weight:700; line-height:17px; text-align:center; }

  .day { min-width:0; padding-bottom:10px; scroll-margin-top:-1px; transition:background-color 120ms; }
  .day > header { display:flex; align-items:center; gap:12px; min-height:36px; padding:6px calc(var(--pad) - 6px) 2px var(--day-start); }
  .day:not(:has(> :is(.plan, .inline))) { padding-bottom:2px; }
  .day:not(:has(> :is(.plan, .inline))) > header { padding-bottom:4px; }
  h3 { flex:none; font-size:16px; font-weight:640; letter-spacing:-.016em; }
  .date { flex:none; color:var(--muted); font-size:14px; font-weight:500; }
  .day.today h3 { color:var(--accent); }
  .day.past .plan { opacity:.62; }
  .where { display:flex; flex:1; flex-wrap:wrap; align-items:center; gap:0 8px; min-width:0; color:var(--muted); font-size:13px; }
  .show:hover { color:var(--accent); }
  .show { flex:none; padding:6px 0; color:var(--muted); font-size:13px; font-weight:560; }
  .plus { color:var(--muted); opacity:.55; transition:opacity 120ms, color 120ms; }
  .day:hover .plus, .wait:hover .plus, .plus:focus-visible { opacity:1; }
  .over { background:color-mix(in srgb, var(--accent-soft) 60%, transparent); }
  .gap { padding:4px 0 8px var(--day-start); color:var(--muted); letter-spacing:.2em; }

  .plan { position:relative; display:flex; align-items:stretch; min-height:52px; padding-inline:var(--day-start) var(--pad); }
  .plan + .plan { margin-top:2px; }
  .plan:hover, .plan.active { background:var(--soft); }
  .plan[draggable="true"] { cursor:grab; }
  .plan.option { padding-inline-start:calc(var(--day-start) + 20px); }
  .plan.quiet { min-height:32px; }
  .plan.quiet .what { padding-block:3px; }
  .plan.quiet .name { color:var(--muted); font-size:13.5px; font-weight:480; }
  .target { box-shadow:inset 3px 0 0 var(--accent); }
  /* The whole row opens. Its own links and buttons sit above. */
  .open { position:absolute; inset:0; cursor:inherit; }
  .time { flex:none; align-self:center; width:70px; padding-inline-end:8px; color:var(--dim); font-size:13px; font-weight:560; white-space:nowrap; }
  .what { flex:1; align-self:center; min-width:0; padding:4px 0 5px; font-size:13px; line-height:1.38; }
  .name { display:flex; flex-wrap:wrap; align-items:baseline; gap:0 7px; font-size:15px; font-weight:620; line-height:21px; letter-spacing:-.014em; overflow-wrap:anywhere; }
  .name > span { min-width:0; }
  .kind { color:var(--muted); font-size:12.5px; font-weight:520; letter-spacing:0; }
  .kind.now { color:var(--accent); font-weight:650; }
  .pin { position:relative; flex:none; align-self:center; margin-inline-start:12px; min-width:19px; padding:0 5px; background:var(--soft); color:var(--dim); font-size:11px; font-weight:680; line-height:19px; text-align:center; pointer-events:none; }
  .pin.shown { background:var(--accent); color:var(--accent-ink); }
  .details { display:flex; flex-wrap:wrap; align-items:center; gap:2px 10px; }
  .metadata, .metadata span { display:inline-flex; align-items:center; gap:4px; }
  .metadata { margin-inline-start:auto; gap:10px; color:var(--muted); font-size:12px; }
  .facts { min-width:0; overflow-wrap:anywhere; display:flex; flex-wrap:wrap; column-gap:.32em; color:var(--muted); }
  .facts > :global(:not(:last-child))::after { content:"\a0·"; display:inline-block; }
  .facts :is(a, .ref) { position:relative; color:var(--dim); text-decoration:underline; text-decoration-color:color-mix(in srgb,currentColor 38%,transparent); text-underline-offset:3px; }
  .facts :is(a, .ref):hover { color:var(--accent); }
  .warning { color:var(--warn); }
  .lock { position:relative; flex:none; display:grid; place-items:center; align-self:center; width:26px; height:40px; color:var(--accent); }

  /* Not there yet: the same line, see-through, until someone accepts it. */
  .ghost :is(.thumb, .time, .what) { opacity:.62; transition:opacity 140ms; }
  .ghost .thumb :is(img, i) { outline:1.5px dashed var(--accent); outline-offset:-1.5px; }
  .ghost .thumb img { filter:saturate(.55); transition:filter 140ms; }
  .ghost:hover :is(.thumb, .time, .what) { opacity:.85; }
  .ghost.accepting :is(.thumb, .time, .what) { opacity:1; }
  .ghost.accepting .thumb :is(img, i) { outline-color:transparent; filter:none; }
  .who { position:relative; flex:none; display:inline-flex; align-self:center; margin-inline:8px 2px; }
  .why { color:var(--dim); font-size:12.5px; line-height:1.35; }
  .moving > :is(.thumb, .time), .moving .what > :not(.change) { opacity:.55; transition:opacity 140ms; }
  .leaving > :is(.thumb, .time), .leaving .what > :not(.change) { opacity:.2; }
  .change { position:relative; display:flex; align-items:center; gap:7px; min-height:26px; margin-top:2px; color:var(--dim); font-size:12.5px; line-height:1.35; text-align:start; }
  .change b { color:var(--accent); font-weight:600; }
  .change > span:first-of-type { min-width:0; }
  /* The two answers go under the reason where there is no room beside it. */
  .skip { flex-wrap:wrap; row-gap:0; }
  .skip > div { flex:1 1 210px; display:flex; align-items:center; gap:7px; min-width:0; }
  .change :global(.actions) { margin-inline-start:auto; }
  /* Crossed out with a pen: one stroke a line, drawn as it appears. */
  .struck {
    padding-inline:3px; margin-inline:-3px; box-decoration-break:clone; -webkit-box-decoration-break:clone;
    background:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 200 14' preserveAspectRatio='none'%3E%3Cpath d='M1 8.6C22 5.4 48 9.8 78 6.9s58-3.4 84-1.2c14 1.2 26-.6 37-2.5-9 3.4-22 5.4-37 5-28-.8-54-1.6-84 1.4C46 12.4 20 8.8 1 8.6z' fill='%23e5605a'/%3E%3C/svg%3E") no-repeat 0 58% / 100% .62em;
    animation:strike 320ms cubic-bezier(.5,.1,.2,1) backwards;
  }
  @keyframes strike { from { background-size:0% .62em; } }
  .removes .name { color:var(--muted); }
  .removes .thumb :is(img, i) { filter:grayscale(1); opacity:.5; }

  .together { display:flex; align-items:center; gap:9px; min-height:38px; padding-inline:var(--day-start) var(--pad); color:var(--dim); font-size:13px; }
  .says { flex:1; display:flex; align-items:center; gap:4px; min-width:0; min-height:36px; text-align:start; white-space:nowrap; }
  .says small { overflow:hidden; margin-inline-start:8px; color:var(--muted); font-size:12.5px; text-overflow:ellipsis; }
  .ways { flex:1; display:flex; gap:16px; min-width:0; overflow-x:auto; scrollbar-width:none; }
  .ways button { flex:none; min-height:34px; color:var(--muted); font-weight:560; transition:color 120ms, box-shadow 120ms; }
  .ways [aria-selected="true"] { color:var(--ink); box-shadow:inset 0 -2px var(--accent); }
  .yes, .no { flex:none; min-height:36px; font-weight:560; }
  .yes { color:var(--accent); }
  .no { color:var(--muted); }
  :is(.yes, .no):hover { text-decoration:underline; text-underline-offset:3px; }
  .dots i.proposed { box-shadow:none; background:color-mix(in srgb,var(--accent) 45%,transparent); }
  .more { position:relative; color:var(--accent); font-size:12.5px; font-weight:540; }
  .more:hover { text-decoration:underline; }
  .time small { display:block; margin-top:-2px; color:var(--muted); font-size:11px; font-weight:560; line-height:1.3; }
  /* Every row has its picture in the same place, so the names line up. A check-out or continuing line only needs a small one. */
  .thumb { flex:none; display:grid; grid-template:100% / 100%; place-items:center; align-self:center; width:44px; height:44px; margin-inline-end:12px; pointer-events:none; }
  .thumb :is(img, i) { display:grid; place-items:center; width:100%; height:100%; max-width:none; object-fit:cover; background:var(--soft); color:var(--dim); }
  .quiet .thumb { height:24px; }
  .quiet .thumb :is(img, i) { width:24px; }
  .info { margin-top:4px; color:var(--ink); font-size:14px; line-height:1.5; }
  /* Its links and buttons sit above the one that opens the row. */
  .info :global(a) { position:relative; }
  .needs { margin-top:4px; }
  .lines small { margin-inline-start:9px; color:var(--muted); font-size:12.5px; font-weight:450; }

  .first { display:grid; min-height:0; margin-bottom:2px; }
  .first .hero { position:relative; height:clamp(150px,36cqi,200px); }
  .first .what { padding:8px 0; }
  .first .name { font-size:17px; line-height:1.35; }
  .soon { display:flex; flex-wrap:wrap; align-items:baseline; gap:0 9px; color:var(--accent); font-size:20px; font-weight:640; letter-spacing:-.02em; line-height:1.35; }
  .soon span { color:var(--ink); }
  .soon .pin { margin-inline-start:auto; }

  .timeline .day:last-child { padding-bottom:0; }
  .tray { margin-top:20px; border-top:1px solid var(--line); }
  .fold { display:flex; align-items:center; gap:6px; width:100%; padding:20px var(--pad) 9px calc(var(--pad) - 4px); font-size:16px; font-weight:640; letter-spacing:-.016em; text-align:start; }
  .fold:hover { color:var(--accent); }
  .count { color:var(--muted); font-size:14px; font-weight:560; letter-spacing:0; }
  .turn { display:inline-flex; transition:transform 150ms var(--ease-out-fast); }
  .turn.unfolded { transform:rotate(90deg); }
  .waiting { display:grid; grid-template-columns:repeat(auto-fill,minmax(max(168px,24%),1fr)); gap:2px; padding-inline:var(--pad); animation:reveal 150ms var(--ease-out-fast); }
  .wait { cursor:grab; }
  .waiting .wait { min-width:0; height:236px; }
  .lines { display:grid; grid-template-columns:repeat(auto-fill,minmax(min(100%,300px),1fr)); padding-top:4px; }
  .lines .wait { position:relative; display:flex; align-items:center; gap:12px; min-height:38px; padding:3px calc(var(--pad) - 6px) 5px var(--pad); font-size:14px; font-weight:560; line-height:1.35; }
  .lines .wait:hover { background:var(--soft); }
  .lines .wait > :global(svg) { flex:none; color:var(--muted); }
  .lines .wait > span { flex:1; min-width:0; overflow-wrap:anywhere; }
  .lines b { font-size:13.5px; font-weight:620; }
  .lines .plus { position:relative; }
  .all { padding:12px var(--pad); font-size:13px; }
  .log { padding-inline:var(--pad); }

  .landed { animation:land 420ms var(--ease-out-fast); }
  .cell { transition:background-color 120ms; }
  .cell:active, .bar:active { scale:.95; }
  @keyframes land { from { background:var(--accent-soft); translate:0 -4px; } }
  @container body (max-width:560px) {
    .dates { padding-top:6px; }
    .edge .field { padding-inline:6px; }
    .waiting { grid-template-columns:repeat(2,minmax(0,1fr)); }
    .time { width:64px; }
  }
  @container sheet (min-width:640px) {
    .first:not(.plain) { grid-template-columns:minmax(0,1.2fr) minmax(0,1fr); column-gap:18px; }
    .first .hero { height:clamp(170px,28cqi,230px); }
  }
  @media(max-width:760px) {
    .actions { display:flex; border-bottom:1px solid var(--line); }
    .display, .dates:not(:has(p, button.primary)) { display:none; }
    .view { --pad:14px; }
    .ribbon { padding-top:10px; }
  }
  .portrait .ribbon {
    position:relative; flex:none; max-height:36dvh; padding-block:4px 6px;
    background:var(--surface); box-shadow:0 1px var(--line);
  }
  .portrait .columns { --day:62px; }
  .portrait .lane { --day:30px; }
  .portrait .cell { padding-block:3px; }
  .portrait .cell.read { color:var(--accent); background:var(--accent-soft); }
  .portrait .bar { height:24px; padding-inline:5px; }
  .portrait .bar .truncate { position:sticky; left:5px; max-width:calc(100vw - 38px); }
  .portrait .plan:not(.first) { display:grid; grid-template-columns:auto minmax(0,1fr) auto; padding-block:5px; }
  .portrait .thumb { grid-area:1 / 1 / 3; }
  .portrait .time { grid-area:1 / 2; width:auto; padding:0; color:var(--muted); font-size:12px; }
  .portrait .time small { display:inline; margin-inline-start:5px; }
  .portrait .plan:not(.first) .what { grid-area:2 / 2; padding:0; }
  .portrait .plan > .pin { grid-row:1 / 3; }
  .portrait .plan:not(.first) { grid-template-columns:auto minmax(0,1fr) repeat(4,auto); }
  .portrait .plan > :is(.lock, .who, :global(.sign), :global(.actions)) { grid-row:1 / 3; }
</style>
