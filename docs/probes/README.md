# Probes

A probe is one thing Homon watches: a server, a website, a nightly job. Each probe is one row on
the dashboard, with a status, a history and an uptime figure.

| Kind | Question it answers | Who starts the exchange |
| --- | --- | --- |
| [Reporter](reporter.md) (**Message** in the admin pages) | Did this job run, and did it work? | The job reports to Homon |
| [Ping](ping.md) | Is this machine reachable? | Homon |
| [HTTP](http.md) | Is this web service answering correctly? | Homon |

SMB (file shares) and SNMP (network devices) are planned and cannot be created yet.

## Which one to use

```mermaid
flowchart TD
    A[What do you want to watch?] --> B{Is it a job that runs<br/>and then stops?}
    B -- Yes --> R[Reporter]
    B -- No --> C{Does it answer<br/>over HTTP?}
    C -- Yes --> H[HTTP]
    C -- No --> P[Ping]
```

## What they share

Every few seconds, Homon looks for probes that are due and checks them:

```mermaid
flowchart LR
    S[Scheduler] --> C[Check the probe] --> R[Record the result] --> U[Update the status]
    U --> D[Dashboard]
    U -- "goes down or recovers" --> E[Alert email]
```

These settings apply to every kind:

| Setting | Meaning | Default |
| --- | --- | --- |
| **Check every** | Time between two checks, from 15 seconds to 1 day. | 1 minute |
| **Mark down after** | Failed checks in a row before the probe is down, from 1 to 10. Reporter probes ignore it. | 2 |
| **Groups** | Dashboard sections the probe appears in. | None |

A probe can also be **paused**: it is not checked and sends no alerts until it is resumed.

## Statuses for ping and HTTP

One failed check is often just a blip, so these probes need several identical results in a row
before they change to Up or Down. With the default of 2:

```mermaid
stateDiagram-v2
    direction LR
    [*] --> Unknown
    Unknown --> Unstable: first check
    Unstable --> Up: 2 successes in a row
    Unstable --> Down: 2 failures in a row
    Up --> Unstable: 1 failure
    Down --> Unstable: 1 success
```

The same number works in both directions, so a probe also needs 2 successes to come back up. With
"Mark down after" set to 1, there is no Unstable step. Reporter probes
[follow their own rules](reporter.md#how-the-status-is-decided).

## Alerts and history

- **Alert email**: one when a probe goes down, one when it is back up. A probe that flickers during
  an outage does not send more. An administrator sets this up under **Admin → Alerts**.
- **Uptime**: the share of successful checks over the last 30 days. Older results are deleted.
