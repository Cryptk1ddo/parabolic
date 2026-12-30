# TinyASR Phase 0 Spike Results & Binding Founder Decisions

Prepared: 30 Dec 2026 (Europe/Rome).

## 1. Binding Founder Decisions (Daniel, 30 Dec 00:54 CET)
1. **Trigger stays on the existing plus-button hold** (PAR-069, `apps/mobile/src/components/fab-menu.tsx`). Do NOT change the gestures or move to Atlas.
   - *Superseded by the FAB spec (`FAB_WALKIE_SPEC.md`, PAR-172):* the trigger is still the plus, but holding it for 260 ms now talks at once, with no menu first. A tap opens the menu.
   - *Since PAR-173* the plus is `LiquidFab` (`docs/PLAN_LIQUIDFAB.md`), and the preview's buttons read Discard, Adjust and Apply ("Add task", "Approve move", "Start focus"). The rules below still hold.
2. **v1 includes BOTH task capture AND plan-change voice commands**:
   - Task capture (with date/time/duration parsing).
   - Move a task (e.g. to tomorrow or another day/time).
   - Start Focus on a task.
   - Carry a leftover task to tomorrow.
   - One intent per utterance, parsed locally on device; NO network or LLM.
   - Commands ALWAYS go through a preview (since PAR-172, the assistant card) with **Approve / Adjust / Decline**. No write before Approve, never auto-apply, and **Undo** is available after applying.
   - Voice deletion is excluded. If a command is ambiguous or no confident target match exists, offer save-as-task or edit instead of guessing a target. Respect pinned tasks.
3. **English and Russian only** (`en-ru-uk` pack). Italian is deferred.
   - Add Russian dates/times/durations to `packages/capture/src/parse.ts` (e.g. "завтра", "послезавтра", "в пятницу", "на 30 минут", "в 15:00", "утром", "вечером") plus EN and RU voice command grammars, with comprehensive unit tests.
   - Manual language pick in Settings -> Voice (EN / RU); NO auto language ID (`tinylid`) in v1.
4. **One Android dev-client rebuild is approved**, built on the Hostinger VPS (NOT on the Mac).

## 2. Fallback Default
- Keep `expo-speech-recognition` as **on-device only** fallback (`requiresOnDeviceRecognition: true`), used ONLY when the TinyASR pack is missing or failed AND proven offline (disabled by default behind a feature/capability gate until verified in airplane mode on Pixel; otherwise fall back to typing). Never send audio to any server.

## 3. Privacy Requirements (Parabolic Rule D2)
- Audio never leaves the device and stays in memory only; never persist audio to disk.
- Zero transcripts in logs, logcat, analytics, or crash reports. Keep `patches/expo-speech-recognition+58.0.1.patch` intact and ensure the new Kotlin/C module never logs audio or transcript text.
- Only approved task content is saved.

## 4. Phase 0 Native Spike Results (Hostinger VPS, 30 Dec 2026)
- **Pinned upstream commit:** `https://github.com/dkaraush/tinyasr` @ `c2e03f26442ab2e4b9e14c3919a85eede2f86d84` (2026-12-29, Apache-2.0, crate v0.1.0, C API version **10**).
- **Library build:** `cargo build --release --target aarch64-linux-android --features c-api` with Android NDK `27.1.12297006` (API 26).
  - `libtinyasr.a` (arm64-v8a): 30 MB unstripped, 19 MB debug-stripped.
  - Linked into a stripped `arm64-v8a` JNI `.so` (`-Wl,--gc-sections -Wl,--exclude-libs,ALL` + `llvm-strip --strip-unneeded`): **898 KB** (918,832 bytes).
- **Artifact strategy:** Do NOT commit the 19-30 MB `libtinyasr.a` into git. Commit a reproducible build script `modules/parabolic-asr/scripts/build-tinyasr-android.sh` pinned to `c2e03f26442ab2e4b9e14c3919a85eede2f86d84` that produces `modules/parabolic-asr/android/src/main/jniLibs/arm64-v8a/libtinyasr.a` (gitignored) or accepts `TINYASR_ARM64_LIB` env var in CMake so VPS builds link the prebuilt static lib directly.
- **`tinyasr_session_finish` confirmed:** Verified in `src/session.rs:208` — `finish()` runs `self.redecode(true); self.close_last(); self.commit(true);` which executes the full-context second pass and emits a `commit` JSON event with punctuated words. No separate `tinyasr_file_*` re-run is required.
- **Host C API v10 EN & RU transcription test** (`tinyasr_load_file`, 100 ms chunks to `tinyasr_session_push`, then `tinyasr_session_finish`):
  - Model load time: **202.5 ms**
  - EN (2.45 s WAV, macOS Samantha): 433.7 ms (5.7x realtime), 7 partials -> "Move call mom to tomorrow at 3 PM."
  - RU (2.86 s WAV, macOS Milena): 610.0 ms (4.7x realtime), 6 partials -> "Иринеси позвонит маме на завтра в три часа."

## 5. Verified Model Pack URLs & Pinned SHA-256 Checksums
Source: GitHub raw at pinned Apache-2.0 commit `c2e03f26442ab2e4b9e14c3919a85eede2f86d84` (verified HTTP 200):

| File | URL | Compressed bytes | Compressed SHA-256 | Uncompressed bytes | Uncompressed SHA-256 |
| --- | --- | ---: | --- | ---: | --- |
| `en-ru-uk.tzf.gz` | `https://github.com/dkaraush/tinyasr/raw/c2e03f26442ab2e4b9e14c3919a85eede2f86d84/models/en-ru-uk.tzf.gz` | 33,400,935 | `5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53` | 38,257,705 | `78ab8bfdf294829dcc804ec9403283bb9ce4e69483ea59812c49ea5934b7ee69` |
| `silero_vad.onnx.gz` | `https://github.com/dkaraush/tinyasr/raw/c2e03f26442ab2e4b9e14c3919a85eede2f86d84/models/silero_vad.onnx.gz` | 1,936,861 | `4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13` | 2,204,103 | `f6f4407b41e05e277e7f5cfd9b9ae957b1dfe763c6076a934734c0b448e09b31` |

- Download on demand after user consent, Wi-Fi by default (with per-download mobile-data override), with progress / cancel / retry, SHA-256 verification before enabling, then gunzip into app files (excluded from backup).
- Also allow importing local pack files for developer testing.
- Ship attribution in Settings -> Voice / About: TinyASR (Apache-2.0, pinned `c2e03f2`), YODAS v3 (CC BY 3.0), Silero VAD (MIT).

## 6. Baseline Perf Numbers (on `dev/r6-mvp` @ `361e8b4`)
- `perf:bundle`: `minifiedKb: 4006`, `modules: 2140`, `appModules: 248`.
- `perf:render`: First frame 118 mounted (10.6 ms), After first frame 175 mounted (12.5 ms), Timeline next day 60 re-renders (3.7 ms).
