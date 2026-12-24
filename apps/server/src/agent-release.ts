import { digest } from "./db.ts";
import { guide, guideTopics } from "./guide.ts";
import { operatingSkill, type WorkspaceFeatures } from "./skill.ts";
import { workerSkill } from "./worker-skill.ts";

export type ToolSpec = { name: string; description: string; inputSchema: Record<string, unknown> };

export async function agentRelease(tools: ToolSpec[], features: WorkspaceFeatures) {
  const update = {
    coordinator: operatingSkill(features),
    worker: workerSkill(features),
    tools,
  };
  // A guide isn't sent along, but changing one is still a change.
  const version = await digest(JSON.stringify([update, guideTopics(features).map(topic => guide(topic, features))]));
  return { version: version.slice(0, 24), update };
}

export type AgentRelease = Awaited<ReturnType<typeof agentRelease>>;
