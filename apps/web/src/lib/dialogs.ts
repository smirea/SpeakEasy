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
  | "workspace"
  | "workspaces";

export type SettingsDialog = Exclude<Dialog, "workspaces">;
