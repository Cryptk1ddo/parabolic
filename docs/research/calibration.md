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

## stats.welch
- Tier: research
- Claim: The difference between two means can have an interval whose standard error uses each group's own variance and whose degrees of freedom come from the Welch–Satterthwaite approximation; it stays valid when the groups differ in size and spread.
- Sets: the 90% interval around every link in Insights (a fixed two-sided t table for 1 to 30 degrees of freedom, 1.645 beyond)
- Source: Welch BL. The generalization of Student's problem when several different population variances are involved. Biometrika. 1947;34:28–35.
- Evidence: statistics reference
- Population caveats: assumes roughly independent days, which day-to-day life data are not; links are worded "goes with", never "causes"
- How we apply it: `welchInterval` in links.ts; degrees of freedom are rounded down to a whole number
- Verified: no

## calib.bayes
- Tier: research
- Claim: With a Gaussian prior on the weights and Gaussian noise, the posterior over a linear model's weights is Gaussian and has a closed form; the prior acts as a ridge penalty that keeps weights near their starting values when data are thin.
- Sets: the fit in calibration.ts: ridge as a Gaussian prior around each weight's starting value, posterior mean by Cholesky solve, z = weight over posterior SD
- Source: Bishop CM. Pattern Recognition and Machine Learning. Springer; 2006. Section 3.3.
- Evidence: statistics reference
- Population caveats: assumes roughly Gaussian noise; a 0/1 outcome is fitted as a linear probability model, which is crude but easy to explain
- How we apply it: research points start at weight 1 and hypothesis features at 0, each with a prior SD; a feature with no data stays exactly at its prior
- Verified: no
