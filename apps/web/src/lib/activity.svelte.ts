import { getContext, setContext } from "svelte";
import { on } from "svelte/events";

const KEY = Symbol("active");

export type ActiveScope = () => boolean;

/**
 * Provide an active-state getter to descendants, automatically intersecting
 * with any enclosing active scope (workspace -> channel -> page).
 */
export function provideActive(own: ActiveScope): ActiveScope {
  const parent = getContext<ActiveScope | undefined>(KEY);
  const combined: ActiveScope = parent ? () => parent() && own() : own;
  setContext(KEY, combined);
  return combined;
}

/** Read whether the enclosing workspace/channel/page slot is currently active. */
export function useActive(): ActiveScope {
  return getContext<ActiveScope | undefined>(KEY) ?? (() => true);
}

/**
 * Attach a document/window listener only while the enclosing active scope is
 * active (and an optional extra predicate holds). Listeners detach automatically
 * whenever the slot becomes inactive.
 */
export function whenActive<K extends keyof DocumentEventMap>(
  target: Document,
  type: K,
  handler: (event: DocumentEventMap[K]) => void,
  options?: AddEventListenerOptions & { when?: () => boolean },
): void;
export function whenActive<K extends keyof WindowEventMap>(
  target: Window,
  type: K,
  handler: (event: WindowEventMap[K]) => void,
  options?: AddEventListenerOptions & { when?: () => boolean },
): void;
export function whenActive(
  target: EventTarget,
  type: string,
  handler: (event: Event) => void,
  options?: AddEventListenerOptions & { when?: () => boolean },
) {
  const isActive = useActive();
  const { when, ...listenerOptions } = options ?? {};
  $effect(() => {
    if (!isActive() || (when && !when())) return;
    return on(target, type, handler, listenerOptions);
  });
}
