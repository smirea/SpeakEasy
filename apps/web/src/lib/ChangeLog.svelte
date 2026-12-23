<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { ChevronRight } from "@whimsical-icons/lucide-svelte";
  import { groupLog, logText, type LogEntry } from "@repo/shared";
  import Avatar from "./Avatar.svelte";
  import type { Room } from "./room.svelte.ts";

  // Who changed what, newest first. It starts folded and stays the way the person left it.
  let { room, log, name }: { room: Room; log: LogEntry[]; name: "itinerary" | "lists" } = $props();
  const groups = $derived(groupLog(log));
  const open = $derived(room.folds.isOpen(name + ":log", false));
  let unfolded = $state<Record<string, boolean>>({});
  const time = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const text = (entry: LogEntry) => logText(entry, id => room.member(id).name);
</script>

{#if log.length}
  <section {@attach feedback(undefined, () => ({ of: name, changes: log.length, open }))}>
    <h2><button class="fold" aria-expanded={open} onclick={()=>room.folds.set(name + ":log", !open, false)}>
      <span class="turn" class:unfolded={open}><ChevronRight size={13}/></span>Changes
    </button></h2>
    {#if open}
      <ol>
        {#each groups as group (group.entries[0].n)}
          {@const id = "log" + group.entries.at(-1)!.n}
          <li>
            <Avatar {room} member={room.member(group.by)} size={20}/>
            <div class="what">
              <b>{room.member(group.by).name}</b>
              {#if group.entries.length === 1}{text(group.entries[0])}
              {:else}
                <button class="more" aria-expanded={!!unfolded[id]} onclick={()=>unfolded[id]=!unfolded[id]}>made {group.entries.length} changes</button>
                {#if unfolded[id]}<ul>{#each group.entries as entry (entry.n)}<li>{text(entry)}</li>{/each}</ul>{/if}
              {/if}
            </div>
            <time datetime={new Date(group.at).toISOString()}>{time.format(group.at)}</time>
          </li>
        {/each}
      </ol>
    {/if}
  </section>
{/if}

<style>
  section { margin-top:14px; padding-top:20px; border-top:1px solid var(--line); }
  .fold {
    display:flex; align-items:center; gap:6px; padding:5px 6px; margin-left:-8px; border-radius:7px; color:var(--muted);
    font-size:10.5px; font-weight:620; letter-spacing:.09em; line-height:1.4; text-transform:uppercase;
  }
  .fold:hover { color:var(--ink); }
  .turn { display:inline-flex; transition:transform 150ms var(--ease-out-fast); }
  .turn.unfolded { transform:rotate(90deg); }
  ol, ul { margin:0; padding:0; list-style:none; }
  ol { margin-top:8px; animation:reveal 150ms var(--ease-out-fast); }
  ol > li { display:flex; align-items:flex-start; gap:10px; padding:7px 0; font-size:13px; line-height:20px; color:var(--dim); }
  .what { flex:1; overflow-wrap:anywhere; }
  b { color:var(--ink); }
  .more { color:var(--accent); }
  .more:hover { text-decoration:underline; }
  ul { margin-top:3px; }
  ul li::first-letter { text-transform:uppercase; }
  time { flex:none; color:var(--muted); font-size:12px; font-variant-numeric:tabular-nums; }
</style>
