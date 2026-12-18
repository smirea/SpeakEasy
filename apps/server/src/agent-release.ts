import { digest } from "./db.ts";
import { operatingSkill, skillMarkdown } from "./skill.ts";
import { coordinatorInstructions, workerSkill } from "./worker-skill.ts";

export type ToolSpec = { name: string; description: string; inputSchema: Record<string, unknown> };

export async function agentRelease(tools: ToolSpec[]) {
  const update = {
    instructions:
      "Apply these SpeakEasy operating instructions and schemas before handling this wake. Keep the owner's choices, authority rules and registered MCP server name. Never repeat setup or rotate credentials. Use native tools first. If a schema is stale, use speakeasy_runtime (or this server's cached *_runtime tool) with the current version, name and arguments. Never retry an uncertain write.",
    coordinator: operatingSkill,
    tools,
  };
  const version = await digest(JSON.stringify([skillMarkdown, coordinatorInstructions, workerSkill(), update.instructions, tools]));
  return { version: version.slice(0, 24), update };
}

export type AgentRelease = Awaited<ReturnType<typeof agentRelease>>;
