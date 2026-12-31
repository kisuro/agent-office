---
name: agent-office
description: Report real task handoffs, waiting, rework and verified role outcomes to a configured Agent Office project. Use when explicitly asked to log a workflow to Agent Office. Never grant release authority or invent agent activity.
---

# Agent Office

Report only real events from the current task when the user explicitly requests reporting. Mentioning this skill does not start PIPELINE. Leave `AGENTS.md`, agent settings and repositories unchanged for monitoring.

## Before reporting

Use the absolute path to `bridge.py` confirmed by the owner. Run `python3 /path/to/bridge.py list` and match the working folder to the project. The output contains local paths and server addresses. Keep it private and avoid reading files containing secrets.

Skip the report and tell the user if the project is ambiguous, the key is missing, the task has no agreed ID or the environment blocks access.

## Sending a report

Pass arguments separately. Never interpolate raw text into a shell command.

```text
python3 /path/to/bridge.py report PROJECT_ID TICKET ROLE EVENT [TARGET]
```

Take `PROJECT_ID` from the first column of `list`. Use an agreed `TICKET` such as `DEMO-123` matching `[A-Z][A-Z0-9]{0,9}-[0-9]{1,9}`.

Allowed values for `ROLE` and `TARGET` are `orchestrator`, `analysis_plan`, `writer`, `designer`, `developer`, `reviewer`, `qa` and `release`. Use the agent’s actual role. The main session may report its own `start` and `done` events as `orchestrator` when performing that work.

| `EVENT` | When to report | `TARGET` |
| --- | --- | --- |
| `start` | The agent started or resumed a stage. | Omit |
| `waiting` | The agent is waiting for a response or another agent. | Role if known |
| `handoff` | The agent passed work to another agent. | Recipient role required |
| `fix` | The agent returned the task for corrections. | Recipient role required |
| `pass`, `fail` | A check produced an explicit result for a specific revision. | Omit |
| `done` | The agent completed a stage. | Omit |

Review and QA are independent. A pause alone gives no evidence of failure. `SubagentStop`, command completion and PR creation cannot establish PASS. Recheck the new revision after changes. For release, separately verify the SHA, CI and project requirements.

Avoid duplicating events an agent has already reported. Never send code, people’s names, tokens, task descriptions or logs. A successful command queues the report. Verify delivery in the office log under **Report**. Monitoring failures leave the task decision unchanged.

## Showing a goal in the local office

You can include one verifiable goal of up to 120 characters in public commentary or in the assignment when starting an agent. For example, put this on its own line: `Goal: Verify that customers can see only their own orders`. Update the goal when it changes.

Use only wording suitable for the user to see. Never copy the user’s prompt or include personal data, paths or secrets. Keep this text out of `bridge.py` and `/ingest`.
