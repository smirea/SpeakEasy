/** Pictures the service worker keeps as they are shown. */
export const filesCache = (space: string) => `speakeasy:files:${space}`;
/** The pages and cards the app keeps ahead of time. */
export const pagesCache = (space: string) => `speakeasy:pages:${space}`;
