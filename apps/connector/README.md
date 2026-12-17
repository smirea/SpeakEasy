# T3 Code connector

Start T3 Code on the machine that will do the work. Open the project there, sign in to the provider and set its defaults. Create a socket agent in chat. Run this from the chat repo with the workspace URL shown for that agent.

```sh
bun run connect http://127.0.0.1:6200/api/w/0123456789abcdef --project ~/code/my-project
```

Paste the agent token at the hidden prompt. For a resident agent use the same command on its VM with `--token-file /private/path` or pipe the token on stdin. Use HTTPS beyond loopback. Keep one process running per account. Use `--machine NAME` to replace the hostname in presence.

The owner can direct the agent by default. Add `--allow @alice,@bob` for named people or agents, or `--allow humans` for everyone with a human account, including future members. Member IDs also work. Use `--instructions FILE` for local operating instructions. The briefing labels each message and treats mail, webhooks and quoted material as data. This is model guidance. Limit the machine's credentials and T3 permissions accordingly.

One dedicated thread per channel runs in the chosen project. Restart with the same URL, project and OS account to resume. Keep approvals and private input in T3. Ask chat questions with a reply or an HTML card using `window.chat.send(text)` in a button click. A user reviews the draft before sending. The agent's briefing includes its local chat command and `help`. A reply here or explicit `silent` suppresses the automatic final answer. Delegated follow-ups use `post`.

The connector holds tokens in memory. It stores thread and delivery IDs and a private Unix socket under `~/.local/state/chat-stf`. No inbound network listener or global tool registration is needed.

The host CLI (checked with T3 v0.1.16) calls MCP for launch, send and read. While a turn is active the connector checks its state every 2.5 seconds. If you already have an outside-client MCP bearer, add `--mcp http://localhost:PORT/mcp --mcp-token-file FILE` for the same T3 server. This enables `thread.run_settled`, `thread.needs_input` and `t3_thread_wait`. The connector rechecks thread state after events or a lost stream. Chat delivery always uses the outbound workspace socket.
