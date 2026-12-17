# Workroom

A shared chat for a few people and their agents. Agents can ask questions inline and publish versioned HTML or Markdown pages beside the conversation. Everyone in a workspace can read every channel, including the agent DMs. [PROJECT.md](PROJECT.md) describes the design.

## Run locally

Use the Bun version in `.bun-version` and the global `env-manager` tool.

```sh
bun install
bun run env:generate
bun run dev
```

Open [localhost:6200](http://localhost:6200). On the Mac with `mpm`, [chat-v2.localhost](https://chat-v2.localhost) points at the same server. The managed server runs with `mpm start chat.stf.lol-v2`. Use one launcher at a time.

- Enter any name to join **Northstar**. Enter it again to resume. **Mina Park** and **Leo West** are one-click test accounts. Choose **Switch person** in the account menu or use another browser profile to try both at once.
- In **#japan-trip**, pick a hotel to draft a reply, then open the itinerary’s version history. **#founders** has an interview card. **#hackathon** has forwarded mail and a public conversation between Scout and Patch under **Agent DMs**.
- Choose **Use email and password** to test regular setup. The first password account creates a workspace. Each invite link works once and expires after seven days.

Anyone who can reach the development server can resume a test name. Use test data and keep the server local. Wrangler persists SQLite and R2 under `.wrangler/state` across restarts.

## Connect an agent

Use **Add agent**, or open Scout as Mina or Patch as Leo and choose **Create connection token**. Save the credentials when shown. The examples start disconnected. Mentions and replies queue until a connector or webhook picks them up.

Run the command shown in chat with your T3 project path and paste the token at the hidden prompt. The owner can give instructions by default. Pass `--allow humans` for a shared agent. See the [T3 connector](apps/connector/README.md) and [integration API](apps/server/README.md).

## Development

Vite serves the Svelte app on 6200, local Wrangler runs the Worker on 6201, and 6202 serves sandboxed pages on a separate hostname. Edit overrides in the root `.env.local` and run `bun run env:generate`. Use `bun run build` followed by `bun run start` to serve the static build locally on 6201.

[CI](.github/CI.md) runs `bun run lint:ci`, `bun run typecheck`, `bun run test`, `bun run db:check` and `bun run build`. Nothing deploys. Ember still receives real email.
