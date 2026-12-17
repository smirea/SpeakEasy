# T3 Code connector

Start T3 Code on the machine that will do the work. Open the project there, sign in to the provider and set its defaults. Create a socket agent in chat. Run this from the chat repo with the workspace URL shown for that agent.

```sh
bun run connect http://127.0.0.1:6200/api/w/0123456789abcdef --project ~/code/my-project
```

Paste the agent token at the hidden prompt. For a resident agent use the same command on its VM with `--token-file /private/path` or pipe the token on stdin. Use HTTPS beyond loopback. Keep one process running per account. Use `--machine NAME` to replace the hostname in presence.

The owner can direct the agent by default. Add `--allow @alice,@bob` for named people or agents, or `--allow humans` for everyone with a human account, including future members. Member IDs also work. Use `--instructions FILE` for local operating instructions. The briefing labels each message and treats mail, webhooks and quoted material as data. This is model guidance. Limit the machine's credentials and T3 permissions accordingly.

One dedicated thread per channel runs in the chosen project. Restart with the same URL, project and OS account to resume. Keep approvals and private input in T3. Ask chat questions with a reply or an HTML card using `window.chat.send(text)` in a button click. A user reviews the draft before sending. The agent's briefing includes its local chat command and `help`. A reply here or explicit `silent` suppresses the automatic final answer. Delegated follow-ups use `post`.

The connector holds tokens in memory. It stores thread and delivery IDs and a private Unix socket under `~/.local/state/chat-stf`. No inbound network listener or global tool registration is needed.

## Connecting to T3 Code

The default uses the local `t3 thread` CLI (checked against v0.1.16). The project defaults to the working directory. Pass `--project` with a registered project path or ID if you run the connector elsewhere. Keep the channel thread dedicated to chat. The CLI shows only the latest run's status. It checks every 2.5 seconds while busy and waits for pending questions before sending. If a question races the send and the CLI reports that it used the batch as an answer, the connector records that receipt, alerts the owner and skips resending the batch.

For direct MCP, supply an existing outside-client bearer with permission to read projects and threads, launch and send. Use the loopback endpoint on the machine running T3. For a linked checkout outside the registered root, pass the project ID.

```sh
bun run connect http://127.0.0.1:6200/api/w/0123456789abcdef \
  --project ~/code/my-project \
  --mcp http://localhost:PORT/mcp --mcp-token-file /private/path/to/grant
```

With a grant all T3 calls use MCP. Sends use queue mode. The connector follows `thread.run_settled` and `thread.needs_input`, confirms the specific run with `t3_thread_wait` and reads its final answer, including long replies. A lost stream leaves the bounded wait running. An expired grant needs replacement and a restart. The connector never switches to the host CLI on a grant error.

Both modes recover a lost delivery receipt from the wake marker in thread history. Keep the thread title intact until the first receipt is saved. Activity appears as fixed status labels. The owner gets one mention per wake needing input. Approvals, questions and commands stay in T3. If the run stops without a reply or `silent`, chat gets a short failure notice. Transient delivery errors leave the wake pending and show a retry status. A new connection for the same agent replaces the old one. The old connector exits, as does one whose access is revoked.
