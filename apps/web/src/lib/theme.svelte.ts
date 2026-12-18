import { cached, remember } from "./api.ts";

export const themes = [
  { id: "velvet", description: "Red jazz club", focus: "60%" },
  { id: "signal", description: "Blue mountain observatories", focus: "60%" },
  { id: "harbor", description: "Sunlit lighthouse", focus: "56%" },
  { id: "relay", description: "Green cocktail bar", focus: "46%" },
] as const;
type Theme = (typeof themes)[number];

export function savedTheme() {
  const id = cached<string>("theme");
  return themes.find(item => item.id === id) ?? themes[0];
}

// Rotation is temporary. Only an explicit choice follows you into the workspace.
export const theme = $state({
  selected: savedTheme(),
  preview: null as Theme | null,
  get index(): number {
    return themes.findIndex(item => item.id === this.current.id);
  },
  get current(): Theme {
    return this.preview ?? this.selected;
  },
});

export function chooseTheme(item: Theme) {
  theme.preview = null;
  theme.selected = item;
  remember("theme", item.id);
}
