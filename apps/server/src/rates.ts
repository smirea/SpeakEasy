import type { Rates } from "@repo/shared";
import type { Store } from "./store.ts";

// European Central Bank reference rates, published once a working day. No key and nothing about the workspace is sent.
const source = "https://api.frankfurter.dev/v1/latest?base=USD";
const fresh = 12 * 3600_000;

export async function exchangeRates(store: Store, load: typeof fetch = fetch): Promise<Rates | null> {
  const saved = store.setting("rates");
  const cached: Rates | null = saved ? JSON.parse(saved) : null;
  if (cached && store.now() - cached.at < fresh) return cached;
  try {
    const response = await load(source, { signal: AbortSignal.timeout(5000) });
    const body = (await response.json()) as { rates?: Record<string, number> };
    if (response.ok && typeof body.rates?.EUR === "number") {
      const next: Rates = { base: "USD", rates: { USD: 1, ...body.rates }, at: store.now() };
      store.setSetting("rates", JSON.stringify(next));
      return next;
    }
  } catch (error) {
    console.error("Could not refresh exchange rates", error);
  }
  // Yesterday's rates beat none. Without any, prices show as entered.
  return cached;
}
