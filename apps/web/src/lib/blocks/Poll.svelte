<script lang="ts">
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { viewPoll, type PartOf } from "@repo/shared";
  import Avatar from "../Avatar.svelte";
  import type { Room } from "../room.svelte.ts";
  import { touchTip } from "../touchTip.ts";

  let { part, room }: { part: PartOf<"poll">; room: Room } = $props();
  const poll = $derived(viewPoll(part, room.polls, room.user));
  // In a wide pane the choices stand beside each other, in even rows.
  const across = $derived(poll.choices.length < 4 ? poll.choices.length : poll.choices.length % 3 ? 2 : 3);
</script>

<div class="poll" {@attach feedback(undefined, () => ({ question: poll.question, voters: poll.voters }))}>
  <div class="ask"><b>{poll.question}</b><span>{poll.several ? "Pick any" : "Pick one"}{poll.voters ? ` · ${poll.voters} voted` : ""}</span></div>
  <div class="choices" class:pairs={across === 2} style:--across={across}>
  {#each poll.choices as choice (choice.text)}
    <!-- A message still on its way has no poll to vote on. -->
    <button role={poll.several ? "checkbox" : "radio"} aria-checked={choice.mine} class:mine={choice.mine} class:leads={choice.leads} disabled={!part.id}
      title={choice.members.map(id => room.member(id).name).join(", ") || undefined} {@attach touchTip}
      style:--share={choice.share} onclick={() => part.id && room.votePoll(part.id, choice.text, poll.several)}>
      <i class:several={poll.several}><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg></i>
      <span class="text">{choice.text}</span>
      <span class="faces">{#each choice.members.slice(0, 6) as id (id)}<Avatar {room} member={room.member(id)} size={20}/>{/each}</span>
      <span class="count">{choice.members.length || ""}</span>
    </button>
  {/each}
  </div>
</div>

<style>
  .ask { display:flex; flex-wrap:wrap; align-items:baseline; gap:2px 12px; padding:2px var(--gutter-end,0px) 10px var(--gutter-start,0px); }
  .ask b { font-size:16px; font-weight:630; letter-spacing:-.016em; text-wrap:balance; }
  .ask span { color:var(--muted); font-size:12.5px; }
  .choices { display:grid; gap:2px; }
  button { position:relative; isolation:isolate; display:flex; align-items:center; gap:11px; min-width:0; min-height:46px; padding:9px var(--gutter-end,0px) 9px var(--gutter-start,0px); font-size:14.5px; line-height:1.35; }
  /* Each choice is a track that fills with its share. */
  button::after { content:""; position:absolute; z-index:-2; inset:0 0 0 calc(var(--gutter-start,0px) - 12px); background:color-mix(in srgb,var(--soft) 42%,transparent); }
  button:disabled { opacity:1; }
  button::before { content:""; position:absolute; z-index:-1; inset:0 0 0 calc(var(--gutter-start,0px) - 12px); background:var(--soft); transform:scaleX(var(--share)); transform-origin:left; transition:transform 220ms var(--ease-out-fast); }
  .leads::before { background:var(--accent-soft); }
  i { display:grid; place-items:center; flex:none; width:18px; height:18px; border:1.5px solid var(--edge); border-radius:50%; color:transparent; transition:background-color 130ms, border-color 130ms, scale 170ms var(--ease-settle); }
  .several { border-radius:0; }
  button:enabled:hover i { border-color:var(--accent); }
  button:active i { scale:.84; }
  .mine i { background:var(--accent); border-color:var(--accent); color:var(--accent-ink); }
  .text { flex:1; min-width:0; overflow-wrap:anywhere; }
  .mine .text { font-weight:580; }
  .faces { display:flex; gap:3px; }
  .count { min-width:12px; color:var(--dim); font-size:12.5px; font-weight:600; text-align:end; font-variant-numeric:tabular-nums; }
  @container block (max-width:560px) { button::before, button::after { inset:0; } }
  @container block (min-width:760px) {
    .choices { grid-template-columns:repeat(var(--across),minmax(0,1fr)); margin-inline:calc(var(--gutter-start,0px) - 12px) var(--spare,0px); overflow:hidden; }
    button { min-height:54px; padding-inline:12px 14px; }
    .pairs button:last-child:nth-child(odd) { grid-column:1 / -1; }
    button::before, button::after { inset:0; }
  }
</style>
