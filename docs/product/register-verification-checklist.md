# Register verification checklist


40 entries: 16 heuristic, 5 hypothesis, 19 research.

Prepared 2026-11-09 from the `Verified: no` entries in `docs/research/`. Work item 6 of the readiness design does not merge until these are checked. Edit the entry in its own file under `docs/research/`, set `Verified: yes`, and say who checked it in the commit message.

**For research entries:** open the source, read the abstract and the result the entry relies on, confirm the claim and the value in *Sets* match, fix any citation that is wrong and add a DOI or URL.

**For heuristics:** nothing to look up. Confirm you accept it as a product choice and the value is what you want.

**For hypotheses:** confirm the source says what is claimed *and* that the mainstream view it names is fair. These stay at weight 0 either way.


## Heart rate variability and resting heart rate (`hrv.md`, 5 entries)

- [ ] **`hrv.log`** (research)
  - Claim: RMSSD is right-skewed; its natural log is closer to normally distributed, so means, SDs and z-scores are computed on ln(RMSSD).
  - Sets: all HRV statistics use ln(RMSSD)
  - Source: Plews DJ, Laursen PB, Kilding AE, Buchheit M. Heart rate variability in elite triathletes, is variation in variability the key to effective training? A case comparison. Eur J Appl Physiol. 2012.
  - Check: source supports the claim; value matches; citation and DOI correct.
- [ ] **`hrv.rolling7`** (research)
  - Claim: A 7-day rolling mean of ln(RMSSD) tracks training status more reliably than single daily values, which are noisy; at least 3 values in the 7 days are needed for a usable mean.
  - Sets: ROLLING_DAYS = 7, ROLLING_MIN_VALUES = 3
  - Source: Plews DJ, Laursen PB, Stanley J, Kilding AE, Buchheit M. Training adaptation and heart rate variability in elite endurance athletes: opening the door to effective monitoring. Sports Med. 2013;43:773–781.
  - Check: source supports the claim; value matches; citation and DOI correct.
- [ ] **`hrv.swc`** (research)
  - Claim: Changes smaller than about 0.5 times the person's own between-day SD are within normal variation (the smallest worthwhile change).
  - Sets: SWC_FACTOR = 0.5
  - Source: Buchheit M. Monitoring training status with HR measures: do all roads lead to Rome? Front Physiol. 2014;5:73. Hopkins WG. Measures of reliability in sports medicine and science. Sports Med. 2000.
  - Check: source supports the claim; value matches; citation and DOI correct.
- [ ] **`hrv.cv`** (research)
  - Claim: A rising coefficient of variation of daily ln(RMSSD) over a week can signal accumulating strain, even when the mean is stable.
  - Sets: HRV_CV_POINTS = -2
  - Source: Plews et al. 2012 (hrv.log); Flatt AA, Esco MR, papers on the ln(RMSSD) coefficient of variation in team-sport athletes (exact titles to be added at verification).
  - Check: source supports the claim; value matches; citation and DOI correct.
- [ ] **`rhr.band`** (research)
  - Claim: Resting heart rate is interpreted against the person's own baseline; a rise beyond normal day-to-day variation indicates strain, a fall within normal range indicates nothing.
  - Sets: resting HR uses SWC_FACTOR and the same band logic as HRV, with the sign reversed
  - Source: Buchheit M. Monitoring training status with HR measures: do all roads lead to Rome? Front Physiol. 2014;5:73.
  - Check: source supports the claim; value matches; citation and DOI correct.

## Sleep (`sleep.md`, 4 entries)

- [ ] **`sleep.need`** (research)
  - Claim: Adults should sleep 7 or more hours a night regularly; less is associated with impaired performance and health risks.
  - Sets: SLEEP_NEED_MIN = 420, SLEEP_NEED_MAX = 540 (personal median clamped to this range)
  - Source: Watson NF, Badr MS, Belenky G, et al. Recommended amount of sleep for a healthy adult: a joint consensus statement of the American Academy of Sleep Medicine and Sleep Research Society. Sleep. 2015;38(6):843–844.
  - Check: source supports the claim; value matches; citation and DOI correct.
- [ ] **`sleep.debt`** (research)
  - Claim: Performance deficits from chronic sleep restriction accumulate across nights, and recovery takes several nights; one long night does not erase the debt.
  - Sets: DEBT_NIGHTS = 7, DEBT_DECAY = 0.8, DEBT_POINTS_PER_HOUR = -3, DEBT_CAP = -15
  - Source: Van Dongen HPA, Maislin G, Mullington JM, Dinges DF. The cumulative cost of additional wakefulness. Sleep. 2003;26(2):117–126. Belenky G, Wesensten NJ, Thorne DR, et al. Patterns of performance degradation and restoration during sleep restriction and subsequent recovery. J Sleep Res. 2003;12:1–12. Kitamura S, Katayose Y, Nakazaki K, et al. Estimating individual optimal sleep duration and potential sleep debt. Sci Rep. 2016;6:35812.
  - Check: source supports the claim; value matches; citation and DOI correct.
- [ ] **`sleep.sri`** (research)
  - Claim: Irregular sleep timing, measured by the Sleep Regularity Index, is associated with worse outcomes independently of sleep duration.
  - Sets: REGULARITY_THRESHOLD = 70, REGULARITY_POINTS = 0.2, REGULARITY_CAP = -5
  - Source: Phillips AJK, Clerx WM, O'Brien CS, et al. Irregular sleep/wake patterns are associated with poorer academic performance and delayed circadian and sleep/wake timing. Sci Rep. 2017;7:3216. Windred DP, Burns AC, Lane JM, et al. Sleep regularity is a stronger predictor of mortality risk than sleep duration: a prospective cohort study. Sleep. 2024;47(1).
  - Check: source supports the claim; value matches; citation and DOI correct.
- [ ] **`heur.sleep_cycles`** (heuristic)
  - Claim: Sleep moves through repeating cycles of roughly 90 minutes that each end in REM, so counting REM blocks approximates the number of cycles in a night.
  - Sets: MIN_REM_FOR_CYCLE_MIN = 5 (a shorter REM block does not end a cycle)
  - Check: accept the value as a product choice.

## Circadian rhythm and time awake (`circadian.md`, 4 entries)

- [ ] **`circ.twoprocess`** (research)
  - Claim: Alertness follows a homeostatic sleep pressure (Process S) that rises while awake and falls during sleep, interacting with a circadian rhythm (Process C).
  - Sets: S_RISE_TAU_H = 18.2, S_FALL_TAU_H = 4.2, C_AMPLITUDE_24 = 1, C_AMPLITUDE_12 = 0.3
  - Source: Borbély AA. A two process model of sleep regulation. Hum Neurobiol. 1982;1:195–204. Daan S, Beersma DGM, Borbély AA. Timing of human sleep: recovery process gated by a circadian pacemaker. Am J Physiol. 1984;246:R161–R183.
  - Check: source supports the claim; value matches; citation and DOI correct.
- [ ] **`circ.chronotype`** (research)
  - Claim: The midpoint of sleep on free days is a practical marker of a person's circadian phase (chronotype).
  - Sets: phase from the median sleep midpoint over 14 nights; default midpoint 03:00
  - Source: Roenneberg T, Wirz-Justice A, Merrow M. Life between clocks: daily temporal patterns of human chronotypes. J Biol Rhythms. 2003;18(1):80–90.
  - Check: source supports the claim; value matches; citation and DOI correct.
- [ ] **`circ.inertia`** (research)
  - Claim: Alertness is reduced right after waking (sleep inertia) and recovers roughly exponentially over the first one to two hours.
  - Sets: INERTIA_DEPTH = 0.3, INERTIA_TAU_MIN = 36, INERTIA_END_MIN = 110
  - Source: Åkerstedt T, Folkard S. The three-process model of alertness and its extension to performance, sleep latency, and sleep length. Chronobiol Int. 1997;14(2):115–123. Jewett ME, Wyatt JK, Ritz-De Cecco A, et al. Time course of sleep inertia dissipation in human performance and alertness. J Sleep Res. 1999.
  - Check: source supports the claim; value matches; citation and DOI correct.
- [ ] **`circ.car`** (research)
  - Claim: Cortisol rises by about 50% in the 30–45 minutes after waking (the cortisol awakening response); this is a normal part of the daily rhythm, not a sign of stress by itself.
  - Sets: none; the mainstream view beside peat.stress_rhythm
  - Source: Pruessner JC, Wolf OT, Hellhammer DH, et al. Free cortisol levels after awakening: a reliable biological marker for the assessment of adrenocortical activity. Life Sci. 1997;61:2539–2549. Clow A, Hucklebridge F, Stalder T, Evans P, Thorn L. The cortisol awakening response: more than a measure of HPA axis function. Neurosci Biobehav Rev. 2010;35:97–103.
  - Check: source supports the claim; value matches; citation and DOI correct.

## Light and darkness (`light.md`, 2 entries)

- [ ] **`light.prc`** (research)
  - Claim: Light shifts the circadian clock depending on its timing: light in the morning (after the body temperature minimum) advances it, light in the evening delays it and suppresses melatonin.
  - Sets: none; the mainstream view beside peat.darkness
  - Source: Khalsa SBS, Jewett ME, Cajochen C, Czeisler CA. A phase response curve to single bright light pulses in human subjects. J Physiol. 2003;549:945–952. Gooley JJ, Chamberlain K, Smith KA, et al. Exposure to room light before bedtime suppresses melatonin onset and shortens melatonin duration in humans. J Clin Endocrinol Metab. 2011;96:E463–E472.
  - Check: source supports the claim; value matches; citation and DOI correct.
- [ ] **`light.solar`** (research)
  - Claim: Sunrise, sunset and day length for a date and place follow from standard solar position equations.
  - Sets: solar calculation in signals/solar.ts
  - Source: NOAA Global Monitoring Laboratory solar calculator equations; Meeus J. Astronomical Algorithms. 2nd ed. Willmann-Bell; 1998.
  - Check: source supports the claim; value matches; citation and DOI correct.

## Illness and strain (`illness.md`, 2 entries)

- [ ] **`illness.rhr`** (research)
  - Claim: A resting heart rate elevated above the person's own baseline for several days, often with lower HRV, can precede or accompany infection.
  - Sets: STRAIN_MIN_DAYS = 2 (resting HR above band, HRV rolling mean below band)
  - Source: Radin JM, Wineinger NE, Topol EJ, Steinhubl SR. Harnessing wearable device data to improve state-level real-time surveillance of influenza-like illness in the USA: a population-based study. Lancet Digit Health. 2020;2(2):e85–e93. Mishra T, Wang M, Metwally AA, et al. Pre-symptomatic detection of COVID-19 from smartwatch data. Nat Biomed Eng. 2020;4:1208–1220.
  - Check: source supports the claim; value matches; citation and DOI correct.
- [ ] **`illness.temp_resp`** (research)
  - Claim: Nightly skin temperature and respiratory rate above the person's baseline add evidence of an acute physiological stress response such as infection.
  - Sets: skin_temp_delta or respiratory_rate above band counts as a second strain signal in place of HRV
  - Source: Mishra et al. 2020 (illness.rhr); Radin et al. 2020 (illness.rhr). Further wearable temperature studies to be added at verification.
  - Check: source supports the claim; value matches; citation and DOI correct.

## Hypotheses from Ray Peat's work (`peat.md`, 5 entries)

- [ ] **`peat.warmth`** (hypothesis)
  - Claim: A higher body temperature, sustained over weeks, reflects a higher metabolic rate and more available energy.
  - Sets: warmth trend feature (28-day mean of skin_temp_delta minus the previous 28 days), prior weight 0
  - Source: Peat R. "TSH, temperature, pulse rate, and other indicators in hypothyroidism". raypeat.com/articles/articles/hypothyroidism.shtml (© 2007)
  - Peat says: Peat states temperature is influenced by many things besides thyroid; in a cool environment extremity temperature is sometimes better; keep a chart for at least two weeks.
  - Mainstream view: `none`
  - Check: source supports the claim; value matches; citation and DOI correct.
- [ ] **`peat.pulse`** (hypothesis)
  - Claim: A higher resting pulse together with warmth, sustained over weeks, indicates a higher metabolic rate rather than stress.
  - Sets: pulse trend feature (28-day mean of resting HR minus the previous 28 days, counted only when the warmth trend has the same sign), prior weight 0
  - Source: Peat R. "TSH, temperature, pulse rate, and other indicators in hypothyroidism". raypeat.com/articles/articles/hypothyroidism.shtml (© 2007)
  - Peat says: "The combination of pulse rate and temperature is much better than either one alone." Also: "The speed of the pulse is partly determined by adrenaline."
  - Mainstream view: `rhr.band`
  - Check: source supports the claim; value matches; citation and DOI correct.
- [ ] **`peat.breathing`** (hypothesis)
  - Claim: Slower breathing retains more carbon dioxide, which Peat considered protective; faster breathing indicates stress.
  - Sets: breathing trend feature (28-day mean of respiratory_rate minus the previous 28 days), prior weight 0
  - Source: Peat R. "Protective CO2 and aging". raypeat.com/articles/articles/co2.shtml (© 2011); Peat R. "TSH, temperature, pulse rate, and other indicators in hypothyroidism" (end-tidal CO2 as a metabolic indicator)
  - Peat says: "Prolonged stress similarly decreases carbon dioxide and increases lactate, while increasing the use of fat." In REM sleep "breathing is inhibited, and the level of carbon dioxide in the tissues accumulates." The article presents these as hypotheses supported mostly by animal and in vitro work.
  - Mainstream view: `illness.temp_resp`
  - Check: source supports the claim; value matches; citation and DOI correct.
- [ ] **`peat.stress_rhythm`** (hypothesis)
  - Claim: Stress hormones (cortisol, adrenaline) rise during the early-morning hours when metabolism is low, showing as early waking, restless last hours of sleep and a high night-time pulse.
  - Sets: early-morning arousal feature (awake minutes in the last 2 h of the night, early waking ≥ 45 min before habitual, lowest sleeping heart rate late in the night), prior weight 0
  - Source: Peat R. "TSH, temperature, pulse rate, and other indicators in hypothyroidism". raypeat.com/articles/articles/hypothyroidism.shtml (© 2007)
  - Peat says: Describes "the adrenalin usually peaking around 1 or 2 A.M., and the cortisol peaking around dawn", and people who "wake up during the adrenalin peak with a pounding heart".
  - Mainstream view: `circ.car`
  - Check: source supports the claim; value matches; citation and DOI correct.
- [ ] **`peat.darkness`** (hypothesis)
  - Claim: Darkness acts as a stressor and bright light supports metabolism; short winter days lower energy.
  - Sets: dark-wake feature (minutes woken before sunrise) and short-days feature (0.5 − day-length rank, so the middle of the year is 0), prior weight 0
  - Source: Peat R. "Multiple sclerosis and other hormone-related brain syndromes" (1993). raypeat.com/articles/articles/multiple-sclerosis.shtml
  - Peat says: "Mitochondria are injured during darkness, and repaired during daylight." "Winter's darkness is stressful in a very fundamental way, and like any stress it tends to suppress thyroid function."
  - Mainstream view: `light.prc`
  - Check: source supports the claim; value matches; citation and DOI correct.

## Statistics and calibration (`calibration.md`, 3 entries)

- [ ] **`stats.mad`** (research)
  - Claim: The modified z-score, 0.6745·(x − median)/MAD, flags outliers robustly; values with |modified z| above 3.5 are likely outliers.
  - Sets: OUTLIER_Z = 3.5, MAD_TO_SD = 1.4826, OUTLIER_MAD_FLOOR (a heuristic minimum per metric)
  - Source: Iglewicz B, Hoaglin DC. How to Detect and Handle Outliers. ASQC Quality Press; 1993.
  - Check: source supports the claim; value matches; citation and DOI correct.
- [ ] **`calib.brier`** (research)
  - Claim: The Brier score, the mean squared difference between predicted probability and outcome, is a proper scoring rule for comparing probabilistic forecasts.
  - Sets: calibration proposes new weights only when their held-out Brier score is lower
  - Source: Brier GW. Verification of forecasts expressed in terms of probability. Mon Weather Rev. 1950;78:1–3.
  - Check: source supports the claim; value matches; citation and DOI correct.
- [ ] **`stats.welch`** (research)
  - Claim: The difference between two means can have an interval whose standard error uses each group's own variance and whose degrees of freedom come from the Welch–Satterthwaite approximation; it stays valid when the groups differ in size and spread.
  - Sets: the 90% interval around every link in Insights (a fixed two-sided t table for 1 to 30 degrees of freedom, 1.645 beyond)
  - Source: Welch BL. The generalization of Student's problem when several different population variances are involved. Biometrika. 1947;34:28–35.
  - Check: source supports the claim; value matches; citation and DOI correct.

## Heuristics (`heuristics.md`, 15 entries)

- [ ] **`heur.meeting_load`** (heuristic)
  - Claim: Many meeting minutes left in the day lower the energy available for focused work.
  - Sets: meetingLoadPenalty: 45-minute allowance, 1 point per 20 minutes beyond it, at most 5 points
  - Check: accept the value as a product choice.
- [ ] **`heur.labels`** (heuristic)
  - Claim: Capacity reads better as five plain labels, and a day with no information sits slightly above the middle of the scale.
  - Sets: NEUTRAL_READINESS = 65; labels Peak ≥ 80, Strong ≥ 65, Steady ≥ 50, Low ≥ 35, else Recover
  - Check: accept the value as a product choice.
- [ ] **`heur.points`** (heuristic)
  - Claim: The size of each readiness component's effect (its points and caps) is a starting guess; the direction comes from the research entries.
  - Sets: component points and caps in spec section 6.1
  - Check: accept the value as a product choice.
- [ ] **`heur.min_baseline_days`** (heuristic)
  - Claim: Five days of history are enough to compare a reading against a personal median, though not to know the normal spread.
  - Sets: MIN_BASELINE_DAYS = 5 (ADR 0004)
  - Check: accept the value as a product choice.
- [ ] **`heur.reference_wake`** (heuristic)
  - Claim: Without sleep data, the daily rhythm assumes a 07:00 wake time.
  - Sets: REFERENCE_WAKE_HOUR = 7
  - Check: accept the value as a product choice.
- [ ] **`heur.asleep_factor`** (heuristic)
  - Claim: Before the recorded wake time the person is asleep, so capacity is much lower.
  - Sets: ASLEEP_FACTOR = 0.55
  - Check: accept the value as a product choice.
- [ ] **`heur.plausibility`** (heuristic)
  - Claim: Some readings are not physically believable and come from a sensor or sync error, and only physiological metrics are judged against the person's own history; a very long sleep or a very big step day is often real.
  - Sets: PLAUSIBLE ranges (spec 5.2 and 5.6), GATED_METRICS
  - Check: accept the value as a product choice.
- [ ] **`heur.primary_source`** (heuristic)
  - Claim: Mixing two devices in one baseline compares numbers that are not comparable, so one source is used per metric.
  - Sets: PRIMARY_WINDOW_DAYS = 14
  - Check: accept the value as a product choice.
- [ ] **`heur.hrv_min_sleep`** (heuristic)
  - Claim: HRV measured over a very short night is not representative of a normal night.
  - Sets: HRV_MIN_ASLEEP_MIN = 180
  - Check: accept the value as a product choice.
- [ ] **`heur.baseline_window`** (heuristic)
  - Claim: A personal range needs enough days to be stable, and should follow slow change.
  - Sets: BASELINE_DAYS = 60, SPREAD_MIN_DAYS = 14, OUTLIER_MIN_DAYS = 14
  - Check: accept the value as a product choice.
- [ ] **`heur.outlier_direction`** (heuristic)
  - Claim: A reading far from the person's history is more likely a real bad day when it looks worse, and more likely a glitch when it looks better; several days in a row in one direction are a real change.
  - Sets: SHIFT_RUN_DAYS = 3
  - Check: accept the value as a product choice.
- [ ] **`heur.links_sample`** (heuristic)
  - Claim: A link needs enough days in each group, or enough weeks in total, before the app says anything about it.
  - Sets: LINK_MIN_DAYS = 8 per group, LINK_MIN_WEEKS = 6 in total with LINK_MIN_WEEKS_SIDE = 2 on each side
  - Check: accept the value as a product choice.
- [ ] **`heur.links_conditions`** (heuristic)
  - Claim: These cut-offs define the "with" group of each link in a way a person can recognise.
  - Sets: LINK_HOURS_THRESHOLD = 7 h asleep, LINK_LATE_MEETING_HOUR = 18, WEEKEND_SHIFT_MIN = 30 minutes
  - Check: accept the value as a product choice.
- [ ] **`heur.links_effect`** (heuristic)
  - Claim: A difference smaller than a minimum size is not worth calling real, however narrow its interval.
  - Sets: LINK_MIN_EFFECT: slept_7h 15 min, asleep_before_usual 5 min, meeting_after_18 15 min, hrv_above_average 0.5 tasks, weekend_shift 5 min
  - Check: accept the value as a product choice.
- [ ] **`heur.links_other`** (heuristic)
  - Claim: When the two groups also differ a lot in meeting time, tasks planned or share of weekend days, that may explain part of the link.
  - Sets: LINK_OTHER_LIMITS: meetings 30 min per day, tasks planned 1 per day, weekends 20 points
  - Check: accept the value as a product choice.
