# Research register

Every number the capacity and readiness model uses points here. Each entry says what the number claims, where it comes from, how strong that evidence is and whether a person has checked the source.

Design: `docs/superpowers/specs/2026-11-04-readiness-research-design.md`, section 4.

## How code points to an entry

Every exported `UPPER_CASE` constant in `packages/scheduler/src/capacity.ts`, `src/signals/` and `src/readiness/` carries a tag on the same line or in the comment block directly above it:

```ts
/** Smallest worthwhile change, as a share of the person's own SD. research: hrv.swc */
export const SWC_FACTOR = 0.5;
```

Several ids are separated by commas. `packages/scheduler/test/research-register.test.ts` fails when a constant has no tag, a tag names a missing entry, or an entry is malformed.

## Entry format

```md
## <id>
- Tier: research | heuristic | hypothesis
- Claim: what the source says, in one or two sentences
- Sets: the constants or rules this entry decides, with values
- Source: authors, year, title, journal
- Evidence: kind of study (optional)
- Population caveats: who was studied (optional)
- How we apply it: what Parabolic does with it
- Mainstream view: <id> | none   (required for a hypothesis)
- Verified: yes | no
```

Ids look like `topic.name`: lower case, one dot, letters, digits and underscores.

## Tiers

- **research**: published, peer-reviewed findings. May set a constant that changes readiness.
- **heuristic**: a product choice with no strong basis. Its `Source` is the word `heuristic`. It is labelled honestly, never given an invented citation.
- **hypothesis**: an untested claim (for example from Ray Peat's work). It may only define a feature whose prior weight is 0; calibration gives it weight only if it predicts that person's focus sessions better on held-out data. Each hypothesis names the mainstream view of the same question.

## Verifying an entry

Entries start as `Verified: no`. Their citations were drafted from memory and can be wrong. To verify one:

1. Find the source (paper, book or newsletter) and read at least the abstract and the result the entry relies on.
2. Correct the claim, the values or the citation if they differ. Add the DOI, ISBN or URL to `Source`.
3. Set `Verified: yes` in the same commit, and say in the commit message who checked it.

The register test prints how many entries are still unverified. Readiness components (spec work item 6) do not merge while their entries are unverified.
