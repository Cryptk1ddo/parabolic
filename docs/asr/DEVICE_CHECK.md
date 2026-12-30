# TinyASR device check (Pixel)

For Daniel. Agents cannot run these checks. Tick a box only when the check passed on the phone. Write the measured numbers on the line. A check that did not run stays empty, with a note why.

Session details: Build ____________  Date ____________  Done by ____________

## Before you start

- [ ] **Build:** a new dev client built on the VPS with `TINYASR_REQUIRED=1`, for arm64-v8a. Build: ____________
- [ ] **Export first:** export the data and keep the file off the phone, as in `docs/product/pixel-session-checklist.md`. The first-run and import checks there erase data.
- [ ] **Signing certificate:** the new APK is signed with the same certificate as the installed app, so data survives the update. Checked on: ____________
- [ ] **Old dev client:** hold-to-talk is off on a client built before the module. Confirmed on: ____________

## Recognition accuracy

Use 30 utterances per language, covering all intents, with some background noise.

- [ ] **Word errors:** target ≤ 15%. Measured EN ______ %  RU ______ %
- [ ] **Intent right:** target ≥ 90%. Measured EN ______ %  RU ______ %
- [ ] **Target right when clear:** target ≥ 90%. Measured EN ______ %  RU ______ %
- [ ] **Russian dates right:** target ≥ 90%. Measured ______ %
- [ ] **Ambiguous cases ask:** every one asks, none guesses. Asked ______ of ______

## Speed and memory

- [ ] **Partial delay:** p50 ≤ 500 ms. Measured ______ ms
- [ ] **Cold model load:** ≤ 1.5 s. Measured ______ s
- [ ] **Release to final, warm:** ≤ 700 ms. Measured ______ ms
- [ ] **Release to final, p95:** ≤ 1.5 s. Measured ______ s
- [ ] **Peak memory:** ≤ 200 MB. Measured ______ MB

## Offline and recording

- [ ] **Airplane mode:** dictation works with the pack installed. Result: ____________
- [ ] **Call:** a call during a hold discards the words. Result: ____________
- [ ] **Home button:** pressing Home during a hold discards the words. Result: ____________
- [ ] **Slide left:** sliding left during a hold discards the words. Result: ____________
- [ ] **30 seconds:** at 30 s recording stops, the words stay, and letting go adds them. Measured ______ s
- [ ] **Microphone silenced from the start:** hold while a call or a voice recorder already has the microphone. Talking stops with a message, not an empty result. Result: ____________
- [ ] **Microphone already in use:** another app is recording when the hold starts. The message shows, nothing is written. Result: ____________
- [ ] **Hands-free (accessibility):** at the 30 s cap it reads "30 seconds is the most. Tap send to add." Result: ____________
- [ ] **First microphone request:** asked once, from the hold. Result: ____________

## Pack

- [ ] **Download on Wi-Fi:** completes, and Voice shows the pack as installed. Measured ______ s, ______ MB
- [ ] **Download on mobile data:** note exactly what the screen says. Result: ____________
- [ ] **Cancel during a stalled download:** the download stops and the phone keeps no partial files. Result: ____________
- [ ] **Losing Wi-Fi midway:** the download stops with a clear message. Retry works. Result: ____________
- [ ] **Retry:** an interrupted download starts again from the beginning. Result: ____________
- [ ] **Delete:** the pack is removed and dictation says it is not installed. Result: ____________
- [ ] **Import of pack files, development build:** both files are picked and installed. Result: ____________

## Privacy

- [ ] **Logcat:** `adb logcat` while speaking shows no words and no transcript text. Result: ____________

## Commands, preview and undo

- [ ] **Each command:** Approve, Undo and Decline work for each command type in the grammar. Types checked: ____________
- [ ] **Move:** Approve shows "Moved to … Fixed events untouched." Undo puts the task back exactly. Result: ____________
- [ ] **Decline:** nothing changes and the words are dropped. Result: ____________
- [ ] **Capture:** "Check this text" appears when the final pass did not finish and only the live words were kept. Result: ____________
- [ ] **Capture Undo:** "Added to your queue" can be undone. Result: ____________
- [ ] **Changed while looking:** a task changes after the preview. Approve says "This changed while you were looking. Check it again." and writes nothing. Result: ____________
- [ ] **Card to Capture:** Adjust on a new task, and "Open as capture", open Capture with the words. Result: ____________
- [ ] **Card to Focus:** "Start focus" closes the card and opens the session. Result: ____________

## Layout and access

- [ ] **Keyboard:** editing the words on the card lifts it above the keyboard, and its buttons can be reached. Result: ____________
- [ ] **TalkBack:** from start to finish, including "Add a task by voice". Result: ____________

## The plus: dial and hold to talk (PAR-172)

JavaScript only: a reload on the installed dev client is enough, no new build.

- [ ] **Tap:** a quick tap opens the dial, growing out of the button. Every action works. Closing it halfway and reopening does not jump. Result: ____________
- [ ] **Hold:** at about a quarter of a second it buzzes once, the dock stretches left and the orb stays under the thumb. Result: ____________
- [ ] **First words:** speak the moment it buzzes. The first word is not lost. Result: ____________
- [ ] **Waveform:** it follows the voice, lies flat in silence and does not stutter. Result: ____________
- [ ] **Slide left:** two short pulses at 100 pt, once. The dock turns red. Letting go cancels; sliding back does not. Result: ____________
- [ ] **Slide up:** locks at 70 pt. The finger can lift. Send adds, × cancels. Result: ____________
- [ ] **Release at once:** hold until the buzz and let go. It says "Didn’t catch that. Nothing saved.", never nothing at all. Result: ____________
- [ ] **Card:** the words shrink into the card with no jump. It resolves when the result is ready, with no fixed wait. Result: ____________
- [ ] **New task:** "Call Marco tomorrow at ten" shows NEW with its time. "Add task" adds it, Undo removes it, Adjust opens Capture. Result: ____________
- [ ] **Hold again over a card:** the card goes, nothing is saved, and it listens. Result: ____________
- [ ] **Permission:** on a fresh permission, the first hold asks. After allowing it says to hold again; after refusing it says where to allow it. Result: ____________
- [ ] **Pager:** holding and sliding left never turns the page underneath. Result: ____________
- [ ] **Remove animations on:** no bounce, and the bars still show that it listens. Result: ____________

## Platform recogniser

- [ ] **Airplane mode:** the platform recogniser works offline. Only a pass allows changing `PLATFORM_SPEECH_VERIFIED_OFFLINE`. Result: ____________
