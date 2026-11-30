# Wiki pages the intake keeps current

All under `~/wiki/concepts/`, following `~/wiki/SCHEMA.md`: lowercase hyphenated
names, frontmatter on every page, at least two `[[wikilinks]]` out, `updated`
bumped on every edit, new pages added to `index.md`, every edit logged in
`log.md`. The wiki is private: none of this goes to a channel.

Create a page the first time there is something true to put on it, not empty
in advance. Keep each under ~200 lines: when **History** grows past a year,
fold the oldest weeks into one line per month.

## Shape of a trend page

```markdown
---
title: Health trends
created: 2026-11-30
updated: 2026-11-30
type: concept
tags: [health, goals, coaching]
sources: [eva-intake store, cadence]
---

# Health trends

From Cadence's vitals and workout readiness, via the intake store. Goal and
plan: [[health-tracking]], [[goals-and-focus]]. Owner: [[eva]].

## Now
- Weight: 7-day average 70.9 kg, −0.6 kg over 4 weeks, 2.9 kg to the 68 kg goal.
- Sleep: averaging 6h40, two short nights this week.
- Joint pain: none in 14 days (last: 12 Nov, mobility swap).

## How Eva can help
- (evening recap) Sleep under 7h three weeks running: suggest a 22:30 wind-down,
  once, and ease the Thursday session if readiness is tired.
- (daily check-in) …

## History
- w/c 23 Nov: 70.9 kg avg, BP 128/82, sleep 6h40, no joint pain.
- w/c 16 Nov: …
```

Only **Now** and **How Eva can help** are rewritten; **History** is appended
(one line a week, from the weekly review). A note in **How Eva can help** names
where it is used: morning brief, daily check-in (workout and Japanese) or
evening recap. Goal-related notes go first.

## The pages

| page | tags | links | Now covers |
|---|---|---|---|
| `habits` | routine, coaching | [[weekly-schedule]], [[health-trends]], [[japanese-progress]] | workout adherence by week, office days vs WFH days, when he trains and studies (morning / evening), delays that keep landing on the same weekday |
| `health-trends` | health, goals | [[health-tracking]], [[goals-and-focus]] | weight toward 68 kg, BP, pulse, sleep, readiness and joint-pain runs, rejected routine changes, daily calories and protein against the weight trend (averages only, never single meals) |
| `japanese-progress` | goals, coaching | [[goals-and-focus]], [[habits]] | streak, reviews and study days per week, accuracy by skill, cards missed repeatedly, suspended cards and what was tried for them |
| `reading-interests` | goals, work | [[michael]], [[goals-and-focus]] | topics he saves and reads about, with a few titles; nothing to act on |
| `eva-intake-log` | agent, system | [[memory-system]], [[eva-architecture]] | not a trend page: one line per day per app, newest first, e.g. `- 2026-11-29 nihongo: 42 reviews, 83%; 食べる missed again` |

`eva-intake-log` is the readable trail of what the intake learned. The store's
`runs` table is the full one (`eva_store.py last-run`), and the events are in
the store, not in the wiki.
