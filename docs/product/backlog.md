# Backlog

Each item is sized for one agent PR. Estimates are focused hours including review and on-device check.

## Sprint 0: done (this commit)

| ID | Item | Status |
| --- | --- | --- |
| PAR-001 | Monorepo, strict TS, Vitest, CI | ✅ |
| PAR-002 | App shell: Feed, Timeline, Insights, You; Focus, Task and Capture routes | ✅ |
| PAR-003 | Motion tokens, springs, haptics, Reduce Motion via `ReduceMotion.System` | ✅ base; shared card→focus morph open (PAR-014) |
| PAR-004 | Persistent storage | ⏭ Sprint 1 |
| PAR-005 | Feed V0: paging feed, swipe complete/later, checkpoint after 5, re-rank notice | ✅ |
| PAR-006 | Contracts + mocks: Health, Calendar, Repository, Sync | ✅ |
| — | `packages/scheduler` extracted: capacity, ranking, planner, slots, approval/undo, learning; 40 tests | ✅ |

## Sprint 1: Stage A complete on a real device (target ≈ 70h)

**PAR-007 · Development build on the Pixel (4h).** `eas build --profile development --platform android`; install; record the feed→focus→review loop on video. Acceptance: 60 fps paging on a midrange device, no dropped frames on swipe-complete (Android GPU profiler screenshot in PR).

**PAR-008 · Encrypted SQLite repositories (12h).** `packages/database`: `expo-sqlite` with SQLCipher config plugin, key in `expo-secure-store`, Drizzle schema matching `docs/architecture/data-model.md`, migrations, implementations of `Repositories`. Acceptance: kill-and-relaunch keeps tasks, sessions, decisions; health upsert is idempotent (unit test with duplicate import).

**PAR-009 · Store persistence (5h).** Route every store action through repositories; hydrate on launch with a loading state. Acceptance: no action mutates state without a write; failure shows a toast and rolls back.

**PAR-010 · Real clock mode (3h).** ✅ code, CI green; on-device check pending. Replace the demo clock with device time by default; keep demo clock behind a developer toggle. Acceptance: ranking refreshes on app foreground and every 5 min.

**PAR-011 · Expo Calendar provider, read-only (8h).** Implements `CalendarProvider`; calendar picker in You; events become `FixedEvent`. Acceptance: grep shows no `createEventAsync`/`updateEventAsync`/`deleteEventAsync` anywhere; denied permission leaves the app fully usable.

**PAR-012 · Natural-language capture (6h).** Port the web prototype's rule parser into `packages/capture` (pure, zone-aware, tested), feeding the existing structured form as an editable preview. Acceptance: 25 table-driven tests incl. "before Friday", "tomorrow for an hour", DST weekend.

**PAR-013 · Task CRUD (8h).** Edit, delete (with undo), recurring blocks (daily/weekly, RRULE subset), dependency picker. Acceptance: recurrence expands correctly across the 25 Oct DST change.

**PAR-014 · Card → focus morph (8h).** Shared transition from the card's bounds to full-screen focus using Reanimated layout animations; falls back to fade under Reduce Motion. Acceptance: no layout jump on Android; 0 dropped frames on a Pixel 6a.

**PAR-015 · Daily check-in (4h).** Energy and fatigue sliders once per day, plus free-text notes (ADR 0005). Feeds `SubjectiveReport`. Acceptance: no-device mode reaches medium confidence after check-in.

**PAR-016 · Insights from stored history (8h).** 7-day focus, planned vs actual, estimate accuracy by kind, time-to-start, suggestion acceptance rate. Acceptance: every chart labels its sample size; no physiological correlations shown.

**PAR-017 · Export and delete (4h).** JSON export via share sheet; delete-everything with typed confirmation. Acceptance: post-delete launch is indistinguishable from first launch.

**PAR-018 · Focus screen in the Paper design (5h).** Restyle `app/focus/[id].tsx` (run, paused, review) to the "5 · Focus loop" frames in the Paper file using `design/paper-tokens.ts`, and end the review with an "Up next" card showing the next ranked task and its `reason`, with "Start next" and "Back to the feed". Out of scope: session data model, review questions (kept: outcome, focus, estimate feel), the card→focus morph (PAR-014), the 3-2-1 start countdown, low-energy variant logic. Acceptance: `npm run ci` green; no hard-coded colours added; every control has role, label and ≥ 44 pt target; the "Up next" card never shows a task without its reason; checked on the Pixel (human step).

**PAR-019 · Profile area in the Paper design (6h).** Rebuild `/you` as a hub (today's stats, links) and add `/objectives`, `/health`, `/settings`, matching the "6 · Profile" frames in the Paper file. Health shows capacity, the adapt toggle, pending approval-only adjustments and baseline days from `computeBaseline`; Settings edits workday bounds and shortest opening (new `setWorkday`, `setMinWindow` store actions) and keeps scenario, demo clock and reset. The feed checkpoint's "Adjust energy and constraints" now opens Settings. Out of scope: persistence (PAR-009), export and delete (PAR-017), real health providers (PAR-020/021), editing objectives (PAR-013). Acceptance: `npm run ci` green; no hard-coded colours; every control has role, label and ≥ 44 pt target; checked on the Pixel (human step).

**PAR-025 · Onboarding flow (6h).** Add `/onboarding` from the "7 · Onboarding" frames in the Paper file: welcome, three promises, workday (existing `setWorkday`/`setMinWindow`), calendar explainer, objectives (areas become projects, first task is added), optional health step, ready screen with the real top suggestion and its `reason`. `/` redirects there until `onboarded`; Settings has "Replay setup". Out of scope: persisting `onboarded` (PAR-009, so it shows on every cold start until then), a real calendar connection (PAR-011; the step explains and continues), health permissions (PAR-020/021/022), the daily check-in (PAR-015). Acceptance: `npm run ci` green; no hard-coded colours; every control has role, label and ≥ 44 pt target; Android back steps back through the flow; no-wearable and no-calendar paths reach the feed; checked on the Pixel (human step).

**PAR-026 · Timeline views and dropdown (8h).** Rebuild the Day screen header from the "8 · Timeline" frames (readiness badge, title, avatar, chip row) and add a view dropdown: Today, 3 days, Week, Month. Today keeps the existing data-driven energy curve behind a toggle; the other views show per-day blocks, load bars (flexible work against `dailyBudget`), a month grid with dots and an agenda. Arrows step by the size of the view. New `addMonths` in shared; `state/timeline.ts` holds the pure rules. Out of scope: manual add and drag to reschedule (PAR-027), AI planning, persistence of the chosen view (PAR-009). Acceptance: `npm run ci` green; DST tests for week and month stepping; every control has role, label and ≥ 44 pt target; checked on the Pixel (human step).

**PAR-027 · Manual planning of tasks at a time (6h).** Tap an empty spot on the day timeline, or choose "At a time" in Capture, to place a task by hand. New pure `placementConflicts` and `nearestSlots` in `packages/scheduler/src/placement.ts` check the time against fixed events and tasks already placed, and offer the three nearest free slots inside working hours (5-minute grid, never in the past). Conflicts block the add until a free time is picked; success shows a toast with Undo (new `removeTask`). `scheduledAt` is set by this direct user edit, as the data model allows. Time blocks are fixed events with source `parabolic` (new `addEvent`/`removeEvent`): they live in Parabolic only and the calendar is never written. Out of scope: drag to resize or move, AI planning, persistence (PAR-009). Acceptance: `npm run ci` green; generated tests show no slot overlaps busy time or leaves working hours, including the 25 Oct DST day; every control has role, label and ≥ 44 pt target; checked on the Pixel (human step).

**PAR-028 · Align the whole app to the Paper file (10h).** One system, no old sketches. `design/tokens.ts` and the shared primitives (buttons, chips, segmented, cards, toast, sheets) now draw from `paper-tokens.ts`, so every older screen takes the Paper look. New and rebuilt screens from the Paper file: Home state chips, Activity stack and "Open Activity"; Insights (performance and recovery tiles, baseline-aware ranges) with a Today detail page; in-app search (tasks, calendar events, screens, settings, add-as-task) opened from a Search pill that morphs into the page dots as you swipe; Focus start countdown and low-energy block. Out of scope: AI-assisted planning (needs a consent and provider decision), drag to move, persistence (PAR-009). Acceptance: `npm run ci` green; no hard-coded colours added; checked on the Pixel (human step).

## Sprint 2: Stage B (health-aware)
PAR-020 Health Connect provider · PAR-021 HealthKit provider · PAR-022 permission + rationale screens · PAR-023 baseline status UI ("4 of 5 days needed") · PAR-024 low-capacity adjustments surfaced on the feed.

## Blocked
- ADR 0003 (Tauri vs mobile roles) blocks ADR 0002 (sync) and any shared-engine work.

## To create these as GitHub issues
```bash
gh issue create --title "PAR-008 Encrypted SQLite repositories" --body-file <(sed -n '/PAR-008/,/^$/p' docs/product/backlog.md) --label sprint-1
```

## PAR-029: Home v2 colour and type system
Tinted-ink palette and the three-weight scale (400/700/800) from the Paper "Home v2" boards replace the old tokens in `paper-tokens.ts`, `home-tokens.ts` and `day-tokens.ts`, so every screen inherits them. FAB sits 25 pt from the right and 50 pt from the bottom edge. The weather row leaves Home (no provider yet). Home aurora follows the hour, and turns to dusk below 40 capacity. Needs a check on a physical Android device.

## PAR-030: Screen transitions (redone) and Insights page
Replaces the first attempt (staggered card rises, avatar and ring zoom-ins), which felt wrong. Rule: motion follows the finger, then settles with a named spring. The main pager now has three pages, Insights | Home | Timeline; Home is the middle one, a swipe right opens Insights. Each page's opacity, scale and parallax are a function of the pager position (`design/transitions.ts` `pageStyle`); the search pill becomes three dots on the other pages; the readiness ring on Insights is drawn by the swipe. Pushed screens use the platform push and swipe-back; Search and Focus cross-fade. The Home calendar loses its page dots and follows Home v2: glass card, caps weekday, heavy date, a load bar under each day (amber when over capacity). `/insights` redirects to Home; requestPage now uses 0 Insights, 1 Home, 2 Timeline. Needs a check on a physical Android device.

## PAR-031: Approve move confirmation
The move sheet's "Approve move" button is amber while the move needs the user. On approval it applies the move (only `decide(rec, 'approved')` changes the plan), cools to the green "path" colour with a check, holds for 0.6 s, then closes the sheet. The undo toast still restores the exact previous plan. If the slot is no longer free the button stays amber and a toast says so. Replaces the amber-hero version, since Home v2 has no hero card. Needs a check on a physical Android device.

## PAR-032: Drag a task to a new time
On the Day timeline, press and hold a flexible, not-yet-past task block, then drag it; it snaps to 15 minutes. Releasing checks the time with the pure `slotAt` (no overlap with fixed events or other planned tasks, inside the workday, not in the past). If it fits, the move sheet opens with that time previewed and the Approve move button; if not, the block springs back with a toast. Nothing changes until approval, and the undo toast restores the exact previous plan. Fixed events and finished sessions cannot be dragged. Limits: no auto-scroll at the screen edge yet, Day view only. Needs a check on a physical Android device (long-press inside the scroll view in particular).

## PAR-033: Pinch to zoom the Day timeline
Pinch on the Day view scales the hour grid from 0.6x to 3.2x of the base density (90 pt per hour), keeping the minute under the fingers fixed. From 1.7x the grid also shows half-hour lines and labels. Blocks, the energy curve, the add-at-tap spot and the drag-to-move snap all follow the zoom. Zoom is not saved between launches. Needs a check on a physical Android device (pinch next to the scroll view, and next to the pager swipe).

## PAR-034: Auto-scroll while dragging a task
Dragging a task block within 80 pt of the top or bottom of the Day grid scrolls the grid, faster nearer the edge (up to 14 pt per 16 ms). The block stays under the finger, so its snapped 15-minute offset includes the scroll travel, and the drop time is computed from both. Needs a check on a physical Android device.

## PAR-035: Remove hard-coded colours from screens and components
`app/` and `components/` held 17 literal colours (glyph defaults, the FAB menu and toast surfaces, shadows, scrim, the month-view dots, the insights chart fill, search icon tiles). They now read from `paper-tokens.ts` and `home-tokens.ts`; `scrimSoft` and `shadow` are new tokens. Month-view dots follow the v2 palette: fixed events grey, physical blocks amber, other tasks cyan. No behaviour change. Needs a visual check on a physical Android device (dots, toast, FAB menu).

## PAR-036: Weather row returns to the Home brief
The row (icon, temperature, place) sits between the calendar card and the greeting again, with a moon icon from 20:00 to 06:00. The values are still a placeholder (12°, Rome) until a WeatherProvider exists; the code says so, and no real weather is claimed. Needs a visual check on a physical Android device.

## PAR-037: Home activity rows follow Home v2
Each row has a coloured tile by kind (moved indigo, needs approval amber, everything else cyan) and a small white badge for the action (arrow, plus, check, play). A pending adjustment reads "Needs approval: move <task> to tomorrow?" with the lead-in in amber. The last row fades to 50% when there is more than one. Needs a visual check on a physical Android device.

## PAR-038: Evening Home (summary and tomorrow preview)
From 18:00 the state chips and "Open Activity" give way to the evening card: three tiles (tasks done of tasks done plus still planned today, focused time today, when your day ends per Settings) and a "Tomorrow preview" row with the count of items already planned tomorrow, which opens tomorrow on the Timeline. The Paper design says "Bed by"; the app has no sleep target, so the tile says "Day ends" and shows the Settings value. Nothing is invented. Needs a visual check on a physical Android device (use the demo clock to reach the evening).

## PAR-039: Scrolled Home header
Past about 70 pt of scroll, a compact bar fades in over the top of Home: readiness (opens Insights), the date (tap for today) and the avatar. It replaces the full header the way the "Home v2 / 3 Scrolled" frame shows. The bar does not take touches until it is visible. Needs a visual check on a physical Android device.

## PAR-040: Landscape Week view
Turning the phone on the Timeline's Week view switches to a wide layout (Paper: "Timeline / Week · landscape"): one header row, a 34 pt hour rail, seven equal columns with title-only blocks, a load bar per day (amber when over capacity), a now-line, and an amber chip naming the day over capacity. The page pill and the horizontal page swipe are off while wide, and the FAB moves to 44 pt from the right and 14 pt from the bottom. Day, 3 days, Month, Home, Insights and every pushed screen stay portrait: `useOrientationPolicy` locks portrait unless the route is `/`, the page is Timeline and the view is Week. The Timeline date numeral is now 48/800 to match the Paper type scale.

**Needs human review (AGENTS.md):** new dependency `expo-screen-orientation` at the SDK-bundled `~58.0.3` (to lock and unlock orientation at runtime), and `app.json` `orientation` changed from `portrait` to `default` (the runtime lock keeps everything else portrait). A new development build is likely needed. Needs a check on a physical Android device: rotation, the lock after leaving Week, and the FAB menu in landscape.

## PAR-041: Timeline legibility (flat background, solid header, no overlaps)
Reported from a device screenshot of the Day view: the header was transparent so scrolling content showed through it, overlapping items were drawn on top of each other, energy chips covered blocks, and the aurora gradient behind the grid added noise. Now: the Timeline has a flat `#04090B` background (no aurora); the header is opaque with a hairline; items that overlap in time sit side by side in lanes (`layoutLanes`, pure and tested; a block counts as at least 26 pt tall so a short item cannot hide behind its neighbour); narrow lanes drop the icon and use a smaller title; past items dim with a veil instead of transparency; energy markers are solid dots in the gutter (tap for the label) instead of chips over the grid; the wake-up sun moved into the gutter; hour labels sit right-aligned between the gutter and the blocks instead of under the energy curve. Paper: the aurora is removed from every Timeline frame, dashed windows are solid, and "Timeline / Busy day · lanes" shows overlaps, gutter markers and the solid header. Needs a visual check on a physical Android device.

## PAR-042: Delegate (Chat, Tasks, Make) with no assistant connected
A new pushed screen, opened by a fourth card in the FAB menu. Three tabs behind a floating bar, after the Claude Duet layout:
- **Chat**: one thread that opens with the morning brief, worked out on the phone from the top-ranked task and its reason, what is due today, the next fixed event and how many tasks could be handed off. The composer says "Connect an assistant to message" and shows a toast; it does not pretend to listen.
- **Tasks**: "Handed off" (saved briefs, each marked not sent, removable) and "Suggested" (open tasks that could be handed off, with the rule-based reason: fully delegable, draft only, you confirm, or yours). "Hand off" opens a brief sheet: how far it may go (Draft, Check in, Do and report), exactly what it would receive (title and notes, deadline; both optional) and what stays on the phone (calendar, meals, energy and health).
- **Make**: ask for a finished piece of work (week summary, plan for tomorrow); the request is saved until an assistant is connected.

Nothing is sent anywhere: there is no provider, key, network call or consent flow in this change, and `state/delegate.ts` reads no health data. Handoffs live in memory (`state/handoffs.ts`) like the rest of the demo state. The pure rules (`delegability`, `morningBrief`, `suggestions`) are tested. **Still needs a human decision before an assistant can be connected** (AGENTS.md: contracts, consent and anything that sends data off the device): which providers, an ADR for sending task content to a third party (consent, key storage, what is logged), and whether meals may be logged at all (the refuel check in the Paper design is not built for that reason). Needs a visual check on a physical Android device.

## PAR-043 Delegate header, voice buttons, press response, week on rotation, swipeable week

- Delegate Chat: header with back, assistant-name pill with provider dropdown (Claude Duet / ChatGPT Dots / Grok Bot, all "not connected"), and a "···" button; composer has dictation (mic) and voice (waveform) buttons. Mic and waveform only show a notice: real dictation/voice needs a provider or a native module (new dependency, human review).
- `Press`: one spring scale on press-in/out (spring.snappy), used by Button, IconButton and the Delegate controls. Wider adoption is a follow-up.
- Timeline: rotating the phone shows the Week layout from any view.
- Home: the calendar card swipes sideways to the previous/next week (month when expanded). While a finger is on the card the page pager ignores that drag.
- Device check still needed (Android): swipe-vs-pager arbitration, rotation, press response.

## PAR-044: Insights rings and reason
Insights opens with three rings instead of one (Paper: "Round 3 / Insights · opening" and "learning"): Readiness, Focus (focused time of the day's planned time) and Rest (last night's sleep against an 8 h ring). A plain sentence under them says why readiness is what it is, from the user's own baseline ("Readiness is high because you slept in your usual range and your heart rate is steady"). The rings draw one after another, 600 ms each, with a light haptic at the end, every time the page arrives from Home (driven by the pager position; Reduce Motion shows them filled). Readiness and Rest with no reading are dashed empty rings with an en dash: "Learning, 2 of 5 nights", "No sleep data yet", "Health signals off" or "Today only" on other days. Unknown is never drawn as low, and the sentence says "not poor, just unknown". The ring and sentence logic is pure and tested (`insightRings`, `readinessReason`). The old single `ReadinessRing` is removed. The day strip and the Performance/Recovery tiles stay until the row list and detail pages (next change). Not built here: the "Connect health data" button of the learning frame (needs the health-permission flow, human review). Needs a visual and motion check on a physical Android device (draw order, haptic, dashed ring).

## PAR-045: Insights rows and the Sleep, HRV and Resting heart rate pages
The Performance and Recovery tiles are replaced by the six-row list from the Paper "Insights · opening" frame: each row has the reason under its name, a 7-day trend line, the value and (for the three health rows) a chevron. Sleep, HRV and Resting heart rate open `/insight/[metric]`: the big value, one sentence about where it sits against the person's own range, a 14-day chart and two or three facts, ending with "This stays on your phone". The chart (`HealthChart`) is bars for sleep and a line for HRV and resting heart rate, over a dashed usual-range band (10th to 90th percentile of the earlier days, shown only after 5 earlier days). It draws once on arrival in the order of the Paper "Insights chart motion" frame (band, bars or line, latest point, value pill; Reduce Motion shows it finished). Touch and hold reads any night: a guide line and pill follow the finger, snap to the nearest night with a light tick and glide back on release. Steps are no longer on this page (still in "See today in detail").
- Scheduler: new export `dailySeries(samples, metric, tz, now, days)`, one value per local day built the same way as the baseline. Public API addition, flagged for review.
- Pure and tested: `usualRange`, `seriesFacts`, `detailSentence`.
- Not built here: pages for Tasks done, Suggestions taken and Estimate accuracy (their rows show no chevron yet), the "Why?" link on the Sleep page, and the Paper line "if it stays high for 3 days Parabolic will propose an easier day": the engine does not do that, so the page does not say it.
- Needs a visual and motion check on a physical Android device: the draw-in, the scrub gesture (long press 120 ms then drag) and haptics.

## PAR-046: Tasks done, Suggestions taken and Estimate accuracy pages
The remaining three Insights rows open their pages (`/insight/tasks`, `/insight/suggestions`, `/insight/estimate`, with the selected day passed along), after the Paper frames.
- **Tasks done**: "3 of 7" today (done of done plus still planned, the same tally as the evening card) or the count for another day; how many were high-value; a week of bars (today is a dashed outline for everything planned, filled to what is done; days that have not happened are flat lines); the list of what was done with the focus time logged and the time. "Counts only. There are no streaks or scores to keep up."
- **Suggestions taken**: "4 of 5" decided that day, one segment per suggestion (accepted fill in, declined stay grey), and each suggestion with its reason and Accepted or Declined. "Saying no is fine; it never counts against you."
- **Estimate accuracy**: the average overrun over the last 14 days (the row now uses the same window) and planned against actual for the three tasks that differed most, on one minute scale.
- Motion follows the Paper "Insights chart motion" frame: bars grow 30 ms apart, segments fill 60 ms apart, planned and actual bars extend 80 ms apart then the difference fades in; Reduce Motion shows them finished.
- Pure and tested: `doneOn`, `suggestionsOn`, `estimateOver`.
- Not built: the "Add a buffer" proposal on the Estimate page (nothing in the planner can apply a buffer yet) and the "tap a row to undo" note on Suggestions (rows are not pressable yet). Needs a visual and motion check on a physical Android device.

## PAR-047: Weather by city, and the umbrella line on Home
The Home weather row shows a real forecast for a city the person picks, or a prompt ("Add your city for the forecast") until they do. It no longer shows placeholder numbers. Tapping the row opens a sheet (`/weather-city`) to search for a city, choose one or remove it.
- `WeatherProvider` (in `apps/mobile/src/weather/types.ts`, not in `contracts.ts`, so no reviewed file changes): `search(name)` and `forecast(place)`. The first implementation is Open-Meteo (no key, hourly precipitation, `fetch`, no new dependency). A place is kept with coordinates rounded to 0.1 degree (about 11 km). Only the typed city name (search) and the rounded coordinates (forecast) are sent; no task, calendar or health data.
- When rain (at least 0.3 mm in an hour, and at least 50% likely where the source says) is forecast for the rest of today, the activity stack on Home starts with "Take an umbrella: rain is forecast from 17:00 to 20:00" (or "it is raining until 20:00"). Hourly data, so times are on the hour. The glyph is sun, moon, cloud or rain from the current weather code.
- The forecast refreshes when stale (30 minutes) while Home is shown. A failed refresh keeps the last forecast and the row says "Forecast unavailable" when there is none; offline never shows invented weather.
- The place and forecast live in memory only, like the rest of the demo state; the city is asked for again after a restart until persistence lands (PAR-004).
- Pure and tested with no network: response parsing, rain windows, umbrella wording, the store (freshness, failure, stale replies).
- **Needs a human decision before release:** this is the app's first network call. Open-Meteo's free tier is non-commercial only (a licence or another source, such as MET Norway or WeatherKit, is needed to ship), and `docs/security/privacy-baseline.md` should say the city name goes to a third party. The sheet tells the person exactly what is sent.
- Not built: the rain band on the Timeline, "Suggest an indoor session" for outdoor plans, GPS ("use my location", needs `expo-location`, a new dependency), the demo clock (the forecast is for real time, so with the demo clock set to another day no rain shows). Needs a visual check on a physical Android device and a check of the sheet with a real connection.

## PAR-048: Rain band on the Timeline
When the forecast (PAR-047) has rain on the day shown in the Day view, a soft indigo band covers the hours it is expected, with a line in the gutter. Where a gap between blocks is big enough (30 pt), a label sits inside the band: "Rain 17:00 to 20:00 · take an umbrella"; where blocks fill the band, only the band and gutter line show, and the band's accessibility label carries the text. The band sits under the blocks and never takes a touch. For today it starts at now; other days with forecast data (today and tomorrow) show it in full. Pure and tested: `rainOnDay` (clipping to the day) and `freeSpot` (where the label fits). Not built: the band in the 3-day, Week and Month views and the landscape Week, "Suggest an indoor session" on outdoor plans, and the demo clock (the forecast is for real time). Needs a visual check on a physical Android device: the gutter line next to the energy line, and the label between blocks.

## PAR-049: Timeline animation and press response
The Timeline note "experience and animations are not as responsive as they should be", first pass. Everything below uses `Press` and the springs in `design/motion.ts`; nothing new is added to the motion system.
- **Press response everywhere on the Timeline:** header badge, avatar, view chip, energy chip and arrows; the view menu items; task blocks; the Week and Month day headers and cells; the landscape Week controls. They scale on touch-down on `spring.snappy` instead of fading on release, like the search pill. Task blocks no longer scale through a JS-side style function.
- **Changing the day or the view slides the content in** from the side it came from (earlier day from the left, later from the right; a view change rises in), with the opacity coming up from 0.35, on `spring.settle`. The opaque header stays still.
- **The view menu grows out of its chip** (rise and scale on `spring.snappy`) instead of fading, and its arrow turns over with a spring instead of snapping.
- **The energy curve and its markers fade in and out** when toggled, instead of appearing.
- Not changed (needs measuring on a device first): pinch zoom still re-renders the grid per 0.02 step; the long-press drag of blocks already ran on the UI thread. Not built: swiping sideways on the Day view to change day (it would compete with the page pager). Needs a feel check on a physical Android device: the slide and press scale, and whether the zoom needs the next pass.

## PAR-050: Event editor on the Timeline
Adding or changing an event on the Timeline no longer opens Capture; it opens an event editor (`/event`), after the Paper "Round 3 / Event editor" frame. Tapping an empty spot opens it with that time (a ghost "New event · 1 h" marks the spot); tapping an event made in Parabolic opens it to edit; tapping a calendar event says it comes from the calendar (read-only; `CalendarProvider` still has no write methods).
- **Fields:** title (optional; an empty one saves as "New event"), notes, starts and ends (a date and a time each; tapping a pill opens an inline day strip or hour and minute columns, no new dependency), the length and the time zone (shown). Changing the start keeps the length; the end can never reach the start.
- **Fixed in your plan:** every event made here is fixed: Parabolic plans around it and never moves it (rule 3), said once on the form instead of a switch.
- **"Your Tuesday" strip:** the workday as one line with the day's events, tasks the person already placed, and the new event outlined, and a sentence under it: "No conflicts. 1 h 05 of free time stays before it", or which fixed events it overlaps (allowed, amber: calendars overlap and both stay), or which approved task it would overlap (not allowed until that task moves or another time is picked).
- **Saving:** Add or Save with a toast that undoes it exactly (adding is undone by removing; an edit is put back as it was); Delete event (edit mode) with an undo toast. `updateEvent` is new in the store.
- Pure and tested: `newDraft`, `moveStart`, `withEnd`, `eventFromDraft`, `draftConflicts`, `stripBlocks`, `freeBefore`; store add, edit, undo.
- Not built, because the data model has nowhere to keep them (a shared-type change needs review): location or video call, repeat, alert, which calendar, and all-day (the planner does not read `allDay` yet, so a whole-day event would not block the day). Not changed: Capture still adds tasks and time blocks from the FAB. Needs a visual check on a physical Android device: the sheet with the keyboard up, the inline pickers and the strip.

## PAR-051: Capture redesign (write it as a sentence)
Capture is rebuilt after the Paper "Round 3 / Capture v3" frames. The FAB's "Add a task", the Activity and search ("Add “x” as a task") still open it.
- **Write the task as a sentence.** Empty, it shows three examples (tap one to use it). As the text changes Parabolic says how it read it: "A 15 min phone call, no deadline." / "A 30 min task (a guess), due Friday." A length ("15 min", "2 hours", "1h30", "half an hour") becomes the estimate, "by / due / before" plus today, tomorrow or a weekday becomes the deadline (end of that working day), and a title starting with call, phone or ring is called a phone call. A bare "tomorrow" stays in the title; nothing is guessed beyond that.
- **Times with reasons.** "Best time" lists up to two openings from the next two days, each with why ("Right after Daily standup.", "Before Marco's call.", "An open 1h 05m window."), plus "Don't place it yet" (the task joins the queue and ranks with everything else). With a deadline only openings that end before it count; when none do the heading says "Nothing fits before Friday" and shows the next ones marked as after the deadline. When no opening is long enough in two days it says "No 3h window in the next 2 days" and shows the first window within two weeks, if there is one. Nothing is placed until Add; Add toasts with an exact undo.
- **Edit** opens the few things a sentence cannot carry: length, effort, deadline and project (the old form's fields, collapsed). Time blocks are gone from Capture: the event editor (PAR-050) is where a block of time is made.
- Pure and tested (no network, no clock): `parseCapture`, `readBack`, `captureOptions`.
- Not built: splitting a long task into blocks (tasks cannot be split yet), times of day in the sentence ("at 3pm"), a project or effort guessed from the words, and "Pick a time" in Capture (use the event editor for a fixed time). Needs a visual check on a physical Android device: the sheet with the keyboard up, and that the reading stays readable while typing.

## PAR-052: Next actions redesign (Activity)
The full-screen card feed is replaced by the Paper "Round 3 / Activity v3" screen. `ActionCard` is removed.
- **One thing now:** the top task large, its engine reason under it, Start, and "Why this, why now?". Opened, it lists up to four reasons, strongest first, each a plain sentence built from the engine's own score factors and the real numbers (energy and the capacity estimate, the time it fits, the deadline, importance for its project, what it unblocks, whether it was already started, same project as the last task). A factor that does not help the task is not shown as a reason; a poor energy match is said out loud ("Demanding for your energy"). Under them: Done, Not now (back in an hour) and Show the next one, and "Ranking uses energy fit, deadline and effort. Nothing changes your plan until you approve it."
- **After that:** a flat ranked list (rank, title, the deadline if it is within three days or else its strongest reason, the estimate). Tapping a row opens its task sheet. The old five-card checkpoint stays (rule 9): four rows show, then "These are the five strongest. Showing more rarely makes the choice easier." and "Show the remaining N".
- **Waiting for you:** approvals the engine proposes (for example moving deep work to tomorrow when capacity is low), each with its reason, Approve (toast with an exact undo; a move that would clash with a fixed event says so instead) and Not now. Nothing is applied until Approve (rule 4).
- **Not available right now:** tasks waiting on a dependency or moved later, as quiet lines.
- The re-rank notice stays ("Capacity 62 → 48. X moved to the top").
- Pure and tested: `whyLines`, `rowNote`, `pendingTitle`.
- Not built: swipe gestures (swipe right to complete, left for not now) and the full-screen paging; the Paper "Approve move" button colour change; demo-clock label. Note: during this change the scheduler's generated placement test timed out in the full run because the machine was under heavy load (it passes alone in 1.5 s and with `--testTimeout=60000`); the 5 s default is tight for it and could be raised. Needs a visual and motion check on a physical Android device (the "Why" panel, the list sliding under it).

## PAR-053: Vertical Home pages (Today above Home's fold, Yesterday above)
Home now has two more pages in a vertical column: swipe up for **Today** ("The rest of today"), swipe down for **Yesterday**, after the Paper "Round 3 / Home vertical" frames. Three dots at the right edge show where you are and are tappable; Android back returns to Home first.
- **Today:** the rest of the day as one list with a Now marker: what is still to come in order (tasks and fixed events, each with its length and "fixed", "deep work", "focus work", "light task" or "movement"), the free time between items when it is 30 minutes or more ("2 h 50 min free"), and the rain from the forecast (PAR-047) at the hour it starts ("Rain from 17:00 to 20:00 · Take an umbrella when you leave."). Header: "3h 15m planned · 1h 5m open before Daily standup". Tapping a task opens its sheet; an event made in Parabolic opens the editor; a calendar event says it is read-only.
- **Yesterday:** one sentence ("You slept 7h 12m and focused for 2h 40m", leaving out what has no reading), then Done, Moved (suggestions the person approved) and Not finished (planned or half-done tasks that are still open, with how much is left), and **Carried into today**: each with the first opening today and Keep HH:MM (goes through `decide`, so it needs the tap and has an exact undo; a clash with a fixed event says so) or Pick another time (the task sheet). No score, no streak; an empty day says "Nothing was recorded yesterday."
- **Gesture:** the vertical pager only takes a drag when the page's own scroll is at the edge in that direction (pulling down at the top, pushing up at the bottom), decided in `onTouchesMove` with `manualActivation`; it fails on sideways movement and while a finger is on the calendar card, whose own swipes win. While Yesterday or Today shows, the sideways page swipe is off. The two pages mount the first time they are reached.
- Pure and tested: `todayAgenda`, `itemNote`, `yesterdayReview`.
- Also: the test timeout is 30 s (`vitest.config.ts`), because the generated-world tests are CPU heavy and failed on a busy machine at the 5 s default.
- Not built: "Suggest an indoor session" on an outdoor plan in the rain, a yesterday review of nights older than the last one, and swiping the dots. **Needs a physical Android check, more than most changes**: the vertical drag against Home's own scroll, the calendar card's collapse and week swipe, and the sideways pager (the arbitration is reasoned, not tested on a device).

## PAR-054: Vertical Home pages in the Home v2 voice, and the overlap fix
Feedback on PAR-053: the Today layout of Home v2 (morning and afternoon) is the one to follow, the vertical pages overlapped each other, and their look (a rail with cards) read as generic. Redesigned in Paper first ("Round 4 / Home vertical · Today" and "· Yesterday"; the Round 3 frames are superseded), then coded.
- **Look:** both pages now use Home's own vocabulary: the aurora, one large sentence in the greeting's type (light words, heavy figures) and icon-tile rows like the activity stack. No timeline rail, no cards, no Now marker.
  - Today: "The rest of today. You have **4 items** planned, **3h 15m** of work and **1h 5m** open before Daily standup." then a row per item ("**Reply to Marco** at 08:50, 10 min, before standup" style: `**title** at HH:MM, length, kind`), the free time between items as a quiet "Then 2h 50m free", the umbrella row at the hour rain starts, and "Open Activity".
  - Yesterday: "Yesterday. You slept **7h 12m**, focused for **2h 40m** and finished **4 tasks**." (a clause with no data is left out), then Done, Moved and Not finished rows, and each carried task with Keep HH:MM and Pick another time. The line says "13:00 is the first opening that fits", not "your best focus hour", because that is what the planner actually knows.
- **Overlap:** the pager used the window height for the page height. With a system bar the page is shorter or taller than the window, so the neighbouring page showed under or over Home. It now uses the page's own measured height, clips each page to it, and the Yesterday and Today pages are invisible unless the pager is moving toward them.
- **Not verified:** I could not run the app, so the overlap fix is reasoned from the layout, not seen. Needs a physical Android check, first thing: swipe up and down on Home and look at the edges.
