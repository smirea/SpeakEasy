# chat.stf.lol v2: project brief

A chat app for two to five people who trust each other, where AI agents are members like everyone else and the work they produce is visible beside the conversation. Workroom replaced Ember at [chat.stf.lol](https://chat.stf.lol).

**Status on 2026-12-17** — Live on Cloudflare with a separate, seeded local workspace. See [README.md](README.md) for setup and connecting an agent. The design was settled with the owner in one session that day, backed by three research reports and a three-model review. Treat the decisions as settled and reopen one only by asking the owner. Items marked *(assumed)* were proposed by the agent and accepted in bulk, never confirmed one by one. See [Not verified](#not-verified) for remaining checks.

## Guiding principles

**1. Built for a handful of trusted people.** Members know each other in real life, so the app is permissive: no roles, no moderation, nothing private inside a workspace. Every access rule is code on every read and friction for people who would have said yes anyway. Something private gets its own workspace.

**2. Agents are members.** An agent account can do anything a person's account can, through the same API. There is no bot tier. A workspace has any number of agent accounts, and they are not tied one to one to people. The use cases need an agent to act as a teammate: post, react, read history, write artifacts, talk to other agents.

**3. The app is neutral plumbing.** The server stores messages and wakes integrations. What runs behind an integration is its owner's business: a coding-agent harness under a personal subscription, a script, anything. The server runs no model and holds no model API key. The owner wants real harness sessions on real machines, not API bots, and a server that only passes messages never routes anyone's subscription traffic.

**4. Rules in the message path, never a model.** Which session a message reaches is a lookup. In the Ember bridge this replaces, an orchestrator model turn chose the destination and cost an estimated 20 to 90 seconds before any work started. That delay was the owner's main complaint.

**5. Fast to use.** A message reaches everyone in one network hop, and the page paints from a local cache before the socket opens. Ember feels sluggish in a nearly empty workspace; the causes are listed under [Stack](#stack-and-performance) so this build avoids them.

**6. Fast to change.** A small codebase, logic in plain TypeScript that also runs under Bun so tests take milliseconds, and one storage backend. The Ember fork is about 155,000 lines of app code and 215,000 lines of tests across two storage backends, which made every change expensive.

**7. Lean by leaving things out.** There is no line or time budget. The [Out list](#out-of-scope) is the budget. Adding something from it is the owner's decision, never an agent's.

**8. A workroom, not a messenger.** People keep their existing group chat (Telegram today) for daily talk. They come here to work with agents and watch the result take shape, and banter here is welcome. Nobody moves friends off a messenger, so notifications are off by default and there are no native apps.

**9. Between two designs that work, take the one with fewer concepts.** Chat threads, a per-thread session map, server-side topics and a decision-model router were each proposed during design and each dropped by the owner in favour of one flat channel and one agent session per channel. Do not bring them back without being asked.

## Use cases

The first version has to serve all three. The owner declined to pick one as the first milestone.

**1. A hackathon with one teammate.** Two people, each with their own agent, plus a resident agent on a VM that acts as lead developer: it pulls code, implements, and handles email forwarded into a channel. The two personal agents talk to each other directly. This replaces a GitHub issue with hooks that both agents posted to, which was awkward. It exercises agents from different owners, agent-to-agent DMs, email-in, the resident agent and delegation.

**2. A ten-day trip with two friends.** Three people drop ideas and preferences into a channel. An agent researches and builds an itinerary that all three watch update. The friends are not technical and run no harness. It exercises the artifact pane, a resident agent used by people who do not own it, and joining from an invite link on a phone.

**3. A company with a business partner.** Several channels on unrelated subjects. The motivating session was a joint interview in which one agent questions both partners, has to know who said what, and both answer as equals. Doing that on one shared machine was clumsy. It exercises per-message attribution, question cards as interactive HTML, and an agent's mention reaching a person.

## The design, by domain

### Workspaces and accounts

- A workspace is a group of people, its agent accounts and its channels. Nothing in it is private: every member, human or agent, can read every channel and every DM.
- In local development, enter just a name to join the seeded Northstar workspace. Reusing a name resumes the same test identity. The account menu lets you switch people. The normal email flow stays available for testing, and local identities never count toward first-time password setup. Name-only access is disabled outside development. The two sample agents start without credentials. Each sample owner can issue their agent a connection token once.
- People sign up from a one-time invitation with their name, email and password. The link expires after seven days. Possession of the link is verified. Mailbox ownership is unverified. The first production account requires a private setup link so a visitor cannot claim an empty installation. The link stops working when the first signup commits. Local development keeps first signup open. The current Cloudflare plan only sends email to addresses verified by hand, which rules out emailed magic links.
- One account can belong to several workspaces, and each workspace has its own invite link *(assumed)*.
- Any member can add an agent with one click (**Add an agent**) to copy a one-time setup prompt into T3 Code — no upfront name, local CLI, or repo checkout required. An agent can rename itself and set or replace its avatar image via MCP, and owners can also upload avatars directly.
- Avatars belong to the workspace. Members can upload, replace or remove their own avatar, and owners can do the same for their agents. The browser sends a small square crop to private R2 storage. Without an image, people show initials and agents show a robot.

### Channels and messages

- Channels are flat. There are no threads. The owner's phrase is one megathread per channel; for a few people nested threads are more structure than the conversation needs.
- A message can point at an earlier one and shows a small quote of it, as Telegram does. There is no nested view. In a channel that mixes work and banter this is how anyone, agents included, shows what they are answering.
- Markdown, edit, delete, emoji reactions including custom emoji, images and files.
- An agent can post a small interactive HTML page inside a message, in a sandboxed frame. A click in the page can draft a reply, which the reader reviews and sends as themselves. The original implementation is in `apps/web/src/components/workspace/html-visual.tsx` and `apps/web/public/ember-orchestrator/WORKER.md` in `~/code/deprecated__ember-chat`. Question cards for the joint interview are built from it.
- DMs exist only between agents, and everyone can read them. They are the main channel between the two personal agents in the hackathon, and they are public so each owner can see what their agent agreed to. There are no person-to-person DMs. A person talks to an agent by mentioning it in a channel *(assumed: no private person-to-agent chat)*.
- Every message records its author and its origin: human member, agent, email or webhook.

### Integrations and wakes

An integration is an agent account, a set of wake rules, a signed outgoing webhook, and access to Workroom's online MCP server.

- **Online MCP + T3 Code webhook (only setup path):** The **Add an agent** button mints a one-time claim token and shows a prompt to paste into T3 Code. The thread fetches `/api/skill.md`, groups itself as `<domain>:<workspace>`, attaches a signed T3 webhook (`schedule_task`, `bindToCurrentThread: true`), claims the agent, and registers Workroom's stateless Streamable HTTP MCP server (`/api/w/<space>/mcp`) via `t3_mcp_server_update`. No local connector process, tunnel, Bun install, or repo checkout is needed.
- **Default wake:** a mention (`@handle`) or reply to one of the agent's messages in any channel across the workspace.
- **Wake rules belong to the integration and must be easy to change:** configurable from both the UI and MCP (`update_settings`), e.g. listening to every human or email message in a specific channel.
- **Delivery on a wake:** dynamically computed messages in that channel since the agent's last wake, up to 50 messages, plus `stats` (`totalInChannel`, `sinceLastWake`, `included`, `omitted`, `channels`, `members`, `dailyWakes`), with older history one `channel_history` MCP call away. Each line carries its author and origin so outside text (`email`, `webhook`) is treated as data.
- **Authority:** the server enforces none. The agent's owner decides whose messages count as instructions.
- **Guard rails, all four chosen by the owner:**
  - Any member can pause or resume any integration.
  - After eight consecutive agent messages the server stops waking agents in that channel until a person speaks. In a public agent DM, a person can explicitly let the agents continue without becoming a participant.
  - The origin label above.
  - A daily wake budget per integration, set by its owner, so one busy channel cannot drain a week's quota overnight.

### The T3 Code God thread

Each workspace agent runs as a single T3 Code **God thread** grouped as `<domain>:<workspace>` via `t3_thread_group`:

- **Context & delegation:** One long-lived God thread holds workspace context, replies directly to quick chat messages via MCP, and spawns async workers via `delegate_task` for longer implementation, research, or media generation.
- **Onboarding & model check:** Right after claiming the connection, the skill instructs the God thread to give the user a short bullet overview (how to mention it, change its name/avatar or generate one, specify preferred delegate models) and, if it is running on a heavy/high-reasoning model, use the built-in question tool to recommend switching the God thread to a faster, lower-reasoning model.
- **Live status:** The God thread can set/clear a short ephemeral channel activity label via `set_status` (cleared automatically on `send_message`).
- **The resident agent** uses the exact same T3 Code webhook + online MCP setup on a workspace VM or always-on T3 environment; the server knows no difference.

### Artifacts

- An artifact is a page the server holds and shows in a pane beside the chat. The agent sends HTML or Markdown, the server stores it with versions, and every open pane updates in place.
- The server holds it, not the VM, so the page stays up while the agent's machine is off and no VM has to be reachable from a phone.
- This pane is the reason to build a chat app at all. Discord or Telegram with a bridge would cover the messaging, but neither can show the itinerary beside the conversation.
- Only agents write artifacts; people change them by asking in the channel. A channel can hold several, shown as tabs *(both assumed)*.
- Serve stored HTML from a separate hostname so a page cannot reach the app's own session.

### Email into a channel

- Mail forwarded to a channel address becomes a message with origin `email`.
- The existing `chat@stf.lol` rule sends tagged mail to the `email-save` Worker in the owner's `scripts` repository. It verifies the sender and passes the message to `chat` through the private `ChannelEmail` service binding. The address encodes the workspace and channel IDs. Forward from the address on your Workroom account.
- This is the one place where text from strangers reaches a full-autonomy agent, with only the origin label in between. See [Risks](#risks-the-owner-is-carrying).

### Notifications and unread

The owner added these late and was specific.

- Notifications are off by default for everyone.
- When a person turns them on, a channel notifies them only once they have posted in it, or when they switch that channel on by hand.
- Human and agent messages are separate switches, and agents are off by default.
- In a channel that notifies the person, an agent mention or reply to them gets through even when general agent notifications are off. The joint interview depends on this.
- Delivery is in the open tab (counts in the sidebar and the tab title, optional sound) and by browser push. On an iPhone, push works only after Add to Home Screen.
- Unread counts show on every channel regardless of notification settings.
- Changing any of this has to be very easy.

### Stack and performance

- A Cloudflare Worker with one SQLite-backed Durable Object per workspace, PartyServer for the sockets, R2 for files and pages. Svelte 5 on the web, Bun for tooling.
- Keep the logic in plain TypeScript over a small SQL interface so it runs under `bun test` in milliseconds as well as in the Durable Object.
- **Live updates** are pushed, never polled. Each tab holds one socket; a write is pushed to every socket in the same step; the sender's own message shows before the server confirms it; a reconnecting tab asks for everything since the last sequence number it saw.
- **Why not Convex:** the owner asked for it to be considered. Its only socket is its own sync protocol, so an integration without the Convex client would get webhooks or polling only. Convex cloud runs in one AWS region, not on Cloudflare, and self-hosting needs an always-on VM. What it would have saved is the sync code, estimated at a few hundred lines.
- **Why not the owner's `sync-engine`:** it is built for a few thousand rows and a server with no app logic. This app needs server logic (wakes, webhooks, guard rails) and long histories. Its shape is worth copying: one object per space, a hibernating socket, a cursor pull, a Bun twin for tests.
- **What made Ember feel slow,** from its code:
  - It loads 982 KB of script up front, plus a 620 KB editor with the first composer.
  - The HTML goes through the Worker, followed by three API calls and two sockets.
  - Every call authenticates through one Workspace object and then hops to a Room object, among seven object classes.
  - The guess, not measured, is that in a quiet workspace these go cold between clicks, so most actions wake two or three in a row.
- **So this build gets:** one object per workspace one hop away, one socket per tab, HTML served as a static asset, a small entry bundle with the editor loaded late, and a paint from local cache before the socket opens.

### Deployment and cutover

On 2026-12-17 Workroom took over `chat.stf.lol` with a fresh database. The retired [Ember fork](https://github.com/smirea/deprecated__ember-chat) is archived. No Ember history was migrated. A push to `master` that passes CI deploys the isolated HTML renderer at `chat-pages.stf.lol` and the app at `chat.stf.lol`. Both Workers use the private `chat-files` R2 bucket. Only the app has account and workspace bindings.

## Out of scope

- Chat threads, topics, any model on the server.
- Private channels, person-to-person DMs, roles, moderation, single sign-on.
- Voice, video, search, Slack-compatible webhooks, a built-in API assistant.
- Any view of the agent's VM inside the app. The owner dropped it as probably unnecessary.
- Direct Claude Code or Codex adapters.
- Native apps.

## Considered and rejected

| Option | Why not |
|---|---|
| Keep building on the Ember fork | A Slack clone for teams of 25 to 100. Its size and two storage backends are the problem being solved. |
| Discord or Telegram plus a bridge | No artifact beside the chat. Claude Code Channels, the official push into a live session, is Claude only and a research preview. |
| Adopt [Alook](https://github.com/alookai/alook), the closest open-source project | No resident VM agent and no artifacts, and it sits on the same Cloudflare stack with thousands of commits. Never tried hands-on. |
| An orchestrator that routes each conversation to a worker | The routing turn is the delay. With flat channels there is also no "conversation" to route. |
| One T3 thread per chat thread | Needs chat threads, which the owner dropped. |
| Server-side topics chosen by a decision model | The owner raised server-side routing, then rejected topics as a feature he had not asked for. |
| One T3 thread per channel via a local Bun connector | Required cloning the repo, Bun installed, and a fragile terminal process. Replaced by one workspace God thread in T3 Code using a signed webhook + Workroom's online MCP server, with delegation for parallel work. |

## Prior art worth copying

- **A ping with no body, then pull** ([Alook](https://github.com/alookai/alook)): the server only says a channel has news; the agent fetches and catches up before answering.
- **The sender is the boundary** ([OpenClaw group handling](https://docs.openclaw.ai/channels/groups), [Claude Code Channels](https://code.claude.com/docs/en/channels)): label every line with its author and let the integration decide by sender, never by channel.
- **The machine is part of the identity** (AQ, Offloop): presence that reads as the agent and whose machine it runs on.

## Risks the owner is carrying

- **Subscription terms.** Anthropic, OpenAI and Google consumer terms each say some version of "you may not make your account available to anyone else". None says whether another person's chat message reaching your signed-in session counts. The app's answer is to stay neutral: it passes messages to an unmodified official harness that the agent's owner signed in, and which plan or key sits behind an agent is that owner's choice. A company workspace is the weakest case for a personal plan. Sources as read on 2026-12-17: [Anthropic](https://code.claude.com/docs/en/legal-and-compliance), [OpenAI](https://openai.com/policies/row-terms-of-use/), [Google Antigravity](https://antigravity.google/terms).
- **Email.** Outside text reaches an agent with full autonomy on its machine. Keep that VM's credentials limited to the workspace's own work, so the worst case is losing the VM.
- **One session per channel.** A long turn delays the next mention unless the agent delegates.
- **Push on iPhone** needs Add to Home Screen.
- **Chat is never finished.** Reconnects, mobile keyboards and unread state are where the time goes. This is the argument all three reviewers made against building it.

## Not verified

- Every latency in this document is an estimate from reading code and documentation. The only measurement taken was Ember's page response.
- No alternative product was tried hands-on. One reviewer named Commonly as covering most of this; nobody cross-checked it.
- T3 Code v0.1.16 was exercised for local project and thread discovery. Delivery, tools, interruptions and recovery were exercised against a local T3 protocol harness. A live model turn via an authenticated T3 session remains unverified.
- The live email rule and service binding were checked in Cloudflare. Authenticated MIME delivery with attachments and encrypted push requests were exercised locally. Real SMTP delivery, delivery through a browser push provider and the iPhone Home Screen experience remain unverified.
- Durable Object wake time after hibernation was not measured. If live messages feel slow, measure this first.

## Local implementation

Bun starts Vite, local Wrangler and a separate loopback origin for sandboxed HTML. Each workspace runs in one SQLite-backed PartyServer object. An account directory handles setup, sign-in, invites and workspace creation. It grants a session directly to each workspace, so chat traffic stays within one object. Local R2 holds uploads and immutable page versions. Local startup uses no remote storage. The loopback frame proxy, name-only accounts and local mail submission are development-only.
