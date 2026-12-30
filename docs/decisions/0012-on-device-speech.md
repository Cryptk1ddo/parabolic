# 0012: Speech is recognised on the phone by TinyASR, through a hand-written C bridge

- Status: Proposed. The founder decisions behind it were made on 2026-12-30 (`docs/asr/SPIKE_AND_DECISIONS.md`). This record, the module's native config and its `ACCESS_NETWORK_STATE` permission need Daniel's read before merge. The module is written; it has not been built by Gradle or the NDK, or run on a phone.
- Date: 2026-12-30
- Amends: ADR 0010, for speech only.

## Context
Holding the plus button must turn English or Russian speech into a task or a plan change without audio leaving the phone. The platform recogniser has not been shown to work offline on the test phone. TinyASR (Apache-2.0) is a Rust library that runs on the phone and ships a C API (`docs/asr/tinyasr.h`, version 10). A spike on the build machine built it for arm64-v8a and transcribed English and Russian on the build host. Nothing has run on a phone.

## Decision
1. **A local Expo module**, `apps/mobile/modules/parabolic-asr`: Kotlin and a small C bridge over TinyASR's C API. Android arm64-v8a only. iOS, web and older development builds run without it.
2. **A hand-written C bridge, not UniFFI**, because upstream already ships a C API. UniFFI would mean a second Rust crate of our own wrapping it.
3. **The library is pinned and not committed.** `scripts/build-tinyasr-android.sh` builds `libtinyasr.a` from commit `c2e03f26442ab2e4b9e14c3919a85eede2f86d84` with NDK 27.1.12297006. A build without the library has no speech and prints a warning; with `TINYASR_REQUIRED=1` it fails. The app uses the library only if it reports API version 10.
4. **The voice pack is downloaded, not bundled**, from two pinned URLs, after the person presses Download (Wi-Fi unless they allow mobile data). Size and SHA-256 are checked before and after unpacking. It is stored outside backup and device transfer.
5. **The platform recogniser stays off** behind `PLATFORM_SPEECH_VERIFIED_OFFLINE = false` until it is verified in airplane mode on the Pixel. When it is used, it must require on-device recognition.
6. **Audio stays in memory**, and every buffer of ours is zeroed after use. TinyASR keeps its own copy while a recording is recognised (at most 30 s) and frees it without zeroing it; upstream has no option for that. No audio or transcript goes into a log, an error message, analytics or the database. Errors carry a code.

## What differs from ADR 0010
- **Binding.** A C bridge instead of UniFFI (point 1 there).
- **Panics.** Upstream sets `panic = "abort"`, so a panic inside TinyASR closes the app and cannot be caught or reported as an error, unlike point 6 there. TinyASR's header says a damaged model file makes loading fail without a crash; files are also SHA-256 checked before they are trusted. Rust would pass the panic's message, which can quote text, to Android's crash report; the bridge hides `android_set_abort_message` from it, so the report has no message.
- **Purpose and gates.** This is a new capability, not a speed port of TypeScript. There is no TypeScript reference, golden vectors or engine flag (point 7 there), and it does not wait for gate G1 (point 9 there).
- **Strings.** Results are JSON text passed to JavaScript unread, as ADR 0010 point 3 allows.

## Consequences
- A new development build is needed for every change to the module.
- Building the library needs Rust and the Android NDK on the build machine only. `npm run ci` needs neither.
- Upstream is young (crate 0.1.0). Moving the pin means updating the header, the version check and this record.
- The pack is about 35 MB to download and 40 MB on the phone.
- Attribution is shown in the app: TinyASR (Apache-2.0), YODAS v3 (CC BY 3.0), Silero VAD (MIT).
