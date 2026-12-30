# Privacy and security baseline

This is an engineering baseline, not legal advice. A qualified EU privacy/regulatory reviewer must examine intended-purpose claims and processing before any external launch (roadmap release gate).

## Data classes
| Class | Examples | Rule |
| --- | --- | --- |
| Health (GDPR Art. 9) | sleep, HRV, resting HR, steps, energy/fatigue check-ins | on-device only, encrypted at rest, never synced, never sent to an LLM |
| Planning | tasks, sessions, recommendations | on-device, encrypted; synced only after ADR 0002, end-to-end encrypted |
| Planning text sent to a model provider | a goal's title and "done when", today's date and the deadline as local dates; the objective's name and notes only if ticked | off by default; sent only after consent for that provider, on a screen that names the fields; shown before each send; never includes health, calendar or derived-from-health data, or the placed schedule; a self-hosted endpoint counts as a server (ADR 0006, 0007) |
| Engine results sent to a model provider | today's readiness and the focus minutes that fit today, two rounded numbers worked out on the phone | never to a remote server. Only to a server the person owns, connected by them, after a second consent for that address, on top of the consent to send a goal (ADR 0011). No screen grants this yet, so today nothing is sent |
| Calendar | external events | read live (60 days back, up to the end of next quarter), held in memory only, never written |
| Speech | microphone audio and the words it becomes | audio held in memory only, at most 30 s; our buffers are zeroed after use, and TinyASR's own copy is freed when the recording ends but not zeroed; never stored, logged or sent; no network or model call to understand speech (ADR 0012); words kept only as an approved task or change |
| Derived from health | the daily estimate record (`EstimateDay`: readiness, the 10:00 estimate, tasks planned) | numbers derived from health signals, no reading itself; on-device, encrypted, never synced; included in export and delete |

## Controls (Sprint 1 unless noted)
- SQLCipher via `expo-sqlite`; key generated on first launch and held in `expo-secure-store` (Keychain / Android Keystore).
- No analytics SDK. Crash reporting, if added, must strip all domain payloads.
- Health permissions requested per metric, with a purpose string, only from the health settings screen and never during onboarding's first minute.
- The app works fully without health or calendar permission (no-device mode is a first-class path).
- The voice pack download is a request to GitHub. GitHub learns the IP address and that a pack was fetched, and nothing about the person or their tasks. The pack holds no personal data and is excluded from device backup.
- Export (JSON) and delete-everything available from Settings before the closed beta.
- The export file is **not encrypted** and includes health readings and check-ins. It goes only where the person sends it from the share sheet, and the data screen says so before the export.
- Import (PAR-165) replaces what is on the phone after a confirmation, with Undo. Health readings and consents in a file are ignored: consent is asked again on each phone, and readings come from its own health source.
- A database that cannot be opened is never deleted or replaced. The app says so and writes nothing until the person retries or chooses to go on without saving.
- A stored row that cannot be read stays in the encrypted database (copied aside if something is written over it) until the person deletes everything.
- Consent records versioned (`Consent` entity); revoking deletes the related samples.

## Open
- DPIA: likely required (systematic processing of health data). Owner: Daniel, before Week 11 beta. It must also cover planning text sent to each model provider: where it is processed, how long the provider keeps it, and that the app's delete does not reach a provider's own memory.
- Google Play health-apps declaration and Health Connect permissions rationale screen.
- Medical-device qualification: wording must stay "planning support", never diagnostic or performance claims.
