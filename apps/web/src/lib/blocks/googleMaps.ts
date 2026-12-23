import type { Point } from "@repo/shared";

/** The few parts of Google's library the maps use. */
export type GoogleMap = {
  panTo(point: Point): void;
  panBy(x: number, y: number): void;
  setZoom(zoom: number): void;
  getZoom(): number | undefined;
  getBounds(): { contains(point: Point): boolean } | undefined;
  fitBounds(bounds: unknown, padding?: number | Record<string, number>): void;
  getDiv(): HTMLElement;
};
export type GoogleLibrary = {
  Map: new (node: HTMLElement, options: Record<string, unknown>) => GoogleMap;
  Polyline: new (options: Record<string, unknown>) => { setMap(map: GoogleMap | null): void; setOptions(options: Record<string, unknown>): void };
  LatLngBounds: new () => { extend(point: Point): void };
  OverlayView: new () => {
    setMap(map: GoogleMap | null): void;
    getPanes(): { overlayMouseTarget: HTMLElement } | null;
    getProjection(): { fromLatLngToDivPixel(point: unknown): { x: number; y: number } | null } | undefined;
  };
  LatLng: new (lat: number, lng: number) => unknown;
  event: { addListenerOnce(target: unknown, name: string, run: () => void): void; clearInstanceListeners(target: unknown): void };
  importLibrary(name: string): Promise<unknown>;
};

const key = __MAPS_KEY__;
let loading: Promise<GoogleLibrary> | undefined;
let refused = false;
const watchers = new Set<() => void>();

/** Google says a key doesn't fit this address only after it draws. The map then gives way to a plain list. */
export function onMapsRefused(run: () => void) {
  if (refused) run();
  watchers.add(run);
  return () => void watchers.delete(run);
}

/** Loads Google's maps once. Without a connection it fails, and the next map to show tries again. */
export function loadMaps(): Promise<GoogleLibrary> {
  if (refused) return Promise.reject(new Error("Maps are off."));
  return (loading ??= new Promise<GoogleLibrary>((resolve, reject) => {
    const scope = globalThis as unknown as Record<string, unknown> & { google?: { maps: GoogleLibrary } };
    const ready = async () => {
      const maps = scope.google!.maps;
      await Promise.all([maps.importLibrary("core"), maps.importLibrary("maps")]);
      return maps;
    };
    if (scope.google?.maps?.importLibrary) return void ready().then(resolve, reject);
    scope.gm_authFailure = () => {
      refused = true;
      for (const run of watchers) run();
    };
    scope.speakeasyMaps = () => void ready().then(resolve, reject);
    const script = document.createElement("script");
    script.async = true;
    script.src = `https://maps.googleapis.com/maps/api/js?${new URLSearchParams({ ...(key && { key }), v: "weekly", loading: "async", callback: "speakeasyMaps", language: "en" })}`;
    script.onerror = () => {
      script.remove();
      reject(new Error("Couldn’t load the map."));
    };
    document.head.append(script);
  }).catch(error => {
    loading = undefined;
    throw error;
  }));
}
