# Heuristics

Product choices without a strong research basis. They are listed so nobody mistakes them for findings, and so calibration and the scenario suite can be used to revisit them.

## heur.meeting_load
- Tier: heuristic
- Claim: Many meeting minutes left in the day lower the energy available for focused work.
- Sets: meetingLoadPenalty: 45-minute allowance, 1 point per 20 minutes beyond it, at most 5 points
- Source: heuristic
- How we apply it: subtracted from capacity for meetings still ahead today
- Verified: no

## heur.labels
- Tier: heuristic
- Claim: Capacity reads better as five plain labels, and a day with no information sits slightly above the middle of the scale.
- Sets: NEUTRAL_READINESS = 65; labels Peak ≥ 80, Strong ≥ 65, Steady ≥ 50, Low ≥ 35, else Recover
- Source: heuristic
- How we apply it: the neutral value is used whenever nothing is known; missing data never moves it down
- Verified: no

## heur.points
- Tier: heuristic
- Claim: The size of each readiness component's effect (its points and caps) is a starting guess; the direction comes from the research entries.
- Sets: component points and caps in spec section 6.1
- Source: heuristic
- How we apply it: starting weights of 1, adjusted per person only by approved calibration
- Verified: no

## heur.min_baseline_days
- Tier: heuristic
- Claim: Five days of history are enough to compare a reading against a personal median, though not to know the normal spread.
- Sets: MIN_BASELINE_DAYS = 5 (ADR 0004)
- Source: heuristic
- How we apply it: a baseline with fewer days is reported as missing, with "n of 5 days"
- Verified: no

## heur.reference_wake
- Tier: heuristic
- Claim: Without sleep data, the daily rhythm assumes a 07:00 wake time.
- Sets: REFERENCE_WAKE_HOUR = 7
- Source: heuristic
- How we apply it: the default anchor for the intraday curve
- Verified: no

## heur.asleep_factor
- Tier: heuristic
- Claim: Before the recorded wake time the person is asleep, so capacity is much lower.
- Sets: ASLEEP_FACTOR = 0.55
- Source: heuristic
- How we apply it: multiplies capacity for times before the known wake time
- Verified: no
