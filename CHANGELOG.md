# Changelog

## 0.1.1 — 2026-12-31

- Declare compatibility with DSH 0.4.0-rc.2 (`engines.dsh` now accepts `^0.3.0-rc.4 || ^0.4.0-rc.2`).
- Verified the tool still uses the same DSH services on 0.4.0-rc.2: `ctx.tools.register()`, `ctx.systemPrompt.section()`, `ctx.userQuestions.ask()` and `ctx.agents.turnBoundaryOf()`.
- No runtime code changes were needed.

## 0.1.0 — 2026-12-28

- First release.
- Add the `thought_checkpoint` tool for genuinely unresolved forks.
- Show a neutral Markdown brief, competing directions, evidence and costs in DSH's native question card.
- Put full evidence and cost in the scrollable detail instead of the two-line option description so the native card cannot clip the cost.
- Allow at most one checkpoint per turn, with a runtime guard and a non-blocking note on repeat calls.
- Reject option labels carrying a “recommended” marker so no answer is preselected.
- Handle skip, close, unavailable and subagent paths without treating silence as a choice.
