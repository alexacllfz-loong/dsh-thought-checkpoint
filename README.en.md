# Thought checkpoint · dsh-thought-checkpoint

Stop a model at a genuine, unresolved fork **before** it commits to a judgment. Show the competing directions with their evidence and costs, let the user choose the direction, then continue reasoning.

It is not an “approve this next step?” dialog, and it is not a way to hand the work back to the user.

```text
Current common path: think → present a judgment and evidence → ask “what next?”
Thought checkpoint: research → encounter an unresolved fork → show the dispute and evidence without judging → user picks a direction → continue reasoning
```

When the model calls `thought_checkpoint`, DSH's native question card appears:

- a **思路校准** header and one neutral direction question;
- a Markdown context area with the shared premises, the core dispute and the key evidence;
- 2–4 genuinely viable directions, with each direction's **evidence** and **cost** in the scrollable Markdown area so the native option-description clamp does not hide the cost;
- free text for the user's own correction;
- **no preselected option and no Recommended label**.

The answer returns to the model as a tool result. Skip and close are never treated as a choice of any direction, and the plugin does not ask the same fork a second time in that turn.

## When it asks

Only when the model has already done the research it can do, at least two defensible directions lead to different conclusions, evaluations or lines of argument, and the evidence cannot decide which is appropriate. It should not ask about searchable facts, low-stakes ordinary choices, decisions the user has already made, permissions, or routine next-step/action-order choices. At most one checkpoint attempt is allowed per turn; it is consumed even when no answer UI is available.

## Install

Version 0.1.1 is not on npm yet. Install directly from GitHub:

```sh
dsh plugin --profile web add github:alexacllfz-loong/dsh-thought-checkpoint
```

Once the plugin has been accepted by the marketplace, search for “思路校准” or `dsh-thought-checkpoint` on the **Plugins** page. Tested with DSH 0.3.0-rc.4 and 0.4.0-rc.2 in the Web profile. An answer UI for `userQuestions` is required; without one, the tool reports that no direction was received instead of waiting forever.

## Limitations

- The pause happens at a model-step boundary via a tool call. The plugin does not intercept or parse private reasoning streams; it displays the model's curated decision brief.
- DSH does not allow a running subagent to ask the user directly. The tool tells a subagent to return the unresolved fork to its parent instead.
- Whether to ask is ultimately the model's judgment. The schema enforces evidence and cost fields, rejects recommended labels and surfaces skipped/cancelled outcomes explicitly; it cannot prove what the model privately considered.
- This version uses Chinese model-facing prompts, card labels and validation messages. The English locale metadata and README are provided for discovery only.
- No timer, no additional model calls, no telemetry and no network requests. This is not a replacement for permission approvals.

## License

MIT
