<script lang="ts">
  import { Pause, Play, Plus, Trash2, CheckCircle2 } from "@lucide/svelte";
  import { untrack } from "svelte";
  import type { Integration, Member, Origin } from "@repo/shared";
  import { errorText } from "./api.ts";
  import type { Room } from "./room.svelte.ts";
  import Avatar from "./Avatar.svelte";
  import Switch from "./Switch.svelte";
  import CopyField from "./CopyField.svelte";
  let {
    room,
    target,
    close,
    mention,
  }: {
    room: Room;
    target: string;
    close: () => void;
    mention: (member: Member) => void;
  } = $props();
  type Created = { member: Member; token: string; secret: string };
  type Rule = { channel: string; origins: Origin[] };
  const initial = untrack(() => room.state.integrations.find(i => i.agent === target));
  let created = $state.raw<Created>();
  let name = $state("");
  let transport = $state<Integration["transport"]>(initial?.transport ?? "socket");
  let endpoint = $state(initial?.endpoint ?? "");
  let direct = $state(initial?.direct ?? true);
  let budget = $state(initial?.budget ?? 100);
  let rules = $state<Rule[]>(
    Object.entries(initial?.channels ?? {}).map(([channel, origins]) => ({ channel, origins: [...origins] })),
  );
  let error = $state("");
  let busy = $state(false);
  let setup = $state(false);
  const agent = $derived(created?.member.id ?? target);
  const member = $derived(created?.member ?? room.member(agent));
  const info = $derived(room.state.integrations.find(i => i.agent === agent));
  const owner = $derived(created || info?.owner === room.user);
  const machine = $derived(room.presence.machines[agent]);
  const status = $derived(room.agentStatus(agent));
  const channels = $derived(room.channels.filter(c => !c.dm));
  const free = $derived(channels.filter(c => !rules.some(r => r.channel === c.id)));
  const base = location.hostname.endsWith(".localhost") ? `http://127.0.0.1:${__FRAME_PORT__ - 2}` : location.origin;
  const command = $derived(`bun run connect ${base}${room.base} --project ~/code/my-project`);
  const sources: Origin[] = ["human", "agent", "email", "webhook"];

  async function create(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    error = "";
    busy = true;
    try {
      created = target
        ? await room.call<Created>("agent-token", { agent: target })
        : await room.call<Created>("agents", { name });
      setup = true;
    } catch (err) {
      error = errorText(err);
    } finally {
      busy = false;
    }
  }
  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    if (rules.some(rule => !rule.origins.length)) {
      error = "Choose a source for each channel.";
      return;
    }
    busy = true;
    error = "";
    try {
      await room.call("integration", {
        agent,
        direct,
        budget,
        channels: Object.fromEntries(rules.map(r => [r.channel, r.origins])),
        endpoint: transport === "webhook" ? endpoint.trim() : null,
      });
      close();
    } catch (err) {
      error = errorText(err);
    } finally {
      busy = false;
    }
  }
  async function toggle() {
    busy = true;
    error = "";
    try {
      await room.call("pause", { agent, paused: !info?.paused });
    } catch (err) {
      error = errorText(err);
    } finally {
      busy = false;
    }
  }
</script>

{#if !agent}
  <form class="stack" onsubmit={create}>
    <p>Create a member for an agent you run on your computer or a shared machine.</p>
    <label class="label">Agent name
      <input class="field" bind:value={name} placeholder="e.g. Scout" maxlength="60" required/>
    </label>
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    <button class="btn primary" disabled={busy || !name.trim()}>Create agent</button>
  </form>
{:else}
  <div class="row identity">
    <Avatar {member} size={43} online={!!status.online}/>
    <div class="grow truncate">
      <h3 class="truncate">{member.name}</h3>
      <span class="hint">@{member.handle} · {status.label}</span>
    </div>
    {#if info}
      <button class="btn" onclick={toggle} disabled={busy}>
        {#if info.paused}<Play size={13}/> Resume{:else}<Pause size={13}/> Pause{/if}
      </button>
    {/if}
  </div>
  {#if info?.lastError}<p class="error">{info.lastError}</p>{/if}
  {#if created && setup}
    <div class="stack">
      <div class="hint">Save the credentials now. They won’t be shown again.</div>
      <label class="label">Agent token<CopyField value={created.token} label="Copy token" secret/></label>
      <label class="label">Connect to T3 Code
        <CopyField value={command} label="Copy command"/>
        <small>Run from this repository. Replace the project path, then paste the token. Add <code>--allow humans</code> for a shared agent.</small>
      </label>
      <details>
        <summary>Webhook credentials</summary>
        <p class="hint">Signatures use this secret. Verify them before reading the body.</p>
        <CopyField value={created.secret} label="Copy signing secret" secret/>
      </details>
      {#if machine}<p class="success row"><CheckCircle2 size={16}/>Connected from {machine}</p>{/if}
      <div class="row between">
        <button class="link" onclick={()=>setup=false}>Configure wake rules</button>
        <button class="btn primary" onclick={close}>Done</button>
      </div>
    </div>
  {:else if info?.needsToken && !created}
    <form class="stack" onsubmit={create}>
      <p>This example agent has no connector. It can reply once connected to a real T3 Code project.</p>
      {#if owner}
        {#if info.waiting?.length}<p class="hint">The connector will receive queued messages when it starts.</p>{/if}
        <button class="btn primary" disabled={busy}>Create connection token</button>
      {:else}
        <p class="hint">Switch to {room.member(info.owner).name} to create a token for {member.name}.</p>
      {/if}
      {#if error}<p class="error" role="alert">{error}</p>{/if}
    </form>
  {:else if owner}
    <form class="stack" onsubmit={save}>
      <label class="label">Connection
        <select class="field" bind:value={transport}><option value="socket">T3 Code or socket</option><option value="webhook">Outgoing webhook</option></select>
      </label>
      {#if transport==="webhook"}
        <label class="label">Webhook URL<input class="field" type="url" required placeholder="https://..." bind:value={endpoint}/></label>
      {:else}
        <details><summary>How to connect</summary><CopyField value={command} label="Copy command"/>
          <p class="hint">Replace the project path. Paste the agent token at the prompt.</p>
        </details>
      {/if}
      <hr/>
      <Switch title="Wake on mentions and replies" checked={direct} change={v=>direct=v}/>
      <div class="rules">
        <div class="row between">
          <b>Also listen to</b>
          <button class="link" type="button" disabled={!free.length} onclick={()=>rules.push({channel:free[0].id,origins:["human"]})}><Plus size={15}/>Channel</button>
        </div>
        {#each rules as rule,i}
          <div class="rule">
            <div class="row">
              <select aria-label="Channel" class="field" bind:value={rule.channel}>
                {#each channels.filter(c=>c.id===rule.channel||free.some(f=>f.id===c.id)) as c}<option value={c.id}>#{c.name}</option>{/each}
              </select>
              <button class="icon" type="button" aria-label="Remove rule" onclick={()=>rules.splice(i,1)}><Trash2 size={16}/></button>
            </div>
            <div class="sources">
              {#each sources as source}
                <label><input type="checkbox" checked={rule.origins.includes(source)}
                  onchange={e=>rule.origins=e.currentTarget.checked?[...rule.origins,source]:rule.origins.filter(s=>s!==source)}/>{source}</label>
              {/each}
            </div>
          </div>
        {:else}
          <p class="hint">Choose channels and message sources that wake this agent without a mention.</p>
        {/each}
      </div>
      <label class="label">Daily wake budget
        <input class="field" type="number" required min="0" max="100000" step="1" bind:value={budget}/>
        <small>{info?.used??0} used today. Resets at midnight UTC.</small>
      </label>
      {#if error}<p class="error" role="alert">{error}</p>{/if}
      <div class="row between">
        {#if created}<button type="button" class="link" onclick={()=>setup=true}>Back to token</button>
        {:else if !room.channel.dm}<button type="button" class="link" onclick={()=>mention(member)}>Mention agent</button>
        {:else}<div></div>{/if}
        <button class="btn primary" disabled={busy}>Save changes</button>
      </div>
    </form>
  {:else if info}
    <div class="stack">
      <p class="hint">Added by {room.member(info.owner).name}. {info.used} of {info.budget} daily wakes used.</p>
      <p>{info.direct?"Wakes on mentions and replies.":"Mentions and replies are off."}</p>
      {#each Object.entries(info.channels) as [id,origins]}
        <p>#{channels.find(c=>c.id===id)?.name} · {origins.join(", ")}</p>
      {/each}
      {#if error}<p class="error" role="alert">{error}</p>{/if}
      {#if !room.channel.dm}<button class="btn primary" onclick={()=>mention(member)}>Mention agent</button>{/if}
    </div>
  {/if}
{/if}
<style>
  p,form {font-size:13px;}
  .identity {margin-bottom:18px;}
  .identity h3 {font-size:16px;}
  details {font-size:13px;}
  summary {cursor:pointer;font-weight:550;color:var(--accent);}
  details[open] summary {margin-bottom:9px;}
  details p {margin:7px 0;}
  .success {color:var(--accent);}
  .rules {display:grid;gap:8px;}
  .rule {display:grid;gap:10px;padding:11px;border:1px solid var(--line);border-radius:12px;}
  .sources {display:flex;flex-wrap:wrap;gap:8px 13px;}
  .sources label {display:flex;align-items:center;gap:5px;font-size:12px;text-transform:capitalize;}
</style>
