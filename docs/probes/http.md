# HTTP probe

Checks that a web service answers, and answers correctly. Homon sends one request and applies up to
two tests to the response.

```mermaid
flowchart TD
    A[Send GET or HEAD] --> B{Answer before<br/>the timeout?}
    B -- No --> F[Failure]
    B -- Yes --> C{Expected status code?}
    C -- No --> F
    C -- Yes --> D{Body text rule set?}
    D -- No --> S[Success]
    D -- Yes --> E{Body text as expected?}
    E -- No --> F
    E -- Yes --> S
```

## Settings

| Setting | Meaning | Default |
| --- | --- | --- |
| **Host name or IP address** | The server, without `http://`. A port is allowed: `nas.example.invalid:8080`. | |
| **Path** | The page to request, such as `api/health`. Use `/` for the home page. | |
| **Use HTTPS** | `https://` instead of `http://`. | Off |
| **Skip certificate validation** | Accept a self-signed certificate. | Off |
| **Method** | `GET`, or `HEAD` to skip the body. | `GET` |
| **Timeout** | From 1 to 25 seconds. | 10 seconds |
| **Expected status code** | One exact code. When empty, any code from 200 to 299 is a success. | Empty |
| **Expected body text** | Text the page must contain, matching upper and lower case. `GET` only. | Empty |
| **Credential** | None, a bearer token, or a user name and password. | None |

The status code and body text rules can both be reversed: "anything except this".

The [settings every probe has](README.md#what-they-share) apply too.

## Things to know

- **Prefer a health endpoint** such as `/health` when the service has one. A home page can load
  while the database behind it is down.
- **Redirects are followed**, and the tests apply to the final response.
- **Only the first 64 KiB of the body is searched** for the expected text.
- **Latency is the time until the response headers arrive**, redirects included. The size of the
  page does not affect it.
- **Secrets are stored encrypted** and never shown again. "credentials unreadable" means the
  encryption keys were lost: enter the secret again.

For when a probe changes to Up, Unstable or Down, see
[Statuses](README.md#statuses-for-ping-and-http).
