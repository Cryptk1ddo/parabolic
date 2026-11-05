# Hypotheses from Ray Peat's work

Ray Peat argued that body temperature, pulse, breathing, stress hormones and light reflect and influence metabolic rate. Most of these claims come from his newsletters and books and have not been tested in controlled studies. Parabolic tests them on one person at a time: each feature starts with weight 0 and gains weight only if it predicts that person's focus sessions better on held-out data (spec section 7). Diet, thyroid, hormone and supplement ideas are out of scope (AGENTS.md rule 8, ADR 0005).

## peat.warmth
- Tier: hypothesis
- Claim: A higher body temperature, sustained over weeks, reflects a higher metabolic rate and more available energy.
- Sets: warmth trend feature (28-day mean of skin_temp_delta minus the previous 28 days), prior weight 0
- Source: Ray Peat; specific newsletter or book and year to be added at verification
- Population caveats: Peat used oral or core temperature; the Fitbit Air gives nightly wrist skin temperature relative to its own baseline, a weaker proxy
- How we apply it: a weight-0 feature tested by calibration; never part of the strain flag
- Mainstream view: none
- Verified: no

## peat.pulse
- Tier: hypothesis
- Claim: A higher resting pulse together with warmth, sustained over weeks, indicates a higher metabolic rate rather than stress.
- Sets: pulse trend feature (28-day mean of resting HR minus the previous 28 days, counted only when the warmth trend has the same sign), prior weight 0
- Source: Ray Peat; specific newsletter or book and year to be added at verification
- How we apply it: a weight-0 feature; short-term rises still count as strain under rhr.band
- Mainstream view: rhr.band
- Verified: no

## peat.breathing
- Tier: hypothesis
- Claim: Slower breathing retains more carbon dioxide, which Peat considered protective; faster breathing indicates stress.
- Sets: breathing trend feature (28-day mean of respiratory_rate minus the previous 28 days), prior weight 0
- Source: Ray Peat; specific newsletter or book and year to be added at verification
- How we apply it: a weight-0 feature; agrees in direction with the mainstream short-term signal
- Mainstream view: illness.temp_resp
- Verified: no

## peat.stress_rhythm
- Tier: hypothesis
- Claim: Stress hormones (cortisol, adrenaline) rise during the early-morning hours when metabolism is low, showing as early waking, restless last hours of sleep and a high night-time pulse.
- Sets: early-morning arousal feature (awake minutes in the last 2 h of the night, early waking ≥ 45 min before habitual, lowest sleeping heart rate late in the night), prior weight 0
- Source: Ray Peat; specific newsletter or book and year to be added at verification
- Population caveats: Parabolic cannot measure hormones; these are sleep and heart-rate proxies
- How we apply it: a weight-0 feature tested by calibration
- Mainstream view: circ.car
- Verified: no

## peat.darkness
- Tier: hypothesis
- Claim: Darkness acts as a stressor and bright light supports metabolism; short winter days lower energy.
- Sets: dark-wake feature (minutes woken before sunrise) and short-days feature (1 − day-length rank), prior weight 0
- Source: Ray Peat; specific newsletter or book and year to be added at verification
- Population caveats: no light measurement; sunrise and day length stand in for light exposure
- How we apply it: weight-0 features tested by calibration
- Mainstream view: light.prc
- Verified: no
