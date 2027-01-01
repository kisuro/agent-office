# Agent Office adapters

For a new integration, use the [event API v1](API.md). Each connection can report its own agents without rebuilding the entire map. The server combines the current participants from enabled connections with the desktop snapshot. Only the authenticated project owner can manage these connections.

The protocol below describes the existing bridge. Upgrade the server before sending extended snapshots. Older snapshots still work. Standalone Codex bridges retain the older field set. Desktop installations update the local server and collector together.

Collectors send two kinds of data to `POST /ingest`. `rows` appends events to the log. `snapshot` replaces only the bridge’s current snapshot. Separate local endpoints provide conversations and operation details to the owner.

See [events.schema.json](events.schema.json) for the payload format, `ingest` in [server.py](server.py) for field combinations and time limits, and [bridge.py](bridge.py) for a client implementation.

## Access and keys

| Credential | Permissions |
| --- | --- |
| User session | View and manage the user’s own projects through the web interface. |
| Device key | List unlinked projects in the account and obtain a key for a selected project through `/device/link`. |
| Project key | Write to `/ingest` for one project. One bridge key can be active per project alongside separate v1 connection keys. |

The server identifies the project by its key. Omit `user` and `project` from the payload. Collector keys cannot read the log.

Use HTTPS for code exchange and delivery. The local exception is `http://127.0.0.1:<port>`. Confirm the destination with the user before sending a secret. Disable redirects. Send JSON with `Content-Type: application/json` and `Content-Length`. The server rejects `Transfer-Encoding` and bodies larger than 65,536 bytes.

### One folder

1. Select **Single-use project code** in the interface. The code has the form `<origin>#<secret>` and expires in 10 minutes.
2. Send `{}` to `POST /exchange` with `Authorization: Bearer <secret>`. Omit the origin and `#` from the header.
3. Save `id`, `name` and the project key `token` from the response in secure local storage. The exchange invalidates the previous project key.

### One computer and multiple projects

From the profile, `POST /api/mac/pair` issues a code of the form `<origin>#mac-<secret>` valid for 10 minutes. Each account supports one linked computer. If an existing device key is still active, the exchange returns `409`.

1. Send `{}` to `POST /device/exchange`. Use only the secret after `#mac-` as the bearer token in `Authorization: Bearer <secret>`. The response contains the device key `token`.
2. Send `{}` to `POST /device/link` with the device key as the bearer token. The `projects` array lists the `id` and `name` of each available project.
3. After the user confirms the folder, repeat `POST /device/link` with `pid` set to the selected `id`. Store the returned `token` separately as the project key for `/ingest`. If the project is already linked, the server returns `409`.

`POST /api/mac/revoke` from the profile disconnects the computer and revokes active project keys issued through it. To revoke one project key, use `POST /api/projects/{pid}/revoke`.

### Local folder selection

Local setup endpoints require an owner connected directly to `127.0.0.1` without a proxy. Run the built-in collector with session discovery enabled. Requests to `POST /api/...` require a session, an `Origin` matching the server and `X-Office: 1`.

| Endpoint | Purpose |
| --- | --- |
| `GET /api/local/folders` | List Codex, OpenCode V2 and Claude Code folders with `id`, `name`, `path` and `office`. |
| `POST /api/local/projects` | Create a project and link `folder`. Optional `name` accepts up to 48 characters. For the Agent Office folder itself, create a project manually first. |
| `GET /api/projects/{pid}/diagnostics` | Check the path, matches and read errors. The response includes `previous` for an existing connection. |
| `POST /api/projects/{pid}/local` | Link a folder to an existing project. When replacing a connection, send `previous` from diagnostics alongside `folder`. |

Set `folder` to an `id` from the list or use `finder` for the system dialog when `picker=true`. On Windows and Linux the dialog requires Tk and a graphical session. The server rechecks the selection and rejects arbitrary paths supplied by the browser. On `409`, refresh diagnostics and ask the user to confirm the folder again.

## Event delivery

Use the **project key** in `Authorization: Bearer <token>`. A collector without snapshots can send this minimal heartbeat:

```json
{"rows":[]}
```

**This payload clears the previous bridge snapshot.** It does not affect v1 writers. If the collector tracks sessions, include a full `snapshot` in every request, even when `rows` is empty.

- Send at most 100 events per request. The built-in collector takes up to 80 queued records and shrinks the batch to fit 64 KiB. When nothing changes, it sends a heartbeat every 12 seconds.
- Express `stamp` in Unix seconds. For `eid`, encode 16 random bytes as 32 lowercase hexadecimal digits. Reuse the same `eid` on retries. The server deduplicates events within each project.
- Use 16 lowercase hexadecimal digits for each `session`, `actor` and `turn` alias. Use an empty string for `actor` or `turn` when there is no separate agent or turn. `session` is required.
- The server skips events older than seven days even when the request succeeds. It rejects the entire batch if an event is more than 300 seconds ahead of the server clock.
- On `200`, remove the submitted records from the queue. On network errors, keep them for retry. The built-in client waits 6 seconds after a typical error and 60 seconds after `403`. On `403`, check the address and project key.

Queue only normalized events. Keep raw requests, keys and connection codes out of logs.

### Sources for `rows`

| `source` | Events and constraints |
| --- | --- |
| `mac` | [Codex hooks](https://learn.chatgpt.com/docs/hooks): `SessionStart`, `UserPromptSubmit`, `SubagentStart`, `SubagentStop`, `Interrupt`, `Stop`, `SessionEnd`. Availability depends on the version and trusted handlers. Both `Subagent*` events require `actor`. For the others, leave `actor` empty and set `role=-1`. Only `UserPromptSubmit` may carry a ticket or workflow flag. |
| `stream` | [Codex CLI](https://github.com/openai/codex/releases/tag/rust-v0.175.0) JSONL read from standard input. The operator selects a project for each run. Set `role=-1`, leave `actor` and `ticket` empty and use `pipeline=0`. |
| `report` | A [manual report](skill/agent-office/SKILL.md) with a known role and a ticket such as `DEMO-123`. `handoff` and `fix` require `target`. For `waiting`, it is optional. A report alone never authorizes a release. |

Use `target=-1` when there is no recipient. This is the only permitted value for `mac` and `stream`. In `rows`, `pipeline` is an integer (`0` or `1`). In `snapshot.items`, it is a boolean.

## Event replay

On servers with Agent Replay, the authenticated project owner can use `GET /api/projects/{pid}/replay?start=…&end=…`. Send local midnight and the following midnight in the browser’s time zone as integer Unix seconds. The interval includes `start` and excludes `end`. It must span 23 to 25 hours and overlap the past seven days. Invalid parameters or cursors return `422`.

`rows` contains up to 1,000 log entries ordered by `stamp`, then `seq`, excluding `eid`, snapshots and local details. If `cursor` is non-null, repeat the request with the same bounds and the returned `cursor`. The first page fixes the server time `asOf` and maximum event sequence. Reload from the first page to see late arrivals or after a server restart.

Each request excludes events after `asOf` and events outside the current seven-day retention window. `partial=true` means the day is still in progress or its start is outside retention. Even when `partial=false`, the log contains only delivered events.

## Session snapshots

The server serves a snapshot for the current project key for 40 seconds after receipt. Snapshots add no log rows. Include `runtime`, `logs`, `hooks` and `items` (up to 60 participants). Optional `links` can hold up to 24 exchanges.

| `items[].source` | Allowed `status` | Requirement |
| --- | --- | --- |
| `runtime` | `active`, `approval`, `input`, `idle`, `systemError` | `snapshot.runtime=true` and a response from Codex. |
| `log` | `recent`, `uncertain`, `idle` | A local Codex, OpenCode V2 or Claude Code record. A recent signal alone cannot establish `active`. |
| `log` with `tool=claude` | Also `approval`, `input` | An explicit wait for permission or input. |

`items[].tool` identifies the client (`codex` by default, `opencode` or `claude`). It is separate from the evidence type in `source`. A desktop snapshot sets `truncated` if it omits participants. The combined feed can also set this flag when the map reaches 60 participants. API participants use `tool=api` and `source=api` on output only. Their aliases include the connection identity, so key rotation preserves history. The feed lists connections under `apiSources` separately from the bridge heartbeat.

The participant key is `actor` when present, otherwise `session`. The chat selector links subagents to parents through exact `actor` → `session` matches within the project. A new `turn` stays in the same chat. Preserve the original session and participant pair for operation history.

### Exchanges and waiting

Each `snapshot.links` entry contains `sender`, `receiver`, `kind` and `stamp`. Use two distinct participants from the same snapshot. Preserve direction even when both agents have the same role. Use `delegate` for an assignment, `send` for a message and `reply` for a confirmed result. Skip failed calls and ambiguous destinations. Arrows appear for 12 seconds from the original `stamp`.

When waiting for agents, set `action=agents`. List up to eight known snapshot participant keys in `waiting_for`. A wait request cannot confirm a reply. The server allows exchange timestamps up to 30 seconds ahead of its clock and `items[].stamp` and `workSince` up to 300 seconds ahead.

### Work time

`workSeconds` is the participant’s accumulated work time in this session. For work in progress, add `workSince`, the Unix timestamp in seconds from which additional time accrues. `workSince` requires `workSeconds`. While waiting or after completion, send only the accumulated total. If the start time is unknown, omit both fields.

### Token usage

Set `items[].tokenCount` to the participant’s total token usage as an integer from 0 to 99,999,999,999,999. Use `tokenPartial: true` for an incomplete count. Omit the count when usage is unknown. Each snapshot replaces the previous total.

For Codex, the collector uses the last valid `info.total_token_usage.total_tokens` from the session’s `token_count` events. For OpenCode V2, it sums `tokens` from `assistant` and `compaction` messages updated in the past 24 hours. When `total` is missing, it adds `input`, `output`, `reasoning`, `cache.read` and `cache.write`.

### Local cost history

The desktop bridge samples the local sources separately about every 15 seconds. The collector reads dated Codex counter changes and OpenCode V2 assistant and compaction messages. Recovery is limited to recently discoverable sessions and up to seven days of source data. The live `tokenCount` snapshot is unchanged. Hooks, CLI reports and cloud-only sessions cannot provide this breakdown. Keep cost rows, task descriptions and billing data out of `/ingest` and the event queue.

Only the signed-in desktop owner on a direct loopback connection can use these routes. HTTPS mode and standalone collectors do not expose them. Writes require the usual origin and `X-Office` headers.

- `GET /api/costs` returns the owner namespace, `now`, `details`, linked `projects`, `records`, current `rates`, last successful catalog update `updated` and `refreshFailed`. Times use Unix seconds. Records are scoped to each current project, root and device pairing.
- A row has source, project ID `pid`, opaque event, chat, task and agent IDs, role, time `stamp`, model, provider, billing, usage and an optional filtered description. An empty task ID means the link could not be established. A stable event ID replaces an earlier version within its binding and source. `limitsOnly` rows carry subscription windows without adding consumption.
- `input` excludes cache reads and writes. `read`, `write` and `output` are distinct components. `total` includes them. Unknown counts and costs are null. A partial interval or inconsistent component sum cannot be priced. A priced record has a USD estimate in either `cost` (API budget) or `referenceCost` (comparison only), plus `rateSource` and `rateStamp`. For display use `cost ?? referenceCost`. Keep subscription windows and billing unchanged.
- `POST /api/costs/rate` takes `provider`, `model` and at least one of `input`, `read`, `write`, `output` in USD per million tokens. Omitted or null prices remain unknown. Optional `confirmApi` defaults to false and applies only to unknown billing for this exact provider and model. Send just the provider, model and `remove: true` to stop overriding. Both operations return `{"ok":true}`.
- Automatic prices come from the public OpenRouter v1 models endpoint. Each catalog applies for up to 48 hours from download, unless replaced sooner. A failed refresh preserves the last valid catalog. OpenRouter API usage matches by exact model ID. Other providers match by exact `provider/model`, including already prefixed IDs. Cross-provider matches, subscriptions, unknown billing without confirmation and usage before the first download use `rateSource=reference`. The latter uses the first catalog and retains its actual download time.
- For long prompts, use the highest `tiers[].above` threshold strictly below the record's combined input, cache reads and writes. Each tier inherits unspecified base prices. Rolling aliases, dynamic routers, separate request fees, unsupported pricing conditions and missing prices for used components are excluded.

## Codex sessions

On Unix, the collector queries [Codex App Server](https://developers.openai.com/codex/app-server/) if `app-server-control/app-server-control.sock` is available under `CODEX_HOME`. It uses `thread/loaded/list` and `thread/read` with `includeTurns=false` without resuming sessions. The collector polls up to 256 loaded sessions. Another Codex process may have a different set of loaded sessions.

On Windows, macOS and Linux, the collector reads `session_meta`, `event_msg` and `response_item` from local logs. Windows discovery excludes network paths. The collector checks up to 512 recent rollout files from the past 24 hours. It reads up to 2 MiB from the end of each file for details and checks turn and wait boundaries from the beginning of the available file for work time. It defers an incomplete line until the next read.

When participant keys match, `runtime` takes precedence for status. A recent `log` entry can refine the action category. Log formats vary by client version. Never forward text, arguments, command results, `preview` or paths.

## Claude Code sessions

The [Claude adapter](claude_adapter.py) runs in the local desktop collector. It checks up to 512 recent JSONL files under `$CLAUDE_CONFIG_DIR/projects` (default `~/.claude/projects`), including nested `subagents/agent-*.jsonl` files. It reads complete records from the last 2 MiB of each file and considers the past 24 hours. Folder suggestions inspect main sessions among the 100 newest files. Session and participant IDs must match their file and working directory. Linked files are skipped.

[Optional hooks](README.md#claude-code-hooks) supplement the log. Agent Office copies the observer into `~/.local/share/agent-office-bridge/claude-observer` after confirmation. The adapter matches tool calls by ID. An explicit child ID and matching delegation can provide a filtered local assignment. A completed result can confirm a reply, but the result text stays hidden. A background launch does not confirm completion. The adapter does not reconstruct full conversations. After 180 seconds without fresh evidence, ongoing work becomes uncertain.

Token counts include recorded input, output, cache creation and cache reads, counted once per request ID or fallback message ID per participant. Without a transcript count, a completed agent hook may supply only its final request count. Both cases are marked partial. No OpenTelemetry setup is required. Claude Code’s internal log format varies between releases. The adapter has synthetic fixture coverage only. Check your installed version against [Claude Code’s hooks reference](https://code.claude.com/docs/en/hooks).

## OpenCode V2 sessions

The built-in collector on `127.0.0.1` opens SQLite with `mode=ro`. An absolute `OPENCODE_DB` path takes precedence. The fallback is `opencode/opencode.db` under `XDG_DATA_HOME` or `~/.local/share`. Codex collection continues if the database is inaccessible or the schema is incompatible. Standalone `bridge.py run` and HTTPS mode skip this database.

Folder discovery checks up to 100 recent unarchived sessions. For snapshots, the [OpenCode adapter](opencode_adapter.py) considers up to 512 unarchived sessions with `time_busy`, matches `session_v2.directory` to the project and resolves `parent_id` only within that project. OpenCode and Codex use separate aliases.

The collector checks up to 32 recent `assistant` messages per session and 32 `tool` parts per message. Operation categories reflect the latest turn. `time_idle` ends the turn if it is at least as recent as `time_busy`. Without a recorded end, a signal within 180 seconds yields `recent` and an older signal yields `uncertain`. Snapshots exclude signals older than 24 hours.

With local details enabled, the collector looks for assistant `text` parts with phase `commentary`. Unphased text qualifies only when a tool call follows it in the same message. The collector skips `synthetic` and `ignored` parts, reasoning and explicitly marked final answers. Operation history shows the available public text with credentials masked. If the filter hides an entire new comment, the old label disappears.

Work time over the past 24 hours combines overlapping `assistant` intervals in `session_message` from `time_created` to `data.time.completed`. The collector subtracts `question` intervals from `time.ran` to `time.completed` and converts milliseconds to seconds. An unfinished interval contributes an estimate only while the signal is recent. The collector never infers missing historical boundaries from neighboring events. Unmarked pauses may count toward the total.

Conversation rules for format 2.7.0:

- An assignment comes from `state.input.prompt` on a completed `subagent` call with a confirmed `state.metadata.sessionID`. Follow-ups also require a matching `state.input.sessionID`.
- A reply comes from a delivered `synthetic` message with `metadata.source=subagent`, `state=completed` and an exact `childID`. The collector hides the text if it cannot recognize the reply wrapper.
- On an owner request, the office rechecks both participants and reads messages from the past 24 hours. It extracts text from records up to 262,144 characters long and applies the local credential filter. User prompts, tool output, private reasoning and errors cannot supply conversation text.

## Local details

In `GET /api/projects/{pid}`, `detailMode` is `local`, `disabled` or `unavailable`. Only the owner with a valid local connection can access details. `OFFICE_PLAN_TITLES=0` disables them and closes the history and conversation endpoints.

The local owner can read agent messages and progress comments with paths, links, code, email addresses and long identifiers intact. [local_text.py](local_text.py) masks recognized passwords, keys and tokens before shortening labels. Credential detection is heuristic. Delivery status remains independent of the text. An encrypted envelope or a missing log cannot supply plaintext.

The collector holds details in process memory. The server includes them in the response when the connection, participant, `turn` and `stamp` match. For `active` and `recent`, possible fields include `assignment`, `step`, `progress`, `progressAt`, `activity`, `previous` and `dispatch`. A finished session may retain `chatLink`. Never include these fields in `/ingest`.

For the main Codex session, `sessionTitle` comes from the latest filtered `thread_name` in the last 2 MiB of `session_index.jsonl`. If the name is missing, the collector looks for the main agent’s first available public comment in the past 24 hours. OpenCode V2 uses the label `OpenCode`. The title covers the whole chat.

### Roles

When Codex omits the agent role and reports `source.subagent.other = "guardian"`, the local office displays **Guardian**. Work time and token usage each show one total for all Guardians in the current selection. The label stays in local details.

Indices 0 through 7 map in order to `orchestrator`, `analysis_plan`, `writer`, `designer`, `developer`, `reviewer`, `qa` and `release`. Use `-1` for an unknown role. The collector matches exact names with or without the `pipeline_` prefix and normalizes hyphens to underscores. Personal mappings live in `~/.local/share/agent-office-bridge/roles.json`. Never infer roles from conversation topics.

`folder.deskLabels` contains labels from [project role declarations](README.md#custom-agent-roles). The main desk is reserved. Additional profiles take available desks 1 through 7 in declaration order. Participants without a reserved desk use a generic character. Assigning a named project desk still requires an exact session profile. A filtered original `roleName` can accompany local details. API writers supply their own non-sensitive role slugs. Local labels and assignments stay out of the office database.

### Message delivery

`dispatch` contains `sender`, `recipients`, `status` (`pending`, `sent`, `failed`), the available masked `text` (up to 360 characters in a live caption) and, when applicable, `hidden` and `unresolved` flags. Match recipients by ID within the project or by an unambiguous name in the session. For `send_message`, `send_input` and `followup_task`, use only the explicit message.

Treat a send request as pending until you verify the matching call ID or completion of the interaction. Show an incoming entry only after confirmation.

### Local task maps

The built-in collector saves a separate owner-only map per observed root request. Scope includes the project, connected folder and device. The map uses the original session and member for history. Join by explicit source identities within the request. Never assign a step by time, role, shared label or ticket alone. Keep events with no known request in the activity log.

- `GET /api/projects/{pid}/missions?offset=0` returns up to 50 summaries ordered by descending request start time. Advance the offset by the number of `rows` while `more` is true. Each row has an opaque `id`, root `session`, `turn`, filtered `title`, `started`, latest `stamp`, `status`, `partial` and `version`. Times use Unix seconds.
- `GET /api/projects/{pid}/missions/{id}` adds flat `steps` and `events` arrays. A step has an optional parent link and members. An empty event `step` means the request is known but a specific step is unconfirmed. Linked messages are read on demand under the same access and filtering rules as conversations.
- Pass the last response’s `version` to the same URL on a subsequent request to allow `unchanged=true`. A detail version accounts for available message text. A list row’s version includes current labels. A matching live scan can supply local plan labels that the stricter archive filter omits. Treat `partial` as incomplete information.
- Both routes require local owner access, an active binding and enabled details. A missing map returns 404. If local history is unavailable, the client can use the existing event feed. Remote clients use only that feed. Keep map data out of `/ingest`, the shared database, Replay and the outgoing queue.

The local collector also checks for explicit plan updates and confirmed plan calls while scanning older turn boundaries before the 2 MiB tail. Other early events may still be missing. For an assignment without a plan, the detail endpoint builds a short label from the filtered delegation on demand. The label disappears when the message becomes unavailable.

The bridge archive expires records by source timestamp after seven days. Reading a map never extends its lifetime. A restart can restore saved steps even when the underlying chat files have disappeared. It cannot reconstruct missing events from stale agent state.

### Loop warnings

The local project response can add `loop` to an active or recent participant with matching local details. This field is absent from the ingested snapshot, event log, task archive and Replay. Turning off local details also disables detection.

- `level` is `yellow` after three attempts in 900 seconds or `red` after five consecutive matching failures. `kind` is `edit_check`, `command`, `read`, `search` or `tool`.
- `attempts` includes the first attempt. `sameErrorCount` counts consecutive confirmed matches. Missing diagnostics break the streak. A changed error starts a new series.
- `startedAt` and `lastAt` are Unix seconds at the start of the first attempt and end of the last. `durationSeconds` is the elapsed whole seconds.
- Optional `tokens` covers the session during that interval. Codex requires valid cumulative samples at both boundaries without a counter reset. OpenCode V2 requires complete usage for the messages in the interval. Partial or overlapping measurements omit the field.

For Codex, pair tool calls by ID within the participant's own turn. For OpenCode V2, use the session, busy period, message ID and part ordinal. Look for structured input, a terminal tool state and explicit start and completion times. An updated row alone does not establish completion. Detection depends on the fields present in the installed format and the bounded local history available to the collector.

Only compare matching actions. Do not combine missing arguments as if they were identical. Raw results, arguments and diagnostic fingerprints must stay out of the warning, outgoing queue and databases.

### Operation history

`GET /api/projects/{pid}/operations/{session}/{member}` accepts a session alias and participant key. Call IDs stay inside the collector. Each entry in `rows` has `stamp`, `label` and `kind` (`event`, `call`, `result`, `commentary`). Optional fields include `end`, `reply`, `code`, `outcome`, `added` and `removed`.

For a single-file edit, `added` and `removed` describe patch size. Use only an explicit operation status to determine whether the patch applied. For a completion without a matching call, use the event’s own data, including `changes`, `parsed_cmd` or `invocation`. Never match events by time proximity. With `reply=true`, `end` marks the tool reply time.

For `kind=commentary`, `label` contains the available public message with credentials masked. `progressAt` and `stamp` use Unix seconds. For Codex, use completed messages with an explicit `commentary` phase. Deduplicate `item_completed/AgentMessage` and `response_item/message` by message ID within a turn. Remove the previous label if the filter hides the new comment.

### Conversations

`GET /api/projects/{pid}/chat/{a}/{b}` accepts two participant keys in either order. [conversations.py](conversations.py) returns `rows` in chronological order. Message rows contain `stamp` in Unix seconds, `sender`, `kind` (`message` or `delegate`), `text`, `status` and `hidden`. `partial` flags unavailable data. Pass the returned `version` on subsequent requests. The server may return `unchanged=true` if nothing changed.

When Codex records only an encrypted message, both `dispatch` and the chat row have `encrypted=true` and empty `text`. `hidden` indicates filtering. Nearby `kind=commentary` rows may contain `sender`, `stamp` and `text` without a delivery status. These are public comments by participants on the same task within two minutes before or after the send. Timing alone cannot establish a connection to the message.

## Adding a source

For a new built-in bridge event type, add the source name to `KINDS`, validation rules to `ingest` and update the schema, filter and display in [web/app.js](web/app.js). Test retries, disconnections, project switching and access boundaries. Never label external telemetry as `mac`. A source that cannot distinguish turns cannot establish concurrent work.

Preserve the original language and message boundaries in conversations. Distinguish requests from confirmations. Leave exchanges without text empty. Never identify participants by character names, desk numbers or translated text.

Cursor and Gemini CLI have no built-in adapter yet. The following sources are still unsupported:

- [Cursor hooks](https://cursor.com/docs/agent/hooks). For `subagentStart` and `subagentStop`, check the installed version for `subagent_id`, `parent_conversation_id` and `subagent_type`. Show a separate signal if events cannot be matched. Exclude `task`, `summary`, paths and changed files. `completed` alone cannot establish PASS.
- [OpenCode streaming API](https://opencode.ai/docs/build/api). For versions with `event.subscribe`, verify the `GET /api/event` contract and `location` filtering in the installed version’s documentation. Events may be missing after a disconnect. Clear activity until you reconcile it with the current session state.
- Independent Codex cloud runs without local events. Availability of [managed cloud hooks](https://learn.chatgpt.com/docs/hooks) depends on administrator policy.

The office observes agents without controlling them or requesting GitHub permissions. Simulation sends no events.
