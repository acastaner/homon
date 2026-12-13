# Factory config

This file tells the factory plugin how this repository works. The orchestrator and every factory
agent read it before they act. Each `##` section is read by name, so keep the headings.

## Project

Homon: a self-hosted, generic (MIT) home dashboard: service probes, links, pages, weather,
calendar, a message gateway. Nothing household-specific may be hard-coded. ASP.NET Core API with
EF Core on PostgreSQL, a Vite/React/TypeScript SPA, Playwright e2e. Start at `README.md`;
decisions are in `docs/ARCHITECTURE.md`, the roadmap in `docs/MODULES.md`, plan status in
`plans/README.md`. `CLAUDE.md` binds every agent.

## Knobs

- Default branch: main
- Checkout: main
  <!-- CLAUDE.md forbids git worktrees: the owner reviews by running the app in this checkout,
       on the job's branch. Never `worktree` here. -->
- Job records: ignore
- Reviewers: security, ux, ui, code
- Max rework: 2
- Push: ask
- Unattended on escalation: stop
- Run gate: ticket
- Max run jobs: 12
- CPU cap: `systemd-run --user --scope --quiet --collect -p CPUQuota=$(( $(nproc) * 50 ))% -p CPUWeight=20 --`
  <!-- Half the cores at most, low weight; the owner's desktop stays usable. -->

## Docs

- `CLAUDE.md`: rules and conventions that bite. Read first.
- `docs/ARCHITECTURE.md`: the decision record; plans cite its section numbers.
- `docs/MODULES.md`: roadmap. `plans/README.md`: what has landed (the authority on status).
- `docs/design-brief.md` ("Design guidelines") and `docs/design/`: the Status board design.
- `docs/message-reporting.md`: the gateway contract a reporter implements.
- `docs/STACK.md`, `docs/postgres-setup-dev.md`; `docs/deployment-runbook.md` for deploys only.

## Decision sources

`docs/ARCHITECTURE.md`, `docs/MODULES.md`, `docs/design-brief.md`, `plans/README.md` and
`plans/archive/` (what past plans decided).

## Verify narrowly

Prefix every command with the CPU cap. Run suites one at a time (memory kills and 0x80131506
aborts on this machine are environmental).

- web: `npm --prefix src/Homon.Web run lint` and `npm --prefix src/Homon.Web run test -- <file>`
  (vitest; `npm ci` first if node_modules is stale).
- api: `dotnet build -c Release` (the formatting gate), then `dotnet test --filter <name>` with
  `HOMON_TEST_CONNECTION` set. Start the CI database with
  `docker compose -p homon-ci -f ci/compose.ci.yaml up -d` (port 55433). Never touch the
  development database container.
- e2e: `./ci/run-ci.sh e2e`

## Gate

- Run: `systemd-run --user --scope --quiet --collect -p CPUQuota=$(( $(nproc) * 50 ))% -p CPUWeight=20 -- ./ci/run-ci.sh`
  <!-- ci/run-ci.sh does not honour GATE_CPUS yet; it should cap itself (clean-room gate runbook §1.12). -->
- Already gated: none
- Verdict file: none
- Push record: none
- Flakes: a Playwright timeout, or a vitest/dotnet process killed by memory (exit 137,
  0x80131506). Rerun once on the same commit. `ci/run-ci.sh api` fails on any skipped test: that
  is not a flake.
- Narrow: verify

## Before build

A job that adds a **new screen** (a surface with no mockup in `docs/design/`, for example
Calendar) needs a design the owner has picked before it is specced. The design is made with the
`impeccable` plugin (the `impeccable:impeccable` skill), following `docs/design-brief.md`, and
settled in the grilling. An unattended run parks such a job in `needs-human`.

## UI

Load `impeccable:impeccable` and read `docs/design-brief.md` "Design guidelines" before writing
UI. Reuse the `StatusChip`, `Sparkline`, panel, row and empty-state primitives and the `@theme`
tokens in `src/Homon.Web/src/index.css`. Semantic HTML, landmarks and accessible names are the
contract with the tests. Screenshots: Playwright (`src/Homon.Web/e2e/`), both viewports.

- UI paths: src/Homon.Web/src/, src/Homon.Web/e2e/, docs/design/

## Review: security

Every read endpoint carries `HomonPolicies.Reader`, writes `Administrator`, script reports
`ApiKey`; mutating endpoints take `application/json` (the CSRF guard). Secrets never in a
committed file (user-secrets in dev, `.env` in production); the administrator is a password
hash. A key-authenticated caller can never provision itself. Nothing household-specific in
code, docs or fixtures.

## Review: ux

The dashboard reads at a glance on phone and desktop. Empty, loading, error and paused states
exist. Dates and durations are unambiguous. Accessible names and landmarks hold. Copy is calm and
plain.

## Review: ui

The Status board direction, dark by default, theme toggle works. Tokens and primitives, not
literals. IBM Plex self-hosted fonts. Landed modules have no unstyled placeholders.

## Review: code

C#: `TreatWarningsAsErrors`, `IDE0055` error, file-scoped namespaces, `[LoggerMessage]`,
`ArgumentNullException.ThrowIfNull` on public entry points, one `XxxEndpoints` class per resource
with `TypedResults` and RFC 9457 problems. Configuration read before `Build()` misses test
overrides. Migrations only by the documented `dotnet-ef` command, never on startup. TypeScript:
kebab-case files, named exports (`App.tsx` the only default), `@/` alias, no MSW (stub fetch with
`src/test/fetch.ts`). xunit on the API, vitest and Playwright on the web. Comments carry the
reasoning. A new `IProbeRunner` must decide whether its kind can reach no verdict.

## Approval

- Protected files: `CLAUDE.md`, `ci/guard-docker.py`, `.claude/settings.json`, existing EF
  migrations, `Directory.Packages.props` pins
- Escalate on: a migration that drops a column, a new dependency the spec does not name, a change
  to a settled `docs/ARCHITECTURE.md` decision, anything that touches the development database
  container, a git worktree, `git stash`, or leaving the job's branch. The merge waits for the
  owner (CLAUDE.md): the owner checks the branch in this checkout first.

## Commits

`<Area>: <what changed> (plan NNN or #issue)`, as `git log` has it, with the reasoning in the
body, ending with the Co-Authored-By line.
