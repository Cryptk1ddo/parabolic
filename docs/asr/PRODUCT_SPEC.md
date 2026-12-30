**v3 changes:** records founder decisions; adds EN/RU plan-change commands and RU parsing; limits v1 to one EN/RU pack.
# Parabolic walkie-talkie ASR — MVP v3
**PAR-ASR-PROD | VECTOR | 30 Dec 2026 (CET).** **F** = fact; **A** = assumption; **E** = estimate. Code facts: **[Pack]** = `/workspace/parabolic-asr/TINYASR_WALKIE_TALKIE.md` (dev/r6-mvp @ 361e8b4). No verified user data.

**Settled by founder (30 Dec 00:54 CET, relayed by ATLAS):** trigger = existing plus-button hold (PAR-069); Atlas hold deferred. Scope = capture + move, start Focus, carry leftover. EN/RU only, manual language. Dev-client rebuild approved on the VPS if necessary; no spend approved.

**Current state (F):** [Pack] hold plus 450 ms opens the menu; keep still 580 ms to talk; slide left cancels. Release sends only a title to Capture via `voice/dictation.ts` (expo-speech-recognition). Atlas has no hold gesture; no voice commands or search exist; Capture parses English dates only.

**Jobs, ranked (A):** (1) capture a task; (2) move a task, start Focus, carry a leftover to tomorrow; (3) search — later; (4) ask the agent — later.

**UX:** Holding shows live partials, level meter and language. Slide left cancels and discards. Release ends recording, not pauses; cap 30 s (E); calls or leaving the app cancel. TinyASR finalises on release with its final full-context pass (**F**, ARCHON `/workspace/archon/PAR-ASR-ENG/TECH_PLAN.md`). On failure show the partial marked "Check this text"; silence → retry or type. Keep TalkBack dictation; ask microphone permission on first use; denied → Settings or typing.

**Closed local grammar** (whole utterance must match; normalise case and final punctuation)
| Intent | EN | RU |
|---|---|---|
| Capture | [add [task]] <text>: "add call Sam tomorrow"; "write report" | [добавь [задачу]] <текст>: «добавь позвонить Саше завтра в 15:00» |
| Move | move <task> to <when>: "move budget review to Friday" | перенеси <задача> на <когда>: «перенеси отчёт на послезавтра в 15:00» |
| Focus | start focus on <task>: "start focus on budget review" | начни фокус на <задача>: «начни фокус на отчёте» |
| Carry | carry <task> [over] to tomorrow: "carry budget review to tomorrow" | отложи <задача> до завтра: «отложи отчёт до завтра» |

Any other speech without a command prefix opens editable Capture. Unsupported commands (including delete), missing dates, conflicting dates or multiple actions → show the problem, with **Open as capture** or **Decline**. Capture shows the extracted date and saves only on explicit Save.

**RU dates:** сегодня, завтра, послезавтра; в/во + понедельник, вторник, среду, четверг, пятницу, субботу, воскресенье (also на + weekday, and nominative forms); в 15:00 (also digits «в 15 00», «в 15 часов»). Local time; a weekday means its next occurrence after today. Apply the same date set to capture and move; EN commands: today, tomorrow, day after tomorrow, weekdays, with optional numeric time. Carry: tomorrow only.

**Target resolution:** fuzzy-match the spoken title only against unfinished tasks in **Today** (Carry: Today's leftovers). Normalise case, punctuation, ё→е, EN articles and basic RU endings. Unique exact match, or one fuzzy match ≥0.85 (E) leading the next by ≥0.15 (E) → preview. Otherwise show up to 3 candidates ≥0.60 (E) for the user to pick, or pick manually if none. Never guess.
**Confirmation:** every command opens a preview showing task and before/after → **Approve · Adjust · Decline**; edits reparse. Nothing auto-applies. Undo after apply or capture save. No deletes. Pinned tasks cannot be moved or carried; show why. Recheck the task at Approve; if changed, refresh the preview.

**Languages:** user picks EN or RU manually; default = phone locale if EN/RU, else EN. TinyASR uses one language per recognition. Mixed speech: edit or re-record in one language.

**Download:** on first use show sizes; consent required; HTTPS, Wi-Fi by default, optional per-download mobile data. Progress, Cancel, Retry; verify SHA-256. One pack: **en-ru-uk 31.9 MiB** ([TinyASR](https://huggingface.co/TelegramMessenger/TinyASR), Apache-2.0) + VAD 1.85 MiB = **33.7 MiB** (F). Installed pack works offline. Settings show storage and delete both files together; exclude from backup.

**Fallback:** if no pack or download fails, use typing by default. expo-speech-recognition fallback stays disabled until ARCHON proves on the Pixel that it works in airplane mode and sends no speech data online. Default Android recognition can send audio to servers, and its offline flag may have no effect ([Android](https://developer.android.com/reference/android/speech/SpeechRecognizer)). Allow only Android 13+ dedicated on-device recognition with an installed language; never cloud.

**Privacy (D2):** audio never leaves the device; memory only, cleared after completion, cancel, error or timeout. All parsing on device; no transcripts to agents, logs or analytics. Save only confirmed changes.

**Metrics — all E.** Founder-only Pixel test: 30 utterances each for EN and RU, covering all intents, some noise, no retained audio. Report per language.
- WER: EN ≤15%, RU ≤15%. Command intent accuracy ≥90%; target resolution ≥90% when one clear target exists; 100% of ambiguous cases ask or stop. RU date extraction ≥90%.
- Partial delay p50 ≤500 ms; cold load ≤1.5 s; release-to-final ≤700 ms warm, ≤1.5 s p95.
- ≥80% of captures saved as intended; undo <10% of applied changes. - Zero audio uploads, retained audio, transcript leaks, unconfirmed writes or unapproved pinned-task changes; 100% of cancellations discard and Undo tests restore. Any violation stops the test. Peak TinyASR memory ≤200 MB; zero crashes.

**Estimate (E, confirmed by ARCHON PAR-ASR-ENG, 30 Dec; `/workspace/archon/PAR-ASR-ENG/TECH_PLAN.md`)** (engineer-days): TinyASR integration and dev build 5.5–7.5; EN commands 1–2; RU commands and dates 2–3; preview/undo wiring 2–3; test pass 1.5–2. **Total 12–17.5 (96–140 h).** Parser = deterministic on-device rules, no LLM. ARCHON open items: verify pinned-task field on the current branch (absent in 17 Dec snapshot); APK signing certificate must match the installed app; Pixel model unknown; fallback decision open.

**Risks:** Russian inflections and similar titles cause wrong matches; misrecognition turns a capture into a command or vice versa; noise and mixed speech; conflicting RAM figures (~100–166 MiB, [Pack]); young upstream — pin a post-relicense Apache-2.0 revision and include attributions.

**Out of scope:** Atlas hold, Italian, Ukrainian and other languages despite pack contents, auto language ID, voice search, free-form agent chat, deletes, wake word, background listening, cloud ASR, audio history, spoken replies, iOS, public release, health or voice inference. No medical claims.

**Dependency:** ARCHON PAR-ASR-ENG; Pixel, Expo SDK 58 dev client (Expo Go unsupported, per ATLAS).

**Open founder decision:** enable the platform on-device fallback after ARCHON's verification, or keep typing only?
