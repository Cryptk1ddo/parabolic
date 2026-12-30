# FAB morph dial and hold-to-talk: implementation plan

> **Superseded by `docs/PLAN_LIQUIDFAB.md` (PAR-173).** Kept for the record: the button, dial and dock described here are no longer in the app.

**Goal:** tap the plus for the morph dial; press and hold it for 260 ms to talk at once, and get an assistant card to approve, adjust or decline.

**Spec:** `docs/asr/FAB_WALKIE_SPEC.md`. It wins over this plan. **Supersedes** PAR-069's hold (menu at 450 ms, talk 580 ms later, slide to pick an action). Every action stays reachable by a tap.

**Branch:** `dev/asr-tinyasr`. No push, no native build, no new dependency.

## Decisions

| Question | Decision |
| --- | --- |
| Native change? | **None. A JS reload is enough.** `onLevel` already carries a 0..1 dB RMS level every 100 ms (`MicCapture.CHUNK`), the 30 s cap is native (`PcmQueue.MAX_SAMPLES`), and `VIBRATE` is already in the manifest through `expo-haptics`. |
| 100 ms levels, 55 ms ticks | The level drives one shared value on the `level` spring. A frame callback samples that spring every 55 ms, so ticks fall between two real readings. Nothing is invented: silence is flat. |
| 30 s cap | **Kept, enforced natively.** At 30 s recording stops and the words stay. The hint reads "30 seconds is the most. Let go to add." (hands-free: "Tap send to add."). Nothing is sent by itself. |
| "1 change ready" or more | The grammar accepts one change at a time (`many` is a problem that says so), so the count is 1 today. The header counts what is on the card. |
| New task from speech | Shown on the card as `NEW`, with its time and the reason for it. "Add task" writes what Capture's default Add would write, with Undo. Adjust opens Capture with the words. |
| `/voice-action` | Removed. The card replaces the sheet, so the words never leave the FAB's memory and `voice/pending.ts` and `voice/route.ts` go too. |
| Prototype's 1500/2000 ms | Dropped. The card resolves when the final pass returns. |
| Blur | The dial keeps its one BlurView, whose radius never changes; only opacity moves. Talking uses a plain scrim: Android re-blurs on every frame that draws, and the waveform draws on all of them. |
| Release while the microphone is opening | Finishes normally once it is open. It used to close without a word. If nothing was heard it says "Didn't catch that. Nothing saved." |

## Global constraints (bind every task)

- `AGENTS.md` and `apps/mobile/AGENTS.md`. Nothing changes the plan before Approve or Add; Undo restores exactly; every change shows its reason; no transcript in a log, error, route or store; no audio saved.
- Springs only from `fabSpring`, mass 1, `damping = 2 * ζ * Math.sqrt(k)`: press 900/0.7, ring 260/1, shell 430/0.62, orb 700/0.45, level 300/0.55, bar 420/0.55, drag 520/0.78, lock 600/0.5, back 520/0.8, card 360/0.78, row 480/0.62. All follow the system Reduce Motion setting.
- Move FAB values with `withMomentum(to, fabSpring.x, { velocity?, delayMs?, done? })`, retargeting the same shared value. Reanimated's `withSpring` sets velocity to 0 when it points away from the new target (`spring.ts`, `onStart`), so a release just after the commit would stop the shell dead. Never reset a value to its start to replay it, except the one-shot shock ring.
- Bars, glow, drag and ring run on the UI thread. No React state per frame or per level reading. State changes on discrete events only: phase, a word, a second of the timer.
- One haptic per state change, fired where the state changes. None in `onUpdate` unless a threshold was crossed.
- Never animate blur.
- Colours, type and radii from `paper` tokens (`test/scale.test.ts` enforces it). Highlighted cards use a soft diagonal tint and **no border**. No emoji, no violet or cyan. White line icons at the default weight or bolder.
- Reanimated 4 (`.get()`/`.set()`), Gesture Handler 3 hooks, `scheduleOnRN`. React Compiler is on.
- Interactive elements: role, label, 44 pt target.
- `npm run ci` green on every commit. No `any`, no unexplained `!`.

## State machine

`phase` is one shared value, written on the UI thread by the gesture and by JS for the async steps, always through `nextPhase` (pure, tested).

```
idle ─down─▶ arm ─hold 260─▶ live ─up──────────▶ think ─ready─▶ reply ─close─▶ idle
              │                ├─lock (↑70)─▶ lock ─send─▶ think
              └─up/move─▶ idle ├─up while armed (←100)─▶ idle
                               └─abort (app left, call, error)─▶ idle     (abort works from every phase)
think, reply ─hold─▶ live   (a new hold replaces the card; nothing was saved)
```

- Tap: in `idle` opens the dial; in `think` or `reply` closes the card.
- A gesture the system cancels (`e.canceled`: permission dialog, incoming call) is an abort, never a send.
- In `lock` the finger lifting does nothing. Send and × are real buttons.
- Armed at −100 pt, disarmed at −88 pt, so a trembling finger cannot buzz twice.
- Lock needs −70 pt up, more up than left, and not armed.
- Each hold has a turn number. An answer from an older turn is dropped.

## Timeline

| t | What | How |
| --- | --- | --- |
| 0 | FAB → 0.86, ring fills | `press`, `ring` on the UI thread in `onBegin` |
| ~100 ms | Overlay mounts hidden, so the commit frame has nothing to build; a quick tap never pays for it | JS timer, cleared on finalize |
| 260 ms | 18 ms haptic, shock ring ×3.4, shell 52×52 → 332×64, orb → 1 with +6 velocity, microphone opens | `shell`, `orb`, UI thread in `onActivate`; then `scheduleOnRN` |
| drag | Orb 1:1 to −130 / −70; springs home on release | `drag`, `lock` |
| release | Shell collapses at +40 ms; transcript 25 → 15 px, bottom 212 → 104, card surface fades in | `back`, `card` |
| +260 ms | Two skeleton rows open, 80 ms apart, if the result is not in yet | `row` |
| result | Before +260: real rows open at +260, no skeleton. After: at once, or once the skeleton has been up 200 ms. So the longest added wait is 460 ms after release, and none after that. | `resolveWaitMs` |

**Geometry.** The FAB is 52 pt at right 25, bottom 50. The dock is concentric with it: its right edge is 6 pt past the FAB, width `min(332, W − right margin − 28)`, height 64, so the orb never leaves the thumb. Lock capsule sits above the orb, between the dock and 212. Everything is placed from the top, like today, because the overlay can be taller than the window on edge-to-edge Android.

**Layers, bottom to top:** scrim, dock shell, transcript/card, the FAB itself (it *is* the orb), lock's Send button, dial. The `GestureDetector` wraps a still 52 pt view and the orb moves inside it, so translating the orb cannot disturb the gesture.

**Waveform.** `stepWave` is a pure worklet over `{ targets, bars, velocity, sinceTick }`. Each tick shifts `targets` left and puts the current level at the right, next to the thumb; every frame integrates each bar's own 420/0.55 spring in ≤ 8 ms steps. One frame callback, active only in `live` and `lock`; 30 views read one shared value and change `scaleY` only.

**Reduced motion.** Springs land at once. No shock ring, no orb pop, no stagger, no word-by-word typing. Bars take the level directly, so there is still a sign that the phone is listening.

**TalkBack.** The FAB keeps "Open quick actions" and the "Add a task by voice" action, which goes straight to `lock` with labelled Send and Cancel buttons. The card is announced politely and its header is a heading.

**Errors.** Codes still go to `recordVoiceError`; the Voice screen shows `lastError`. The microphone prompt appears on the first hold. Every way of not recording says why: denied, asked (hold again), no pack, busy, interrupted, failed. A second toast never replaces the first.

## Files

| File | Holds |
| --- | --- |
| `src/design/motion.ts` | `fabSpring`, new `hold` numbers, `haptic.commit`, `haptic.arm` |
| `src/state/fab-hold.ts` | phases, `nextPhase`, `dragAt`, `resolveWaitMs`, `firstWords`, `dictatedTitle` |
| `src/state/waveform.ts` | `stepWave` |
| `src/state/spring-step.ts` | one spring step, used by the waveform and `withMomentum` |
| `src/design/momentum.ts` | `withMomentum`: a spring that keeps its velocity on reversal, on Reanimated's public `defineAnimation` |
| `src/state/capture-add.ts` | a captured sentence as a task, adding it, undoing it; used by Capture and the card |
| `src/components/fab-menu.tsx` | `FabMenu`: gesture, orb, ring, and which layer is up |
| `src/components/fab/use-walkie.ts` | the JS side of a hold: session, turns, phases, toasts |
| `src/components/fab/dock.tsx` | shell, waveform, timer, lock capsule, × |
| `src/components/fab/panel.tsx` | transcript that becomes the card, skeleton |
| `src/components/fab/voice-card.tsx` | what was said and what it would do; Approve, Adjust, Decline |
| `src/components/fab/dial.tsx` | the morph dial |

## Tasks

### Task 1: springs, haptics and the pure rules
Files: `src/design/motion.ts`, `src/design/momentum.ts`, `src/state/fab-hold.ts`, `src/state/spring-step.ts`, `src/state/waveform.ts`; tests `test/fab-hold.test.ts`, `test/waveform.test.ts`, `test/fab-spring.test.ts`; `test/perf/setup.ts` (stand-in for `withMomentum`). Add only: the old menu still uses `hold`, `holdTarget` until Task 4.

- `motion.ts`: `export const fabSpring = { press, ring, shell, orb, level, bar, drag, lock, back, card, row }`, each from one helper taking (k, ζ). `haptic.commit` (Android: `Vibration.vibrate(18)`, else a medium impact) and `haptic.arm` (Android: `Vibration.vibrate([0, 12, 40, 20])`, two short pulses; else rigid impact). No-ops on web, never throw.
- `spring-step.ts`: `stepSpring(x, v, to, k, c, dtMs): [x, v]`, a pure worklet, mass 1, at most 64 ms per call, integrated in ≤ 4 ms semi-implicit steps.
- `momentum.ts`: `withMomentum(to: number, s: { stiffness: number; damping: number }, o?: { velocity?: number; delayMs?: number; done?(finished?: boolean): void }): number`, a worklet built on `defineAnimation`. Starts from the current value with the previous animation's velocity **in either direction**, plus `velocity`. While `delayMs` runs, the previous animation keeps running and its velocity at the end of the delay is what carries over (so never wrap it in `withDelay`, which hides the velocity). Reduced motion lands at once. Ends exactly on `to` when both distance and velocity are negligible for the size of the move. A new start with the same target uses the new spring's numbers.
- `fab-hold.ts`, all worklets:
  - `PHASE = { idle: 0, arm: 1, live: 2, lock: 3, think: 4, reply: 5 } as const`, `type Phase`, `type FabEvent = 'down' | 'move' | 'hold' | 'up' | 'lock' | 'send' | 'ready' | 'close' | 'abort'`.
  - `nextPhase(phase: Phase, event: FabEvent, armed = false): Phase`. An event that means nothing in a phase returns the phase unchanged.
  - `WALKIE = { holdMs: 260, mountMs: 100, dragMax: 130, cancelAt: 100, cancelOff: 88, lockAt: 70, collapseMs: 40, rowsMs: 260, staggerMs: 80, minSkeletonMs: 200, dockW: 332, dockH: 64, transcriptBottom: 212, cardBottom: 104, liveFont: 25, cardFont: 15 }`.
  - `dragAt(dx, dy, wasArmed): { x: number; y: number; armed: boolean; lock: boolean }` with x in [−130, 0], y in [−70, 0].
  - `resolveWaitMs(elapsedMs): number`: `260 − elapsed` up to 260, then `max(0, 460 − elapsed)`.
  - `firstWords(text, n): string` (whitespace collapsed; everything when n ≥ the count) and `wordCount(text)`.
- `waveform.ts`: `BARS = 30`, `TICK_MS = 55`, `type Wave`, `restingWave(): Wave`, `stepWave(w, level, dtMs, still): Wave`. `still` (reduced motion) puts bars on their targets. Clamp level to 0..1 and drawn bars to 0..1.
- Tests: `withMomentum` keeps opposing velocity on reversal (the value first goes further, then turns), honours the delay with the old motion continuing, and lands exactly; every row of the state table and every meaningless pair; damping equals the spec sheet to 0.1 for all eleven; hysteresis; lock refused while armed or when more left than up; resolve waits at 0, 100, 260, 261, 459, 460, 5000; a loud reading appears at the right-hand bar and moves left one bar per 55 ms; bars overshoot, then settle; 200 ms and 5 s frame gaps stay finite; silence is flat.

### Task 2: a spoken task on the preview
Files: `src/state/capture-add.ts`, `src/state/capture.ts`, `src/state/voice-action.ts`, `src/app/capture.tsx`; tests `test/capture-add.test.ts`, `test/voice-action.test.ts`.

- Move the default reading of a sentence (minutes, deadline, `near`, options, project) and the building of the `Task` out of `capture.tsx` into pure functions, and adding with its exact Undo into one function. Capture must behave as before; its tests pass unchanged.
- `VoicePreview` `capture` becomes `{ kind: 'capture'; text: string; draft: CaptureDraft | null }`. `CaptureDraft` has the title, minutes, slot (start, end, reason) or null, and deadline: what Capture's untouched Add would write. `null` when the title is too short.
- `draftStillFits(draft, seenNow, now, tz)`: false once the slot has started or the local day has changed. DST test.

### Task 3: the voice card
Files: `src/components/fab/voice-card.tsx`, `src/app/voice-action.tsx` (temporary host inside `Sheet`), `test/voice-sheet.test.ts` → `test/voice-card.test.ts`.

- `VoiceCard({ said: Utterance, onClose(): void, transcriptStyle? })` takes over everything `Preview` did: editing the words with a 300 ms re-read, nothing approvable while an edit waits, the stale notice, one Approve at a time, Adjust (other times, other tasks), up to 3 candidates in `pick` with a "Show all" when there are more, `meant`, "Open as capture", Undo that never claims more than it did.
- Look: eyebrow header "1 CHANGE READY" (`changesReady(n)`), or "CHOOSE A TASK", "CHOOSE A TIME", "NOTHING CHANGED". A row: bold title; metadata, e.g. "Task · Tomorrow 10:00–10:30" or "Today 14:00 → Tomorrow 15:00–15:30"; badge `NEW`, `MOVE`, `FOCUS` or `CARRY`. Notes and reason under the row. Approve full width; Adjust and Decline side by side under it.
- NEW: Approve label "Add task"; checks `draftStillFits` against the real clock; toast and Undo as Capture. Adjust opens Capture with the words.

### Task 4: hold to talk
Files: `src/components/fab-menu.tsx`, `src/components/fab/use-walkie.ts`, `src/components/fab/dock.tsx`, `src/components/fab/transcript.tsx` (until Task 5), `src/components/fab/dial.tsx` (moved as is), `src/voice/dictation.ts`, `src/state/fab-hold.ts` and `motion.ts` (drop what PAR-069 leaves unused); test `test/fab-walkie.test.ts` driving the real gesture callbacks.

- Everything in State machine, Timeline up to release, Waveform, Reduced motion, TalkBack and Errors. The transcript shows above the dock, word by word, 25 px. Release goes through the old `onDictated` for now.
- `dictation.ts`: level on `fabSpring.level`; `prepare` goes if nothing calls it.

### Task 5: the transcript becomes the card
Files: `src/components/fab/panel.tsx`, `use-walkie.ts`, `fab-menu.tsx`, `main-pager.tsx`; delete `app/voice-action.tsx`, `voice/pending.ts`, `voice/route.ts`, their `_layout` entry and tests (move assertions that still hold).

### Task 6: the morph dial
File: `src/components/fab/dial.tsx`. Each action's disk grows out of the button to its place on the `shell` spring, nearest first; labels follow; the pill keeps stretching out of the circle. Closing folds back on `back` from wherever it is, keeping velocity; reopening mid-close works.

### Task 7: documents
`docs/product/backlog.md` (new entry; PAR-069 marked superseded), `docs/asr/DEVICE_CHECK.md`, `docs/asr/SPIKE_AND_DECISIONS.md` point 1, microphone copy that describes the old gesture.

## Verification

- Automated: the pure rules, the card, and the whole gesture path in Node with stand-ins for native modules (down, hold, drag, lock, send, cancel, app left, call, denied, no pack, late answers).
- **Not provable here:** feel, frame rate, haptics, TalkBack, real microphone and blur. Those are listed for the Pixel in `docs/asr/DEVICE_CHECK.md` and are not claimed.
