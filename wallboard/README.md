# Eva wallboard

An always-on kitchen board for the family, shown full-screen on an Echo Show 15
in Silk. Mostly current information, plus touch updates (chores). Eva (hermes)
drives what's on it.

Separate from the phone app: its own Node project, its own deploy, hosted at
`https://eva-board.exe.xyz/`.

## Shape

- `server/state.ts`, `server/schedule.ts` — the board's state, each chore's
  schedule, the append-only activity log, and every way they change. Pure, tested.
- `server/index.ts` — Node `http`, no framework, no runtime deps. Holds state in
  one JSON file (`data/state.json`, atomic writes) and streams every change to
  open boards over SSE.
- `web/` — the single-page app, a port of `design/*.dc.html` (notes in
  `DESIGN.md`). A 1080-tall stage stretched to the screen's shape; three views:
  ambient (default), active (after a tap, back to resting after 60 s), night
  (22:00–06:00, tap for a dimmed active view). Two colour themes by time of
  day: "Morning paper" 06:00–21:00, dark Haven Night until 22:00, switched
  with a 1.5 s crossfade, no reload.
- `web/dummy.js` — **dummy content** for everything Eva doesn't push yet. Each
  key is replaced by the pushed panel of the same name. Pay is real:
  it comes from the board's activity log.

Node 24 runs the TypeScript directly (type stripping), so there is no build step.

```bash
npm install          # dev deps only (typescript, @types/node)
npm run dev          # http://localhost:8080, auth off when tokens are unset
npm test             # node:test
npm run typecheck
npm run deploy       # rsync to the VM, restart; open boards reload themselves
npm run seed         # push the dummy chore list (WALLBOARD_URL, HERMES_TOKEN);
                     #   add `-- --clear-panels` to fall back to dummy content
```

Testing switches on the board URL: `?time=7:42` fakes the clock, `?at=2026-12-24T23:40` the date too (the Santa tracker, 23 to 25 December; New Year, 26 December to 3 January: `?at=2026-12-31T23:58:50` for the last minute and the party), `?mode=ambient|active|night`
pins a view, `?theme=day|evening` pins a theme, `?eva=new` replays Eva's new-message arrival, `?week=1` shows Sunday's "This week" card on any day (`?week=demo` with sample numbers), `?sound=off` mutes the event alarms (and the hanamaru jingle) and
`?sound=warning|alarm` plays one, with its banner or card, on a tap (the Sound sheet's settings), `?debug=1` shows Silk's real viewport size and
keep-alive status (and exposes `wb.nextPhoto()`, `wb.chime('warning'|'alarm', 'leave'|'bedtime'|'event')`, `wb.alert('warning'|'alarm')` and `wb.sound('<sound id>', <level>)` and `wb.hanamaru('<who>')`, the hanamaru-homework celebration, in the console).

## Why hermes pushes and the board never pulls

On the desk, polling hermes for a context bundle was measured at ~325k tokens and
up to 88s per fetch — every request is a full agent run. So the board keeps its
own state and hermes **pushes** when something changes. Touch updates are local
and instant, and keep working when hermes is busy or down.

## The public port

The board listens on 8080. Buddy's gateway shares the machine, and its deploy installs an nginx router on 8000 that sends
`/buddy/` to Buddy and everything else here, unchanged. The exe.dev proxy should point at 8000 once that is live
(`ssh exe.dev share port eva-board 8000`). If the router ever breaks the board, put it back on 8080: the board works
without it, Buddy does not.

## Auth

The exe.dev proxy for this VM is **public**, so the app gates itself:

| Who | Credential | How |
|---|---|---|
| The Echo Show | `BOARD_TOKEN` | Open `https://eva-board.exe.xyz/?key=<BOARD_TOKEN>` once. It sets a 10-year cookie and redirects to `/`. |
| hermes | `HERMES_TOKEN` | `Authorization: Bearer <HERMES_TOKEN>` on `/api/eva/*`. |
| Cadence | `CADENCE_TOKEN` | `Authorization: Bearer <CADENCE_TOKEN>` on `GET /api/cadence/plan`, and nothing else. Read-only; no other token opens that route (ASC-90). |

All three are generated into `/etc/wallboard.env` by the deploy (`CADENCE_TOKEN`
on the first deploy that finds it missing):
`ssh eva-board.exe.xyz sudo cat /etc/wallboard.env`. Give `CADENCE_TOKEN` to
Cadence by hand. The same file holds `CADENCE_PEOPLE`, each board person's
Cadence user id: `CADENCE_PEOPLE=michael=<cadence user id>,nozomi=<cadence user id>`
(set by hand; restart after: `sudo systemctl restart wallboard`).

## Push API (hermes)

| Method | Path | Body | Effect |
|---|---|---|---|
| `PUT` | `/api/eva/panels/<name>` | `{"data": <any JSON>}` | Set a panel. `name` matches `^[a-z][a-z0-9-]{0,31}$`. |
| `DELETE` | `/api/eva/panels/<name>` | — | Remove a panel. |
| `PUT` | `/api/eva/chores` | `{"chores": [{"id", "title", "who", "icon", "amount", "schedule": {"every", "unit": "day"\|"week", "start"}}]}` | Replace the chore definitions (a `ChoreDef`). `amount` is yen per completion. Rejects `done`: that is the board's, not hermes'. Owned by the `eva-chores` skill (see "Chores"). `who` is a household id (`mariko`, `sarina`, …); `icon` is a key in `web/icons.js`. |
| `GET` | `/api/eva/state` | — | The computed view: `{version, chores: [{id, title, who, icon, amount, done}], balances, panels, plans, week}`. `week` is the week so far (Monday–Sunday, Tokyo): `{start, end, sunday, people: [{who, due, done, left, level, hanamaru: {due, done} \| null, chores: [{id, title, icon, due, done, hanamaru}]}]}` (`server/week.ts`; `level` is `perfect`, `great`, `good`, `started` or `none`; `left` is what is still on the board today). The board shows it on Sundays. |
| `GET` | `/api/eva/activity?after=<seq>` | — | `{logId, seq, events}`: log events with `seq` greater than `after`, in order, plus the log's id and its highest `seq` so hermes can spot a reset board. |
| `GET` | `/api/eva/balances` | — | `{balances: {who: {earned, paid, owed, lastPaidAt}}}`, computed from the log. |
| `POST` | `/api/eva/payments` | `{"who", "amount", "note"?, "id"?}` | Record a payment (a negative amount is a credit). `amount` is a non-zero integer within ±1,000,000 yen. A repeated `id` is not recorded twice. |
| `GET` | `/api/eva/sound` | — | `{sound}`: the countdown alarms' settings (ASC-124, `server/sound.ts`): `{default: {first, final}, leave, bedtime, event}`. `default`'s stages are `{sound, level}`; each type's stages are `{sound, level}` with null meaning "same as default". `first` is the warning 15 minutes before, `final` the alarm at the start time (ASC-167). Sound ids are `web/sounds.js` `SOUNDS`; levels are 5–100 in steps of 5 (25 "Get my attention", 45 "Can't miss it", 65 "Drop everything", 85 "Create panic"). Also in every state as `sound`. |
| `PUT` | `/api/eva/sound` | `{"sound": {...}}` | Replace them (the same shape; a type or stage left out is "same as default"). The family sets these on the board's Sound sheet, so only when asked. |
| `GET` | `/api/eva/board-health` | — | Is the wall up, and why it dropped out (ASC-236, `server/telemetry.ts`): `{online, lastSeen, lastSeenMinutesAgo, page: {session, build, visibility, loads, uptimeMinutes, minutesSinceTouch, audio, wakeLock}, gaps: {total, last24h, last7d, byCause, byPartOfDay}, current, recent: [Gap], note}`. A gap is the board off the screen for 3 min: `cause` `hidden` (the page said goodbye or kept running hidden: Silk was put in the background, by the Echo idle timeout, an Alexa screen or someone pressing home) or `vanished` (quiet with no goodbye: a crash, or power or network); `minutesSinceTouch` at the time (an idle timeout repeats the same number), `partOfDay` (Tokyo), `reloaded` (came back as a new page) and `prevPageLast` (what the old page said last), `serverRestarted` (ours restarted inside it). `note` is a sentence to report. Also in `/api/eva/state` as `boardHealth`. |
| `GET` | `/api/eva/plans` | — | `{plans: [Plan]}`: the family's calendar requests, pending first (oldest request first). A `Plan` is `{id, title, url, day, time?, until?, venue?, place?, want: "add"\|"remove", status: "pending"\|"done"\|"failed", note?, ref?, requestedAt, updatedAt}` (`server/plans.ts`). |
| `PUT` | `/api/eva/plans/<id>` | `{"want", "result": "done"\|"failed", "note"?, "ref"?}` | Report what you did for the `want` you read. `ref` is your calendar entry's id (kept for a later remove). A failure needs a `note` (≤200 chars, shown on the board). A done remove deletes the plan. `409` when the family changed the plan since you read it: read again. A repeated report is `{duplicate: true}`. |

**Meals (ASC-69)** — the weekly meal planner (`server/meals.ts`, pure and tested), used by hermes' `eva-meals` skill (`hermes/skills/eva-meals/`). All under `/api/eva/meals`:

| Method | Path | Body | Effect |
|---|---|---|---|
| `GET` | `/api/eva/meals` | — | The planner (also `meals` in every state): `{library, days, targets, totals, suggestion, request, settings, asks, weeks, recent}`. `days` covers last, this and next week (Mon–Sun, Tokyo) as `{"YYYY-MM-DD": {breakfast\|lunch\|dinner\|snack: [{mealId, who: [...], portions?: {who: 0.5\|0.75\|1.25\|1.5}}]}}` (no entry = one serving); `totals[day][who]` is `{planned, snack}`: planned nutrition with portions and their daily snack allowance (never what was eaten: Cadence is the food log); `targets[who]` carries its `grams`. hermes' copy also has `cadence: {who: cadence user id}` (from `CADENCE_PEOPLE`), which the eva-poll poller reads to sync goals. |
| `PUT` | `/api/eva/meals/library/<id>` | `{name, nutrition: {kcal, protein, fat, carbs}, slot?, icon?, ingredients?: [{name, grams, guessed?}], portion?, recipeUrl?, image? (https; the board caches it), standard?, note?}` | Add or edit a meal. Nutrition is **per serving**, macros in grams. Also how hermes fills in a meal the family typed without nutrition (`estimating: true`, `source: "board"`): it clears `estimating`. |
| `DELETE` | `/api/eva/meals/library/<id>` | — | Archive it: out of the picker, past plans keep it. |
| `PUT` | `/api/eva/meals/days/<day>/<slot>` | `{items: [{mealId, who, portions?}]}` | Set one slot (a set; `[]` empties it). Also the board's. |
| `PUT` | `/api/eva/meals/settings` | `{together: [slots eaten together], dinnerJoin: [kids at dinner], snack: {who: kcal}}` | Who eats what, and each adult's snack allowance (steps of 50, ≤1000; set aside, never planned). The board's Settings; hermes only when asked. |
| `PUT` | `/api/eva/meals/targets/<who>` | `{kcal, protein, fat, carbs}` | The board's copy of someone's **Cadence goal**: a daily calorie goal and each macro as a whole **percent of calories**, summing to 100. `DELETE` clears it (no goal in Cadence: "No target"). For someone in `CADENCE_PEOPLE`, written only by the eva-poll poller (ASC-90). For anyone else the board sets it (`PUT`/`DELETE /api/meals/targets/<who>`); the board's version of that route is refused (404) for someone in Cadence. Every state's `meals.cadenceGoals` lists who is in Cadence. |
| `PUT` | `/api/eva/meals/suggestion` | `{week: monday, days, meals?: [{id, name, nutrition, ingredients, portion, image?, recipeUrl?, …}], note?, alts?: {"DAY/SLOT/FIRST-EATER": [≤3 meal ids]}}` | Propose a week (a draft the family reviews). A new meal must have `ingredients` (one serving, grams) and `portion`. `alts` are her other picks per meal, for one-tap swaps. On a redo, the cells in the request's `keep` are put back from the old draft whatever she sends. Only new meals the approved week uses join the library. Answers the board's request. `DELETE` withdraws it. |
| `PUT` | `/api/eva/meals/suggestion/cell` | `{key: "DAY/SLOT/FIRST-EATER", mealId, meals?: [new meal], alts?: [ids]}` | Answer the family's ask for one meal of the draft ("something with more protein"): eaters and portions stay, the old meal becomes an alternate. |

### Cadence reads the plan (ASC-90)

Cadence is the family's food log and owns the nutrition goals; the board keeps
the meal plan and nothing else about food. Cadence shows the planned meals in
its log by reading:

`GET https://eva-board.exe.xyz/api/cadence/plan?day=YYYY-MM-DD&user_id=<cadence user id>`
with `Authorization: Bearer <CADENCE_TOKEN>` (any other token, or none: `401`).

- `day` defaults to today in Tokyo (a bad one is `400`). `user_id` is optional
  and filters to that person; an unknown id gives `people: []`.
- People are those in `CADENCE_PEOPLE`, in its order. Cadence needs no mapping
  of its own.

```json
{
  "day": "2026-12-02",
  "people": [
    {
      "user_id": "<cadence user id>",
      "name": "Michael",
      "slots": {
        "breakfast": [
          {
            "meal_id": "oyakodon",
            "name": "Oyakodon",
            "servings": 1.25,
            "nutrition": { "calories": 650, "protein_g": 32, "fat_g": 18, "carbs_g": 85 },
            "image_url": "https://…"
          }
        ],
        "lunch": [],
        "dinner": []
      },
      "snack_allowance_kcal": 200
    }
  ]
}
```

- `nutrition` is for the planned portion (per serving × `servings`), so Cadence
  can log it as is; `null` while hermes is still estimating the meal.
- `image_url` is the board's cached copy (`/meal-images/<file>`, public) when
  there is one, else the recipe's own picture, else `null`.
- `meal_id` is stable, so Cadence can record which planned meal an entry came from.
- A slot with nothing planned is `[]`. Snacks are an allowance, never planned.
  An unplanned day is never a `404`: the same shape with empty slots.
- Logging something else in Cadence never changes the plan here.

**Goals go the other way.** Each 15-minute tick, hermes' eva-poll poller
(`hermes/poller/eva_poll.py`) reads `cadence` from `GET /api/eva/meals`, calls
Cadence's `GET /api/food/goals?user_id=<id>` for each person, and when `current`
(`{effective_from, calories, protein_pct, fat_pct, carbs_pct}`) differs from the
board's target it `PUT`s it to `/api/eva/meals/targets/<who>` (or `DELETE`s it
when Cadence has no complete goal). The Targets tab only shows them, and Eva's
suggested weeks are planned to them.

**The ASC-90 wipe.** Saved meals carry `schema: 2`. A state file from before it
is wiped once on start: week plans, targets, Eva's draft, the family's request
and every one-off (quick adds, unsaved food photos) go; the meal list and the
settings stay.

The board's "Ask Eva to plan it", "Redo unpinned" and "Ask Eva: More protein / Lighter / Quicker" post to hermes' API server (as chore reactions do, session `eva-board-meals-<day>`), when `HERMES_AGENT_URL`/`KEY` are set.

**Absent vs empty**, as on the desk: a panel that was never pushed means "Eva
never told us" and the board shouldn't pretend it knows. A panel pushed as `[]`
means "there is nothing". Only `DELETE` makes a panel absent again.

Panels the board knows (shapes in `web/dummy.js`): `eva` (Eva's bubble, below),
`weather`, `leave-by`, `countdowns`, `schedule`,
`tomorrow`, `memories`.

`eva` is Eva's speech bubble: `{text, sub?, mood?: "happy" | "excited", at?}`
(a bare string also works). Keep `text` to ~90 characters (two lines, then
ellipsis) and `sub` to ~60 (one line); emoji are stripped. A push whose text,
sub or `at` differs plays the arrival (old bubble fades, Eva hops, the new one
pops in); re-pushing the same message does nothing. Unlike the other panels it
has **no dummy fallback**: absent means she has nothing to say, so there is no
bubble, only Eva peeking. The old `note` panel is still read when `eva` is
absent. `?eva=new` on the board replays the arrival (with a sample message if
nothing was pushed). Design and motion: `CLAUDE.md` "Eva bubble".

`weather` is the exception: the server fills it itself from Open-Meteo (no key)
for Ikejiri, Setagaya every 15 min (`server/weather.ts`), so a push to it is
overwritten on the next poll. `WEATHER_LAT`/`WEATHER_LON` move it, `WEATHER=off`
stops polling.
Its shape is `WeatherPanel` in that file: now, today's high/low, a one-line
outlook, `hourly` (every 3 h) and `daily` (the five days after today, for the
calm card's tap-to-rotate faces).

`month` is the server's too (ASC-41): every event in the family calendar from
the 1st of last month to the end of next month, Tokyo days, for the month
sheet. Each is `{date, start, end?, allDay?, title, who, icon, key, repeats?, span?}` (`start` is
`H:MM`, or null all day; `key` the event's stable identity, its UID plus the
original start for an occurrence; `repeats` for an occurrence of a repeating
event; `span` for a multi-day all-day event, which repeats on each of its
days). Calendar only: no school run or bedtime. Without `CALENDAR_URL` it is
empty; with `DAY=off` the board shows a sample month (`dummyMonth`).
`schedule` and `tomorrow` entries carry the same `key`.

`routine` is the server's too (ASC-168): the school run and bedtime of every
day from today to the end of next month, `{date, id: "leave"|"bedtime", key,
start, title, who, icon}`, listed under each day on the month sheet (never as
chips) so their alarms can be seen and changed there.

`alarms` in every state (ASC-168, `server/alarms.ts`) is the per-event alarm
settings that differ from the default: `{<key>: {date, warning, alarm}}`, with
`warning` the minutes before the start for the warning (5, 10, 15, 30 or 60;
null for none) and `alarm` whether the alarm rings at the start. Keys are the
event's `key`, or `leave@YYYY-MM-DD` / `bedtime@YYYY-MM-DD`. Without an entry
an event gets the 15-minute warning and the alarm. Pruned when the day passes.
`edits` in every state (ASC-168, `server/edits.ts`) is the family's changes to
calendar events from the month sheet, pending first: `{key, from: {date, start,
end?, title, who, icon, repeats?}, to: {date, start, end?, title}, status:
"pending"|"done"|"failed", note?, requestedAt, updatedAt}`. The board lays them
over `month`, `schedule` and `tomorrow` at once (`web/alarms.js`); a done edit
is dropped once the feed shows it.

`occasions` is the server's too: the nearest birthday in the calendar, the
nearest major JP/US holiday and the nearest school event in the calendar, if
any (`server/occasions.ts`). The countdown tile ("Coming up") rotates through
those **and** whatever Eva pushed in `countdowns`, nearest first, one every 20 s;
a pushed countdown on the same day as a default, with the same `kind` or
`label`, replaces it. An empty `countdowns` push just means Eva has nothing to
add. Each countdown is `{id, label, date, kind?, headline?, who?}` (`date` is
`YYYY-MM-DD`; a bare `days` number also works). Past ones are dropped. `kind` picks the tile's icon, colour and tap celebration —
one of `holiday`, `visit`, `birthday`, `trip`, `move`, `anniversary`, `recital`,
`sports`, `ceremony`, `school`, `new-year`, `setsubun`, `hinamatsuri`, `hanami`,
`kodomo`, `tanabata`, `obon`, `tsukimi`, `valentine`, `easter`, `parents-day`,
`july4`, `halloween`, `thanksgiving`, `christmas`, `summer`, `autumn`, `winter`,
`spring` (table in `CLAUDE.md` "Countdown kinds"). No `kind` means `visit`; an
unknown one falls back to `holiday` (star, confetti). The server's default
gives each built-in holiday its own kind. `headline` is the first line when tapped (e.g.
"Grandma comes", "Sarina turns 9"; defaults to `label`); `who` colours a
birthday tile.

`schedule`, `tomorrow`, `leave-by` and `bedtime` are the server's too: the fixed routine
(`server/routine.ts` — weekday 7:55 school run, bedtime 20:30 / 21:00 Fri–Sat,
also published as `bedtime` for its 30-min countdown card)
merged with the family's iCloud calendar when
`CALENDAR_URL` (the published `webcal://` link) is set in `/etc/wallboard.env`
(`server/calendar.ts`): fetched every 15 min, recomputed every minute so the day
rolls over at midnight, all times in Tokyo time. The link is a secret — anyone
holding it can read the calendar — so it lives only on the VM, never in git or
logs.

**Writing the calendar (ASC-168).** Edits from the month sheet are written by
the server itself, over CalDAV, signed in as Eva's Apple ID
(`server/caldav.ts`, `server/icsedit.ts`). It needs two lines in
`/etc/wallboard.env`, then `sudo systemctl restart wallboard`:
`ICLOUD_CALDAV_USER=<Eva's Apple ID>` and `ICLOUD_CALDAV_PASSWORD=<an
app-specific password>` (made at account.apple.com → Sign-In and Security →
App-Specific Passwords while signed in as Eva; needs 2FA on that Apple ID). The
family calendar must be shared with Eva with **View & Edit**. Without them an
edit fails with "The board isn't signed in to the family calendar yet", and
"Try again" works once they are set (edits still pending at a restart are
written then). Each write finds the event by UID (a GET of `<UID>.ics`, then a
time-range query), changes only that event (one occurrence of a repeating one
becomes an override for that day), PUTs it with `If-Match`, retries once on a
conflict, and fetches the feed straight after. `ICLOUD_CALDAV_URL` points it at
another server (a local fake, for testing). The password is never logged; it
also opens Eva's iCloud mail and contacts, so treat it like `CALENDAR_URL`, and
revoke it at account.apple.com if it leaks. `who` is everyone **invited** to the event (its attendees, minus the
organizer and anyone who declined), matched to the household by name or
address, plus anyone the title names (まりこ/さりな/のぞみ/マイケル or romaji;
キッズ = both girls). An invitee whose name and address don't say who they are
(a child's Apple ID) is mapped with `CALENDAR_PEOPLE="addr@example.com=sarina …"`
in `/etc/wallboard.env`; after each fetch the journal logs how many invitees
matched nobody (counts only, never names or addresses). `schedule` (today) and `tomorrow` are event lists:
`[{id, who, start, end?, title, icon, bring?: [{icon, label}]}]` — `start` is
`H:MM` (`null` with `allDay: true` for all-day events), `end` defaults to start
+ 60 min, `icon` is a key in `web/icons.js` (the server guesses it from the
title). Today's list carries bedtime as `id: "bedtime"`; tomorrow's carries the
school run as `School` at 7:55 and never bedtime. The board also still reads
the older `at` field and the old `tomorrow: {at, title}`.

`tokyo-events` is the server's too (ASC-35, `server/tokyoevents.ts`): what's on in
Tokyo, from Tokyo Cheapo. The **events** feed (`tokyocheapo.com/events/feed/`, one
item per event) finds them; the main feed is articles, not events. The feed has no
event dates, so each event's own page is read once for its schema.org `Event`
JSON-LD (dates, venue, prices, photo) and its map pin, and cached in
`data/tokyo-events.json` (re-read when the post is edited, or weekly while the event
is ahead). Each shown event's photo is downloaded once, resized to ≤1024 px and served
by the board itself from `data/event-photos/` (`/event-photos/<id>.jpg`, enrolled
cookie), so the Echo never loads a third-party image. Feed every 6 h;
`TOKYO_EVENTS=off` stops it.

Only events **for the family** and **nearby** are published:
- **Not adult.** Sexual and adults-only topics anywhere in the title, summary or
  opening paragraph, and drinking events by title (a craft-beer festival is out; a
  Christmas market that mentions mulled wine is in). `forFamily` has the lists.
- **In Tokyo, and within `EVENTS_MAX_KM` of home** (default 25, which keeps Sanrio
  Puroland at 23 km). Yokohama, Saitama and the rest are out however close.

The panel is every such event still on, soonest first: `[{id, title, url, start, end,
time?, until?, venue?, locality?, region?, km?, price?: {from, to}, free?, summary?,
about?, image?, weekend}]`. Dates are `YYYY-MM-DD`. `time`/`until` are `H:MM`, given only
when the page has a real time; for a multi-day event they're daily hours. `km` is
straight-line from home. `weekend` is true when it's on this coming Saturday or Sunday
(the current ones, at the weekend). `about` is the post's opening paragraph and
`image` is the board's copy. No `price` and no `free` means not listed: the site writes
¥0 both for free events and for unknown prices, so `free` is only set when the text
says so. Nothing is published until the first feed read succeeds, so absent means
"not known yet".

**On the board:** a "This weekend" card in the active view's right column, a detail
sheet per event, and a browse sheet (CLAUDE.md "What's on in Tokyo"). From the
detail sheet the family asks Eva to put an event on the family calendar, or take it
off. Those requests are **plans** (`server/plans.ts`), kept in the board's state.
hermes' `eva-events` skill reads them every 10 min, edits the calendar with its own
tools and reports back (`hermes/skills/eva-events/`). hermes' bubble skill reads
the weekend list to suggest one now and then.

## Board API (enrolled cookie)

- `GET /api/events` — SSE: `hello {build}` then `state` on connect and on every change.
  A `ping` every 25 s. The board reconnects on its own with backoff (3 s doubling to 60 s)
  when the stream closes or goes silent for 60 s, and reloads after 10 min offline if
  the server answers and nobody is using it (`web/link.js`, ASC-38). The server logs
  each connect and disconnect as `[sse] +1 (N open) <user-agent>`.
  A new `build` means a redeploy, and the page reloads.
- `POST /api/telemetry` — the page's heartbeat (every minute) and lifecycle beacons
  (`boot`, `hidden`, `visible`, `pagehide`, `pageshow`, `freeze`, `resume`), by `sendBeacon`
  (ASC-236, `web/telemetry.js`): `{kind, session, build, vis, up, loads, touch, audio, wakeLock, persisted?, prev?}`.
  `204`. The server appends them to `data/telemetry.jsonl` (an unchanged beat at most every
  10 min; rotated to `.1` past 2 MB, keeping the gap history), records a gap when the board has
  been off screen for 3 min, and logs lifecycle changes and gaps to the journal as `[board] …`
  (`journalctl -u wallboard | grep '\[board\]'`). Read the summary at `GET /api/eva/board-health`.
- `GET /api/state` — the same computed view hermes reads.
- `PUT /api/chores/<id>` `{"done": true|false}` — a set, not a toggle, so undo
  and retries can't flip a chore the wrong way.
- `POST /api/pay/<who>` `{"amount"}` — Mark paid: records a payment. `amount` must be
  positive and equal to what is currently owed; anything else (a double tap's second
  request, a balance that changed underneath) is `409 {error, owed}` and records nothing.
- `POST /api/cancel/<eventId>` — cancels a recorded payment (the undo of Mark paid).
  Completions are undone with `PUT /api/chores/<id>` instead; anything else is 404.
- `POST /api/plans/<eventId>` `{"want": "add", "day": "YYYY-MM-DD"}` or `{"want": "remove"}`:
  ask Eva to put a `tokyo-events` event on the family calendar on that day (one the
  event is on, not past), or take it off. Last tap wins; a different day for an
  added event is a move. `400` with the reason for a bad day, `404` for an unknown event.
- `PUT /api/alarms` `{key, date, warning, alarm}`: one event's alarms, from the
  month sheet's editor (ASC-168). Back to the default (15, true) forgets it.
- `POST /api/edits` `{key, from: {date, start, end?, title, who, icon, repeats?}, to: {date, start, end?, title}}`:
  change a calendar event (ASC-168). `from` is the event as the feed had it (the
  server keeps the first one it saw); an all-day event stays all-day. `400` with
  the reason for a past day or a bad time. The server writes it to the family
  calendar straight away (see "Writing the calendar"); the edit's `status` and
  `note` in the next state say how that went.
- `GET /event-photos/<id>.jpg`: an event's photo (the panel's `image`).
- Meals (ASC-69), touch only: `PUT /api/meals/days/<day>/<slot>` `{items}`,
  `POST /api/meals/library` `{name, slot?, nutrition?, ingredients?, note?}` (a meal typed on the board; returns its `id`.
  No `nutrition` = `estimating: true` and the board asks hermes to fill it in), `PUT /api/meals/library/<id>` with the
  same body (edit) or just `{"standard": bool}` (the star), `DELETE /api/meals/library/<id>` (archive) and
  `POST /api/meals/library/<id>/restore` (its undo), `POST /api/meals/copy`
  `{from, to}` (Mondays; returns `previous` for Undo), `PUT /api/meals/weeks/<monday>` `{days}` (the Undo),
  `POST /api/meals/suggest` `{week, start?: fresh|last|fill, asks?: [ids from meals.asks], redo?}` / `DELETE`
  (ask Eva for a week, redo her draft keeping pinned and changed cells, or never mind; the same ask again inside
  30 min stands), `POST /api/meals/suggestion/approve` and `POST /api/meals/suggestion/unapprove` (its Undo, for
  10 minutes), `DELETE /api/meals/suggestion`. Her draft (ASC-71): `PUT /api/meals/suggestion/days/<day>/<slot>`
  `{items}` (swap or size; marks the cells edited), `POST /api/meals/suggestion/pin` `{key, pinned}`,
  `POST|DELETE /api/meals/suggestion/ask` `{key, want: protein|lighter|quicker|fish}`. `PUT /api/meals/settings`.

## Chores

Chore definitions live in Notion and reach the board through hermes' `eva-chores`
skill (`hermes/skills/eva-chores/SKILL.md`, `scripts/eva_chores.py`), which
pushes `PUT /api/eva/chores`. Each chore carries its own schedule and its pay in
yen. The board, not hermes, decides what is due.

- **What shows:** chores due today, plus overdue ones, which carry over until
  done. Ticking moves a chore to its next occurrence after today; undo
  restores it, same day only. A new chore starts at its `start`, even if past;
  one dropped from a push and back in a later one is seeded from its last
  completion in the log, so it keeps its phase and can't be paid twice in a
  day. Policy and tests: `server/schedule.ts`, `server/state.ts`.
- **Every tap is an event** in the board's append-only log (`data/state.json`),
  with an event id, a `logId` and a monotonic `seq`. hermes reads
  `GET /api/eva/activity?after=<seq>` and copies new events into the Notion
  ledger, so a retry never duplicates a row.
- **Pay** is per chore, in yen. **Mark paid** records a payment in the same log,
  and balances (`earned`, `paid`, `owed`) are computed from it, never stored.
- **Icons** come from the chore definition; a chore with none gets the board's
  generic one.

- **Eva reacts to ticks** (ASC-29, `server/react.ts`). A tick is told to
  hermes, which says something in Eva's bubble with its `eva-board-bubble`
  skill ("Reacting to chores"); the board never writes the bubble itself. It
  waits until the board has been quiet for 90 s (at most 5 min after the first
  tick) and sends one message for the lot, so a run of ticks is one reaction and
  a tick undone inside that window is none. Undos and payments are never told,
  nor anything while the bubble is hidden (21:30–06:30). It is a plain
  `POST …/v1/chat/completions` to hermes' API server, one at a time, fire and
  forget: nothing on the board waits for it and a failure is logged, not
  retried. It needs `HERMES_AGENT_URL` (hermes' OpenAI-compatible base, e.g.
  `https://orbit-python.exe.xyz/v1`) and `HERMES_AGENT_KEY` (its `API_SERVER_KEY`)
  in `/etc/wallboard.env`; `HERMES_AGENT_MODEL` defaults to `hermes-agent`, and
  `CHORE_REACT=off` stops it.
  Without them the board runs as before. Each day's reactions share one hermes
  session (`eva-board-chores-<day>`), kept out of Michael's own transcript.

**Migration.** The old Apple Reminders sync is gone. To export the current
#Chore reminders once, run on the Mac (iCloud login, password + 2FA, prompted
and never stored): `uv run scripts/export-chores.py > chores.json`.

## Memories (iCloud shared albums)

`ICLOUD_ALBUMS` in `/etc/wallboard.env` lists shared-album links (Public Website
on), comma or space separated. Never commit them: anyone with a link can view
that album.

The server keeps a small rotating set on disk (`PHOTO_TARGET`, default 50) in
`data/photos/`. Every hour, and on each restart, it swaps `PHOTO_SWAP` (default 10) for new
pseudo-random picks and drops anything removed from an album. Stills only (no
videos), pre-sized with `sharp` on the way in: upright per EXIF, landscape to
1920 wide, portrait to 1080 tall, JPEG 80. Apple's download links expire in ~20
minutes, which is why it keeps copies rather than linking. The feed is undocumented; what it relies on is written
down at the top of `server/photos.ts`.

The board shuffles that set (no repeats until each has shown once), crossfades
every 4 minutes, and gives each slide a barely visible zoom/pan. Portraits are
shown alone in the left half, never paired. A pushed
`memories` panel overrides all of it.
