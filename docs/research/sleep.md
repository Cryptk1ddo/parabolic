# Sleep

## sleep.need
- Tier: research
- Claim: Adults should sleep 7 or more hours a night regularly; less is associated with impaired performance and health risks.
- Sets: SLEEP_NEED_MIN = 420, SLEEP_NEED_MAX = 540 (personal median clamped to this range)
- Source: Watson NF, Badr MS, Belenky G, et al. Recommended amount of sleep for a healthy adult: a joint consensus statement of the American Academy of Sleep Medicine and Sleep Research Society. Sleep. 2015;38(6):843–844.
- Evidence: expert consensus from systematic evidence review
- Population caveats: adults 18–60
- How we apply it: sleep need is the person's own median sleep, but never below 7 h or above 9 h
- Verified: no

## sleep.debt
- Tier: research
- Claim: Performance deficits from chronic sleep restriction accumulate across nights, and recovery takes several nights; one long night does not erase the debt.
- Sets: DEBT_NIGHTS = 7, DEBT_DECAY = 0.8, DEBT_POINTS_PER_HOUR = -3, DEBT_CAP = -15
- Source: Van Dongen HPA, Maislin G, Mullington JM, Dinges DF. The cumulative cost of additional wakefulness. Sleep. 2003;26(2):117–126. Belenky G, Wesensten NJ, Thorne DR, et al. Patterns of performance degradation and restoration during sleep restriction and subsequent recovery. J Sleep Res. 2003;12:1–12. Kitamura S, Katayose Y, Nakazaki K, et al. Estimating individual optimal sleep duration and potential sleep debt. Sci Rep. 2016;6:35812.
- Evidence: controlled laboratory sleep-restriction studies
- Population caveats: healthy adults in laboratory conditions
- How we apply it: shortfall against need over the 7 nights before last night, older nights weighted by 0.8 per night; the 0.8 decay and the point sizes are heuristics within this range (heur.points)
- Verified: no

## sleep.sri
- Tier: research
- Claim: Irregular sleep timing, measured by the Sleep Regularity Index, is associated with worse outcomes independently of sleep duration.
- Sets: REGULARITY_THRESHOLD = 70, REGULARITY_POINTS = 0.2, REGULARITY_CAP = -5
- Source: Phillips AJK, Clerx WM, O'Brien CS, et al. Irregular sleep/wake patterns are associated with poorer academic performance and delayed circadian and sleep/wake timing. Sci Rep. 2017;7:3216. Windred DP, Burns AC, Lane JM, et al. Sleep regularity is a stronger predictor of mortality risk than sleep duration: a prospective cohort study. Sleep. 2024;47(1).
- Evidence: observational (students; large cohort)
- Population caveats: true SRI uses minute-level sleep/wake data; Parabolic estimates it from session start and end times, which is an approximation
- How we apply it: a small penalty below a regularity of 70
- Verified: no

## heur.sleep_cycles
- Tier: heuristic
- Claim: Sleep moves through repeating cycles of roughly 90 minutes that each end in REM, so counting REM blocks approximates the number of cycles in a night.
- Sets: MIN_REM_FOR_CYCLE_MIN = 5 (a shorter REM block does not end a cycle)
- Source: heuristic
- How we apply it: a cycle ends at the end of a REM block of at least 5 minutes; sleep after the last such block belongs to the last cycle; a night with no REM counts as one cycle. Shown only on the night screen, labelled estimated, and it never changes capacity
- Verified: no
