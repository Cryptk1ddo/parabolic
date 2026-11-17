# 0010: A Rust core, if measurements call for one, is bound through a local Expo module and UniFFI

- Status: Accepted in principle. Decision D4, made by Daniel on 2026-11-17: Rust is approved for whatever part of the app measurably improves speed, and only there. The binding approach below stands; what to build, and when, is decided by measurement (`docs/perf/rust-plan.md`). Nothing here is built: no candidate shows a clear measured win yet, and the deciding number is on the Pixel (PAR-143).
- Date: 2026-11-11
- Amends, if accepted: ADR 0001 (the engine is "pure TypeScript") and the wording of AGENTS.md rule 1, which would name the Rust core beside the two packages.

## Context
The goal is a reusable computational core in Rust for physiology, scheduling and prediction, adopted step by step and only where it measurably helps. The audit behind this record is in `docs/architecture/system-architecture.md`.

Three facts shape the decision:

1. The engine is about 2,550 lines of pure TypeScript and costs about a millisecond per refresh at realistic sizes, measured in Node. Only the day planner grows badly, and its cause is algorithmic. No number has been taken on the Pixel yet.
2. The app uses Continuous Native Generation. There is no `android/` or `ios/` directory and no local native module. Builds run on EAS. CI runs on Linux and has no native build.
3. Development and testing happen on one Android phone. HealthKit and iOS device testing are deferred (PAR-021), so any iOS claim can only be "it compiles".

## Options

| | A. Local Expo module, Kotlin and Swift, over UniFFI | B. uniffi-bindgen-react-native | C. Craby | D. Nitro module with a hand-written C++ bridge | E. Hand-written JSI in C++ over a C ABI | F. WebAssembly |
| --- | --- | --- | --- | --- | --- | --- |
| What it is | Rust built as a library; UniFFI generates Kotlin and Swift; a small Expo module exposes functions | Generates JSI C++ and a turbo-module straight from Rust | Rust-first turbo-module generator | Typed JSI bindings generated for C++, Swift, Kotlin; Rust reached through C++ | Everything by hand | Rust compiled to Wasm, run by the JS engine |
| Maturity | Expo Modules API and UniFFI for Kotlin and Swift are both in production use elsewhere | Its own documentation says "early development, and should not yet be used in production" (read 2026-11-11) | Its repository says it is under development with a stable release still to come | Nitro itself is established; the Rust leg is ours to write | Stable parts, all the risk is ours | Not available: the Hermes engine was not found to support WebAssembly (not confirmed for React Native 0.88) |
| Fits Expo prebuild | Yes: a module under `apps/mobile/modules/` is autolinked; no hand edits to generated projects | Not documented on the page read | Not documented | Yes, with `react-native-nitro-modules` as a new dependency | Needs a config plugin | |
| Call cost | One hop through Kotlin or Swift; arguments copied | Direct JSI, lowest | Direct JSI | Direct JSI | Direct JSI, lowest | |
| Code we own | Small: the module file and build scripts | Smallest | Small | Medium: C++ glue | Largest | |
| Risk | Two generated layers to keep in step | Tool is pre-production and being renamed | Tool is pre-production | Three languages at the boundary | Memory safety at the boundary is ours | |

## Decision (proposed)

1. **Option A.** A local Expo module at `apps/mobile/modules/parabolic-core` calls a Rust library through UniFFI's generated Kotlin and Swift. It is the only option in which every part is already used in production by others and nothing in the generated native projects is edited by hand.
2. **Coarse calls only.** The module exposes whole computations ("plan these days"), never small functions called in a loop. The planner calls the capacity model in its inner loop, so the two cross the boundary together or not at all.
3. **JSON strings in and out at first.** The TypeScript types stay the source of truth; Rust mirrors them with `serde`. PAR-147 measures the cost of this on a realistic payload. A binary format is adopted only if that number is a meaningful share of the budget.
4. **Asynchronous, off the JS thread.** Module functions are `AsyncFunction`s. The app keeps the last result on screen until the next arrives.
5. **The core is as pure as the TypeScript engine.** No clock, no randomness, no file or network access, no machine time zone. The caller passes `now` and an IANA zone. Rule 1 applies to it unchanged.
6. **Errors are values.** Rust returns `Result`; UniFFI turns it into a typed exception; the module rejects with a code. No error message contains input data, so nothing derived from health can reach a log (rule 7). A panic is caught at the boundary and reported as an error; it must not take the app down.
7. **TypeScript stays the reference.** A flag chooses the engine. Golden vectors written by the TypeScript engine are the contract the Rust core must reproduce. Until gate G2 passes, the flag is off in every build that reaches a tester.
8. **One crate with modules, not five crates.** `core/` holds one library, `parabolic-core`, with modules `time`, `signals`, `capacity`, `scheduler`. `substances` and `prediction` are not created until there is something to put in them.
9. **Nothing native is built before gate G1.** The Rust workspace and its parity tests (PAR-146) need no native build and can start earlier. The module (PAR-147) cannot.

Option B is the one to look at again when its documentation drops the pre-production warning: it removes the Kotlin and Swift layer and has the lowest call cost. Moving to it later changes the binding, not the Rust.

## Consequences
- **A second toolchain.** Rust, the Android NDK targets and `cargo-ndk` for Android; Xcode targets and an XCFramework for iOS. Contributors and agents who do not touch `core/` must not need any of it: `npm run ci` stays as it is and the Rust checks run as a separate CI job.
- **EAS builds must get the library.** Either EAS installs Rust in a pre-install hook and builds it, or CI builds the libraries and the module picks them up. PAR-147 tries the hook first and falls back if it adds more than five minutes.
- **A new development build** for every change to the module, as with any native module.
- **Time zones are the main parity risk.** The TypeScript engine reads zone rules from the phone through `Intl`. A Rust core carries its own time-zone database, which can differ from the phone's when rules change. Every ported time function needs the DST tests rule 2 already demands, run against the same vectors.
- **Floating point.** `exp` and `sin` may differ in the last bit between the JavaScript engine and Rust. Parity is exact for integers, strings and ordering and within 1e-9 for raw floats; any output the person sees is rounded by the engine before comparison.
- **App size grows** by the library for each ABI. Measured in PAR-147.
- **iOS is compile-checked only** until there is an iOS device and an Apple developer account (PAR-021).
- **Needs human review under AGENTS.md:** this record, the new toolchain, and the native build configuration the module brings.

## What was checked, and what was not
Checked on 2026-11-11:
- The uniffi-bindgen-react-native documentation (`jhugman.github.io/uniffi-bindgen-react-native`) carries the warning quoted above, lists synchronous and asynchronous calls in both directions, and says nothing about Expo prebuild.
- Search results describe Craby as under development, and a package built with it warns it is not ready for production. Its repository was not read directly.
- The app has no `android/`, `ios/` or `modules/` directory, and `react-native-worklets` 0.13 is installed.

Not checked: any build of any option; whether EAS build images include Rust; the cost of a module call on the Pixel; that UniFFI's current release generates bindings that compile against the Kotlin and Swift versions Expo SDK 58 uses; whether the Hermes engine in React Native 0.88 supports WebAssembly; whether the engine can run in a background worklet runtime, which would give an off-thread engine with no Rust at all.
