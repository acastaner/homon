# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Readers**: the household. They open the dashboard on a phone first (Pixel-class, 412px), then on a tablet or a kitchen-counter laptop. They never sign in and do not want to learn the tool. They want an answer in two seconds: is anything broken, and what does today need from them. Some readers are children, some grandparents.
- **The administrator**: one technical person, usually at a desktop and sometimes on a phone. Signs in and configures everything: probes, links, pages, weather, alerts, reporters, API keys, and optional modules such as Tempo.

## Product Purpose

Homon is a self-hosted home dashboard. It shows the status of the services a household runs, links to them, a few explanation pages, the weather, the family calendar, and reports from scripts on other hosts, all on one page that reads at a glance on a phone. When something needs attention, Homon emails the household. Success means the family checks it without being asked, and red is findable from across a room.

## Positioning

Homon is open source (MIT) and generic: nothing about any particular household is hard-coded. A fresh install is a valid state, and so is one with forty probes. Every module beyond monitoring is optional. A household that does not use a module never sees it.

## Operating Context

- Readers glance at it on a phone in daylight or in a dim room, or from across the kitchen.
- The administrator works through desktop-first admin pages.
- It runs on the household's own server behind one port, on a trusted network. Readers need no sign-in by default; a switch can require one.
- It runs in Docker Compose (ASP.NET Core API, PostgreSQL, React SPA served by nginx).

## Capabilities and Constraints

- **Status vocabulary**: up · unstable · down · unknown · paused, in that order of severity. Status is never shown by colour alone: a glyph and a word go with it.
- **Tests depend on the markup**: the unit and Playwright suites query landmarks, headings and accessible names. Every page must hold at a 412px phone width and at 1440×900 with no horizontal overflow. Tappable controls are at least 40px.
- **Self-contained front end**: the CSP is `default-src 'self'`. Fonts are self-hosted, and the SPA never calls a third-party API. The server fetches and caches external data.
- **Tempo module (in design, issue #28)**: an optional module for French households on EDF's Tempo tariff. It shows today's and tomorrow's day colour (Blue, White or Red), each Tempo day running 06:00 → 06:00 Paris time, and emails when tomorrow is announced Red or White.

## Brand Commitments

- Name: Homon.
- The established Status board visual system ("Design guidelines" in `docs/design-brief.md`, ARCHITECTURE §3.12) is binding.
- Copy is calm and plain.

## Evidence on Hand

- No real household data is used in design or fixtures. Sample names are generic (Internet, Storage, Media).

## Product Principles

1. Read at a glance: every element is either data or a way to it.
2. Generic first: nothing household-specific, and every optional module stays invisible until switched on.
3. Never colour alone: a glyph and a word accompany every colour.
4. Privacy by default: no request leaves the origin from the browser.

## Accessibility & Inclusion

Readers include children, grandparents and colour-blind people. All text meets WCAG 4.5:1 contrast in both schemes. Orange is used instead of yellow so it can be told apart from green.
