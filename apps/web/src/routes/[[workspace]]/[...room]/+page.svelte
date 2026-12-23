<script lang="ts">
  import { onMount } from "svelte";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import type { Session } from "@repo/shared";
  import ManageWorkspaces from "#lib/ManageWorkspaces.svelte";
  import Mark from "#lib/Mark.svelte";
  import ErrorCard from "#lib/ErrorCard.svelte";
  import { extractErrorDetails } from "#lib/errorDetails.ts";
  import { identify, reportError } from "#lib/sentry.ts";
  import { isStaleChunkError, triggerStaleBuildReload } from "#lib/stale-build.ts";
  import { enroll } from "#lib/notifications.ts";
  import { dropSaved, forgetSpace } from "#lib/offline.ts";
  import { savedTheme, theme } from "#lib/theme.svelte.ts";
  import Auth from "#lib/Auth.svelte";
  import CreateWorkspace from "#lib/CreateWorkspace.svelte";
  import { account, artifactOrigin, cached, cardOrigin, errorText, forget, authOrigin, remember, request } from "#lib/api.ts";
  import { isMobileViewport, retainStableLru } from "#lib/cache.ts";

  let session = $state.raw<Session | null>(null);
  let token = $state("");
  let setup = $state("");
  let failure = $state("");
  let error = $state("");
  let managing = $state(false);
  let loaded = $state(false);
  let latestRequest = 0;
  let workspaceSlots = $state.raw<string[]>([]);
  const workspaceRecency: string[] = [];
  let workspaceUser = "";
  const space = $derived.by(() => {
    const spaces = session?.spaces ?? [];
    const slug = page.params.workspace?.normalize("NFKC").toLowerCase();
    if (slug) return spaces.find(item => item.slug === slug);
    // Bookmarks from before named routes carry the internal keys at the root.
    const legacy = page.url.searchParams.get("w");
    if (legacy) return spaces.find(item => item.id === legacy);
    const last = cached<string>("workspace");
    return spaces.find(item => item.id === last) ?? spaces[0];
  });
  const mountedWorkspaces = $derived.by(() => {
    const spaces = session?.spaces ?? [];
    const byId = new Map(spaces.map(item => [item.id, item]));
    const list: typeof spaces = [];
    for (const id of workspaceSlots) {
      const item = byId.get(id);
      if (item) list.push(item);
    }
    if (space && !list.some(item => item.id === space.id)) list.push(space);
    return list;
  });

  $effect.pre(() => {
    const userId = session?.user?.id ?? "";
    if (!userId || token || !space) {
      if (!userId || userId !== workspaceUser) {
        workspaceSlots = [];
        workspaceRecency.length = 0;
        workspaceUser = userId;
      }
      return;
    }
    if (userId !== workspaceUser) {
      workspaceSlots = [];
      workspaceRecency.length = 0;
      workspaceUser = userId;
    }
    const valid = new Set(session?.spaces.map(item => item.id) ?? []);
    const limit = isMobileViewport() ? 2 : 4;
    workspaceSlots = retainStableLru(workspaceSlots, workspaceRecency, space.id, limit, id => valid.has(id));
  });

  async function enter(next: Session, opened?: string) {
    const replace = !session?.user || !!token || !!setup;
    const target = next.spaces.find(item => item.id === opened);
    if (target) {
      // Keep the invite form mounted until the new route wins over any cached workspace.
      if (!replace) session = next;
      await goto(`/${encodeURIComponent(target.slug)}`, { replace });
    }
    token = "";
    setup = "";
    session = next;
    remember("session", next.user ? next : null);
  }
  /** Someone signed in themselves. A session that was only loaded may be one another tab is signing out of. */
  function signedIn(next: Session, opened?: string) {
    remember("switching", null);
    return enter(next, opened);
  }
  async function logout() {
    error = "";
    try {
      // Other tabs reload when this one signs out, and must not sign in again by themselves.
      if (session?.local) remember("switching", true);
      await account("logout", {});
      forget();
      await dropSaved().catch(() => {});
      location.replace("/");
    } catch (err) {
      error = errorText(err);
      throw err;
    }
  }
  function openLink(initial = false) {
    const url = new URL(location.href);
    const fragment = new URLSearchParams(url.hash.slice(1));
    const inviteToken = fragment.get("invite") ?? "";
    const setupToken = inviteToken ? "" : fragment.get("setup") ?? "";
    if (!initial && !inviteToken && !setupToken) return;
    token = inviteToken;
    setup = setupToken;
    failure = url.searchParams.get("signin") ?? "";
    if (token || setup) {
      session = null;
      loaded = false;
    }
    // Remove one-time credentials before Feedback can capture them. A network
    // retry uses the in-memory values without rereading the cleaned address.
    if (token || setup || url.searchParams.has("signin")) {
      if (token || setup) url.hash = "";
      url.searchParams.delete("signin");
      void goto(url, { replace: true, reset: false });
    }
    void load();
  }
  /** Drops what is kept of workspaces this person has left or lost. */
  function prune(previous: Session, next: Session) {
    for (const { id } of previous.spaces)
      if (!next.spaces.some(item => item.id === id)) forgetSpace(next.user!.id, id);
  }
  async function load() {
    const current = ++latestRequest;
    error = "";
    const previous = cached<Session>("session");
    if (!token && !setup && previous?.user && previous.spaces.every(s => s.slug)) enter(previous);
    try {
      const next = await request<Session>(
        "/api/account/session",
        undefined,
        "GET",
        token ? { "X-SpeakEasy-Invite": token } : setup ? { "X-SpeakEasy-Setup": setup } : {},
      );
      if (current !== latestRequest) return;
      if (!next.user || next.user.id !== previous?.user?.id) forget();
      else prune(previous, next);
      if (token || (setup && next.setup && !next.user)) session = next;
      // A development server has only names, so there is nothing to ask unless someone wants another one.
      else if (next.local && !next.user && !cached("switching")) {
        const local = await account("local", { name: next.local.person });
        if (current === latestRequest) await enter(local);
      }
      else await enter(next);
    } catch (err) {
      if (current === latestRequest && (!session || !space)) error = errorText(err);
    } finally {
      if (current === latestRequest) loaded = true;
    }
  }

  let profileRequest = 0;
  async function refreshProfile() {
    if (!session?.user || session.local || token || setup || document.hidden) return;
    const request = ++profileRequest;
    const id = session.user.id;
    const next = await account("session").catch(() => null);
    if (request !== profileRequest) return;
    if (next?.user?.id === id && session?.user?.id === id &&
        (next.user.name !== session.user.name || next.role !== session.role || JSON.stringify(next.spaces) !== JSON.stringify(session.spaces))) {
      prune(session, next);
      session = { ...session, user: next.user, role: next.role, spaces: next.spaces };
      remember("session", session);
    }
  }

  $effect(() => {
    if (loaded && session?.user && !token) void enroll(session.spaces);
  });

  $effect(() => {
    identify(session?.user ?? null);
  });

  $effect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme.current.id;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", getComputedStyle(root).getPropertyValue("--surface").trim());
  });

  let workspacePromise: Promise<typeof import("#lib/Workspace.svelte")> | undefined;
  function loadWorkspace() {
    return (workspacePromise ??= import("#lib/Workspace.svelte").catch(err => {
      workspacePromise = undefined;
      if (isStaleChunkError(err) && triggerStaleBuildReload()) {
        return new Promise<never>(() => {});
      }
      reportError(err, { phase: "workspace-import" });
      throw err;
    }));
  }

  onMount(() => {
    const csp = document.createElement("meta");
    csp.httpEquiv = "Content-Security-Policy";
    csp.content = `frame-src ${cardOrigin} ${artifactOrigin} ${authOrigin}/embed; object-src 'none'; base-uri 'none'`;
    document.head.appendChild(csp);
    function changed(e: StorageEvent) {
      if (e.key === null) {
        location.reload();
        return;
      }
      if (e.key === "speakeasy:theme") {
        theme.selected = savedTheme();
        theme.preview = null;
      }
      if (e.key === "speakeasy:session") {
        let nextId: string | undefined;
        try {
          nextId = e.newValue ? JSON.parse(e.newValue).user?.id : undefined;
        } catch {
          nextId = undefined;
        }
        if (!nextId || nextId !== session?.user?.id) location.reload();
      }
    }
    const onHash = () => openLink(false);
    window.addEventListener("storage", changed);
    window.addEventListener("hashchange", onHash);
    openLink(true);
    const timer = setInterval(refreshProfile, 120_000);
    return () => {
      clearInterval(timer);
      csp.remove();
      window.removeEventListener("storage", changed);
      window.removeEventListener("hashchange", onHash);
    };
  });
</script>

<svelte:document onvisibilitychange={refreshProfile}/>
<svelte:window onfocus={refreshProfile} ononline={()=>{if (error) void load();}}/>
<svelte:head><title>SpeakEasy</title><meta name="referrer" content="no-referrer"/></svelte:head>

{#if session && (token || !session.user)}
  {#key token || setup}<Auth {session} {token} {setup} {failure} done={signedIn} cancel={()=>enter(session!)}/>{/key}
{:else if session?.user && space}
  {#await loadWorkspace() then component}
    {#each mountedWorkspaces as item (item.id + ":" + session.user.id)}
      {@const isCurrent = item.id === space.id}
      <div class="workspace-slot" hidden={!isCurrent} inert={!isCurrent}>
        <component.default space={item} {session} active={isCurrent} {logout} switchSpace={enter}/>
      </div>
    {/each}
  {:catch loadError}
    <ErrorCard
      details={extractErrorDetails(loadError, location.href)}
      title={isStaleChunkError(loadError) ? "A new version of SpeakEasy is available" : "Couldn’t load SpeakEasy"}
    />
  {/await}
{:else}
  <main class="loading" {@attach feedback("Connecting", () => ({ loaded, error: !!error }))}>
    <Mark size={44} label="SpeakEasy"/>
    {#if error}
      <p class="error">{error}</p><button class="btn" onclick={load}>Try again</button>
    {:else if loaded && session?.user}
      {#if session.spaces.length}
        <p>This workspace is unavailable to your account.</p>
        <a class="btn" href="/">Open my workspace</a>
      {:else}
        <CreateWorkspace done={enter}/>
      {/if}
      {#if session.role === "stefan"}
        <button class="btn" onclick={()=>managing=true}>Manage workspaces</button>
        {#if managing}<ManageWorkspaces {session} close={()=>managing=false}/>{/if}
      {/if}
      <button class="link" onclick={() => void logout().catch(() => {})}>Sign out</button>
    {/if}
  </main>
{/if}

<style>
  .loading { display: grid; place-content: center; justify-items: center; height: 100dvh; gap: 16px; }
  .workspace-slot { width: 100%; height: 100dvh; }
</style>
