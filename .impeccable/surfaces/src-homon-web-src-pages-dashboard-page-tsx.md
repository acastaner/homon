---
version: 1
slug: "src-homon-web-src-pages-dashboard-page-tsx"
primary_target: "src/Homon.Web/src/pages/dashboard-page.tsx"
related_targets: ["src/Homon.Web/src/pages/admin-tempo-page.tsx"]
---

# Tempo widget (dashboard section) and Admin → Tempo

Scope: the Tempo section on the dashboard (`/`) and the `/admin/tempo` page. Mode: operate.
Audience: household readers glancing on a phone; the administrator on the admin page.
Task: know today's and tomorrow's Tempo colour, and when the current one ends.
Constraints: the Status board world (`docs/design-brief.md`, "Design guidelines"). No new hue.
Swatch plus word, never colour alone. The section is left out entirely when the module is off.
Picture: `docs/design/tempo/tempo.html`.

## Direction contract

THESIS: The tariff drawn as time. Two Tempo days are two segments on one 06:00 → 06:00 band, with a Now tick. This replaces the default arrangement of two coloured badges.

OWN-WORLD: The Status board world. A hairline panel on `surface`, with segments in tinted fills:
- Blue: `source-1`.
- White: `text`.
- Red: `down`.
- Not announced: a dashed outline with a hatch.
- Unknown: `unknown`.

Mono 06:00 ticks sit under the band; IBM Plex Sans carries the words. Below each segment are a 12px swatch and the colour word.

STORY: The reader sees where now falls in today's colour and what tomorrow brings. On a red day they plan the dishwasher, dryer and heating around it.

FIRST VIEWPORT: A section label "Tempo" with "Paris time" at the right. Then a full-width panel holding:
- the band at 28px tall (24px on phone), with the Now tick and its mono label above;
- three edge ticks;
- two columns under the segments, Today and Tomorrow: the label, the swatch and word at 17px/600, and a mono line (the countdown under Today, the span under Tomorrow);
- a footer of season stats.

There is no action. Signature move: the 06:00 boundary drawn as a time axis.

FORM: Day band, position 3 on the ranked list of seven; seed:2192a9d037e0e8d8.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

## Unresolved

None. The admin page follows plan 025's look and is approved as drawn.
