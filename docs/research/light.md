# Light and darkness

## light.prc
- Tier: research
- Claim: Light shifts the circadian clock depending on its timing: light in the morning (after the body temperature minimum) advances it, light in the evening delays it and suppresses melatonin.
- Sets: none; the mainstream view beside peat.darkness
- Source: Khalsa SBS, Jewett ME, Cajochen C, Czeisler CA. A phase response curve to single bright light pulses in human subjects. J Physiol. 2003;549:945–952. Gooley JJ, Chamberlain K, Smith KA, et al. Exposure to room light before bedtime suppresses melatonin onset and shortens melatonin duration in humans. J Clin Endocrinol Metab. 2011;96:E463–E472.
- Evidence: controlled laboratory studies
- Population caveats: Parabolic has no light measurements; it can only estimate daylight from sunrise and sunset
- How we apply it: shown next to peat.darkness; no constant
- Verified: no

## light.solar
- Tier: research
- Claim: Sunrise, sunset and day length for a date and place follow from standard solar position equations.
- Sets: solar calculation in signals/solar.ts
- Source: NOAA Global Monitoring Laboratory solar calculator equations; Meeus J. Astronomical Algorithms. 2nd ed. Willmann-Bell; 1998.
- Evidence: astronomy (exact, not empirical)
- Population caveats: uses the rounded coordinates the weather feature stores (about 11 km); minutes of error are expected
- How we apply it: wake-before-sunrise and day-length features, computed on the phone
- Verified: no
