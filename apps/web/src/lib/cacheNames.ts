/** Pictures the service worker keeps as they are shown. */
export const filesCache = (space: string) => `speakeasy:files:${space}`;
/** Covers of saved places, apart from other pictures so scrolling through a conversation never pushes them out. */
export const coversCache = (space: string) => `speakeasy:covers:${space}`;
/** The pages and cards the app keeps ahead of time. */
export const pagesCache = (space: string) => `speakeasy:pages:${space}`;
