import type { Day, Entry, PlanTimes, Row } from "./itinerary.ts";
import { formatPlan, formatTimes } from "./itinerary.ts";
import type { TimeFormat } from "./units.ts";

/** Null clears what the plan has. */
export type ProposedTimes = PlanTimes & { [K in "info" | "zone" | "endZone"]?: string | null };
/** A change to the itinerary that someone suggests. Nothing counts it as planned until someone accepts it. */
export type Proposal = {
  id: string;
  item: string;
  /** The plan it would change. Without one it adds the item. */
  plan?: string;
  /** When it would be. Without them it takes the plan off. */
  times?: ProposedTimes;
  /** Why, in a few words. */
  note?: string;
  /** What this belongs to when there are several ways to spend the same days, such as "Nara". */
  option?: string;
  by: string;
  at: number;
};
export type Proposed = {
  proposal: Proposal;
  kind: "add" | "move" | "remove";
  /** The plan as it would be. For a removal, the plan as it is. */
  entry: Entry;
  /** What it would change. */
  from?: Entry;
};

export function sortProposed(proposed: Proposed[]) {
  return proposed.sort(({ entry: a, proposal: { at } }, { entry: b, proposal: { at: other } }) =>
    a.plan.date.localeCompare(b.plan.date) || (a.plan.time ?? "").localeCompare(b.plan.time ?? "") || at - other);
}
/** What someone did, after their name. */
export function proposalText(name: string, before?: string, after?: string) {
  if (!after) return `proposed taking ${name} off ${before}`;
  return before ? `proposed moving ${name} from ${before} to ${after}` : `proposed ${name} for ${after}`;
}
/** Where a move leads, or where it comes from. Only what changes says something: the hours on the same day, the day at the same hours. */
export function moveText({ entry, from }: Proposed, to: boolean, timeFormat?: TimeFormat | "") {
  const there = to ? entry : from, other = to ? from : entry;
  if (!there || !other) return "";
  const hours = formatTimes(there.plan, timeFormat);
  if (there.plan.date !== other.plan.date && hours === formatTimes(other.plan, timeFormat)) return formatPlan({ date: there.plan.date, end: there.plan.end });
  return there.plan.date === other.plan.date && there.plan.end === other.plan.end && hours ? hours : formatPlan(there.plan, timeFormat);
}

/** Several ways to spend the same days, from one person. People look at one at a time and choose it as a whole. */
export type Choice = { id: string; by: string; date: string; options: { name: string; proposals: string[] }[] };
/** Options of one person that share a day are alternatives, also through a third one that touches both. */
export function choicesOf(proposed: Proposed[]): Choice[] {
  const choices: (Choice & { until: string })[] = [];
  const named = Map.groupBy(proposed.filter(({ proposal }) => proposal.option), ({ proposal }) => `${proposal.by}:${proposal.option}`);
  for (const group of named.values()) {
    const { by, option } = group[0].proposal, dates = group.flatMap(({ entry: { plan } }) => [plan.date, plan.end ?? plan.date]).sort();
    const next = { id: "", by, date: dates[0], until: dates.at(-1)!, options: [{ name: option!, proposals: group.map(({ proposal }) => proposal.id) }] };
    for (const other of choices.filter(other => other.by === by && other.date <= next.until && next.date <= other.until)) {
      choices.splice(choices.indexOf(other), 1);
      next.options.unshift(...other.options);
      if (other.date < next.date) next.date = other.date;
      if (other.until > next.until) next.until = other.until;
    }
    choices.push(next);
  }
  return choices.map(({ by, date, options }) => ({ id: `${by}:${options.map(({ name }) => name).sort().join("|")}`, by, date, options }));
}

/** What one person proposes to add on one day, or one of the ways they propose to spend it, which people can take together. */
export type ProposalGroup = { id: string; by: string; option?: string; proposed: Proposed[] };
function groupsOf(date: string, proposed: Proposed[]) {
  return [...Map.groupBy(proposed.filter(({ kind }) => kind === "add"), ({ proposal: { by, option } }) => `${date}:${by}${option ? `:${option}` : ""}`)]
    .filter(([, group]) => group.length > 1).map(([id, group]): ProposalGroup => {
      const { by, option } = group[0].proposal;
      return { id, by, ...(option && { option }), proposed: group };
    });
}
export type DayLine = { row: Row; changes: Proposed[] } | { ghost: Proposed; group?: string; choice?: string };
/** A day with what people propose for it: changes on the lines they would change, and the rest as ghosts in the order of the day. `groups` leaves out the options, which `choices` has whole. */
export function dayWith(proposed: Proposed[], day: Pick<Day, "date">, rows: Row[], choices = choicesOf(proposed)) {
  const starts = (row: Row) => row.kind !== "night" && row.kind !== "depart" && !row.entry.continues;
  const shown = new Set(rows.filter(starts).map(row => row.entry.plan.id));
  const today = proposed.filter(({ entry, kind, from }) => entry.plan.date === day.date && !(kind === "remove" && shown.has(from!.plan.id)));
  const own = (choice: Choice, id: string) => choice.options.some(({ proposals }) => proposals.includes(id));
  const together = groupsOf(day.date, today), groups = together.filter(({ option }) => !option);
  const lines: DayLine[] = rows.map(row => ({ row, changes: starts(row) ? proposed.filter(({ from }) => from?.plan.id === row.entry.plan.id) : [] }));
  for (const ghost of today) {
    const { time } = ghost.entry.plan, { id } = ghost.proposal;
    const group = groups.find(({ proposed }) => proposed.includes(ghost))?.id, choice = choices.find(choice => own(choice, id))?.id;
    const at = time ? lines.findIndex(line => ("row" in line ? line.row.time : line.ghost.entry.plan.time)! > time) : -1;
    lines.splice(at < 0 ? lines.length : at, 0, { ghost, ...(group && { group }), ...(choice && { choice }) });
  }
  return { together, groups, lines, choices: choices.filter(choice => choice.date === day.date) };
}
