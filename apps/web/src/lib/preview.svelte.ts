import type { Message } from "@repo/shared";
import type { Room } from "./room.svelte.ts";

/** The message shown over the app because it arrived somewhere out of view. It can come from another open workspace. */
export const preview = $state<{ current: { room: Room; message: Message } | null }>({ current: null });
