# Ping probe

Checks that a machine is reachable on the network. Homon sends one ICMP echo request, the same as
the `ping` command, and waits up to 5 seconds for the reply.

```mermaid
sequenceDiagram
    participant H as Homon
    participant M as Machine
    H->>M: ICMP echo request
    alt Reply within 5 seconds
        M-->>H: Echo reply
        Note over H: Success, latency recorded
    else No reply, or an error
        Note over H: Failure, reason recorded
    end
```

## Settings

Only a **host name or IP address**, plus the
[settings every probe has](README.md#what-they-share).

## Things to know

- **It checks the machine, not what runs on it.** A server can answer pings while its website is
  down. Use an [HTTP probe](http.md) for the website.
- **No reply does not always mean "off".** Some firewalls drop pings.
- **The ping leaves from the Homon server**, so the host name must resolve and be reachable from
  there.
- **"permission denied"** means the Homon container may not send pings. See
  [ICMP in the deployment runbook](../deployment-runbook.md#icmp).

For when a probe changes to Up, Unstable or Down, see
[Statuses](README.md#statuses-for-ping-and-http).
