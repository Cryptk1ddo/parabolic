# TinyASR walkie-talkie implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: use superpowers:subagent-driven-development or superpowers:executing-plans, task by task. Steps use checkboxes.

**Goal:** hold the plus button, speak English or Russian, and get an editable task or a plan change to approve, with speech recognised on the phone by TinyASR.

**Architecture:** a local Expo module (`apps/mobile/modules/parabolic-asr`: Kotlin, a small C bridge, TinyASR's C API v10) records, recognises and manages the voice pack. Everything that decides what words mean is pure TypeScript: Russian dates, the command grammar and title matching in `packages/capture`, and the preview rules in `apps/mobile/src/state`. Screens show a preview and call store actions; nothing is written before Approve or Add.

**Tech stack:** Expo SDK 58 modules API, Kotlin, C, CMake, NDK 27.1.12297006, Rust (build machine only), TypeScript strict, Zustand, Vitest.

**Spec:** `docs/asr/SPIKE_AND_DECISIONS.md` (binding; wins over the others), `docs/asr/PRODUCT_SPEC.md`, `docs/asr/EVIDENCE_PACK.md`, `docs/asr/tinyasr.h`, `AGENTS.md`, `apps/mobile/AGENTS.md`, ADR 0010.

**Status:** plan only, 30 Dec 2026. Nothing here is built.

## What the audit found

| Finding | Effect on the plan |
| --- | --- |
| **No task has a "pinned" field.** `Task` has none, and nothing in the engine or store uses the word that way. The closest is `scheduledAt`, a time the person approved; blocking those would block most moves. | Founder question 1. Until answered: fixed events never move, and neither does the task in the open focus session. One function, `whyNotMovable`, holds the rule. |
| Local modules are autolinked from `apps/mobile/modules/` (the app's folder, as ADR 0010 says), not the repository root. | "`modules/parabolic-asr`" in the spec means `apps/mobile/modules/parabolic-asr`. |
| In JavaScript `\b` and `\w` know only Latin letters, so the English patterns cannot be copied for Russian. | Russian patterns use explicit letter classes with lookbehind. `hermesc` in this repo compiles them. |
| The spike's Russian result was "Иринеси позвонит маме на завтра **в три часа**." | Number words must parse. A misheard command verb becomes a question, never a guess. |
| `Cargo.toml` sets `panic = "abort"`. | A panic in TinyASR closes the app and cannot be caught, unlike ADR 0010 point 6. Files are SHA-256 checked before loading. ADR 0012 records the difference. |
| `decide(rec, 'undone')` restores the time but not `snoozedUntil` or `updatedAt`, and `'approved'` checks fixed events but not other tasks. | Voice moves go through a new store action that rechecks the slot and restores the task exactly. |
| A move already exists: Timeline drag → `proposeMove` → approve → `decideRecommendation`. | Voice reuses it, so voice moves appear in the same history. |
| Capture's "Added to your queue" toast has no Undo. | Added in Task 9. |
| Today's dictation uses the platform recogniser with no offline proof. | Task 7 gates it off. **On the current dev client, hold-to-talk stops working until the new build is installed.** |
| There is no `expo-network` dependency. | Wi-Fi is checked in Kotlin. No new npm dependency in this plan. |

## Global constraints

- English and Russian only, one per recognition, picked by the person. No language detection.
- Gestures stay as they are: 450 ms opens the menu, 580 ms more starts talking, 80 pt left cancels. TalkBack's "Add a task by voice" keeps working.
- Audio: `AudioRecord`, `VOICE_RECOGNITION`, 16 kHz mono PCM16, memory only, at most 30 s, overwritten with zeros after use. Never written to disk or sent anywhere.
- No audio or transcript in logs, logcat, analytics, crash text, error messages, navigation history of commands, or the database. Only approved task content is saved. `patches/expo-speech-recognition+58.0.1.patch` stays.
- No network or model call to understand speech. The only download is the pack, from the two pinned URLs, after the person presses Download.
- One intent per utterance. No voice deletion. Never guess a target. No write before Approve or Add. Undo after.
- Platform recogniser: `requiresOnDeviceRecognition: true`, off behind `PLATFORM_SPEECH_VERIFIED_OFFLINE = false`.
- Upstream is pinned to `c2e03f26442ab2e4b9e14c3919a85eede2f86d84`, C API version 10. `libtinyasr.a` is never committed.
- Android arm64-v8a only. iOS, web and old dev clients must run without the module. No native build on the Mac.
- `packages/capture` stays pure (rule 1). New time logic has a DST test (rule 2).
- Interface copy stays English and in sentence case, including labels read from Russian speech ("tomorrow at 15:00").
- Needs human review before merge: ADR 0012, `docs/security/`, the module's native config and its `ACCESS_NETWORK_STATE` permission.

## Architecture

```
hold plus ─ fab-menu ─ useDictation ─ chooseEngine ─┬─ parabolic-asr (pack installed)
                                                    ├─ expo-speech-recognition (gated off)
                                                    └─ none → Voice screen, or typing
release ─ final text ─ parseVoice ─┬─ capture → /capture (editable, Add)
                                   └─ command or problem → /voice-action (Approve · Adjust · Decline)
Approve ─ applyVoiceMove / openFocus ─ toast with Undo
```

**Native threads.** A capture thread reads 100 ms chunks into a memory queue. One engine thread owns every `tinyasr_*` call and drains it. Recording starts before the model has loaded, so the first words are kept. `prepare()` runs when the menu opens, 580 ms before talking can start. The engine thread is pinned to the big cores as `tinyasr.h` shows. The model is freed after 60 s idle, or when Android reports the UI hidden.

**Ending.** Release calls `tinyasr_session_finish`, which runs the full-context pass and returns the last `commit`. If it takes over 5 s or fails, the partial is used and marked "Check this text". Slide left, a call, loss of audio focus, a silenced microphone or leaving the app cancel and discard. At 30 s recording stops, the words stay, and letting go adds them.

**Bridge.** C returns the event JSON to Kotlin as UTF-8 **bytes**: `NewStringUTF` expects a different encoding. Kotlin passes the string to JS unread. Errors carry a code, never text.

**Pack.** Stored in `noBackupFilesDir/asr/`, which Android excludes from cloud backup and device transfer. Install: check 80 MB free → download `.gz` to a temporary file → check size and SHA-256 → gunzip → check again → rename both files into place → write the marker last. Without the marker the pack is absent.

**Without the library.** With no `TINYASR_ARM64_LIB` and no `jniLibs/arm64-v8a/libtinyasr.a`, Gradle skips the native part, prints one warning, and `isSupported()` is false. With `TINYASR_REQUIRED=1`, which the voice build sets, a missing library fails the build.

## Decisions made here

Change any of these before Task 1 if they are wrong.

1. **Weekdays.** Russian, and commands in both languages, mean the next one *after today*. Typed English capture keeps today's behaviour (Friday on a Friday is today), because its tests pin it.
2. **Parts of the day** are hints, not exact times: утром/morning 09:00, днём/afternoon 14:00, вечером/evening 19:00. The nearest opening that day is offered.
3. **Bare hours** 1 to 7 are afternoon, as in English today: "в три часа" is 15:00.
4. **Moving to a day without a time** keeps the task's time of day if that is free, else offers the nearest opening that day.
5. **A named time that is taken or outside the workday** is never swapped silently. The sheet says why and lists up to three openings; Approve waits for a choice.
6. **"Today"** for matching means open tasks in today's plan, plus those with a planned time today or earlier. Carry uses the same set.
7. **Typed text gets Russian parsing too.** Any Cyrillic letter selects the Russian reader.
8. **The pack survives "Delete everything"**: it holds nothing personal and has its own delete. The delete flow is unchanged.
9. **An interrupted download starts again.** No resume, no background service.
10. **Half-hour Russian forms** ("полтретьего") are not read. In a command they show "I didn't get the time".

## Review focus

Inputs the spec implies but does not name. Each has a test in the task shown.

1. "Перенеси отчёт на завтра на 30 минут": the last "на" is a length, not the day. Say what was not understood; do not match a task called "отчёт на завтра". (Task 5)
2. "Позвонить через 2 часа": must not become a 120-minute task called "Позвонить через". (Task 4)
3. The task changes between preview and Approve, by a calendar sync or by midnight passing. Refresh the preview and write nothing. (Task 8)
4. A new hold starts while the last one is still finishing. Late events from the first never reach the second. (Task 7)
5. A capture that begins like a command: "Move the sofa to the garage". Offer it as a task; lose no words. (Task 5)

## Order

| # | Task | Model | After |
| --- | --- | --- | --- |
| 1 | Module skeleton, build script, ADR 0012 | claude-sonnet-5-6 | – |
| 2 | Kotlin and C speech engine | claude-sonnet-5-6 | 1 |
| 3 | Voice pack installer | claude-sonnet-5-6 | 1 |
| 4 | Russian dates, times and lengths | claude-sonnet-5-6 | – |
| 5 | Command grammar and title matching | claude-sonnet-5-6 | 4 |
| 6 | Voice language setting, pack state, Voice screen | claude-sonnet-5-6 | 3 |
| 7 | Dictation on TinyASR | claude-sonnet-5-6 | 2, 6 |
| 8 | Voice preview rules and store action | claude-sonnet-5-6 | 5 |
| 9 | Preview sheet, routing, capture Undo | claude-sonnet-5-6 | 7, 8 |
| 10 | Backlog, privacy baseline, device checklist | claude-haiku-5-5 | 9 |
| 11 | Native build, measurements, final review | lead (Opus) | 10 |

1 and 4 can run side by side, as can 2 and 3; each pair touches different files. Everything else is in sequence.

**Every task ends the same way.** Run the four gates, at the same time where the machine allows: `npm run typecheck`, `npm run lint`, `npm test`, `npm run bundle:check` (together, `npm run ci`). All must exit 0. Then commit only the files listed. Never stage `.DS_Store`, `.agents/`, `.claude/`, `.codex/`, `.mcp.json`, `.superpowers/` or `docs/perf/*-latest.json`, which were already changed or untracked.

**DEEP mode gates.** One challenge of this plan by another model family is due before Task 1; it has **not** been run. One review of the whole diff is in Task 11.

---

### Task 1: Module skeleton, build script, ADR 0012

**Files**
- Create in `apps/mobile/modules/parabolic-asr/`: `expo-module.config.json`, `src/index.ts`, `android/build.gradle`, `android/CMakeLists.txt`, `android/src/main/AndroidManifest.xml`, `android/src/main/cpp/tinyasr.h` (copy of `docs/asr/tinyasr.h`), `android/src/main/cpp/parabolic_asr.c`, `android/src/main/java/studio/dfrnt/parabolic/asr/ParabolicAsrModule.kt`, `android/src/main/java/studio/dfrnt/parabolic/asr/TinyAsr.kt`, `scripts/build-tinyasr-android.sh`, `.gitignore`
- Create: `docs/decisions/0012-on-device-speech.md`, `apps/mobile/test/asr-module.test.ts`
- Modify: `apps/mobile/package.json` (`"lint": "eslint src modules/parabolic-asr/src"`)

**Produces** (`src/index.ts`; the contract for Tasks 2, 3, 6 and 7)

```ts
export type VoiceLang = 'en' | 'ru';
export type PackState = 'absent' | 'installed' | 'corrupt';
export type StopReason = 'cap' | 'interrupted' | 'background' | 'engine';
export type AsrErrorCode = 'E_NO_PACK' | 'E_MIC_BUSY' | 'E_MIC_DENIED' | 'E_ENGINE' | 'E_LANG'
  | 'E_NETWORK' | 'E_METERED' | 'E_CHECKSUM' | 'E_SPACE' | 'E_CANCELLED';
export interface PackFile { name: string; url: string; gzBytes: number; gzSha256: string; bytes: number; sha256: string }
export interface AsrEvents {
  onSpeech(e: { id: number; json: string }): void;
  onLevel(e: { id: number; level: number }): void;        // 0 to 1, every 100 ms
  onStopped(e: { id: number; reason: StopReason }): void;
  onInstall(e: { received: number; total: number; phase: 'download' | 'check' }): void;
}
export interface AsrModule {
  isSupported(): boolean;
  packInfo(): { state: PackState; bytes: number };
  network(): 'unmetered' | 'metered' | 'offline';
  installPack(files: PackFile[], allowMetered: boolean): Promise<void>;
  cancelInstall(): void;
  importPack(files: PackFile[], uris: string[]): Promise<void>;
  deletePack(): Promise<void>;
  prepare(): void;
  start(id: number, lang: VoiceLang): Promise<void>;      // resolves when the microphone is open
  finish(id: number): Promise<string>;                    // the last events as JSON
  cancel(id: number): void;
  addListener<K extends keyof AsrEvents>(name: K, fn: AsrEvents[K]): { remove(): void };
}
/** null on iOS, web, Expo Go, tests and older builds. */
export const asr: AsrModule | null;
```

- [ ] **Write the failing test** `asr-module.test.ts`. It reads files and never loads the native module:
  - `is Android only`: config `platforms` equals `['android']` and the module class is listed.
  - `is pinned`: the script contains `c2e03f26442ab2e4b9e14c3919a85eede2f86d84` and `27.1.12297006`, and the vendored header equals `docs/asr/tinyasr.h` byte for byte.
  - `never commits the library`: the module's `.gitignore` covers `android/src/main/jniLibs/`.
  - `cannot log speech`: no `.kt` or `.c` file matches `/\bLog\.|println|printStackTrace|__android_log|printf\(/`, and no file in `src/voice` or the module's `src` matches `/console\./`. Allow `snprintf`.
- [ ] Run `npx vitest run apps/mobile/test/asr-module.test.ts`; expect failure on missing files.
- [ ] **Write the module.** `asr` is `requireOptionalNativeModule('ParabolicAsr')`. The Gradle file follows `node_modules/expo-secure-store/android/build.gradle` (plugins `com.android.library` and `expo-module-gradle-plugin`), ABI filter `arm64-v8a`, and the library rule above. CMake links `libtinyasr.a` with `-Wl,--gc-sections -Wl,--exclude-libs,ALL -Wl,-z,max-page-size=16384`. The Kotlin functions exist and reject with `E_ENGINE` for now. `isSupported()` is true only when the `.so` loads and `tinyasr_version() == 10`. The manifest adds `ACCESS_NETWORK_STATE`.
- [ ] **Write the script.** `set -euo pipefail`; needs `ANDROID_NDK_HOME`; clones to a temporary folder; checks out the pin and fails if `git rev-parse HEAD` differs; runs `cargo build --release --target aarch64-linux-android --features c-api` with the API 26 linker; strips debug symbols with `llvm-strip`; copies to `jniLibs/arm64-v8a/`; prints size and SHA-256.
- [ ] **Write ADR 0012**, status Proposed: TinyASR through a hand-written C bridge, not UniFFI, because upstream ships a C API; `panic = "abort"`; downloaded pack; the platform recogniser gate; what changes from ADR 0010.
- [ ] Run gates. Run `bash -n` on the script. From `apps/mobile`, `npx expo-modules-autolinking resolve --platform android --json` lists `parabolic-asr`, and with `--platform apple` does not.
- [ ] Commit: `feat(asr): local TinyASR module skeleton and pinned build script`

**Acceptance:** CI is green with no Rust, NDK or library present; both bundles build; no binary is committed.

### Task 2: Kotlin and C speech engine

**Files**
- Modify: `cpp/parabolic_asr.c`, `TinyAsr.kt`, `ParabolicAsrModule.kt`
- Create beside them: `SpeechEngine.kt`, `MicCapture.kt`, `PcmQueue.kt`, `Interruptions.kt`; `android/src/test/java/studio/dfrnt/parabolic/asr/PcmQueueTest.kt`

**Consumes:** Task 1's contract. Files in `noBackupFilesDir/asr/`: `en-ru-uk.tzf`, `silero_vad.onnx`.
**Produces:** working `prepare`, `start`, `finish`, `cancel`, `onSpeech`, `onLevel`, `onStopped`.

- [ ] **Write `PcmQueueTest`** (JUnit, no Android): keeps order; stops accepting at 480,000 samples (30 s) and reports the cap once; `clear()` leaves every backing array zero.
- [ ] **Bridge.** `load(asrPath, vadPath)`, `free`, `sessionNew(lang)` with `beam` 0 and `low_cpu` 0, `push(ShortArray, n)` converting by `/32768f`, `finish`, `sessionFree`. Results are `jbyteArray`. Pin the engine thread and set threads right after load, using the header's sample. The error buffer is dropped, never returned.
- [ ] **Capture.** `VOICE_RECOGNITION`, 16,000 Hz, mono, PCM16, 1,600-sample reads. The level is RMS on a dB scale: −60 dB is 0, −15 dB is 1.
- [ ] **Interruptions.** Refuse with `E_MIC_BUSY` when `AudioManager.mode` is in call or in communication, or audio focus (`GAIN_TRANSIENT_EXCLUSIVE`) is refused. While recording, focus loss or a silenced client (API 29+) stops with `interrupted`, and `OnActivityEntersBackground` with `background`. Both discard.
- [ ] **Sessions.** Every event carries the caller's `id`. `cancel(id)` takes effect between pushes, frees the session on the engine thread and emits nothing more for that `id`. `start` during another session's `finish` waits its turn; recording does not.
- [ ] Extend `asr-module.test.ts`: no source in the module contains `FileOutputStream`, `MediaRecorder` or `setOutputFile` outside `PackInstaller.kt`.
- [ ] Run gates and commit: `feat(asr): on-device speech engine with live partials`

**Acceptance:** the four gates are green and the no-logging guard passes. The Kotlin and C are **not compiled on the Mac**; say so in the commit body. Task 11 compiles them.

### Task 3: Voice pack installer

**Files**
- Create: `PackInstaller.kt` beside the module class, `android/src/test/java/studio/dfrnt/parabolic/asr/PackInstallerTest.kt`, `apps/mobile/src/voice/pack.ts`, `apps/mobile/test/voice-pack.test.ts`
- Modify: `ParabolicAsrModule.kt`

**Produces** (`pack.ts`)

```ts
export const PACK_ID = 'en-ru-uk';
export const PACK_FILES: PackFile[];            // the two rows of SPIKE_AND_DECISIONS §5, names 'en-ru-uk.tzf' and 'silero_vad.onnx'
export const PACK_DOWNLOAD_BYTES: number;       // 35_337_796
export const PACK_INSTALLED_BYTES: number;      // 40_461_808
export const megabytes: (bytes: number) => string;               // 35_337_796 → '35 MB'
export const installProblem: (code: string) => string | null;    // null for E_CANCELLED
```

- [ ] **Write the failing test:** both sums equal the constants above; every URL starts with `https://github.com/dkaraush/tinyasr/raw/c2e03f26442ab2e4b9e14c3919a85eede2f86d84/models/`; the four SHA-256 values equal those in `docs/asr/SPIKE_AND_DECISIONS.md`, read from the file; `megabytes` gives `35 MB` and `40 MB`; `installProblem` returns distinct copy for `E_NETWORK`, `E_METERED`, `E_CHECKSUM`, `E_SPACE`, and null for `E_CANCELLED`.
- [ ] **Write `PackInstallerTest`** with an injected stream opener and a temporary folder: a good pair installs; one flipped byte gives `E_CHECKSUM` and leaves nothing behind; cancel mid-stream leaves nothing; a failed second file keeps an older installed pack working; a gzip larger than its declared size stops at that size.
- [ ] **Implement** the install order from the Architecture section. HTTPS only; hosts `github.com` and `raw.githubusercontent.com`, checked again on every redirect. Without `allowMetered`, refuse with `E_METERED` unless the network has `NET_CAPABILITY_NOT_METERED`, and stop if that is lost midway. Report progress at most ten times a second.
- [ ] `importPack` reads content URIs and accepts the `.gz` or unpacked files, recognised by SHA-256, not by name. `deletePack` frees the model first, then removes both files and the marker. `packInfo` is `corrupt` when the marker is there but a size is wrong.
- [ ] Run gates and commit: `feat(asr): download, check and delete the voice pack`

**Acceptance:** no code path enables a file whose SHA-256 was not checked in that install.

### Task 4: Russian dates, times and lengths

**Files**
- Create: `packages/capture/src/ru.ts`, `packages/capture/test/ru.test.ts`
- Modify: `packages/capture/src/parse.ts` (use `ru.ts` when the text has a Cyrillic letter; export `dayLabel`, `dateDay`)

**Produces**

```ts
export interface SpokenWhen { day: Instant; minute: number | null; exact: boolean; label: string }  // exact: a clock time was named
export function parseCaptureRu(text: string, c: ParseContext): Parsed;
/** The whole text must be a day, a time, or both; otherwise null. */
export function readWhenRu(text: string, c: ParseContext): SpokenWhen | null;
export function numberRu(words: string): number | null;   // 0 to 59, digits or words
```

- [ ] **Write the failing tests**, with `NOW` as Tuesday 20 October 2026, 09:00 in Rome, like `parse.test.ts`:

| Said | Title | Read as |
| --- | --- | --- |
| Позвонить маме завтра | Позвонить маме | when 21 Oct, `tomorrow`, no time |
| Позвонить маме завтра в три часа | Позвонить маме | 21 Oct 15:00 |
| Встреча с Аней послезавтра в 15:00 | Встреча с Аней | 22 Oct 15:00 |
| Сдать отчёт в пятницу | Сдать отчёт | 23 Oct |
| Сдать отчёт во вторник | Сдать отчёт | 27 Oct (after today) |
| Купить молоко в 15 00 | Купить молоко | 20 Oct 15:00 |
| Купить молоко в пятнадцать часов | Купить молоко | 20 Oct 15:00 |
| Зарядка завтра в 7 утра | Зарядка | 21 Oct 07:00 |
| Почитать сегодня вечером | Почитать | 20 Oct 19:00 |
| Написать план завтра утром на 30 минут | Написать план | 21 Oct 09:00, 30 min |
| Прочитать статью на полчаса | Прочитать статью | 30 min |
| Уборка полтора часа | Уборка | 90 min |
| Уборка на два часа | Уборка | 120 min, no when |
| Уборка в два часа | Уборка | 20 Oct 14:00, no length |
| Уборка на 1 час 30 минут | Уборка | 90 min |
| Сдать отчёт до пятницы | Сдать отчёт | deadline 23 Oct 18:00 |
| Сдать отчёт к 15:00 | Сдать отчёт | deadline 20 Oct 15:00 |
| Оплатить счёт 12 ноября | Оплатить счёт | 12 Nov |
| Зал каждый понедельник | Зал | weekly, weekday 1, when 26 Oct |
| Зарядка каждый день | Зарядка | every day |
| Позвонить через 2 часа | unchanged | no when, no length |
| Прочитать «Понедельник начинается в субботу» | unchanged | no when (quoted text is left alone) |
| Завтрак с Олей | Завтрак с Олей | no when ("завтра" inside a word) |

  Also: `й` and `ё` in decomposed form read the same; `Позвонить` and `Звонок` set `call`; 24 October 20:00 plus "завтра в 9 утра" is 09:00 on the 25-hour day; 28 March 2026 plus "завтра в 9 утра" is 09:00 on the 23-hour day.
- [ ] Run `npx vitest run packages/capture`; expect the new file to fail and `parse.test.ts` to pass.
- [ ] **Implement.** Normalise to NFC first. Edge of a word: `(?<![а-яёa-z0-9])` and `(?![а-яёa-z0-9])` with the `i` flag. Match in the order length, deadline, repeat, when, as `parseCapture` does. Weekdays need all case forms (`пятница`, `пятницу`, `пятницы`, `пятнице`, `пятницам`). Labels come from `dayLabel`, so they are English.
- [ ] Run gates and commit: `feat(capture): read Russian dates, times and lengths`

**Acceptance:** `parse.test.ts` is unchanged and passes.

### Task 5: Command grammar and title matching

**Files**
- Create: `packages/capture/src/commands.ts`, `packages/capture/src/match.ts`, `packages/capture/test/commands.test.ts`, `packages/capture/test/match.test.ts`
- Modify: `packages/capture/src/index.ts`

**Consumes:** `SpokenWhen`, `readWhenRu`, `resolveDay`, `resolveTime`.
**Produces**

```ts
export type VoiceProblem = 'no_target' | 'no_when' | 'bad_when' | 'many' | 'unsupported' | 'unsure';
export type VoiceIntent =
  | { kind: 'capture'; text: string }
  | { kind: 'move'; target: string; when: SpokenWhen }
  | { kind: 'focus'; target: string }
  | { kind: 'carry'; target: string }
  | { kind: 'problem'; problem: VoiceProblem; text: string; meant?: string };   // meant: the corrected command, for 'unsure'
export function parseVoice(text: string, lang: 'en' | 'ru', c: ParseContext): VoiceIntent;
export function readWhenEn(text: string, c: ParseContext): SpokenWhen | null;
export function titleScore(spoken: string, title: string): number;              // 0 to 1
export type Match<T> = { kind: 'one'; item: T } | { kind: 'some'; items: T[] } | { kind: 'none' };
export function matchTitle<T extends { title: string }>(spoken: string, items: T[]): Match<T>;
```

**Grammar.** Case and closing `.!?` are ignored; the whole text must match.
- EN: `[add [task]] <text>`; `move <task> to <when>`; `start focus on <task>`; `carry <task> [over] to tomorrow`.
- RU: `[добавь [задачу]] <текст>`; `перенеси <задача> на <когда>`; `начни фокус на <задача>`; `отложи <задача> до завтра`.
- Split at the **last** `to`/`на` whose remainder is entirely a when. If none qualifies: `no_when` when there is no separator, else `bad_when`.
- EN when: today, tomorrow, day after tomorrow, weekdays (with optional `on`/`next`), optional time, "at three", morning, afternoon, evening. Weekdays fall after today.
- `delete`, `remove`, `удали` or `удалить` as the first word: `unsupported`.
- `and`/`и` followed by another command verb: `many`.
- First word not a command, but within 3 edits of `перенеси`, or 1 of `move`, `carry` or `отложи`, **and** the corrected text matches a move or carry in full: `unsure`, with `meant`. Otherwise it is a capture.

- [ ] **Write the failing tests** for `parseVoice`:
  - All nine example sentences from the spec's table give the stated intent and target.
  - `Move call mom to tomorrow at 3 PM.` → move, target `call mom`, 21 Oct 15:00, exact.
  - `Move plan trip to Rome to Friday` → target `plan trip to Rome`.
  - `Перенеси отчёт на послезавтра в 15:00` → 22 Oct 15:00. `перенеси отчёт на завтра утром` → minute 540, `exact: false`.
  - `Иринеси позвонит маме на завтра в три часа.` → `unsure`, `meant` starting `перенеси позвонит маме`.
  - `Принеси документы` → capture. `Remove old photos` → `unsupported`.
  - `Move the sofa to the garage` → `bad_when`, `text` unchanged. `Move budget review` → `no_when`. `Move to Friday` → `no_target`.
  - `Перенеси отчёт на завтра на 30 минут` → `bad_when`.
  - `Move A to Friday and start focus on B` → `many`.
  - `Перенеси отчёт на вторник` said on a Tuesday → 27 Oct. `Move X to Tuesday` gives the same day.
  - Empty or punctuation-only text → capture with empty text.
- [ ] **Write the failing tests** for matching (`some` lists at most 3, best first):

| Spoken | Tasks | Result |
| --- | --- | --- |
| the budget review | Budget review; Budget plan | one: Budget review |
| отчёте | Отчёт; Отчёт за квартал | one: Отчёт (exact after normalising) |
| квартального отчета | Квартальный отчёт | one |
| позвонит маме | Позвонить маме; Позвонить папе | one: Позвонить маме |
| budget | Budget review; Budget plan | some, both |
| отчёт | Сдать отчёт за квартал | some, one item (0.81, under 0.85) |
| call sam | Call Sara | some, one item (0.78) |
| report | Report; Report | some, both |
| зал | Купить молоко | none |

- [ ] **Implement `titleScore`.** Normalise: NFC, lower case, `ё`→`е`, punctuation to spaces, drop `the a an my`. For Cyrillic words over 4 letters, remove one ending: the longest that matches of `иями ями ами ого его ому ему ыми ими иях ах ях ов ев ей ом ем ой ый ий ая яя ое ее ую юю ые ие ам ям ы и а я о е у ю ь`. Word similarity is `1 − edits / longer length`. `cover(A, B)` is each word of A's best similarity in B, averaged by word length. Score is `0.7 × cover(spoken, title) + 0.3 × cover(title, spoken)`.
- [ ] **Implement `matchTitle`.** Exactly one title with the same normalised words, in order: `one`. Several: `some`. Otherwise `one` when the best is ≥ 0.85 and leads by ≥ 0.15; `some` for those ≥ 0.60; else `none`. These scores were tried on the pairs above.
- [ ] Run gates and commit: `feat(capture): English and Russian voice commands`

**Acceptance:** no input returns a move, focus or carry with an empty target; `parseVoice` never throws on 1,000 generated strings mixing command words, dates and noise from a fixed seed.

### Task 6: Voice language setting, pack state, Voice screen

**Files**
- Create: `apps/mobile/src/voice/language.ts`, `apps/mobile/src/voice/use-voice-pack.ts`, `apps/mobile/src/app/voice.tsx`, `apps/mobile/test/voice-language.test.ts`, `apps/mobile/test/voice-pack-state.test.ts`
- Modify: `state/store.ts`, `state/persistence.ts`, `app/settings.tsx`, `app/_layout.tsx`, `test/persistence.test.ts`

**Produces**

```ts
// language.ts
export const voiceLangFor = (saved: VoiceLang | null, locale: string): VoiceLang;    // saved, else ru for ru-*, else en
// store: voiceLang: VoiceLang | null; setVoiceLang(lang: VoiceLang): void; 'voiceLang' in META_KEYS; null after wipe()
// use-voice-pack.ts
export type PackView =
  | { kind: 'unsupported' } | { kind: 'absent' } | { kind: 'corrupt' } | { kind: 'installed'; bytes: number }
  | { kind: 'busy'; phase: 'download' | 'check'; fraction: number }
  | { kind: 'failed'; message: string; metered: boolean };
export function createPackStore(module: AsrModule | null): StoreApi<{ view: PackView; refresh(): void; install(allowMetered: boolean): Promise<void>; cancel(): void; remove(): Promise<void>; importFiles(uris: string[]): Promise<void> }>;
export const usePack: UseBoundStore</* the store above, made with the real module */>;
```

- [ ] **Write the failing tests** with a fake module: no module → `unsupported`; install goes absent → busy → installed; `E_CANCELLED` returns to `absent` with no message; `E_METERED` sets `metered: true` and a second `install(true)` works; `E_CHECKSUM` can be retried; two quick `install` calls start one download; `voiceLangFor(null, 'ru-RU')` is `ru`, `(null, 'it-IT')` is `en`, `('en', 'ru-RU')` is `en`; `voiceLang` survives save and load, a broken stored value reads as null, and it is not in the export.
- [ ] **Build the screen** from `Screen`, `Group`, `NavRow`, `Segmented`, `Button`:
  - Language: English / Русский, always usable.
  - Voice pack, absent: "Download the voice pack to talk instead of type. 35 MB to download, 40 MB on this phone. Your speech is recognised here and never sent anywhere." Buttons "Download on Wi-Fi" and, on a metered network, "Use mobile data this time".
  - Busy: progress, "Cancel". Failed: the reason, "Try again". Installed: size, "Delete voice pack" with a second press to confirm.
  - Unsupported: "Talking isn't available in this version of the app. You can type instead."
  - Developer import, only when `__DEV__ || LABS`.
  - About: TinyASR, Telegram, Apache-2.0, `c2e03f2`; trained mainly on YODAS v3, CC BY 3.0; Silero VAD, MIT. Each links to its licence.
- [ ] Add the `/voice` screen to the stack and "Voice" to Settings, with a status of language and pack state. Regenerate typed routes.
- [ ] Run gates and commit: `feat(mobile): Voice settings with language and pack download`

**Acceptance:** nothing is downloaded without a press; every state above can be reached with the fake module; controls are at least 44 pt with roles and labels.

### Task 7: Dictation on TinyASR

**Files**
- Create: `apps/mobile/src/voice/events.ts`, `apps/mobile/src/voice/engine.ts`, `apps/mobile/src/voice/tinyasr-session.ts`, `apps/mobile/test/voice-engine.test.ts`
- Modify: `voice/dictation.ts`, `voice/transcript.ts`, `components/fab-menu.tsx`, `components/main-pager.tsx`, `test/dictation.test.ts`

**Produces**

```ts
// events.ts
export interface Words { done: string; live: string }
export function applyEvents(w: Words, json: string): Words;    // unreadable JSON returns w unchanged
// engine.ts
export const PLATFORM_SPEECH_VERIFIED_OFFLINE = false;
export function chooseEngine(a: { supported: boolean; pack: PackState; platformReady: boolean; verified: boolean }): 'tinyasr' | 'platform' | 'none';
// tinyasr-session.ts
export interface Said { text: string; sure: boolean }          // sure is false when only a partial was available
export function createTinySession(module: AsrModule, on: { heard(t: string): void; level(n: number): void; problem(p: DictationProblem): void; cap(): void }): { start(lang: VoiceLang): Promise<DictationProblem | null>; finish(): Promise<Said>; cancel(): void };
// dictation.ts: useDictation keeps { heard, problem, start, cancel }; adds { capped, prepare }; finish(): Promise<Said>
// FabMenu: onDictated(said: Said): void; onNoVoice(): void
```

`DictationProblem` gains `no_pack`, `busy` and `interrupted`.

- [ ] **Write the failing tests:**
  - `applyEvents`: commits append; a partial replaces the last partial; a word with `"join": true` attaches without a space; `replace` swaps all committed words; `eou` changes nothing; `[]` and broken JSON change nothing.
  - `chooseEngine`: installed and supported → `tinyasr`; absent, corrupt or unsupported → `none` with `verified: false`, even when the platform is ready; → `platform` only with both flags true.
  - Session, with a fake module: events with another `id` are ignored; a second `start` before the first `finish` resolves keeps both texts apart; `finish` after 5 s (fake timers) or a rejection gives the partial with `sure: false`; `cancel` leaves no text and calls the module once; `onStopped` with `interrupted` or `background` reports `interrupted` and drops the text; `cap` keeps it.
- [ ] **Wire `useDictation`.** TinyASR first; the existing platform path stays, gated, with `lang` `en-US` or `ru-RU`. Ask for the microphone with `PermissionsAndroid`; a first request still returns `asked`.
- [ ] **Wire the menu.** `prepare()` in `commit`. Leaving the app hides the menu. With `no_pack`, nothing is recorded and `onNoVoice` runs: it opens `/voice` when the module is supported, else Capture with "Talking isn't available in this version. Type it instead." At the cap the hint reads "30 seconds is the most. Let go to add." Show the language, EN or RU, beside the hint.
- [ ] Until Task 9, `onDictated` still opens Capture with `dictatedTitle(said.text)`.
- [ ] Run gates, `npm run perf:render`, and commit: `feat(mobile): hold to talk with on-device TinyASR`

**Acceptance:** `fab-hold.test.ts` and the `hold` timings are unchanged; mounts in the first frame stay at 118; with the module absent the app starts and typing works.

### Task 8: Voice preview rules and store action

**Files**
- Create: `apps/mobile/src/state/voice-action.ts`, `apps/mobile/test/voice-action.test.ts`
- Modify: `state/store.ts`, `test/store.test.ts`

**Consumes:** `parseVoice`, `matchTitle`, `slotAt`, `nearestSlots`, `proposeMove`, `blockersOf`.
**Produces**

```ts
export interface Fingerprint { updatedAt: Instant; scheduledAt: Instant | null; estimateMin: number }
export type VoicePreview =
  | { kind: 'move'; carry: boolean; task: Task; rec: Recommendation; seen: Fingerprint; before: string; after: string; notes: string[] }
  | { kind: 'times'; task: Task; why: string; options: Instant[] }          // Approve waits for a choice
  | { kind: 'focus'; task: Task; before: string; after: string; notes: string[] }
  | { kind: 'pick'; intent: 'move' | 'focus' | 'carry'; why: string; tasks: Task[] }
  | { kind: 'problem'; title: string; detail: string; meant?: string }
  | { kind: 'capture'; text: string };
export interface VoiceWorld { input: EngineInput; todayPlan: PlanBlock[]; activeFocus: ActiveFocus | null }
export function voiceTargets(w: VoiceWorld): Task[];
export function whyNotMovable(task: Task, w: VoiceWorld): string | null;
export function voicePreview(text: string, lang: VoiceLang, w: VoiceWorld, chosen?: { taskId?: Id; start?: Instant }): VoicePreview;
// store: null when moved; otherwise nothing was written
applyVoiceMove(rec: Recommendation, seen: Fingerprint): 'changed' | 'taken' | null;
```

- [ ] **Write the failing tests** for `voicePreview`:
  - A move with a free exact time: `before` "Today 14:00" or "No time yet", `after` "Tomorrow 15:00–15:30".
  - A taken time, or one outside the workday: `times` with a reason naming what is there, and at most 3 openings, all on that day.
  - A day without a time keeps 14:00 if free, else the nearest opening. A full day gives `times` with no options.
  - A task moved to the time it already has: `problem`.
  - The spoken name matches a fixed event better than any task: `problem`, "“Stand-up” is a fixed event, so it stays where it is."
  - The task in the open focus session cannot be moved or carried, with the reason.
  - Two similar titles: `pick` with those. No match: `pick` with all of today's tasks. No tasks today: `problem`.
  - A task done, or planned only for a later day, is never a target.
  - After the deadline, or waiting on another task: still a preview, with a note.
  - Focus while another session is open: a note that the open one is shown first.
  - A move across 25 October 2026 keeps the local hour.
- [ ] **Write the failing tests** for `applyVoiceMove`: it moves only that task; returns `changed` when the task was edited, finished or deleted since; returns `taken` when an event or task now covers the slot, or it has passed; in both cases tasks and recommendations are the same objects as before; Undo restores `scheduledAt`, `snoozedUntil` and `updatedAt` exactly and marks the recommendation `undone`; Undo after a later edit to that task keeps the edit and says so; other tasks added meanwhile stay.
- [ ] **Implement.** `applyVoiceMove` checks `seen`, then `slotAt`, then calls `decide(rec, 'approved', …)`. Reasons pass through `proposeMove(…, reason)`: "You asked to move it to Friday."
- [ ] Run gates and commit: `feat(mobile): voice plan changes with exact undo`

**Acceptance:** over generated days (reuse the helpers in `packages/scheduler/test/engine.test.ts`), no applied voice move overlaps a fixed event.

### Task 9: Preview sheet, routing, capture Undo

**Files**
- Create: `apps/mobile/src/app/voice-action.tsx`, `apps/mobile/src/voice/pending.ts`, `apps/mobile/src/voice/route.ts`, `apps/mobile/test/voice-route.test.ts`
- Modify: `components/main-pager.tsx`, `components/approve-button.tsx` (label as a prop, default "Approve move"), `app/capture.tsx`, `app/_layout.tsx`, `test/perf/first-run.test.ts`

**Produces**

```ts
// pending.ts: memory only, never in route params, the store or the database
export function holdUtterance(u: { text: string; lang: VoiceLang; sure: boolean }): void;
export function takeUtterance(): { text: string; lang: VoiceLang; sure: boolean } | null;    // clears it
// route.ts
export function routeFor(said: Said, lang: VoiceLang, c: ParseContext): { to: 'capture'; title: string; check: boolean } | { to: 'voice-action' } | { to: 'nothing' };
```

- [ ] **Write the failing tests:** a plain sentence goes to capture; "add call Sam tomorrow" reaches capture as "Call Sam tomorrow"; a command or problem goes to `voice-action`; silence goes nowhere; `sure: false` sets `check`; `takeUtterance` is empty the second time. In `first-run.test.ts`, `/voice` and `/voice-action` render on an empty store.
- [ ] **Build the sheet** from `Sheet` (amber, as it waits for a decision):
  - The words in an editable field, with "Check this text" when not sure. Edits reparse after 300 ms; nothing is written.
  - Task title, then before → after, then notes. The reason is always shown (rule 5).
  - **Approve** ("Approve move", "Start focus"), **Adjust** (task and time choices, the same rows as `times` and `pick`), **Decline**, which closes and drops the words.
  - Problems: what was not understood, "Open as capture" and "Decline". `unsure` adds "Did you mean “{meant}”?", which only fills the field.
  - `changed` or `taken` at Approve: rebuild the preview, say "This changed while you were looking. Check it again.", write nothing.
  - Approve a move: toast "Moved to tomorrow 15:00. Fixed events untouched." with Undo. Approve focus: `replace` with Focus through `openFocus`; its Discard is the undo, as nothing is saved until the session starts.
  - Opened with nothing pending (a link, or a restart): close.
- [ ] **Capture:** show "Check this text" when asked, and give the "Added to your queue" toast Undo.
- [ ] Regenerate typed routes, run gates, `npm run perf:render`, and commit: `feat(mobile): approve, adjust or decline what you said`

**Acceptance:** no path from speech to a store write skips Approve or Add; the transcript never appears in route params of `/voice-action`; Capture still receives a title parameter, as today.

### Task 10: Backlog, privacy baseline, device checklist

**Files:** `docs/product/backlog.md`, `docs/security/privacy-baseline.md`, `docs/architecture/data-model.md` (`voiceLang`), `docs/asr/DEVICE_CHECK.md`

- [ ] Backlog: one PAR-171 entry in the style of PAR-168: rules, screens, known limits, tested, not yet checked on the phone.
- [ ] Privacy baseline: a "Speech" row (memory only, never stored or sent, words kept only as an approved task) and a line that the pack download reveals to GitHub only that a pack was fetched.
- [ ] `DEVICE_CHECK.md`: every Pixel check from "Checks on the Pixel" below, as empty boxes.
- [ ] Run gates and commit: `docs(asr): backlog, privacy baseline and device checklist`

### Task 11: Native build, measurements, final review (lead)

- [ ] On the VPS: run the build script; run the Kotlin tests with `./gradlew :parabolic-asr:testDebugUnitTest`; build the arm64 dev client with `TINYASR_REQUIRED=1`. Fix compile errors in small commits with gates green.
- [ ] Confirm the APK's signing certificate matches the installed app, so data on the phone survives the update. If it does not, stop and ask.
- [ ] Record `.so` and APK size, `perf:bundle` against 4,006 KB and 2,140 modules, and `perf:render` against 118 and 175 mounts.
- [ ] One review of `d0d180b..HEAD` by another model family, with this plan and the spec. Fix blockers and majors, then rerun gates.
- [ ] Hand over with what was and was not checked. No push, merge or pull request without a yes.

## Checks on the Pixel (Daniel; agents cannot do these)

- 30 utterances per language, all intents, some noise. Targets: word errors ≤ 15%, intent ≥ 90%, target ≥ 90% when clear, Russian dates ≥ 90%, every ambiguous case asks.
- Partial delay p50 ≤ 500 ms; cold load ≤ 1.5 s; release to final ≤ 700 ms warm and ≤ 1.5 s p95; peak memory ≤ 200 MB.
- Airplane mode: works with the pack installed.
- A call, the Home button and slide-left each discard. After 30 s, letting go adds.
- Download on Wi-Fi and on mobile data, cancel, retry, delete.
- `adb logcat` while speaking shows no words.
- Approve, Undo, Decline for each command. TalkBack from start to finish.
- Separately: the platform recogniser in airplane mode. Only a pass allows changing `PLATFORM_SPEECH_VERIFIED_OFFLINE`.

## Risks

| Risk | What limits it |
| --- | --- |
| Kotlin and C are first compiled in Task 11, after the JS is done | If the VPS is reachable, compile right after Tasks 2 and 3 instead |
| A panic in TinyASR closes the app | Checked files, fixed input format; the pin moves only after a new spike |
| A wrong final text reads as a command | Preview shows task, before and after; Approve is always needed |
| GitHub raw links limit or remove the files | Checksums make any mirror safe; changing hosts is one constant and the host list |
| Speed and memory on the Pixel are unknown | Greedy beam and one thread are the first settings to try |

## Out of scope

Atlas hold, Italian, Ukrainian, language detection, voice search, agent chat, deletion, wake word, spoken replies, iOS, paragraph formatting, context biasing, resuming downloads.

## Questions for Daniel

1. **What is a pinned task?** The app has no such field. The plan protects fixed events and the task in focus. Adding a real pin is a separate issue.
2. **Is it acceptable that hold-to-talk stops on the current dev client** once Task 7 lands, until the new build is installed?
3. **Who runs the VPS build**, and is the signing key there?
