# Reporter probe

Most probes ask a service "are you up?". A reporter probe works the other way round: a script, a
cron job or an agent **tells Homon** how its work went, and Homon watches the clock for the next
report.

Use it for anything that has no address to check: a nightly backup, a disk-array check, a
certificate renewal. In the admin pages this kind is called **Message**.

## How it works

```mermaid
sequenceDiagram
    participant S as Your script
    participant H as Homon API
    participant P as Reporter probe
    participant D as Dashboard and email

    S->>H: POST /api/v1/messages (JSON + API key)
    H-->>S: 201, with the next deadline
    loop Every check interval
        P->>H: Read the newest report
        P->>D: Update the status
    end
    Note over S,H: The next report never arrives
    P->>D: Deadline passed: Overdue, alert email
```

There are three pieces:

| Piece | What it is |
| --- | --- |
| **Reporter** | The identity of the script inside Homon. It has exactly one API key. |
| **Report** | One JSON document the script sends after each run. |
| **Probe** | The row on the dashboard. It reads the reporter's newest report on a schedule. |

The script makes the judgement (did it work?). Homon only stores it, displays it, and notices
silence.

## Set it up

1. **Admin → Reporters**: add a reporter. Homon shows its API key **once**, so copy it to a file
   that only the script can read.
2. **Admin → Probes**: add a probe of kind **Message** and choose that reporter.
3. Send a report from the script.

Use one reporter per thing you want to see as its own row. Only an administrator can create a
reporter; a script cannot register itself.

## The JSON

`POST /api/v1/messages`, with the headers `Authorization: Bearer hmn_…` and
`Content-Type: application/json` (both required).

```json
{
  "name": "example-host backup",
  "status": "success",
  "category": "backup",
  "recurrence": "PT25H",
  "description": "Nightly backup",
  "message": "412 files, 1.2 GiB in 41s"
}
```

| Field | Required | Meaning |
| --- | --- | --- |
| `name` | **yes** | What the script calls itself. 100 characters at most. |
| `status` | no | `success`, `warning`, `failure`, `none` or `unknown`. Default: `none`. |
| `recurrence` | no | When to expect the next report, as an ISO 8601 duration: `PT25H` is 25 hours. |
| `expectNextBy` | no | The same thing as an exact date and time. Send this or `recurrence`, never both. |
| `category` | no | A short lower-case label such as `backup` or `nas-array`. Default: `other`. |
| `description` | no | One sentence. 280 characters at most. |
| `message` | no | Free text, such as a log. Only the last 64 KiB is kept. |
| `identifier` | no | The reporter's identifier, as a typo check. The key already says who is reporting. |

Homon answers `201` and repeats the deadline it understood. Check `nextExpectedAt` on the first run:

```json
{
  "id": 42,
  "identifier": "9H4KQ2VBMTR4WXYZ",
  "status": "success",
  "category": "backup",
  "receivedAt": "2026-10-01T04:30:00+00:00",
  "nextExpectedAt": "2026-10-02T05:30:00+00:00",
  "recurrence": "PT25H",
  "truncated": false
}
```

### Smallest useful example

```bash
curl -fsS -X POST https://homon.example.invalid/api/v1/messages \
  -H "Authorization: Bearer $(cat /etc/homon/backup.key)" \
  -H 'Content-Type: application/json' \
  -d '{"name": "example-host backup", "status": "success", "recurrence": "PT25H"}'
```

## How the status is decided

```mermaid
flowchart TD
    A[Check runs] --> B{Any report yet?}
    B -- No --> U[Grey: Unknown]
    B -- Yes --> C{Deadline passed?}
    C -- Yes --> O[Red: Overdue]
    C -- No --> D{Status in the newest report}
    D -- success --> G[Green: Succeeded]
    D -- none --> R[Green: Reported]
    D -- warning --> W[Orange: Warning]
    D -- failure --> F[Red: Failed]
    D -- unknown --> U
```

- **Being late wins over everything.** An old success says nothing about today.
- **Red sends an alert email**, if alerts are set up. Orange and grey do not.
- **Uptime**: green counts as up, orange and red count as down, grey is not counted.
- **"Mark down after" has no effect here.** One `failure` report is enough to turn the row red.

## Things to know

- **Without `recurrence` or `expectNextBy`, silence is never noticed.** This is the most common
  mistake. The row stays green until the script itself reports a problem.
- **The deadline starts with the first report.** A script that has never reported stays grey and
  sends no alert, so send one report by hand when you set it up.
- **Leave some margin.** Homon adds none. For a daily job, use `PT25H` rather than `P1D`.
- **Report failures too.** Send `failure` when the job fails, instead of sending nothing and
  waiting for the deadline.
- **Only the newest report counts.** A `failure` followed by a `success` before the next check does
  not turn the row red.
- **Message text is private by default.** Only administrators see it, unless the reporter's
  message visibility is changed.
- **Limits**: 30 reports per 5 minutes per key. Reports are kept 32 days, and the newest one is
  always kept.

## When a report is refused

| Code | Cause |
| --- | --- |
| `400` | A field is wrong. The `errors` object in the response names it. |
| `401` | The key is unknown, revoked or expired. |
| `403` | The key is read-only, or does not belong to a reporter. |
| `415` | The `Content-Type: application/json` header is missing. |
| `429` | Too many reports. |

## Going further

[Reporting to Homon from a script or an agent](../message-reporting.md) has the full contract and
complete Bash and Python wrappers. Every installation also serves its OpenAPI description at
`/api/v1/openapi.json`.
