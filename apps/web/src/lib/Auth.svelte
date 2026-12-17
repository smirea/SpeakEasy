<script lang="ts">
  import { ArrowRight, Eye, EyeOff, LoaderCircle } from "@lucide/svelte";
  import { untrack } from "svelte";
  import type { Session } from "@repo/shared";
  import { account, errorText } from "#lib/api.ts";

  let {
    session,
    token,
    setup,
    done,
    cancel,
  }: {
    session: Session;
    token: string;
    setup: string;
    done: (session: Session, opened?: string) => void;
    cancel: () => void;
  } = $props();
  let signingIn = $state(untrack(() => !session.setup && !session.invite));
  let useLocal = $state(untrack(() => !!session.local && !session.user));
  let workspace = $state("");
  let name = $state("");
  let email = $state("");
  let visible = $state(false);
  let joining = $derived(!!session.invite && !!session.user);
  let expired = $derived(!!token && !session.invite);
  let signup = $derived(!useLocal && !signingIn && !joining);
  let error = $state("");
  let busy = $state(false);
  async function submit(e: SubmitEvent & { currentTarget: HTMLFormElement }) {
    e.preventDefault();
    if (busy) return;
    error = "";
    busy = true;
    try {
      if (useLocal) {
        const next = await account("local", { name, invite: token || undefined });
        done(next, next.opened);
        return;
      }
      const password = new FormData(e.currentTarget).get("password");
      let next = joining
        ? undefined
        : signingIn
          ? await account("login", { email: email.trim(), password })
          : await account("signup", {
              email: email.trim(),
              name,
              password,
              ...(token ? { invite: token } : { workspace, setup: setup || undefined }),
            });
      if (token && !signup) next = await account("join", { invite: token });
      if (next) done(next, next.opened);
    } catch (err) {
      error = errorText(err);
    } finally {
      busy = false;
    }
  }
</script>

<div class="entry">
  <div class="column">
    <div class="form-wrap">
      <div class="wordmark"><img src="/mark.svg" width="37" height="37" alt=""/>Workroom</div>
      {#if expired}
        <h1>This invite is no longer valid</h1>
        <p>Ask someone in the workspace for a new link. Each invitation can be used once.</p>
        <button class="btn primary" onclick={cancel}>Go back <ArrowRight size={18}/></button>
      {:else}
        <h1>{session.invite ? `Join ${session.invite.name}` : useLocal ? `Join ${session.local?.workspace}` : signingIn ? "Welcome back" : "Create your workspace"}</h1>
        <p>{joining ? `Join as ${session.user!.name}${session.local ? "" : " ("+session.user!.email+")"}.` :
          useLocal ? "Enter a name to try the local workspace. Use the same name next time to pick up where you left off." :
          session.invite ? (signingIn ? "Sign in to accept this invitation." : "Create an account to accept your invitation.") :
          signingIn ? "Sign in to pick up where you left off." : "A shared space for you, your people, and your agents."}</p>
        <form onsubmit={submit}>
          {#if signup && !token}
            <label class="label">Workspace name<input class="field" required maxlength="60" autocomplete="organization" placeholder="e.g. Basecamp" bind:value={workspace}/></label>
          {/if}
          {#if signup || useLocal}
            <label class="label">Your name<input class="field" required maxlength="60" autocomplete="name" placeholder={useLocal ? "Enter a name" : "First and last name"} bind:value={name}/></label>
          {/if}
          {#if !joining && !useLocal}
            <label class="label">Email<input class="field" type="email" required maxlength="254" autocomplete="username" placeholder="you@example.com" bind:value={email}/></label>
            <label class="label">Password
              <span class="password">
                <input class="field" type={visible ? "text" : "password"} name="password" required minlength="8" maxlength="256" autocomplete={signup ? "new-password" : "current-password"} placeholder={signup ? "At least 8 characters" : "Enter your password"}/>
                <button class="icon" type="button" aria-label={visible ? "Hide password" : "Show password"} onclick={()=>visible=!visible}>
                  {#if visible}<EyeOff size={17}/>{:else}<Eye size={17}/>{/if}
                </button>
              </span>
            </label>
          {/if}
          {#if error}<div class="error" role="alert">{error}</div>{/if}
          <button type="submit" class="btn primary" disabled={busy}>
            {useLocal ? "Enter workspace" : token ? (signingIn ? "Sign in and join" : "Join workspace") : signup ? "Create workspace" : "Sign in"}
            {#if busy}<LoaderCircle size={18} class="animate-spin"/>{:else}<ArrowRight size={18}/>{/if}
          </button>
          {#if useLocal && !token}
            <div class="people">
              Try as
              {#each session.local?.people ?? [] as person}
                <button class="btn" type="submit" formnovalidate disabled={busy} onclick={()=>name=person}>{person}</button>
              {/each}
            </div>
          {/if}
        </form>
        <div class="foot">
          {#if joining}
            <button class="link" onclick={cancel}>Cancel</button>
          {:else if useLocal}
            <button class="link" onclick={()=>{useLocal=false;error="";}}>Use email and password</button>
          {:else if session.setup || token}
            {signingIn ? (token ? "New to Workroom?" : "Setting up for the first time?") : "Already have an account?"}
            <button class="link" onclick={() => { signingIn=!signingIn; error=""; }}>{signingIn ? "Create account" : "Sign in"}</button>
          {:else}
            New here? Ask a member for an invitation.
          {/if}
        </div>
        {#if session.local && !joining && !useLocal}
          <div class="foot"><button class="link" onclick={()=>{useLocal=true;error="";}}>Back to name-only access</button></div>
        {/if}
      {/if}
    </div>
  </div>
  <div class="scene" aria-hidden="true"></div>
</div>

<style>
  .entry { height: 100dvh; display: grid; grid-template-columns: minmax(485px, 1fr) 1fr; padding: 18px; }
  .column { overflow: auto; display: flex; }
  .form-wrap { width: min(100%, 432px); padding: 36px 24px; margin: auto; }
  .wordmark { display: flex; align-items: center; gap: 11px; font-size: 22px; letter-spacing: -.045em; font-weight: 720; margin-bottom: clamp(32px, 7vh, 68px); }
  h1 { font-size: clamp(26px, 2.25vw, 32px); font-weight: 660; letter-spacing: -.045em; text-wrap: balance; overflow-wrap: anywhere; }
  p { font-size: 14px; color: var(--muted); margin: 9px 0 30px; line-height: 1.55; overflow-wrap: anywhere; }
  form { display: flex; flex-direction: column; gap: 17px; }
  .field { padding: 11px 13px; }
  .password { position:relative; }
  .password .field { padding-right: 46px; }
  .password .icon { position:absolute; right: 6px; top: 50%; transform: translateY(-50%); color: var(--muted); }
  .primary { min-height: 45px; font-size: 14px; gap: 10px; margin-top: 8px; }
  .foot { font-size: 13px; color: var(--muted); display:flex; align-items:center; gap: 6px; justify-content:center; margin-top: 24px; }
  .people { display:flex; align-items:center; justify-content:center; flex-wrap:wrap; gap:8px; font-size:13px; color:var(--muted); }
  .people .btn { border-radius:20px; font-size:12px; min-height:30px; padding:5px 12px; }
  .scene { border-radius: 22px; background: #b8d6b3 url(/lake.svg) center / cover; }
  @media(max-width:850px) {
    .entry { grid-template-columns: 1fr; padding:0; overflow:auto; }
    .form-wrap { padding-block: 35px; }
    .scene { display:none; }
    .wordmark { margin-bottom: 32px; }
  }
  @media(max-height:690px) {
    .form-wrap { padding-block: 14px; }
    .wordmark { margin-bottom: 20px; }
    form { gap: 12px; }
    p { margin-bottom: 20px; }
  }
</style>
