<script lang="ts">
  import { untrack } from "svelte";
  import { feedback } from "@stefan.inc/feedback-engine/svelte";
  import { createQuery } from "@tanstack/svelte-query";
  import type { LinkPreview } from "@repo/shared";
  import { getCachedPreview, setCachedPreview } from "./cache.ts";
  import type { Room } from "./room.svelte.ts";

  let {
    room,
    href,
    anchors,
    fetchEnabled = true,
  }: {
    room: Room;
    href: string;
    anchors: HTMLAnchorElement[];
    fetchEnabled?: boolean;
  } = $props();
  const host = $derived(new URL(href).hostname.replace(/^www\./, ""));
  const cached = $derived(getCachedPreview(href));
  const hadInitial = untrack(() => cached.hit && !!cached.value);
  const query = createQuery(() => {
    const entry = cached;
    return {
      queryKey: ["preview", href],
      initialData: entry.hit ? entry.value : undefined,
      initialDataUpdatedAt: entry.hit ? entry.at : undefined,
      queryFn: async () => {
        const result = await room.call<LinkPreview | null>(
          `preview?url=${encodeURIComponent(href)}`,
          undefined,
          "GET",
          "default",
        );
        setCachedPreview(href, result);
        return result;
      },
      enabled: fetchEnabled,
      staleTime: 60 * 60 * 1000,
      gcTime: 24 * 60 * 60 * 1000,
      retry: false,
    };
  });
  const preview = $derived(query.data !== undefined ? query.data : cached.hit ? cached.value : undefined);
  const site = $derived(preview?.site);
  const source = $derived(site && !host.split(".").includes(site.toLowerCase()) && site.toLowerCase() !== host
    ? host + " · " + site : host);
  let failed = $state<string>();

  $effect(() => {
    if (!preview?.title) return;
    const saved = new Map<HTMLAnchorElement, { label: string; title: string }>();
    for (const link of anchors) {
      // Keep custom Markdown labels, including formatted text and linked images.
      const label = link.textContent;
      const url = /^www\./i.test(label) ? "http://" + label : label;
      if (link.childElementCount || !URL.canParse(url) || new URL(url).href !== href) continue;
      saved.set(link, { label, title: link.title });
      link.title ||= href;
      link.textContent = preview.title;
    }
    return () => {
      for (const [link, prev] of saved) {
        link.textContent = prev.label;
        link.title = prev.title;
      }
    };
  });
</script>

{#if preview}
  <a {href} class:animate={!hadInitial} target="_blank" rel="noopener noreferrer" title={href}
    {@attach feedback(undefined, () => ({ host, title: preview?.title }))}>
    {#if preview.image && preview.image !== failed}
      <img src={room.base + "/preview-image?url=" + encodeURIComponent(preview.image)}
        alt="" loading="lazy" onerror={() => failed = preview?.image}
        {@attach feedback("PreviewImage")}/>
    {/if}
    <span class="details">
      <span class="source">
        <span class="truncate">{source}</span>
        <span aria-hidden="true">↗</span>
      </span>
      {#if preview.title}<strong>{preview.title}</strong>{/if}
      {#if preview.description && preview.description !== preview.title}
        <span class="description">{preview.description}</span>
      {/if}
    </span>
  </a>
{/if}

<style>
  a {
    display: flex;
    min-width: 0;
    overflow: hidden;
    border: 1px solid var(--line);
    border-radius: 12px;
    color: var(--ink);
    background: var(--surface);
    box-shadow: var(--border-shadow);
    transition: border-color 150ms, background-color 150ms, translate 150ms var(--ease-settle);
  }
  a.animate { animation: reveal 160ms var(--ease-out-fast); }
  a:only-child { max-width: 510px; }
  a:is(:hover, :focus-visible) { border-color: var(--edge); background: var(--soft); translate: 0 -1px; }
  a:active { translate: 0 1px; }
  img { width: 32%; max-width: 164px; aspect-ratio: 1.4; object-fit: cover; min-height: 0; background: var(--soft); }
  .details { display: grid; align-content: center; gap: 5px; min-width: 0; flex: 1; padding: 12px 14px; }
  .source { display: flex; align-items: center; justify-content: space-between; gap: 6px; color: var(--muted); font-size: 12px; }
  strong, .description {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2; line-clamp: 2;
    overflow: hidden;
    overflow-wrap: anywhere;
    line-height: 1.4;
  }
  strong { font-size: 14px; letter-spacing: -.01em; }
  .description { color: var(--dim); font-size: 13px; }
  @container (width >= 440px) {
    a:not(:only-child) { flex-direction: column; }
    a:not(:only-child) img { width: 100%; max-width: none; aspect-ratio: 1.9; }
  }
  @container (width < 440px) {
    a:only-child { flex-direction: column; }
    a:only-child img { width: 100%; max-width: none; aspect-ratio: 1.9; }
    .details { padding: 10px 11px; }
    a:not(:only-child) strong { -webkit-line-clamp: 3; line-clamp: 3; }
  }
</style>
