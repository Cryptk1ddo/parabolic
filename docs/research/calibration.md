# Statistics and calibration

## stats.mad
- Tier: research
- Claim: The modified z-score, 0.6745·(x − median)/MAD, flags outliers robustly; values with |modified z| above 3.5 are likely outliers.
- Sets: OUTLIER_Z = 3.5, MAD_TO_SD = 1.4826, OUTLIER_MAD_FLOOR (a heuristic minimum per metric)
- Source: Iglewicz B, Hoaglin DC. How to Detect and Handle Outliers. ASQC Quality Press; 1993.
- Evidence: statistics reference
- Population caveats: none; assumes roughly symmetric data, which holds better for ln(RMSSD) than for RMSSD
- How we apply it: a reading with |modified z| above 3.5 against the last 60 days counts as missing, once 14 days exist
- Verified: no

## calib.brier
- Tier: research
- Claim: The Brier score, the mean squared difference between predicted probability and outcome, is a proper scoring rule for comparing probabilistic forecasts.
- Sets: calibration proposes new weights only when their held-out Brier score is lower
- Source: Brier GW. Verification of forecasts expressed in terms of probability. Mon Weather Rev. 1950;78:1–3.
- Evidence: statistics reference
- Population caveats: with few sessions the held-out score is noisy; hence the 20-session minimum
- How we apply it: the most recent 20% of focus sessions are held out to compare current and proposed weights
- Verified: no
