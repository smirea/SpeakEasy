<script lang="ts">
  import { ArrowRight, ArrowLeft, Building2, Check, LoaderCircle } from "@lucide/svelte";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { onMount, tick } from "svelte";
  import type { Session } from "@repo/shared";
  import { authOrigin, account, errorText, request, saveAvatar } from "#lib/api.ts";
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
  const simple = $derived(!joining && !expired && !continueWithoutPhoto);
  const embed = $derived(!session.local && !joining && !expired);
  let frame = $state<HTMLIFrameElement>();
  let ready = $state(false);
  let flow = $state<URL>();
  let layout = $state<{ height: number; arrow: number; creating: boolean; step: "email" | "password" | "name" | "photo" }>();
  let signature = $state<HTMLInputElement>();
  let error = $state("");
  const notice = $derived(session.invite ? "" : failure === "invite" ? "Open a workspace invitation to join SpeakEasy." :
    failure === "retry" ? "Sign-in didn’t finish. Try again or reopen your invitation." : "");
  let busy = $state(false);
  let viewportHeight = $state<number>();
  let viewportTop = $state(0);
  let keyboard = $state(false);
  onMount(() => {
    const viewport = window.visualViewport;
    const touch = matchMedia("(any-pointer:coarse)");
    let width = innerWidth;
    let fullHeight = innerHeight;
    function fit() {
      if (viewport && viewport.scale !== 1) return;
      // Safari shrinks the visual viewport. Android can resize the whole page.
      // Keep a baseline for this orientation and ignore small toolbar changes.
      if (innerWidth !== width) {
        width = innerWidth;
        fullHeight = innerHeight;
      }
      const height = viewport?.height ?? innerHeight;
      fullHeight = Math.max(fullHeight, innerHeight);
      keyboard = touch.matches && fullHeight - height > 120;
      viewportTop = viewport?.offsetTop ?? 0;
      viewportHeight = height;
    }
    fit();
    window.addEventListener("resize", fit);
    viewport?.addEventListener("resize", fit);
    viewport?.addEventListener("scroll", fit);
    if (matchMedia("(pointer:fine)").matches) signature?.focus({ preventScroll: true });
    const reset = () => { busy = false; };
    window.addEventListener("pageshow", reset);
    return () => {
      window.removeEventListener("resize", fit);
      viewport?.removeEventListener("resize", fit);
      viewport?.removeEventListener("scroll", fit);
      window.removeEventListener("pageshow", reset);
    };
  });
  const setupField = $derived(signup && !token && !layout);
  const frameHeight = $derived(layout?.height ?? (setupField ? 60 : 52));
  const photo = $derived(layout?.step === "photo");
  const actionLabel = $derived(useLocal ? "Enter workspace" : joining ? "Join workspace" :
    photo ? "Create account" : signup || layout?.step === "email" ? "Continue" : "Sign in");
  const locked = $derived(busy || preparing);

  function send(type: string, data: object = {}) {
    frame?.contentWindow?.postMessage({ type, ...data }, authOrigin);
  }

  $effect(() => {
    if (!ready) return;
    const root = document.documentElement;
    function syncTheme() {
      const styles = getComputedStyle(root);
      const color = (name: string) => styles.getPropertyValue("--" + name).trim();
      const portrait = themes.findIndex(item => item.id === root.dataset.theme);
      send("auth:theme", { portrait, dark: styles.colorScheme === "dark", colors: {
        text: color("ink"), muted: color("muted"), bg: color("soft"),
        border: color("edge"), accent: color("accent"), error: color("danger"),
      } });
    }
    syncTheme();
    const observer = new MutationObserver(syncTheme);
    observer.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  });

  $effect(() => {
    if (!flow || layout) return;
    const url = flow;
    if (ready) send("auth:start", { search: url.search });
    // Older deployments and blocked frames can still use the hosted page.
    const fallback = setTimeout(() => location.assign(url.href), 5000);
    return () => clearTimeout(fallback);
  });

  function receive({ source, origin, data }: MessageEvent) {
    if (!frame || source !== frame.contentWindow || origin !== authOrigin) return;
    if (data?.type === "auth:ready") ready = true;
    if (!flow) return;
    if (data?.type === "auth:unavailable") location.assign(flow.href);
    if (data?.type === "auth:layout") {
      if (!layout) {
        busy = false;
        void tick().then(() => send("auth:focus"));
      }
      layout = data;
    }
    if (layout && data?.type === "auth:busy") busy = data.busy;
    if (data?.type === "auth:complete") {
      const callback = new URL(data.url);
      if (callback.origin === location.origin && callback.pathname === "/api/account/callback" &&
          callback.searchParams.get("state") === flow.searchParams.get("state")) {
        flow = undefined;
        busy = true;
        location.replace(callback.href);
      }
    }
  }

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
    if (layout) return send("auth:submit");
    const field = e.currentTarget.querySelector<HTMLInputElement>("input:invalid");
    if (field) {
      error = field.validationMessage;
      field.focus();
      return;
    }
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
      flow = new URL(url);
    } catch (err) {
      error = errorText(err);
      busy = false;
    }
  }
</script>

<svelte:window onmessage={receive}/>

<main class="entry" class:immersive={simple} class:keyboard
  style:--visible-top={viewportTop+"px"}
  style:--visible-height={viewportHeight ? viewportHeight+"px" : undefined}
  {@attach feedback(undefined, () => ({ useLocal, signup, joining, expired, busy, keyboard }))}>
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
        {#if session.invite && joining}
          <h1>{session.invite.name}</h1>
          <p>Join as {session.user!.name}{session.local ? "" : " (" + session.user!.email + ")"}.</p>
        {/if}
        <form onsubmit={submit} novalidate oninput={()=>error=""} autocomplete={useLocal ? "off" : undefined}>
          {#if layout?.step && layout.step !== "email"}
            <button class="back" aria-label="Back" type="button" disabled={locked} onclick={()=>send("auth:back")}>
              <ArrowLeft size={21} strokeWidth={1.6}/>
            </button>
          {/if}
          {#if useLocal}
            <AvatarEditor bind:avatar bind:busy={preparing} bind:error disabled={busy}/>
          {/if}
          <div class="action" class:setupField class:signature={useLocal} class:embed class:photo
            class:open={!!layout} class:failed={!!error || (!!notice && !layout)}
            style:height={embed ? frameHeight + "px" : undefined}
            style:--arrow-top={(layout?.arrow ?? frameHeight / 2) + "px"}>
            {#if embed}
              <iframe bind:this={frame} src={authOrigin + "/embed"} title="Sign in to SpeakEasy"
                inert={!layout} referrerpolicy="no-referrer" style:height={frameHeight + "px"}
                {@attach feedback("SignInFields", () => ({ open: !!layout, creating: layout?.creating }))}></iframe>
            {/if}
            {#if setupField}
              <label class="workspace">
                <Building2 size={18} aria-hidden="true"/>
                <input aria-label="Workspace name" required maxlength="60" autocomplete="organization" disabled={busy} bind:value={workspace}/>
              </label>
            {/if}
            {#if useLocal}
              <div class="line">
                <input bind:this={signature} aria-label="Your name" required maxlength="60"
                  autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="go"
                  data-1p-ignore="true" data-lpignore="true" data-bwignore="true"
                  data-protonpass-ignore="true" data-form-type="other" bind:value={name}/>
              </div>
            {/if}
            <button type="submit" class="arrow" class:ready={!useLocal || !!name.trim()} disabled={locked}
              aria-label={actionLabel}>
              {#if busy && (!embed || layout)}<LoaderCircle size={24} class="animate-spin"/>{:else if photo}<Check size={27} strokeWidth={1.7}/>{:else}<ArrowRight size={32} strokeWidth={1.5}/>{/if}
            </button>
          </div>
          {#if error || (notice && !layout)}<div class="error" class:sr-only={simple} role="alert">{error || notice}</div>{/if}
        </form>
        {#if joining}<button class="link" onclick={cancel}>Cancel</button>{/if}
      {/if}
    </div>
    <ThemePicker slideshow busy={!embed && (locked || !!name || !!workspace || !!avatar)}/>
  </div>
  <div class="scene" aria-hidden="true" {@attach feedback("WelcomeIllustration", () => ({ theme:theme.current.id }))}>
    {#each themes as item, index (item.id)}
      <img class:active={index===theme.index} class:previous={index===(theme.index+themes.length-1)%themes.length}
        src={`/themes/${item.id}.webp`} alt="" style:object-position={"center " + item.focus}
        fetchpriority={index===theme.index ? "high" : "low"}/>
    {/each}
  </div>
</main>

<style>
  @font-face {
    font-family:Caveat;
    font-weight:400 700;
    font-display:swap;
    src:url("@fontsource-variable/caveat/files/caveat-latin-wght-normal.woff2") format("woff2");
  }
  .entry {
    display:grid; grid-template-columns:minmax(380px,42fr) 58fr; height:100dvh;
    padding:16px; background:var(--surface); color:var(--ink); transition:background-color 460ms, color 360ms;
  }
  .column {
    display:flex; flex-direction:column; overflow:auto; gap:20px;
    padding:0 clamp(18px,3.5vw,64px) max(8px,env(safe-area-inset-bottom));
  }
  .form-wrap {
    flex:none; width:min(100%,350px); margin:auto; display:flex; flex-direction:column;
    padding-block:clamp(20px,10dvh,100px) 20px; gap:24px; text-align:center;
  }
  .wordmark { display:flex; align-items:center; justify-content:center; gap:13px; font:700 clamp(34px,3vw,42px)/1.3 var(--display); letter-spacing:-.04em; }
  .wordmark span { animation:reveal 190ms var(--ease-out-fast); }
  h1 { font:700 28px/1.25 var(--display); text-wrap:balance; overflow-wrap:anywhere; }
  p { color:var(--muted); margin-top:-10px; overflow-wrap:anywhere; }
  form { display:flex; flex-direction:column; gap:22px; }
  .workspace { display:flex; align-items:center; gap:14px; color:var(--muted); width:100%; padding:0 62px 0 18px; }
  .workspace input {
    min-width:0; flex:1; height:40px; font-size:16px; border-bottom:1px solid var(--edge); color:var(--ink);
  }
  .workspace input:focus { outline:none; border-color:var(--accent); }
  .primary { min-height:50px; font-size:16px; gap:10px; }
  .action { display:flex; align-items:center; justify-content:center; }
  .embed { position:relative; isolation:isolate; transition:height 210ms var(--ease-out-fast); }
  .embed iframe {
    position:absolute; inset:0; width:100%; border:0; background:transparent; color-scheme:only light;
    opacity:0; translate:-12px 0; transition:opacity 160ms 50ms, translate 200ms var(--ease-out-fast) 30ms;
  }
  .embed:not(.open) iframe { pointer-events:none; }
  .embed.open iframe { opacity:1; translate:0; }
  .embed .arrow {
    position:absolute; left:50%; top:var(--arrow-top); translate:-50% -50%;
    transition:left 210ms var(--ease-out-fast), top 210ms var(--ease-out-fast),
      background-color 180ms, color 180ms, scale 170ms var(--ease-settle);
  }
  .embed.open .arrow, .setupField .arrow { left:calc(100% - 31px); }
  .immersive form { position:relative; }
  .immersive form:has(.back) .embed { margin-left:14px; }
  .back {
    position:absolute; top:50%; left:-22px; translate:0 -50%; z-index:2; width:44px; height:44px;
    display:grid; place-items:center; color:var(--muted); border-radius:50%;
    transition:color 160ms, background-color 160ms;
  }
  .back:hover { color:var(--ink); background:var(--hover); }
  .photo .arrow.ready { color:var(--accent-ink); background:var(--accent); }
  .embed .arrow:focus-visible { outline-offset:-3px; }
  .embed:not(.open) .arrow:disabled { opacity:1; cursor:progress; }
  .embed:not(.open) .arrow:disabled :global(svg) { animation:beckon 700ms ease-in-out infinite; }
  .signature { position:relative; width:min(calc(100% - 112px),236px); margin:auto; }
  .signature .arrow { position:absolute; left:calc(100% + 4px); }
  .line { position:relative; flex:1; min-width:0; }
  .line::before, .line::after {
    content:""; position:absolute; inset:auto 0 0; height:2px; border-radius:2px; pointer-events:none;
    background:var(--muted); opacity:.62; transition:background-color 280ms, opacity 160ms, scale 180ms var(--ease-out-fast);
  }
  .line::after { background:var(--accent); scale:0 1; opacity:1; }
  .line:focus-within::after { scale:1; }
  .line input {
    width:100%; min-width:0; padding:0 6px 4px; height:56px; outline:none; text-align:center;
    font:500 38px/1.25 Caveat, cursive; caret-color:var(--accent);
  }
  .arrow {
    width:52px; height:52px; display:grid; place-items:center; color:var(--muted);
    border-radius:50%; transition:color 180ms, background-color 180ms, scale 170ms var(--ease-settle);
  }
  .arrow.ready { color:var(--accent); }
  .failed .arrow { color:var(--danger); }
  .failed .workspace input { border-color:var(--danger); }
  .failed .line::after { background:var(--danger); }
  @media(prefers-reduced-motion:no-preference) {
    .failed .arrow { animation:shake 220ms ease-out; }
    @keyframes shake { 25% { transform:translateX(-4px); } 75% { transform:translateX(4px); } }
  }
  .arrow :global(svg) { transition:translate 180ms var(--ease-settle), transform 180ms var(--ease-settle); }
  .action:not(.photo) .arrow.ready:enabled :global(svg) { animation:beckon 340ms var(--ease-out-fast); }
  @keyframes beckon { 50% { transform:translateX(5px); } }
  .arrow:enabled:active { scale:.88; }
  @media(hover:hover) and (prefers-reduced-motion:no-preference) {
    .line:hover::before { opacity:1; scale:1.03 1; }
    .action:not(.photo) .arrow:enabled:hover:not(:active) { background:var(--accent-soft); color:var(--accent-strong); scale:1.06; }
    .action:not(.photo) .arrow:enabled:hover :global(svg) { translate:3px 0; }
  }
  .scene { position:relative; isolation:isolate; overflow:hidden; border-radius:24px; background:var(--side); }
  .scene img {
    position:absolute; inset:0; width:100%; height:100%; object-fit:cover; opacity:0;
    transform:translateX(10%) scale(1.04);
    transition:transform 680ms var(--ease-out-fast), opacity 500ms ease;
  }
  .scene .previous { transform:translateX(-8%) scale(1.04); transition-delay:0ms, 140ms; }
  .scene .active { z-index:1; opacity:1; transform:none; }
  @media(orientation:portrait), (max-width:650px), (max-height:520px) {
    .entry {
      display:flex; flex-direction:column; position:relative; padding:0;
      overflow:auto;
    }
    .column { flex:none; gap:0; overflow:visible; padding:0; }
    .scene { order:-1; flex:1 0 calc(82px + env(safe-area-inset-top)); border-radius:0; }
    .scene::after {
      content:""; position:absolute; inset:0; z-index:2;
      background:linear-gradient(#080510aa,transparent calc(132px + env(safe-area-inset-top)));
    }
    .form-wrap { width:min(100%,422px); padding:clamp(10px,2dvh,20px) min(6vw,28px); gap:12px; }
    .wordmark {
      position:absolute; inset:max(22px,calc(env(safe-area-inset-top) + 10px)) 0 auto; z-index:1;
      color:#fff9ef; font-size:30px; gap:10px; text-shadow:0 2px 12px #0007;
      --mark-light:#fff9ef; --mark-line:none; filter:drop-shadow(0 1px 4px #0004);
    }
    .wordmark :global(svg) { width:34px; height:34px; }
    h1 { font-size:23px; }
    form { gap:10px; }
    .line input { height:48px; font-size:32px; }

    .immersive {
      height:min(100dvh,var(--visible-height,100dvh));
      --logo-top:max(22px,calc(env(safe-area-inset-top) + 10px));
      display:grid; grid-template-rows:minmax(0,1fr) auto; grid-template-columns:100%; overflow:clip;
    }
    .immersive .column { display:contents; }
    .immersive .scene, .immersive .form-wrap { grid-area:1/1; min-height:0; }
    .immersive .scene::after {
      background:linear-gradient(#080510a8,transparent min(30%,calc(140px + env(safe-area-inset-top))),
        transparent 62%,#08051075);
    }
    .immersive .form-wrap {
      z-index:1; margin:auto auto 0; width:min(100%,440px);
      padding:0 clamp(18px,6vw,30px) clamp(18px,4dvh,44px);
    }
    /* Keep the field above the keyboard, but paint behind Safari's translucent controls. */
    .immersive.keyboard {
      top:var(--visible-top); height:100lvh; grid-template-rows:var(--visible-height) minmax(0,1fr);
    }
    .immersive.keyboard .scene { height:min(100lvh,calc(100% + 112px)); }
    .immersive.keyboard .form-wrap { padding-bottom:10px; }
    .immersive.keyboard :global(.choices) { visibility:hidden; }
    .immersive form { position:static; }
    .immersive form:has(.back) .embed { margin-left:0; }
    .immersive .wordmark { top:var(--logo-top); }
    .immersive .back:hover { background:#08051055; }
    .immersive .back {
      top:calc(var(--logo-top) + 19px); left:max(10px,env(safe-area-inset-left));
      color:#fff9ef; filter:drop-shadow(0 1px 3px #000a);
    }
    .embed::before, .signature {
      border-radius:32px; background:color-mix(in srgb,var(--surface) 54%,transparent);
      backdrop-filter:blur(9px) saturate(125%);
      box-shadow:inset 0 0 0 1px #ffffff38,0 4px 24px #0a04143d;
    }
    .signature { width:100%; padding:6px 62px 6px 22px; }
    .signature .arrow { left:auto; right:5px; }
    .embed::before {
      content:""; position:absolute; inset:0; margin:auto; width:52px; z-index:-1;
      transition:width 210ms var(--ease-out-fast),background-color 360ms,opacity 160ms;
    }
    .embed.open::before, .setupField::before { width:100%; }
    .embed.photo::before { opacity:0; }
    .photo .arrow { box-shadow:0 3px 15px #08051050; }
    .action.embed:not(.photo) .arrow:enabled:hover:not(:active) { background:transparent; color:var(--accent); }
  }
  @media(max-height:480px) {
    .immersive { --logo-top:max(8px,env(safe-area-inset-top)); }
    .immersive .form-wrap { padding-bottom:12px; }
  }
</style>
