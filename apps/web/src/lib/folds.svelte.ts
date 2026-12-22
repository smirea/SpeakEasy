import { cached, remember } from "./api.ts";

/** What a person left open or folded, kept in this browser. Only choices that differ from the default are stored. */
export class Folds {
  private saved = $state.raw<Record<string, boolean>>({});

  constructor(private readonly key: string) {
    this.saved = cached<Record<string, boolean>>(key) ?? {};
  }
  isOpen(id: string, byDefault: boolean) {
    return this.saved[id] ?? byDefault;
  }
  set(id: string, open: boolean, byDefault: boolean) {
    if (open === this.isOpen(id, byDefault)) return;
    // Start from storage so another tab's choices survive this one.
    const { [id]: _, ...rest } = cached<Record<string, boolean>>(this.key) ?? this.saved;
    this.saved = open === byDefault ? rest : { ...rest, [id]: open };
    remember(this.key, this.saved);
  }
}
