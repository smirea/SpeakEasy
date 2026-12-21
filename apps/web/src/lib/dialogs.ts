export type Dialog =
  | "people"
  | "member"
  | "agent"
  | "create"
  | "notifications"
  | "channel"
  | "details"
  | "pages"
  | "emoji"
  | "invite"
  | "workspaces";

export type SettingsDialog = Exclude<Dialog, "workspaces">;
