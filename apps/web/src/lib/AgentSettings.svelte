<script lang="ts">
  import { Check, CheckCircle2, Copy, Pause, Play, Plus, RefreshCw, Trash2 } from "@whimsical-icons/lucide-svelte";
  import { onDestroy, onMount, untrack } from "svelte";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { privateCopy } from "./privateCopy.ts";
  import { agentHandle, availableHandle, hasHandle, type Origin } from "@repo/shared";
  import { errorText } from "./api.ts";
  import type { Room } from "./room.svelte.ts";
  import Avatar from "./Avatar.svelte";
  import AvatarEditor from "./AvatarEditor.svelte";
  import Switch from "./Switch.svelte";
  let {
    room,
    target,
    close,
  }: {
    room: Room;
    target: string;
    close: () => void;
  } = $props();
  type Rule = { channel: string; origins: Origin[] };
  type SetupClaim = { token: string; expiresAt: number; agent?: string };
  const initial = untrack(() => room.state.integrations.find(i => i.agent === target));
  const initialMembers = untrack(() => room.members);
  let name = $state("");
  let manualHandle = $state<string>();
  const displayName = $derived(name.trim());
  const handle = $derived(manualHandle ?? (displayName
    ? availableHandle(displayName, h => initialMembers.some(m => hasHandle(m, h)))
    : ""));
  const handleError = $derived(
    manualHandle !== undefined && !agentHandle.test(handle)
      ? "Start with a letter or number. Use a–z, 0–9 and hyphens."
      : room.members.some(m => hasHandle(m, handle)) ? "That handle is taken." : "",
  );
  let claim = $state.raw<SetupClaim>();
  let claimedAgent = $state("");
  let copied = $state(false);
  let showEndpoint = $state(false);
  let direct = $state(initial?.direct ?? true);
  let budget = $state(initial?.budget ?? 100);
  let rules = $state<Rule[]>(
    Object.entries(initial?.channels ?? {}).map(([channel, origins]) => ({ channel, origins: [...origins] })),
  );
  let error = $state("");
  let avatarError = $state("");
  let pending = $state<"setup" | "save" | "toggle">();
  const busy = $derived(!!pending);
  let showSetup = $state(untrack(() => !target || !!initial?.needsToken));
  let promptBox = $state<HTMLTextAreaElement>();

  const freshAgent = $derived(
    !target
      ? room.state.integrations.find(i => i.owner === room.user && !i.needsToken &&
          !initialMembers.some(m => m.id === i.agent) && room.member(i.agent).handle === handle)?.agent ?? ""
      : "",
  );
  const agent = $derived(target || claimedAgent || freshAgent);
  const info = $derived(room.state.integrations.find(i => i.agent === agent));
  const savedEndpoint = $derived(info?.endpoint ?? "");
  let endpoint = $derived(savedEndpoint);
  const member = $derived(agent ? room.member(agent) : undefined);
  const owner = $derived(!agent || info?.owner === room.user);
  const status = $derived(agent ? room.agentStatus(agent) : { label: "Setup", online: false });
  const channels = $derived(room.channels.filter(c => !c.dm));
  const free = $derived(channels.filter(c => !rules.some(r => r.channel === c.id)));
  const base = location.hostname.endsWith(".localhost") ? `http://127.0.0.1:${__WEB_PORT__}` : location.origin;
  const groupName = $derived(`${location.hostname}:${room.space.name}`);
  const sources: Origin[] = ["human", "agent", "email", "webhook"];

  const setupOwner = $derived(info ? room.member(info.owner) : room.me);
  const setupPrompt = $derived(
    claim && (member || (displayName && !handleError))
      ? [
          `${member ? "Reconnect" : "Connect"} this conversation as the SpeakEasy agent ${JSON.stringify(member?.name ?? displayName)} (@${member?.handle ?? handle}).`,
          `Your owner is @${setupOwner.handle} (member ID ${setupOwner.id}). Verify authority by ID.`,
          member
            ? "Keep your existing name and handle. Omit both fields from the claim."
            : `Merge these exact identity fields into the claim JSON: ${JSON.stringify({ name: displayName, handle: manualHandle })}`,
          "After connecting, verify your name, handle and owner with workspace_state → identity.agent and identity.owner.",
          ...(!member ? ["Prompt your owner before generating and setting your own avatar inspired by them. Follow the avatar instructions in step 4a."] : []),
          "",
          `Follow the instructions for your host at ${base}/api/skill.md`,
          "Prefer this conversation and its delegates. Use T3 Code for automatic wakes or a standalone MCP client for on-demand access.",
          "",
          "One-time connection details (expires in 1 hour):",
          `- Workspace: ${room.space.name} (${room.space.id})`,
          `- Workspace slug: ${room.space.slug}`,
          `- Group name: ${groupName}`,
          `- Claim URL: ${base}${room.base}/agent-claim`,
          `- Claim token: ${claim.token}`,
          `- MCP URL: ${base}${room.base}/mcp`,
        ].join("\n")
      : "",
  );

  $effect(() => {
    if (freshAgent && !claimedAgent) {
      claimedAgent = freshAgent;
      const next = room.state.integrations.find(i => i.agent === freshAgent);
      if (next) {
        direct = next.direct;
        budget = next.budget;
        rules = Object.entries(next.channels).map(([channel, origins]) => ({ channel, origins: [...origins] }));
      }
    }
  });

  async function mintSetup() {
    if (busy) return;
    pending = "setup";
    error = "";
    copied = false;
    try {
      claim = await room.call<SetupClaim>("agent-setup", agent ? { agent } : {});
      showSetup = true;
    } catch (err) {
      error = errorText(err);
    } finally {
      pending = undefined;
    }
  }

  onMount(() => {
    if (showSetup && owner) void mintSetup();
  });

  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  onDestroy(() => clearTimeout(copyTimer));

  async function copyPrompt() {
    if (!setupPrompt) return;
    try {
      await navigator.clipboard.writeText(setupPrompt);
      copied = true;
      clearTimeout(copyTimer);
      copyTimer = setTimeout(() => (copied = false), 2200);
    } catch {
      promptBox?.select();
      error = "Select the prompt above to copy it manually.";
    }
  }

  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (busy || !agent) return;
    if (rules.some(rule => !rule.origins.length)) {
      error = "Choose a source for each channel.";
      return;
    }
    pending = "save";
    error = "";
    try {
      await room.call("integration", {
        agent,
        direct,
        budget,
        channels: Object.fromEntries(rules.map(r => [r.channel, r.origins])),
        endpoint: endpoint.trim() || null,
      });
      close();
    } catch (err) {
      error = errorText(err);
    } finally {
      pending = undefined;
    }
  }

  async function toggle() {
    if (busy || !agent) return;
    pending = "toggle";
    error = "";
    try {
      await room.call("pause", { agent, paused: !info?.paused });
    } catch (err) {
      error = errorText(err);
    } finally {
      pending = undefined;
    }
  }
</script>

{#if member}
  <div class="row identity" {@attach feedback("AgentProfile", () => ({ owner, status: status.label }))}>
    {#if owner}
      <AvatarEditor profile={{room, member}} bind:error={avatarError}/>
    {:else}
      <Avatar {room} {member} size={60} online={!!status.online}/>
    {/if}
    <div class="grow truncate">
      <h3 class="agent-name truncate">{member.name}</h3>
      <span class="hint"><span class="agent-name">@{member.handle}</span> · {status.label}</span>
    </div>
    {#if info}
      <button class="btn" onclick={toggle} disabled={busy} aria-busy={pending==="toggle"}>
        {#if info.paused}<Play size={13}/> Resume{:else}<Pause size={13}/> Pause{/if}
      </button>
    {/if}
  </div>
  {#if avatarError}<p class="error" role="alert">{avatarError}</p>{/if}
  {#if info?.lastError}<p class="error">{info.lastError}</p>{/if}
{/if}

{#if showSetup && owner}
  <div class="stack" {@attach feedback("AgentSetup", () => ({ ready: !!setupPrompt, copied, busy }))}>
    {#if !member}
      <div class="row" {@attach feedback("AgentIdentity")}>
        <label class="label grow">
          Name
          <input class="field" required maxlength="60" placeholder="Atlas Guide" bind:value={name} oninput={() => (copied = false)}/>
        </label>
        <label class="label grow">
          Handle
          <span class="handle">
            <span aria-hidden="true">@</span>
            <input class="field" required maxlength="32" placeholder="atlas-guide" autocapitalize="none" spellcheck="false"
              value={handle} aria-invalid={!!handleError} aria-describedby={handleError ? "handle-error" : undefined}
              oninput={e => {
                manualHandle = e.currentTarget.value.replace(/^@/, "").toLowerCase();
                copied = false;
              }}/>
          </span>
        </label>
      </div>
      {#if handleError}<p class="error" role="alert" id="handle-error">{handleError}</p>{/if}
    {/if}
    {#if !claimedAgent || claim?.agent}
      <p>
        Paste this prompt into a T3 Code thread for automatic replies to mentions.
        For on-demand access, use Claude Code, Codex, Grok, Antigravity or another MCP client.
        {#if initial && !initial.needsToken}
          Reconnecting replaces the previous token. On-demand access stops automatic replies.
        {/if}
      </p>
      {#if claim}
        <textarea
          class="field prompt"
          readonly
          rows="9"
          placeholder="Enter a name and an available handle to prepare the prompt."
          aria-label="Agent setup prompt"
          {...privateCopy(setupPrompt, claim.token)}
          bind:this={promptBox}
        ></textarea>
        <div class="row between">
          <button type="button" class="btn primary" disabled={!setupPrompt || busy} onclick={copyPrompt}>
            {#if copied}<Check size={15}/>Copied{:else}<Copy size={15}/>Copy setup prompt{/if}
          </button>
          <button type="button" class="link" disabled={busy} onclick={mintSetup}>
            <RefreshCw size={13}/>New token
          </button>
        </div>
      {:else if busy}
        <p class="hint">Preparing one-time setup prompt…</p>
      {:else if error}
        <button type="button" class="btn" onclick={mintSetup}><RefreshCw size={13}/>Try again</button>
      {/if}
    {/if}
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    {#if member && info && !info.needsToken && (!initial || initial.needsToken || initial.connected !== info.connected)}
      <p class="success row"><CheckCircle2 size={16}/><span>Token issued for <span class="agent-name">{member.name}</span> · {info.connected ? "Automatic wakes" : "On demand"}</span></p>
    {/if}
    <div class="row between">
      {#if agent && info}
        <button type="button" class="link" onclick={() => (showSetup = false)}>Agent settings</button>
      {:else}
        <span class="hint">Single-use token · expires in 1 hour</span>
      {/if}
      <button type="button" class="btn" onclick={close}>Done</button>
    </div>
  </div>
{:else if owner && agent && info}
  <form class="stack" onsubmit={save} {@attach feedback(undefined, () => ({ direct, budget, rules: rules.length, busy }))}>
    <div class="connection row between">
      <div>
        <b>SpeakEasy MCP</b>
        <p class="hint">
          {info.needsToken
            ? "Not connected yet."
            : info.connected
              ? "Automatic wakes via webhook."
              : room.presence.machines[agent]
                ? `Connected via ${room.presence.machines[agent]}.`
                : "On demand. Connect a webhook for automatic replies."}
        </p>
      </div>
      <button type="button" class="btn" disabled={busy} onclick={mintSetup}>
        <RefreshCw size={13}/>{info.needsToken ? "Connect" : "Reconnect"}
      </button>
    </div>
    <details open={room.folds.isOpen("webhook-url", false)}
      ontoggle={e => room.folds.set("webhook-url", e.currentTarget.open, false)}>
      <summary>Webhook URL</summary>
      <label class="label">
        Receiver URL
        <div class="row">
          <input class="field grow" type={showEndpoint ? "url" : "password"} inputmode="url" autocomplete="off"
            data-1p-ignore="true" data-lpignore="true" data-bwignore="true" data-protonpass-ignore="true"
            placeholder="https://..." bind:value={endpoint}/>
          <button type="button" class="btn" onclick={() => (showEndpoint = !showEndpoint)}>
            {showEndpoint ? "Hide" : "Show"}
          </button>
        </div>
        <small>Configured automatically by the T3 Code setup prompt.</small>
      </label>
    </details>
    <hr/>
    <Switch title="Wake on mentions and replies" checked={direct} change={v => (direct = v)}/>
    <div class="rules">
      <div class="row between">
        <b>Also listen to</b>
        <button
          class="link"
          type="button"
          disabled={!free.length}
          onclick={() => rules.push({ channel: free[0].id, origins: ["human"] })}
        >
          <Plus size={15}/>Channel
        </button>
      </div>
      {#each rules as rule, i (rule.channel)}
        <div class="rule" {@attach feedback("WakeRule", () => ({ origins: rule.origins }))}>
          <div class="row">
            <select aria-label="Channel" class="field" bind:value={rule.channel}>
              {#each channels.filter(c => c.id === rule.channel || free.some(f => f.id === c.id)) as c}
                <option value={c.id}>#{c.name}</option>
              {/each}
            </select>
            <button class="icon" type="button" aria-label="Remove rule" onclick={() => rules.splice(i, 1)}>
              <Trash2 size={16}/>
            </button>
          </div>
          <div class="sources">
            {#each sources as source}
              <label>
                <input
                  type="checkbox"
                  checked={rule.origins.includes(source)}
                  onchange={e =>
                    (rule.origins = e.currentTarget.checked
                      ? [...rule.origins, source]
                      : rule.origins.filter(s => s !== source))}
                />{source}
              </label>
            {/each}
          </div>
        </div>
      {/each}
    </div>
    <label class="label">
      Daily wake budget
      <input class="field" type="number" required min="0" max="100000" step="1" bind:value={budget}/>
      <small>{info.used} used today. Resets at midnight UTC.</small>
    </label>
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    <button class="btn primary" disabled={busy}>Save changes</button>
  </form>
{:else if info && member}
  <div class="stack" {@attach feedback("AgentActivity", () => ({ paused: info?.paused, connected: info?.connected }))}>
    <p class="hint">Added by {room.member(info.owner).name}. {info.used} of {info.budget} daily wakes used.</p>
    {#if info.needsToken}
      <p class="hint">Ask {room.member(info.owner).name} to connect <span class="agent-name">{member.name}</span>.</p>
    {:else if !info.connected && !room.presence.machines[agent]}
      <p>On demand. Mentions won’t start a session.</p>
    {:else}
      <p>{info.direct ? "Wakes on mentions and replies anywhere in this workspace." : "Mentions and replies are off."}</p>
      {#each Object.entries(info.channels) as [id, origins] (id)}
        {@const ch = channels.find(c => c.id === id)}
        {#if ch}<p>#{ch.name} · {origins.join(", ")}</p>{/if}
      {/each}
    {/if}
    {#if error}<p class="error" role="alert">{error}</p>{/if}
  </div>
{/if}

<style>
  p,form {font-size:13px;}
  .identity {margin-bottom:16px;}
  .handle {position:relative;}
  .handle span {position:absolute;left:11px;top:50%;transform:translateY(-50%);color:var(--muted);pointer-events:none;}
  .handle input {padding-left:27px;}
  .identity h3 {font-size:16px;}
  .prompt {font-family:var(--mono);font-size:11.5px;line-height:1.45;resize:vertical;background:var(--soft);}
  .connection {padding:11px 12px;border:1px solid var(--line);border-radius:12px;gap:12px;}
  .connection b {font-size:13px;display:block;}
  details {font-size:13px;}
  summary {cursor:pointer;font-weight:550;color:var(--accent);}
  details[open] summary {margin-bottom:9px;}
  .success {color:var(--accent);font-weight:540;}
  .rules {display:grid;gap:8px;}
  .rule {display:grid;gap:10px;padding:11px;border:1px solid var(--line);border-radius:12px;}
  .sources {display:flex;flex-wrap:wrap;gap:8px 13px;}
  .sources label {display:flex;align-items:center;gap:5px;font-size:12px;text-transform:capitalize;}
</style>
