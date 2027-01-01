# Agent Office

Watch Codex, OpenCode V2, Claude Code and [agents connected by API](API.md) in one virtual office. Click an agent to see what they did and when. Click an arrow to read the messages available between two agents. Agent Office observes activity and never assigns work.

[Quick start](#quick-start) · [Empty map](#if-the-map-is-empty) · [Reading the map](#reading-the-map) · [Privacy](#privacy) · [Updates](#updates) · [Adapters and API](ADAPTERS.md)

## Quick start

Install [Python 3.11 or newer](https://www.python.org/downloads/). Clone this repository or extract the source ZIP into its own folder, separate from the projects you want to watch. Run the launcher from the folder containing `start.py`.

| Desktop | Launcher | Terminal command |
| --- | --- | --- |
| Windows 10/11 | Double-click `start.bat` | `py -3 start.py` or `python start.py` |
| macOS | Double-click `start.command` | `python3 start.py` |
| Linux | Open a terminal | `python3 start.py` |

On Windows, enable the Python launcher or add Python to PATH. In the examples below, replace `python3` with `py -3` and `.venv/bin/python` with `.venv\Scripts\python.exe`. On macOS, run `chmod +x start.command` if the ZIP lost the executable bit. Debian and Ubuntu may need `python3-venv`. The optional folder picker on Windows and Linux needs Tk (`python3-tk` on Debian/Ubuntu) and a graphical session. You can still choose from recent folders without Tk.

1. Keep the terminal open. The first launch installs dependencies in `.venv` and opens your browser. If the browser stays closed, use the private setup link printed in the terminal. It expires in 30 minutes. Restart the office for a new link if you haven't registered yet.
2. Create an account. Use 3–48 letters (A–Z, a–z), digits or `._-` for the username and 12–256 characters for the password. There is no email password reset. The interface starts in English. You can select Russian at sign-in or switch languages with **EN ⇄ RU** in the office.
3. Click **＋ Add project** and choose the folder you opened in Codex, OpenCode or Claude Code. If it’s missing, open it in your client or select it manually. Check the path and click **Connect project**. If several clients use the same folder, add it once.
4. Start a task in your client. To explore with fictional data, open **Simulation**. Pause at step 5 of 13 and select **Chat · Eli ↔ Nora**. Simulation runs in the browser and leaves your project log untouched. Choose **Back to events** to return.

The server listens on `127.0.0.1:8787` by default. Press `Ctrl+C` in the terminal to stop the server and collector. Closing the tab leaves both running. To change ports, set `PORT` before launch and reconnect local projects. Run only one server per database.

### Which sessions appear?

Run the office under the same user and operating system as your client. Native Windows and WSL have separate profiles. For WSL sessions, follow the Linux instructions inside WSL.

| Source | What the office can see |
| --- | --- |
| Codex | Local logs under `CODEX_HOME` (default `~/.codex`). Discovery needs no hooks and excludes network shares on Windows. On Unix, the optional Codex control socket can confirm active turns, approval requests and waits for user input. A different Codex process may have a different set of loaded sessions. |
| OpenCode V2 | The desktop collector opens `~/.local/share/opencode/opencode.db` read-only. Set `XDG_DATA_HOME` or an absolute `OPENCODE_DB` before launch if needed. The office shows tool categories for the latest turn and confirmed exchanges between parent and child sessions. |
| Claude Code | The desktop collector reads JSONL files under `~/.claude/projects`. Set `CLAUDE_CONFIG_DIR` before launch if you use another configuration folder. [Optional hooks](#claude-code-hooks) provide additional signals. |
| Event API v1 | In **Connection → Sources**, add a named connection for each writer. Keep its write-only key private. [Send events](API.md) locally or explicitly enable HTTPS delivery through a trusted proxy. Each connection can report multiple agents. |
| Cloud-only sessions | Independent cloud runs need an adapter that sends events. Agent Office does not sign in to a cloud account to discover jobs. |

Only the owner connected directly to the local desktop office can read agent conversations and operation details. Keep setup links, keys, databases and logs private. See [Privacy](#privacy) and [Adapters and API](ADAPTERS.md) for details.

## If the map is empty

1. Choose **All chats** and **Clear filters**. For finished work, look for the title or short ID in the chat list. Select the chat to see its team, work time and activity log.
2. Open **Connection**. **Collector online** means the office is receiving data. As the local owner, check the folder path, matches in the past 24 hours and read errors.
3. If the path is wrong, choose **Change folder**. This keeps the project log, replaces the key and clears unsent events for the old folder. Similar names such as `Demo Shop` and `DemoShop` are only suggestions. Check each path when connecting several projects.
4. Check the user account, operating system and [source location](#which-sessions-appear). Set any path overrides before launch. For OpenCode V2 and Claude Code, use the desktop launcher on `127.0.0.1`. The collector skips symlinks, inaccessible databases and incompatible schemas. HTTPS mode and standalone `bridge.py run` skip discovery for both tools. For an API writer, check the last signal in **Sources**. A heartbeat confirms only that the connection is reachable.

## Reading the map

When a new task starts, the office selects its chat, clears the filters and opens **Work time** and **Token usage**. This also works for a new request in an existing chat. Progress updates and delegated tasks leave your selection in place. Choose **All chats** next to the project name to watch concurrent work. When an automatically selected chat finishes, the overview returns. CLI runs and manual reports appear in a separate group.

The summary below the map follows the chat and source filters. Clicking a role in **Team** filters only the log. **Clear filters** returns to the project overview.

The default theme is dark. Use the sun or moon to switch themes. Your browser remembers the theme and language. **Expand** fills the screen or browser window with the map. Select **Exit** or press `Esc` to return.

### Status and time

| Status | Meaning |
| --- | --- |
| Working | Codex confirmed an active turn or an API writer reported active work. An open chat with no active turn leaves the desk free. |
| Recent signal | The client recorded activity within the last three minutes without a recorded finish. The process may have stopped since then. |
| Status unknown | A long pause, incomplete log or format change may leave too little evidence to determine the status. |
| Waiting | The agent is waiting for input, approval or another agent. Look beside `Zzzz…` for the reason. |
| Collector offline | The office shows previously received events. If the browser loses contact with the server, it retries automatically. |

**Work time** and **Token usage** cover one chat, including earlier turns and nested agents. Both panels show the chat’s short ID. If **All chats** shows several chats, choose one next to the project name to see its totals.

**Work time** ranks roles by total time. Two agents working for ten minutes each contribute twenty minutes. Open an agent’s history for individual time. `≈` marks a running estimate, a dash means time is unavailable and **partial data** means some agents in the role lack timing data.

- **Codex:** The collector sums turns from the start of the available log, excluding gaps and recorded waits for agents, approval or user input.
- **OpenCode V2:** The collector totals assistant intervals over the past 24 hours, excluding gaps and explicit `question` waits. Unmarked pauses within an interval may count toward the total.
- **Claude Code and API agents:** Claude Code shows recorded work intervals when both endpoints are available. An API writer can report cumulative work time.
- **Hooks, CLI and reports:** The office uses start and stop events. Manual reports track time by role.

**Token usage** ranks roles by recorded tokens. The longest bar represents the highest total. Codex reports a session total. OpenCode V2 includes usage recorded in the past 24 hours, including cache reads and writes. Claude Code counts are partial. API writers can report full or partial totals. A dash means usage is unavailable.

### AI costs

The cost history covers Codex and OpenCode V2. Open **View costs** in the local desktop office to see usage by day, project, chat, task, model and agent. Each task includes the subagents that the source links to that request. Usage with no reliable task link still counts toward the known chat or project. Cache reads and writes appear separately when available. Coverage depends on the local files available during collection. Cloud-only sessions and missing records can leave gaps.

Set a daily token budget, a USD budget or both for all projects and for individual projects. The day follows local time. Alerts at 80% and 100% of a budget, unusual tasks and ten-minute spikes leave agents running. You can adjust the thresholds and change which completed tasks count as similar. Budgets, thresholds and comparison choices are saved in this browser.

**Estimated cost** includes the API equivalent of subscription usage. Agent Office matches the provider and model from each record to the [OpenRouter catalog](https://openrouter.ai/docs/guides/overview/models) and prices uncached input, cache reads, cache writes and output separately. For usage before the first download, it uses that first catalog as a reference. If a model has no matching price or counts are incomplete, the total includes only the records it can price. Choose **Group by → Models** to check coverage.

OpenRouter prices for other providers, subscriptions, unknown billing and records before the first catalog are for comparison only. They do not count toward API spending alerts or the USD budget. The remaining budget stays unknown when API spending is incomplete. Subscription limits appear separately when reported.

**Rates** use USD per million tokens. A manual rate takes priority until you remove it. Only confirm API billing if that provider and model use API billing whenever the source omits the payment method. A confirmed subscription remains separate. Rate changes apply to future usage.

While the local office is monitoring costs for connected projects, the server checks the public OpenRouter catalog daily and retries after five minutes if a check fails. It requests the same full catalog for everyone, without project details, model selections or account keys. OpenRouter receives a normal HTTPS request, including your network address. Set `OFFICE_COST_REFRESH=0` before launch to disable these requests.

### Finding an agent

The office assigns a fictional name based on the agent or main session ID. It stays the same across reloads and filter changes. Initials distinguish agents with the same name. Group numbers may change as agents join or leave. A main Codex session without a role appears as **Product owner**.

Agents with the same role get separate desks in a temporary room on the left. The last remaining agent returns to the main room. Empty rooms disappear.

Arrows show the direction of a delegation, message, reply or explicit report for up to 12 seconds. Two arcs indicate exchanges in both directions. Waiting or working at the same time creates no arrows. The round table seats two to four active participants from the discussion with the most recent exchange. Seats go to participants in the latest related exchanges.

An agent who finishes an assignment while the team is still working takes a break in the kitchen. It has 12 seats and extra tables for larger teams. A new assignment brings the agent back to a desk. Waiting or losing contact alone never sends an agent to the kitchen. Codex teams depend on the parent session and turn. Reports group teams by ticket.

When the task ends, the team leaves through the door at the bottom. The lights go out when the collector is online and the selected chat has no active work. Role and source filters leave the lighting unchanged. With reduced motion enabled at the system level, the map goes straight to the final state.

In Simulation, step 3 shows seven agents from different tools. Step 4 shows four developers at work. Step 5 shows ten agents at desks and one in the kitchen. Steps 6 and 10 show waiting.

## Loop Detector

A yellow warning appears above an agent after three attempts at the same action in 15 minutes. Red means five attempts in a row failed with the same identifiable error. An exit code alone is not enough for red. Open the agent card to see what repeated, how often and for how long. When available, the token count covers the whole session during that interval, including unrelated work.

The local collector checks Codex and OpenCode V2 records for repeated edits followed by the same check, commands, file reads, searches and tool calls. The detector skips known waits. A changed result or error starts a new series. A passing check ends it. When a result is missing, repeated calls with matching arguments can still trigger yellow. A warning is a reason to check on the agent. It never interrupts the work.

Switching activities, waiting or losing contact hides the warning. The next completed attempt in the same task counts earlier attempts still in the 15-minute window. A new task starts fresh. Missing or incomplete records can prevent detection.

Warnings appear only for the local owner with operation details enabled. The collector compares temporary fingerprints in memory. It does not send the fingerprints or warnings to a remote office, add them to the activity log or store them in Mission Control.

## Mission Control

Select **Task** beside **Activity log** to follow a request. On narrow screens the two controls appear below the office. Select a chat to see its current request and available history. In **All chats**, expand multiple tasks to compare them.

The tree shows available plan steps and confirmed assignments. A flat plan stays flat unless the source identifies a parent. Look under **Other task events** for activity linked to the request without a confirmed step. A reply or a stopped agent alone cannot establish that a step succeeded. When a plan is missing, the office can still show confirmed events.

Select a step with one known participant to see that agent’s history. Other steps open a card listing the available participants and evidence. Only messages linked to the step belong in its history. The full chat between two agents can include other requests and may have a shorter history than the map.

Local maps depend on records the collector can read. Codex can supply plans. OpenCode V2 can supply confirmed exchanges. Hooks, CLI runs and reports have less context. Remote viewers see only a simplified view based on existing events and snapshots.

## Agent history

Click a character, their label or their name in **Team**. You can also open history from the kitchen or the summary below the map. For a finished task, select its chat, then **Log → Sessions → History**. Clicking elsewhere on the session card filters the log.

History refreshes automatically and uses your browser’s time zone. Local history shows up to 100 available entries from the past 24 hours, newest first. At startup the collector reads the end of large Codex logs, so older operations may be missing.

OpenCode V2 shows tool categories and available progress comments for the latest turn. A recent comment may also appear above the character. Remote offices show the agent’s events from the shared feed and the last signal. Manual reports use the role and ticket to identify the history.

### Reading Codex entries

- **Agent message** shows the available public comment with recognized passwords, keys and tokens masked. Repeated entries with the same message ID within a turn appear once.
- The time on the left marks the event or operation start. A tool reply can arrive while the process is still running. An end time requires a separate completion event. The office calculates duration when call IDs match within a turn. If either boundary is missing, you see only the available information.
- A `sed` entry may show a line range. A single-file edit may show its type and lines added or removed. Exit codes appear when logged. The office marks edits as applied only after Codex confirms them.

The map shows a short phrase from recent public commentary. The agent card shows the message time beside the agent label and the last signal at the bottom. If commentary is missing or filtered out, the office may show a plan step, assignment or action. A team plan requires an exact match with the active parent session and turn. Waiting takes priority. **Last** refers to the previous operation.

A test command alone tells the office that tests are running. To explain why, add a separate line to public commentary or an assignment: `Goal: Verify that customers can see only their own orders`. The office shortens the label locally. History retains the original wording and action, such as `Tests · list.spec.ts`, when the filter allows them.

For a Codex chat title, the office checks the local index, then looks for the main agent’s first available public comment, a plan or an assignment. If none is available, it shows an untitled chat and the last signal time. OpenCode sessions show `OpenCode` beside the ID.

## Conversations and language

Click an arrow, select a pair below the map or open a chat beside a message in agent history. **Chat** appears above the desktop log or below the mobile map. Updates preserve your position while you read older messages. The tab remembers up to 16 recent pairs until you change projects, filters or modes, or reload the page.

Times include seconds. Simulation shows elapsed time since the start. Below the names, you can see the type, direction and time of the last exchange. An arrow may have no text. A confirmed send does not establish that the recipient read the message.

**Codex.** The office reads available logs for the pair from the start of each file, including entries beyond the last 100 operations. It searches up to 512 recent files modified in the past 24 hours. Deleted, archived or inaccessible files cannot supply messages. Errors and unconfirmed sends appear on the sender’s side. A confirmed message appears for both participants when the recipient is unambiguous.

If Codex saved only an encrypted message, the office labels it as encrypted. Public comments by the participants on the same task within two minutes before or after the send may appear separately with their own timestamps and count. The encrypted content remains unknown.

**OpenCode V2.** Open the conversation to see confirmed assignments, follow-ups and delivered replies between a parent session and a subagent over the past 24 hours. For a finished task, select the chat first.

**EN ⇄ RU** changes the interface language and character names. Messages retain their original language. Select **Translate** to translate between English and Russian. The office tries the browser’s built-in translator first. If unavailable, you can choose local Ollama with a language model already installed. The office selects the smallest suitable local model and excludes cloud models.

Translations may contain errors. Select **Original** to compare. If translation fails, the original stays visible. Switching projects resets translation. Translation leaves agent instructions unchanged.

## Agent Replay

In versions with **Agent Replay** next to **Simulation**, choose a date in your browser’s time zone. Replay opens paused at the first saved event. Select an event or drag the slider to pause and jump to it. Play at ×1, ×5 or ×20. Turn off **Skip gaps longer than 60 seconds** to watch the full intervals. **Back to live** reloads the project.

Replay covers all chats, including finished ones, regardless of live filters. It uses saved Codex hook, CLI, role report and API events. Claude Code hooks supply local signals only. Session snapshots, messages and operation details are unavailable. The server keeps seven days, so the oldest date and today can be incomplete. Reload the date to include late arrivals.

The summary counts the whole selection, including events you haven’t played yet. Failures are `fail` reports and CLI `error` or `turn.failed` events. Transfers include `handoff` and `fix` reports between different roles and each API delegation, send or reply. Ticket counts include only direct `fix` reports from Reviewer to Developer. QA returns are excluded. A report alone cannot establish that work resumed.

## Custom agent roles

The local office reads desk and team labels from a table in the project’s root `AGENTS.md`. Pair **Role** or **Stage** with **Profile** or **Native agent profile**. For example:

| Role | Profile |
| --- | --- |
| Frontend engineer | `pipeline_developer` |

Table labels take priority over profile names from `.codex/agents/*.toml` and `[agents.<name>]` in `.codex/config.toml`. Other desks and Simulation keep their standard labels.

To reserve desks after connecting your first project, create `~/.local/share/agent-office-bridge/roles.json` and restart the office. Map exact profile IDs to desk names. Keep this personal file out of Git.

```json
{"app_builder":"developer","proofreader":"reviewer","test_runner":"qa"}
```

The office recognizes `orchestrator`, `analysis_plan`, `writer`, `designer`, `developer`, `reviewer`, `qa` and `release`, with or without the `pipeline_` prefix. A participant without a standard role gets a generic character. The local office shows the original role when available. Two agents called `Explore` keep separate desks and histories. Check the badge on each character or open its card for the source name.

## Hooks, CLI and reports

### Claude Code hooks

Local log discovery works without hooks. To also capture signals such as permission requests and subagent starts, run `python3 bridge.py claude-hooks` in the Agent Office folder (`py -3 bridge.py claude-hooks` on Windows). Check the settings path, events and command before confirming. This requires a Claude Code version that supports command hooks with an `args` array. Use the same Python interpreter and configuration folder when you remove the hooks with `python3 bridge.py claude-hooks --remove`.

The handlers run globally and record metadata for connected local projects. They keep aliases, role labels, timestamps, action categories and available counts in `claude.sqlite3` in the bridge directory. Each new write prunes entries older than 24 hours. Uninstalling the hooks stops new writes. It leaves local metadata and settings backups on disk. See [Claude Code sessions](ADAPTERS.md#claude-code-sessions) for coverage and limits.

### Codex hooks

To log start and stop events, run `python3 bridge.py repair` after connecting a folder. Review and confirm the changes. Check command trust in **Settings → Hooks** or `/hooks`. Send a normal Codex request and look for `UserPromptSubmit` in the log. The same handlers work for subsequent projects.

If Codex warns about two hook sources, stop the office and run `python3 start.py --repair`. If `config.toml` contains handlers, the office moves its commands there and backs up the files it changes. It removes `hooks.json` if empty after migration. The warning may persist if both files contain third-party handlers or the format is unsupported. Keep other tools’ settings intact.

Hooks run globally and check the working folder before collecting data. Subfolders and linked Git worktrees are supported. A separate nested Git repository needs its own connection. Hooks need local storage access. Respect environment restrictions.

The `PIPELINE:` prefix at the start of a prompt marks a workflow run without assigning the orchestrator role to the main agent. With hooks alone, a desk clears on stop, interruption or session end, after 15 minutes from the start, or after 40 seconds without collector contact. Long runs may disappear before they finish.

### CLI stream

Check `codex exec --help` for `--json` support and, for cloud runs, `--cloud`. Append `| python3 /path/to/AgentOffice/bridge.py stream Catalog` to your JSONL command. Replace `Catalog` with the connected project name. In Bash and Zsh, `set -o pipefail` helps detect failures in the first process.

The original output stays in the terminal. The office receives an event type and run alias without a role assignment. The operator chooses the project. Independent runs in a separate cloud interface are invisible to this stream.

### Manual reports

When agreed, an agent or orchestrator can report a real event. For example, `python3 bridge.py report Catalog DEMO-123 qa fix developer` means QA returned the task to the developer for a correction. Never send sample events to a live log. Use `orchestrator start` and `orchestrator done` for the orchestrator’s own work.

A successful command queues the report. Check delivery under **Report** in the log. An agent stopping does not establish PASS. See the [Agent Office reporting instructions](skill/agent-office/SKILL.md).

## Privacy

To suggest folders, the office reads paths from the Codex state database, configuration and log headers, the local OpenCode V2 database and Claude Code session metadata. During observation, the collector checks session metadata and records for connected projects. Only the owner can see full paths during local setup.

| Access | Available data |
| --- | --- |
| Owner on `127.0.0.1` | Local chat and role names, operation details, comment excerpts and conversations between linked participants. |
| HTTPS, including Tailscale, or another user | Events and snapshots for connected projects. Local logs, conversations and operation details stay private. |
| `/v1/events` | Event metadata, participant aliases, measured totals and role labels. Connection names and role labels are visible in project history. Use non-sensitive names. |
| `/ingest` payload | Status, action categories, events, times and durations, aliases, participant links, role index, `PIPELINE` flag, ticket such as `DEMO-123` and internal IDs. |

The local owner can see paths, links, email addresses, code and identifiers in messages and status updates. Tool activity labels still use filenames without paths. Map labels use short excerpts. Open history or the agent chat for the available text. An assignment can appear for up to 15 minutes in the subagent’s first turn. Recent comments and operation details can appear for up to two minutes in the current turn. History has separate limits.

The collector keeps operation details in memory and reads conversations on demand. Mission Control saves filtered task maps locally for seven days. Message text, raw commands, tool output and paths stay out of the event queue and office database. Chat excludes user prompts and private reasoning. The local office masks recognizable passwords, keys and tokens with `[…]`. A message containing only credentials may have no visible text. Detection can miss secrets, especially unlabeled values. Check the screen before sharing it.

The desktop collector keeps cost history in a separate `costs.db` beside the office database. It retains dated usage for 30 days and filtered task descriptions for up to seven days. The local collector clears descriptions when launched with `OFFICE_PLAN_TITLES=0`. Numeric comparisons remain available. Historical prices and local rate settings stay on the device. Changing the folder or connection key disconnects the old cost history.

### Limiting collection

Set environment variables before launch. Examples for macOS and Linux:

| Command | Effect |
| --- | --- |
| `OFFICE_PLAN_TITLES=0 python3 start.py` | Disables reading and recording detailed task maps, project labels, conversations and detailed history. Session snapshots continue. |
| `OFFICE_SESSIONS=0 python3 start.py` | Disables session discovery and local folder suggestions. Existing hooks keep working. |
| `python3 start.py --server-only` | Starts the server without the built-in collector or local folder setup. |

In PowerShell, for example, run `$env:OFFICE_PLAN_TITLES='0'` followed by `py -3 start.py`. To restore the default in that terminal, stop the office, run `Remove-Item Env:OFFICE_PLAN_TITLES` and restart.

### Storage and disconnection

`~/.local/share/agent-office-bridge` holds folder connections with paths and keys, Codex configuration backups and the queue. The server database defaults to `~/.local/share/agent-office-server`. Override this with `OFFICE_DATA`. The application does not encrypt files on disk. Restrict access to the files and backups.

The local collector keeps filtered task and step labels, status, timestamps and participant links in `missions.sqlite3` in the bridge directory. It does not archive chat text. Each record expires seven days after the original event, even when you reopen the map. The running collector removes expired records. Older parts of long tasks may disappear. Deleting a project through the local office clears its saved maps. Revoking a connection blocks access to its maps.

The server keeps events for seven days and removes older records during database cleanup. The client prunes its queue when adding events. The live view retrieves up to 1,000 events and shows up to 100 after filtering. Replay loads up to 1,000 events per page. During normal operation, the browser polls every 2.3 seconds and the collector checks its queue every 1.5 seconds. An unreachable destination may delay other deliveries. Any client with a valid key can submit events for its project.

- To disconnect a specific API writer, use **Connection → Sources → Disconnect**. To stop the legacy collector for a project, choose **Connection → Revoke collector key**. Revoking the collector key or deleting the project also unlinks its local folder and clears its pending queue. The server event log remains available. Deleting the project removes its server log and leaves project files intact.
- To remove a local connection and its queue, run `python3 bridge.py forget Catalog`. For duplicate names, use the ID from `python3 bridge.py list`. The listing contains local paths and server addresses.
- To stop collection entirely, disconnect API writers, remove optional Claude Code hooks, revoke project keys, disconnect the computer in your profile and stop the collector. Run `python3 bridge.py remove` and confirm removal of all local connections, queued events and office hooks. Restart local Codex sessions. Server history and backups remain.

## Updates

For a manual update, stop the office and run these commands in a clone on `main`:

```sh
git pull --ff-only origin main
python3 start.py
```

For optional automatic checks, run `python3 start.py --auto-update`. The clone remembers this setting, including for double-click launches. It does not enable startup at login. To disable checks, stop the office and run `python3 start.py --no-auto-update`.

Enable updates only in a trusted GitHub clone using HTTPS or SSH. Code and dependencies from `main` run under your account. GitHub access must work without interactive sign-in.

While running, the office checks `origin/main` about once a minute. It skips updates if the origin URL or branch changes, local edits exist or history diverges. The local owner’s profile shows the version and update status.

Before installation, the office checks files, Python syntax and server and collector imports in a temporary folder. If Node is available, it also checks JavaScript syntax. It prepares new dependencies separately. Failed checks leave the current version in place. Git updates by fast-forward only. There is no automatic rollback after installation.

The server and collector restart on the same port. Once dialogs close, the tab reloads and restores the project and filters where available. Sign-in and connections persist. Updates leave Codex and working repositories untouched.

## Viewing the office on an iPhone with Tailscale

Connect projects locally first. HTTPS mode disables folder selection, local details and discovery of OpenCode V2 and Claude Code logs.

1. Join your Mac and iPhone to the same private [Tailscale network](https://tailscale.com/docs/features/tailscale-serve). Check that HTTPS is enabled and the phone can reach the Mac. Stop the office.
2. In the office folder, run `python3 start.py --private`. The launcher detects the Mac’s DNS name and prints a Serve command. Check that the HTTPS root on the Mac is free. Run the printed command in another terminal, usually `tailscale serve 8787`.
3. Open the printed HTTPS address in Safari on the iPhone and sign in. Keep both processes running and the Mac awake.

Do not use Funnel. Tailscale network rules govern access. The device name may appear in public certificate logs.

If detection fails, run `OFFICE_ORIGIN=https://your-mac.your-network.ts.net python3 start.py` with your actual DNS name and start Serve. The server checks `Host` and `Origin`. Use HTTPS in this mode.

Existing connections to `127.0.0.1` on the same port keep sending events. For new HTTPS codes, the collector needs access to the HTTPS address. Reconnect those folders when returning to local mode. Stop Serve and the office with `Ctrl+C`. Preserve other Tailscale settings.

## Self-hosting and multiple users

A separate server starts with an empty database. Each user has their own projects. The host administrator can access the database. For a small private group, restrict access through the network or a VPN.

### Docker Compose

1. Prepare a host with Docker Compose, a DNS name and free ports 80 and 443. [Caddy](Caddyfile) listens on these ports and can expose the site to the internet. Copy `.env.example` to `.env`, set permissions to `600` and set `OFFICE_HOST` to the domain without a protocol. Leave OAuth settings blank for password sign-in.
2. In the folder containing [compose.yaml](compose.yaml), run `docker compose up -d --build`, then `docker compose logs office`. Use the private link in the logs to create the owner account. Restrict log access.
3. Select **Invite user** in your profile. Share the link privately. It allows one registration within 30 minutes.

Preserve the `office-data` volume during updates. Pause writes or use the SQLite Backup API for backups. The server uses one Uvicorn process and SQLite. Sign-in rate limits apply within the process. Sessions expire after 12 hours. Keep the Uvicorn port off the public internet. Before public deployment, check TLS, proxy limits, backup recovery, access revocation and retention requirements.

### Connecting a computer

Create projects in the web interface. On the computer running Codex, prepare the environment in the Agent Office folder:

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
```

Select **Connect computer once** in your profile. The code expires in 10 minutes. Run these commands in order:

```sh
.venv/bin/python bridge.py account
.venv/bin/python bridge.py run
```

Paste the code when `account` prompts you, verify the server address and confirm the suggested folders. Leave `run` running. For a missing folder or a project added later, run `.venv/bin/python bridge.py link Inventory` in another terminal with your project name. You can reuse the connection without a new code. Each account supports one computer. **Disconnect computer** revokes its access and any active keys issued through it.

For one folder, select **Single-use project code** and run `python3 bridge.py connect`. Review the proposed hook changes. The resulting key permits writes only to that project. Start the collector to deliver events.

`bridge.py run` delivers queued events for all connections. It also sends Codex snapshots for remote projects linked through the account. To enable snapshots for other remote connections, review all destinations with `python3 bridge.py list`, then run `.venv/bin/python bridge.py run --sync-sessions`. Conversations and local details stay on the computer.

### Sign in with ChatGPT

You need a [website OAuth client](https://developers.openai.com/siwc/request-client-id) with access to [Sign in with ChatGPT](https://developers.openai.com/siwc/website). Check the provider’s access and testing requirements. Never use an API key, ChatGPT password, Codex token or another client’s ID.

Register the exact callback `https://<your-domain>/auth/openai/callback`. Set `OPENAI_CLIENT_ID` and the registered `OPENAI_CLIENT_AUTH` method. Use `none` for a public client. For a confidential client, set `OPENAI_CLIENT_SECRET` and choose `client_secret_basic` or `client_secret_post`. Compose reads `.env`. Without Compose, set environment variables directly. Restart the server. The button requires HTTPS and a client ID.

First sign in with your invitation and password. Select **Link ChatGPT** in your profile. After signing out, use **Continue with ChatGPT**. The server requests only `openid` and links accounts by `issuer`, client ID and `sub`. Linking requires an active session. Email addresses never merge accounts. Changing clients requires help from the database administrator. Connect projects and the collector separately.

## Tests and source files

After installing dependencies, run the relevant checks from the repository root:

```sh
.venv/bin/python -m unittest discover -s tests -p test_desktop.py -v
.venv/bin/python -m unittest discover -s tests -p test_office.py -v
.venv/bin/python -m unittest discover -s tests -p test_oidc.py -v
.venv/bin/python -m unittest discover -s tests -p test_sessions.py -v
.venv/bin/python -m unittest discover -s tests -p test_claude.py -v
.venv/bin/python -m unittest discover -s tests -p test_update.py -v
node tests/test_ui.cjs
node tests/test_dashboard.cjs
node tests/test_room.cjs
node tests/test_cost_ui.cjs
```

Tests use temporary folders, synthetic events and a local key pair. The browser UI runs without Node. CI uses Python 3.12 and Node 22 on Windows, macOS and Linux. All three run `test_desktop.py`, `test_local_and_remote`, `test_dashboard.cjs`, `test_ui.cjs` and the cost tests. Linux runs the full Python suite. Run `test_room.cjs` separately.

For adapter development, see the [protocol](ADAPTERS.md) and [JSON Schema](events.schema.json). The artwork comes from the supplied visual concept.

## Exporting without Git history

In a separate clone, review the latest commit and run `python3 export_public.py`. The script creates `AgentOffice-clean.zip` in the parent folder. Move any existing archive with that name first.

The archive contains only files from the [export list](export_public.py) at `HEAD`. Uncommitted changes, local settings and Git history stay in the clone. Review the included files before distribution. The script publishes nothing.

For independent history, extract the archive separately and initialize a new repository in `AgentOffice`. Preserve the original repository’s access settings. Before the first commit, verify the Git author name and email and the new repository owner.
