# Hypotheses from Ray Peat's work

Ray Peat argued that body temperature, pulse, breathing, stress hormones and light reflect and influence metabolic rate. Most of these claims come from his newsletters and books and have not been tested in controlled studies. Parabolic tests them on one person at a time: each feature starts with weight 0 and gains weight only if it predicts that person's focus sessions better on held-out data (spec section 7). Diet, thyroid, hormone and supplement ideas are out of scope (AGENTS.md rule 8, ADR 0005).

## peat.warmth
- Tier: hypothesis
- Claim: A higher body temperature, sustained over weeks, reflects a higher metabolic rate and more available energy.
- Sets: warmth trend feature (28-day mean of skin_temp_delta minus the previous 28 days, at least 10 readings in each window), prior weight 0, TREND_DAYS = 28, TREND_MIN_READINGS = 10
- Source: Peat R. "TSH, temperature, pulse rate, and other indicators in hypothyroidism". raypeat.com/articles/articles/hypothyroidism.shtml (© 2007)
- Quote: Peat states temperature is influenced by many things besides thyroid; in a cool environment extremity temperature is sometimes better; keep a chart for at least two weeks.
- Population caveats: Peat wrote about oral, eardrum or extremity temperature, taken at set times of day around meals; the Fitbit Air gives nightly wrist skin temperature relative to its own baseline, a weaker proxy
- How we apply it: a weight-0 feature tested by calibration; never part of the strain flag
- Mainstream view: none
- Verified: no

## peat.pulse
- Tier: hypothesis
- Claim: A higher resting pulse together with warmth, sustained over weeks, indicates a higher metabolic rate rather than stress.
- Sets: pulse trend feature (28-day mean of resting HR minus the previous 28 days, counted only when the warmth trend has the same sign), prior weight 0
- Source: Peat R. "TSH, temperature, pulse rate, and other indicators in hypothyroidism". raypeat.com/articles/articles/hypothyroidism.shtml (© 2007)
- Quote: "The combination of pulse rate and temperature is much better than either one alone." Also: "The speed of the pulse is partly determined by adrenaline."
- How we apply it: a weight-0 feature; short-term rises still count as strain under rhr.band
- Mainstream view: rhr.band
- Verified: no

## peat.breathing
- Tier: hypothesis
- Claim: Slower breathing retains more carbon dioxide, which Peat considered protective; faster breathing indicates stress.
- Sets: breathing trend feature (28-day mean of respiratory_rate minus the previous 28 days), prior weight 0
- Source: Peat R. "Protective CO2 and aging". raypeat.com/articles/articles/co2.shtml (© 2011); Peat R. "TSH, temperature, pulse rate, and other indicators in hypothyroidism" (end-tidal CO2 as a metabolic indicator)
- Quote: "Prolonged stress similarly decreases carbon dioxide and increases lactate, while increasing the use of fat." In REM sleep "breathing is inhibited, and the level of carbon dioxide in the tissues accumulates." The article presents these as hypotheses supported mostly by animal and in vitro work.
- How we apply it: a weight-0 feature; agrees in direction with the mainstream short-term signal
- Mainstream view: illness.temp_resp
- Verified: no

## peat.stress_rhythm
- Tier: hypothesis
- Claim: Stress hormones (cortisol, adrenaline) rise during the early-morning hours when metabolism is low, showing as early waking, restless last hours of sleep and a high night-time pulse.
- Sets: early-morning arousal feature = 1 if waking ≥ 45 min before the habitual wake (median of the 5 to 14 earlier nights) + 1 if the lowest sleeping heart rate falls after 0.66 of the night; prior weight 0. EARLY_WAKE_MIN = 45, LATE_NADIR_AT = 0.66, HABITUAL_NIGHTS = 14, HABITUAL_MIN_NIGHTS = 5. "Awake minutes in the last 2 h" is not used: stored sleep has stage totals, not their times
- Source: Peat R. "TSH, temperature, pulse rate, and other indicators in hypothyroidism". raypeat.com/articles/articles/hypothyroidism.shtml (© 2007)
- Quote: Describes "the adrenalin usually peaking around 1 or 2 A.M., and the cortisol peaking around dawn", and people who "wake up during the adrenalin peak with a pounding heart".
- Population caveats: Parabolic cannot measure hormones; these are sleep and heart-rate proxies
- How we apply it: a weight-0 feature tested by calibration
- Mainstream view: circ.car
- Verified: no

## peat.darkness
- Tier: hypothesis
- Claim: Darkness acts as a stressor and bright light supports metabolism; short winter days lower energy.
- Sets: dark-wake feature (minutes woken before sunrise) and short-days feature (0.5 − day-length rank, so the middle of the year is 0, sampled every 5 days), prior weight 0. PHOTOPERIOD_STEP_DAYS = 5
- Source: Peat R. "Multiple sclerosis and other hormone-related brain syndromes" (1993). raypeat.com/articles/articles/multiple-sclerosis.shtml
- Quote: "Mitochondria are injured during darkness, and repaired during daylight." "Winter's darkness is stressful in a very fundamental way, and like any stress it tends to suppress thyroid function."
- Population caveats: no light measurement; sunrise and day length stand in for light exposure
- How we apply it: weight-0 features tested by calibration
- Mainstream view: light.prc
- Verified: no
