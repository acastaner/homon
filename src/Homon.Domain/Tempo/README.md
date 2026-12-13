# Tempo: module slot

**What it owns.** An optional module, off by default, for French households on EDF's Tempo
tariff. It shows today's and tomorrow's day colour on the dashboard with the season's remaining
red and white days, and emails when tomorrow is announced in a colour the administrator chose.
Decisions: `docs/ARCHITECTURE.md` §3.33. Design: `docs/design/tempo/tempo.html`.

## Terms

- **Tempo day**: one day of the tariff. It runs from 06:00 to 06:00 the next morning, Paris time,
  and is named by the date it starts on. "Today" is the Tempo day in force now, so before 06:00 it
  is still the previous date's day.
- **Tempo colour**: the price band of a Tempo day: **Blue** (cheapest), **White** or **Red** (by
  far the dearest; 22 a season, weekdays from 1 November to 31 March). White has 43 a season.
- **Announcement**: the moment tomorrow's colour becomes known, usually late morning the day
  before. Until then, tomorrow is **not announced yet**. If it is still unknown at the end of the
  day's polling, it is **Unknown**.
- **Season**: 1 September to 31 August, written "2026–2027". The red and white counts reset with
  it.
- **Alert colours**: the colours whose announcement sends an email. Red and White by default.

## Where the rest lands

`Homon.Infrastructure/Tempo/` (the `ITempoProvider` implementations, the poller),
`Homon.Api/Endpoints/TempoEndpoints.cs`, and the `Tempo` kind in the Alerts outbox
(`Domain/Alerts/`).
