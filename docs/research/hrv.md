# Heart rate variability and resting heart rate

## hrv.log
- Tier: research
- Claim: RMSSD is right-skewed; its natural log is closer to normally distributed, so means, SDs and z-scores are computed on ln(RMSSD).
- Sets: all HRV statistics use ln(RMSSD)
- Source: Plews DJ, Laursen PB, Kilding AE, Buchheit M. Heart rate variability in elite triathletes, is variation in variability the key to effective training? A case comparison. Eur J Appl Physiol. 2012.
- Evidence: case comparison; standard practice in later HRV monitoring literature
- Population caveats: endurance athletes
- How we apply it: baselines, rolling means and z-scores of HRV are on the ln scale; values are shown in ms
- Verified: no

## hrv.rolling7
- Tier: research
- Claim: A 7-day rolling mean of ln(RMSSD) tracks training status more reliably than single daily values, which are noisy; at least 3 values in the 7 days are needed for a usable mean.
- Sets: ROLLING_DAYS = 7, ROLLING_MIN_VALUES = 3
- Source: Plews DJ, Laursen PB, Stanley J, Kilding AE, Buchheit M. Training adaptation and heart rate variability in elite endurance athletes: opening the door to effective monitoring. Sports Med. 2013;43:773–781.
- Evidence: narrative review with athlete data
- Population caveats: athletes; morning or nightly measurements
- How we apply it: today's HRV state is the 7-day rolling mean when 3 or more nights exist, else missing
- Verified: no

## hrv.swc
- Tier: research
- Claim: Changes smaller than about 0.5 times the person's own between-day SD are within normal variation (the smallest worthwhile change).
- Sets: SWC_FACTOR = 0.5
- Source: Buchheit M. Monitoring training status with HR measures: do all roads lead to Rome? Front Physiol. 2014;5:73. Hopkins WG. Measures of reliability in sports medicine and science. Sports Med. 2000.
- Evidence: narrative review; measurement-reliability methods paper
- Population caveats: athletes; healthy adults
- How we apply it: a band of ±0.5 SD around the personal baseline; no readiness effect inside it
- Verified: no

## hrv.cv
- Tier: research
- Claim: A rising coefficient of variation of daily ln(RMSSD) over a week can signal accumulating strain, even when the mean is stable.
- Sets: HRV_CV_POINTS = -2
- Source: Plews et al. 2012 (hrv.log); Flatt AA, Esco MR, papers on the ln(RMSSD) coefficient of variation in team-sport athletes (exact titles to be added at verification).
- Evidence: observational, small samples
- Population caveats: athletes
- How we apply it: a small penalty when the 7-day CV is above the person's 60-day CV band; weak evidence, small effect
- Verified: no

## rhr.band
- Tier: research
- Claim: Resting heart rate is interpreted against the person's own baseline; a rise beyond normal day-to-day variation indicates strain, a fall within normal range indicates nothing.
- Sets: resting HR uses SWC_FACTOR and the same band logic as HRV, with the sign reversed
- Source: Buchheit M. Monitoring training status with HR measures: do all roads lead to Rome? Front Physiol. 2014;5:73.
- Evidence: narrative review
- Population caveats: athletes; healthy adults
- How we apply it: resting HR above its band lowers readiness; below its band raises it a little, capped
- Verified: no
