# Illness and strain

## illness.rhr
- Tier: research
- Claim: A resting heart rate elevated above the person's own baseline for several days, often with lower HRV, can precede or accompany infection.
- Sets: STRAIN_MIN_DAYS = 2 (resting HR above band, HRV rolling mean below band)
- Source: Radin JM, Wineinger NE, Topol EJ, Steinhubl SR. Harnessing wearable device data to improve state-level real-time surveillance of influenza-like illness in the USA: a population-based study. Lancet Digit Health. 2020;2(2):e85–e93. Mishra T, Wang M, Metwally AA, et al. Pre-symptomatic detection of COVID-19 from smartwatch data. Nat Biomed Eng. 2020;4:1208–1220.
- Evidence: observational, wearable cohorts
- Population caveats: detection was studied for infection, not general strain; false positives after alcohol, heat or hard training are common
- How we apply it: the strain flag proposes a lighter day for approval; copy never names an illness
- Verified: no

## illness.temp_resp
- Tier: research
- Claim: Nightly skin temperature and respiratory rate above the person's baseline add evidence of an acute physiological stress response such as infection.
- Sets: skin_temp_delta or respiratory_rate above band counts as a second strain signal in place of HRV
- Source: Mishra et al. 2020 (illness.rhr); Radin et al. 2020 (illness.rhr). Further wearable temperature studies to be added at verification.
- Evidence: observational, wearable cohorts
- Population caveats: wrist skin temperature is affected by room temperature, bedding and the menstrual cycle
- How we apply it: only short-term jumps (1–3 days against the 60-day baseline); slow trends are peat.warmth and peat.breathing, which never raise or clear the flag
- Verified: no
