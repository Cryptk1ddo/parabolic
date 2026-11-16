# Parabolic

The adaptive action system: one question, answered continuously. What is the most valuable thing you can realistically do right now?

Local-first, explainable, and built so that health signals inform suggestions without ever dictating them.

## Status: Sprint 0

- `packages/scheduler`: capacity model, 7-factor ranking, day planner that never overlaps fixed events, postpone slots, approve/undo, learning from sessions. **40 tests**, including 300 generated days across 4 zones and both 2026 DST changes.
- `apps/mobile`: Expo SDK 58 app with Feed (paging, swipe right to complete, swipe left for later, checkpoint after five cards), Focus (timer, ×60 demo speed, session review), Task (score breakdown, postpone with preview → approve → undo), Capture, Timeline, Insights, You (scenarios, health-adaptation toggle, approval queue). Bundles for Android, iOS and web.
- All data is demo data, in memory. Persistence is PAR-008.

## Run it

```bash
npm install
npm run ci                       # typecheck, lint, tests, Android + iOS bundle check

# On a device (needs a development build once; Expo Go lacks native modules added in Sprint 1)
cd apps/mobile
npx eas-cli@latest build --profile development --platform android
npx expo start --dev-client

# Quick look in a browser
npx expo start --web
```

From the repo root, `npm start` (or `npm run android` / `npm run web`) runs the same commands in `apps/mobile`. Do not run `npx expo start` or `npm install expo` in the root: the root is not an app, and Expo will fail with `Unable to resolve "../../App"`.

## Read first
- `AGENTS.md`: rules for every contributor and coding agent
- `docs/decisions/`: ADRs, including **0003 (open): roles of the mobile app vs the macOS menu-bar app**
- `docs/product/backlog.md`: Sprint 1 issues, sized for one PR each
- `docs/architecture/system-architecture.md`: layers, measured baseline, and what would have to be true before anything moves to Rust
- `docs/security/privacy-baseline.md`
