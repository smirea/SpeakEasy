---
section: SpeakEasy
gc: agent-t3-worktree gc --repo .
teardown: agent-t3-worktree teardown
ship: pr-ship --merge
---

# Orchestrator

Read README.md for local scenarios, AGENTS.md for interaction and deployment rules, and apps/server/README.md for integration contracts.

- Group related work in apps/web/src/lib by conversation (messages, composer, reply lines), workspace navigation and settings, pages, or huddles. Keep changes to the same interaction together.
- Check for shared changes in Workspace.svelte, room.svelte.ts, theme and layout CSS, packages/shared, and the Worker API and SQLite store. Coordinate changes to agent behavior with the MCP and skill endpoints in apps/server/src.
- Feedback exports identify elements and source lines. Pass both the JSON and screenshot to the worker. Use apps/server/src/example.ts to match the capture to a local demo.

# Worker

Read AGENTS.md and the instructions in each affected package. For Svelte UI work follow .agents/skills/feedback-accessibility/SKILL.md.

Run bun run dev from the worktree root and use the local URL it prints. Choose Mina Park to enter SpeakEasy. Open #japan-trip for replies and itinerary pages, #founders for interview cards, or #hackathon for mail. Use Leo West in a second profile for multi-user checks.

Reproduce the reported interaction in the browser at the captured viewport and check affected desktop and phone layouts. For motion, try rapid repeated input and reduced motion. Check that hover and focus leave the layout steady.

Use .github/CI.md for checks. Run bun run db:check for database changes and bun run build for build changes. Master deploys the app and isolated pages after CI.
