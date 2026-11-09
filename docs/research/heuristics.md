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

## heur.plausibility
- Tier: heuristic
- Claim: Some readings are not physically believable and come from a sensor or sync error, and only physiological metrics are judged against the person's own history; a very long sleep or a very big step day is often real.
- Sets: PLAUSIBLE ranges (spec 5.2 and 5.6), GATED_METRICS
- Source: heuristic
- How we apply it: a reading outside its range counts as missing; the outlier gate (stats.mad) applies only to GATED_METRICS
- Verified: no

## heur.primary_source
- Tier: heuristic
- Claim: Mixing two devices in one baseline compares numbers that are not comparable, so one source is used per metric.
- Sets: PRIMARY_WINDOW_DAYS = 14
- Source: heuristic
- How we apply it: the source with most days in the last 14 local days, newest sample on a tie, else most days in the last 60; other sources are ignored for that metric
- Verified: no

## heur.hrv_min_sleep
- Tier: heuristic
- Claim: HRV measured over a very short night is not representative of a normal night.
- Sets: HRV_MIN_ASLEEP_MIN = 180
- Source: heuristic
- How we apply it: HRV is rejected when that day has a night under 180 minutes; with no sleep data for the day it is not gated, so turning off sleep access does not disable HRV
- Verified: no

## heur.baseline_window
- Tier: heuristic
- Claim: A personal range needs enough days to be stable, and should follow slow change.
- Sets: BASELINE_DAYS = 60, SPREAD_MIN_DAYS = 14, OUTLIER_MIN_DAYS = 14
- Source: heuristic
- How we apply it: the centre uses up to 60 earlier days; the spread and the outlier gate start at 14 days; each day is judged only against the days before it
- Verified: no

## heur.outlier_direction
- Tier: heuristic
- Claim: A reading far from the person's history is more likely a real bad day when it looks worse, and more likely a glitch when it looks better; several days in a row in one direction are a real change.
- Sets: SHIFT_RUN_DAYS = 3
- Source: heuristic
- How we apply it: far from the history (stats.mad), a better-looking reading is dropped and a worse-looking one counts but stays out of the baseline; from the third day in a row in one direction the readings count, and all of them join the baseline
- Verified: no

## heur.links_sample
- Tier: heuristic
- Claim: A link needs enough days in each group, or enough weeks in total, before the app says anything about it.
- Sets: LINK_MIN_DAYS = 8 per group, LINK_MIN_WEEKS = 6 in total with LINK_MIN_WEEKS_SIDE = 2 on each side
- Source: heuristic
- How we apply it: under 8 days on either side a link reads "Too few to say"; the weekend link needs 6 of the roughly 8 weeks the 60-day Health Connect window holds, with at least 2 on each side
- Verified: no

## heur.links_conditions
- Tier: heuristic
- Claim: These cut-offs define the "with" group of each link in a way a person can recognise.
- Sets: LINK_HOURS_THRESHOLD = 7 h asleep, LINK_LATE_MEETING_HOUR = 18, WEEKEND_SHIFT_MIN = 30 minutes
- Source: heuristic
- How we apply it: a night of 7 h or more, a meeting ending after 18:00 and a Friday and Saturday sleep onset more than 30 minutes later than Monday to Thursday decide which group a day or week falls in
- Verified: no

## heur.links_effect
- Tier: heuristic
- Claim: A difference smaller than a minimum size is not worth calling real, however narrow its interval.
- Sets: LINK_MIN_EFFECT: slept_7h 15 min, asleep_before_usual 5 min, meeting_after_18 15 min, hrv_above_average 0.5 tasks, weekend_shift 5 min
- Source: heuristic
- How we apply it: "Looks real so far" needs the interval to exclude zero and the difference to reach this size; otherwise "Can't tell yet"
- Verified: no

## heur.links_other
- Tier: heuristic
- Claim: When the two groups also differ a lot in meeting time, tasks planned or share of weekend days, that may explain part of the link.
- Sets: LINK_OTHER_LIMITS: meetings 30 min per day, tasks planned 1 per day, weekends 20 points
- Source: heuristic
- How we apply it: a factor over its limit is named beside the link; the result is neither adjusted nor hidden
- Verified: no

## heur.calibration
- Tier: heuristic
- Claim: Calibration needs product choices that no study sets: how points map to probability, how noisy each kind of record is, and when a change is worth proposing.
- Sets: PROPOSAL_INTERVAL_DAYS = 7, POINTS_TO_PROB = 0.01, SESSION_NOISE_VAR = 0.25, CHECK_IN_NOISE_VAR = 0.04, NUISANCE_PRIOR_SD = 1, HYPOTHESIS_MIN_Z = 2, MIN_WEIGHT_CHANGE = 0.05, WEIGHT_STEP = 0.01
- Source: heuristic
- How we apply it: one point of readiness is worth one percentage point of success; check-ins are trusted more than sessions; a proposal needs a hypothesis to reach |z| of 2, a change of at least 0.05, rounds to 0.01, and comes at most weekly
- Verified: no
