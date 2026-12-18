<script lang="ts">
  import { ArrowRight, LoaderCircle } from "@lucide/svelte";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { onMount } from "svelte";
  import type { Session } from "@repo/shared";
  import { account, errorText, request, saveAvatar } from "#lib/api.ts";
  import Mark from "./Mark.svelte";
  import ThemePicker from "./ThemePicker.svelte";
  import { theme, themes } from "./theme.svelte.ts";
  import AvatarEditor from "#lib/AvatarEditor.svelte";

  let {
    session,
    token,
    setup,
    failure,
    done,
    cancel,
  }: {
    session: Session;
    token: string;
    setup: string;
    failure: string;
    done: (session: Session, opened?: string) => Promise<void>;
    cancel: () => void;
  } = $props();
  let signingIn = $derived(!session.setup && !session.invite);
  let useLocal = $derived(!!session.local && !session.user);
  let workspace = $state("");
  let name = $state("");
  let avatar = $state("");
  let preparing = $state(false);
  let continueWithoutPhoto = $state<() => void>();
  let joining = $derived(!!session.invite && !!session.user);
  let expired = $derived(!!token && !session.invite);
  let signup = $derived(!useLocal && !signingIn && !joining);
  const simple = $derived(signingIn && !useLocal && !expired && !continueWithoutPhoto);
  const scene = $derived(themes.findIndex(item => item.id === theme.current.id));
  let error = $state("");
  const notice = $derived(session.invite ? "" : failure === "invite" ? "Open a workspace invitation to join SpeakEasy." :
    failure === "retry" ? "Sign-in didn’t finish. Try again or reopen your invitation." : "");
  let busy = $state(false);
  onMount(() => {
    const reset = () => { busy = false; };
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  });
  const locked = $derived(busy || preparing);

  async function finish(next: Session & { opened?: string }) {
    if (!avatar || !next.user) return done(next, next.opened);
    const space = next.opened ?? next.spaces[0].id;
    try {
      await saveAvatar(space, next.user.id, avatar);
    } catch {
      // The session is live and a one-time invitation may already be consumed.
      continueWithoutPhoto = () => done(next, next.opened);
      return;
    }
    await done(next, next.opened);
  }

  async function submit(e: SubmitEvent & { currentTarget: HTMLFormElement }) {
    e.preventDefault();
    if (locked) return;
    error = "";
    busy = true;
    try {
      if (useLocal) {
        const next = await account("local", { name, invite: token || undefined });
        await finish(next);
        busy = false;
        return;
      }
      if (joining) {
        await finish(await account("join", { invite: token }));
        return;
      }
      const { url } = await request<{ url: string }>("/api/account/start", {
        ...(token ? { invite: token } : session.setup ? { workspace, setup: setup || undefined } : {}),
        destination: failure ? "/" : location.pathname + location.search,
      });
      location.assign(url);
      return;
    } catch (err) {
      error = errorText(err);
      busy = false;
    }
  }
</script>

<main class="entry" class:simple {@attach feedback(undefined, () => ({ useLocal, signup, joining, expired, busy }))}>
  <div class="column">
    <div class="form-wrap" {@attach feedback("AccountForm", () => ({ preparing, error: !!error }))}>
      <div class="wordmark" role={simple ? "heading" : undefined} aria-level={simple ? 1 : undefined}>
        <Mark size={46}/>
        {#key theme.current.id}<span>SpeakEasy</span>{/key}
      </div>
      {#if continueWithoutPhoto}
        <h1>You’re signed in</h1>
        <p role="alert">Your photo couldn’t be saved. You can upload it again from <b>Your profile</b>.</p>
        <button class="btn primary" onclick={continueWithoutPhoto}>Enter workspace <ArrowRight size={18}/></button>
      {:else if expired}
        <h1>This invite is no longer valid</h1>
        <p>Ask someone in the workspace for a new link. Each invitation can be used once.</p>
        <button class="btn primary" onclick={cancel}>Go back <ArrowRight size={18}/></button>
      {:else}
        {#if !simple}
          <h1>{session.invite ? `Join ${session.invite.name}` : useLocal ? `Join ${session.local?.workspace}` : "Create your workspace"}</h1>
          {#if joining}
            <p>Join as {session.user!.name}{session.local ? "" : " (" + session.user!.email + ")"}.</p>
          {/if}
        {/if}
        <form onsubmit={submit}>
          {#if signup && !token}
            <label class="label">Workspace name<input class="field" required maxlength="60" autocomplete="organization" placeholder="e.g. Design Team" bind:value={workspace}/></label>
          {/if}
          {#if useLocal}
            <div class="row identity">
              <AvatarEditor bind:avatar bind:busy={preparing} bind:error disabled={busy}/>
              <label class="label grow">Your name<input class="field" required maxlength="60" autocomplete="name" placeholder="Enter a name" bind:value={name}/></label>
            </div>
          {/if}
          {#if error || notice}<div class="error" role="alert">{error || notice}</div>{/if}
          <button type="submit" class="btn primary" disabled={locked}>
            {useLocal ? "Enter workspace" : joining ? "Join workspace" : signup ? "Continue" : "Sign in"}
            {#if busy}<LoaderCircle size={18} class="animate-spin"/>{:else}<ArrowRight size={18}/>{/if}
          </button>
          {#if useLocal && !token}
            <div class="people">
              Try as
              {#each session.local?.people ?? [] as person}
                <button class="btn" type="submit" formnovalidate disabled={locked} onclick={()=>name=person}>{person}</button>
              {/each}
            </div>
          {/if}
        </form>
        {#if joining}<button class="link" onclick={cancel}>Cancel</button>{/if}
      {/if}
      <ThemePicker slideshow busy={locked}/>
    </div>
  </div>
  <div class="scene" aria-hidden="true" {@attach feedback("WelcomeIllustration", () => ({ theme:theme.current.id }))}>
    {#each themes as item, index (item.id)}
      <img class:active={index===scene} class:previous={index===(scene+themes.length-1)%themes.length}
        src={`/themes/${item.id}.webp`} alt="" style:object-position={"center " + item.focus}
        fetchpriority={index===scene ? "high" : "low"}/>
    {/each}
  </div>
</main>

<style>
  .entry {
    display:grid; grid-template-columns:minmax(400px,42fr) 58fr; height:100dvh;
    padding:16px; background:var(--surface); color:var(--ink); transition:background-color 460ms, color 360ms;
  }
  .column { display:flex; overflow:auto; }
  .form-wrap { width:min(100%,414px); min-width:0; padding:32px 32px 42px; margin:auto; display:flex; flex-direction:column; gap:24px; }
  .wordmark { display:flex; align-items:center; gap:13px; font:700 34px/1.3 var(--display); letter-spacing:-.04em; }
  .wordmark span { animation:reveal 190ms var(--ease-out-fast); }
  .simple .wordmark { justify-content:center; margin-bottom:12px; font-size:clamp(34px,3vw,42px); }
  h1 { font:700 28px/1.2 var(--display); text-wrap:balance; overflow-wrap:anywhere; }
  p { color:var(--muted); margin-top:-12px; overflow-wrap:anywhere; }
  form { display:flex; flex-direction:column; gap:17px; }
  .identity { gap:16px; }
  .field { padding:11px 13px; transition:background-color 460ms, color 360ms, border-color 160ms; }
  .primary { min-height:50px; font-size:16px; gap:10px; transition:background-color 360ms, color 360ms, scale 155ms var(--ease-settle); }
  .primary:hover { transition-duration:150ms; }
  .people { display:flex; align-items:center; justify-content:center; flex-wrap:wrap; gap:8px; font-size:13px; color:var(--muted); }
  .people .btn { border-radius:20px; min-height:32px; padding:5px 12px; }
  .scene { position:relative; isolation:isolate; overflow:hidden; border-radius:24px; background:var(--side); }
  .scene img {
    position:absolute; inset:0; width:100%; height:100%; object-fit:cover; opacity:0;
    transform:translateX(10%) scale(1.04);
    transition:transform 680ms var(--ease-out-fast), opacity 500ms ease;
  }
  .scene .previous { transform:translateX(-8%) scale(1.04); transition-delay:0ms, 140ms; }
  .scene .active { z-index:1; opacity:1; transform:none; }
  @media(orientation:portrait), (max-width:650px) {
    .entry {
      display:flex; flex-direction:column; justify-content:space-evenly;
      padding:max(10px,env(safe-area-inset-top)) 10px max(12px,env(safe-area-inset-bottom));
      overflow:auto;
    }
    .column { flex:none; overflow:visible; }
    .scene { order:-1; flex:1; min-height:140px; max-height:132vw; border-radius:20px; }
    .form-wrap { padding:22px 16px 16px; gap:18px; }
    .wordmark { font-size:28px; justify-content:center; }
    .wordmark :global(svg) { width:36px; height:36px; }
    .simple .wordmark { margin-bottom:2px; font-size:32px; }
    h1 { font-size:23px; text-align:center; }
    p { text-align:center; }
    .primary { min-height:48px; }
    .field { font-size:16px; }
  }
  @media(max-height:520px) and (min-width:651px) {
    .entry { grid-template-columns:1fr 1fr; padding:10px; }
    .form-wrap { padding:14px 24px 22px; gap:16px; }
    .simple .wordmark { margin-bottom:0; }
  }
</style>
