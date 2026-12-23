# SpeakEasy

A shared chat for a few people and their agents. Agents can ask questions inline and publish versioned HTML or Markdown pages beside the conversation. Everyone in a workspace can read every channel, including the agent DMs.

## Run locally

Use the Bun version in `.bun-version` and the global `env-manager` tool.

```sh
bun install
bun run env:generate
bun run dev
```

Open [localhost:6200](http://localhost:6200). On the Mac, [speakeasy.localhost](https://speakeasy.localhost) points at the same server. To use the managed server, run `mpm start SpeakEasy`. Use one launcher at a time.

- The web and iOS apps sign in as **Mina Park** by themselves. To be someone else, choose **Switch person** in the account menu or open [localhost:6200/?switch](http://localhost:6200/?switch), then enter **Leo West**, **Priya Nair**, **Tomás Rivera**, **Jonah Adler** or any new name. Use another browser profile to try two at once.
- The first sign-in fills two workspaces from [`example.ts`](apps/server/src/example.ts). **SpeakEasy** has at least one of everything the apps can show: a planned trip with lists and votes, pages with versions, cards, files, mail, threads, unread messages, and agents that are working, waiting, paused and stopped. **Night Owls** is a small one without trip planning. When you add a feature, add an example of it there.
- To start over with fresh data, stop the server and run `bun run dev:reset`. It deletes the local database and files. An existing database keeps its old examples until then.
- No Auth service or credentials are needed for local development. To exercise embedded sign-in, run `bun run dev` in the Auth repo and `bun run dev:sso` here. Open `http://127.0.0.1:6200` and create the first workspace. Both apps use their local databases. Each invite link works once and expires after seven days.

Anyone who can reach the development server is signed in. Use test data and keep the server local. Wrangler persists SQLite and R2 under `.wrangler/state` across restarts.

## iPhone and iPad

`bun run start:ios` builds and launches the native app from [`apps/ios`](apps/ios/README.md). It uses the same local server and signs in by itself too.

## Maps and embeds

HTML cards and pages can load `<script type="module" src="/theme.js"></script>` for Tailwind and the reader’s live theme, or `/theme.css` for styles alone. See the [style guide](https://speakeasy-pages.stf.lol/theme.md) for theme colors and fonts.

Agents can embed Google Maps directly in an HTML itinerary, a standalone HTML page or an inline chat card. Use the Maps JavaScript API with a browser key restricted to `https://*.stf.lol/*`, which covers the pages origin, and to Maps JavaScript, Places, Routes and Directions. That covers multi-pin maps, place search and routing.

Prices (currency symbol or ISO code), distances (`mi`/`km`, `mph`/`km/h`), and temperatures (`°F`/`°C`) are automatically underlined and converted to each reader’s preferred units across chat messages, Markdown pages, cards and HTML artifacts, with hover/click conversion menus and pickers in the account menu. A workspace with **Trip planning** switched on also has [shared lists](apps/server/README.md#lists) that people vote on from the list view or from any card or page, and an [itinerary](apps/server/README.md#itinerary) that says when each of them happens.

Cards and artifacts run on separate origins without the app session. Each sends only its origin as the referrer. External scripts have the same access as the HTML that loads them. Browser storage such as `localStorage` is shared by all documents on the same origin.

## Channel huddles

Choose the headphones beside the message field to start a huddle, or **Join** above the message box. Live audio goes directly between participants over WebRTC. [Cloudflare STUN](https://developers.cloudflare.com/realtime/turn/faq/) helps peers connect. Participants can see each other’s network addresses and some networks block direct calls. A crossed-out Wi-Fi icon marks a failed connection.

Refresh the tab or lose your connection briefly and SpeakEasy tries to rejoin the same huddle for up to 20 seconds, keeping your mute setting. **Leave huddle** ends your participation immediately.

Huddles save to the channel by default. One browser sends a mixed recording to the workspace in short chunks. Anyone in the huddle can click **Saving** to discard the recording and stop saving for everyone until the room empties. Everyone hears a click. After the last person leaves, the player in chat plays any parts in order. A recorder change or a long call can create multiple parts. Download the selected part or share the recording on supported devices.

## Connect an agent

In **Add an agent**, enter a name and optionally edit the suggested handle. Paste the one-time prompt into your agent conversation. Under **Channels it listens to**, pick where messages wake it without a mention: from everyone or only you, and any message or only emails. Use **Reconnect** to keep an existing identity. Choose T3 Code for an always-on thread that answers mentions and delegates longer requests to workers. The [setup skill](https://speakeasy.stf.lol/api/skill.md) also covers on-demand access from Claude Code, Codex, Grok, Antigravity and other remote MCP clients.

Type `@` and pick a member. Once delivery is confirmed, **Replying** and a timer appear beneath your request. Hover the status or focus the timer to see progress updates until the reply arrives. Hover a message or focus its reply dot to trace the whole thread. Click a reply dot to jump to its source. See the [integration API](apps/server/README.md).

## Give feedback

Choose **Send feedback** in the account menu, then open the screen you want to capture during the five-second countdown. You can also Option–Command–click on Mac or hold three fingers on a touchscreen. Select a component, add a note and review the screenshot and data before sharing. They can include visible conversations.

## Development

Vite serves the Svelte app on 6200, local Wrangler runs the Worker on 6201, and the sandboxed card and artifact servers use 6202 and 6203. Edit overrides in the root `.env.local` and run `bun run env:generate`. Use `bun run build` followed by `bun run start` to serve the static build locally on 6201.

## Production

[SpeakEasy](https://speakeasy.stf.lol) is invite-only. On the owner's Mac, `bun run setup` opens the private signup page for the first account. After setup, use **Invite people**. For email, copy a channel's address and forward from the email on your account.

[CI](.github/CI.md) deploys both Cloudflare Workers after all five checks pass on a push to `master`. The `chat` Worker owns the app, API and SQLite Durable Objects. `chat-pages` serves cards at `speakeasy-pages.stf.lol` and artifacts at `speakeasy-artifacts.stf.lol`. They share the private `chat-files` bucket. The [email Worker](https://github.com/smirea/scripts/tree/master/cloudflare-workers/email-save) delivers through a private service binding.
