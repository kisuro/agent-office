# Agent Office event API v1

Connect a local tool or a remote runner to one project. One connection can
report several sessions and their agents. Each writer updates only its own
participants. Existing collectors continue to use [the snapshot protocol](ADAPTERS.md).

## Connect a writer

Open the project's connection settings, choose **Sources**, name the
connection and save the key when it appears. Keep the key in a secret store.
Each connection has its own write-only key. Replacing it invalidates the old
key immediately and keeps participant identities. Disconnecting stops writes
and removes the source from the live map. Its event history expires normally.

Use `http://127.0.0.1:8787/v1/events` for direct local requests, adjusting
the port as needed. Local keys require an unproxied loopback connection.
Do not place keys in URLs, console logs, event IDs, names or screenshots.

### Optional HTTPS access

The default desktop installation has no remote endpoint. To keep the desktop
collector and accept remote writes at the same time, set
`OFFICE_INGEST_ORIGIN=https://events.example.org` in the server environment
before startup. Use a dedicated hostname with a trusted TLS reverse proxy.
The environment variable alone does not run a proxy or open a port.

Forward only `POST /v1/events` to loopback. Preserve the configured Host,
overwrite `X-Forwarded-Proto` with `https`, reject plaintext requests, and
keep the upstream inaccessible from the network. Do not proxy desktop pages,
local APIs or other paths through this host. Disable logging of credentials
and request bodies. For a self-hosted office using the existing HTTPS
`OFFICE_ORIGIN`, the event endpoint uses that same origin instead.

Enable remote HTTPS events explicitly when creating the connection. Send to
the confirmed HTTPS origin plus `/v1/events`. Verify TLS, disable redirects
and never send a key to another origin. Remote writers cannot read project
data. The HTTPS dashboard retains its existing restrictions on local details.

## Send events

Send JSON with `Content-Type: application/json`, a fixed `Content-Length`
up to 65,536 bytes, and `Authorization: Bearer <key>`. A request contains
one `events` array with up to 100 entries. Events are processed in array
order, in one transaction. Use an empty array as a connection heartbeat.
A heartbeat never refreshes an agent's work status.

This Python example uses a local test project and reads the key from the
environment. The final event ends the helper's task.

```python
import os
import time
import httpx

session = "demo-1"
t = time.time() - 3
events = [
    dict(id="1", session=session, stamp=t, event="start", role=0, status="active"),
    dict(id="2", session=session, stamp=t+1, event="start", actor="helper",
         roleName="Explore", status="active", action="search"),
    dict(id="3", session=session, stamp=t+2, event="delegate", receiver="helper"),
    dict(id="4", session=session, stamp=t+3, event="done", actor="helper",
         workSeconds=2, tokenCount=800, tokenPartial=True),
]
with httpx.Client(trust_env=False, follow_redirects=False) as client:
    response = client.post(
        "http://127.0.0.1:8787/v1/events",
        headers={"Authorization": "Bearer " + os.environ["OFFICE_WRITER_KEY"]},
        json={"events": events},
    )
    response.raise_for_status()
```

### Event fields

Use opaque IDs containing 1–128 ASCII letters, digits, underscores, colons or
hyphens. The server stores hashed aliases. Never send prompts, message text,
file paths, tool output, commands, secrets or private reasoning. Names and
role slugs are visible in project history. Use non-sensitive labels.

| Field | Meaning |
| --- | --- |
| `id` (required) | Unique event ID across the connection. Reuse it only to retry the same event. |
| `session` (required) | Session ID, also the main participant's ID within the session. |
| `stamp` (required) | Unix seconds, less than seven days old and at most 30 seconds ahead of the server. |
| `event` (required) | `start`, `update`, `done`, `delegate`, `send` or `reply`. |
| `actor` | Helper ID within the session, distinct from the session ID. Omit for the main participant. |
| `turn` | Request ID, independent of participant identity. |
| `receiver` | Required only for a confirmed delegation, send or reply. Use the other participant's ID in the same session and connection. Report both participants first. Exchanges add history and arrows without changing work status. |
| `role`, `roleName` | [Role index](ADAPTERS.md#roles) from −1 to 7, and optional original role slug of 1–32 letters, numbers, underscores or hyphens starting with a letter. |
| `status` | `active`, `approval`, `input`, `idle`, `recent`, `uncertain` or `systemError`. Defaults to `recent`. For `done`, use `idle` (default) or `systemError`. |
| `action` | Optional [activity category](events.schema.json) such as `read`, `search`, `edit` or `test`. |
| `workSeconds` | Measured cumulative work in seconds, from 0 to less than 10¹¹. Exclude waits. |
| `tokenCount`, `tokenPartial` | Cumulative integer from 0 to less than 10¹⁴. Include `tokenPartial: true` with an incomplete count. Omit unknown measurements. |

Use `update` for each participant whose current status is still confirmed.
After 40 seconds without a fresh signal the office marks ongoing activity
uncertain. After 40 seconds without any delivery the connection is offline.
The live view considers up to 24 hours of participant activity, with room for
60 participants across sources and 24 links. A truncated snapshot is flagged.

The server ignores duplicate event IDs during the seven-day retention window.
Older events can appear in history without replacing newer state. At equal
timestamps, completion wins over a start or update. Send a strictly later
timestamp to begin new work. Role and measured totals carry forward when
omitted on subsequent updates. Include the turn when known.

### Responses

- `200 {}` means the request was accepted, including duplicate deliveries.
- `400` indicates an invalid host, query string or content type.
- `401` or `403` indicates a missing, invalid, disconnected or disallowed key.
- `413` indicates a body size or transfer encoding problem.
- `422` indicates invalid event fields, timestamps or participant links. Fix
  the batch before retrying. Unknown fields are rejected.

On a timeout or temporary server failure, retry with backoff and unchanged
event IDs. Never use a write key for browser or project management requests.
