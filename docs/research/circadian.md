# Circadian rhythm and time awake

## circ.twoprocess
- Tier: research
- Claim: Alertness follows a homeostatic sleep pressure (Process S) that rises while awake and falls during sleep, interacting with a circadian rhythm (Process C).
- Sets: S_RISE_TAU_H = 18.2, S_FALL_TAU_H = 4.2, C_AMPLITUDE_24 = 1, C_AMPLITUDE_12 = 0.3
- Source: Borbély AA. A two process model of sleep regulation. Hum Neurobiol. 1982;1:195–204. Daan S, Beersma DGM, Borbély AA. Timing of human sleep: recovery process gated by a circadian pacemaker. Am J Physiol. 1984;246:R161–R183.
- Evidence: foundational models fitted to laboratory sleep data
- Population caveats: time constants vary between people; values are population fits
- How we apply it: the intraday shape of capacity is simulated from the person's real sleep sessions
- Verified: no

## circ.chronotype
- Tier: research
- Claim: The midpoint of sleep on free days is a practical marker of a person's circadian phase (chronotype).
- Sets: phase from the median sleep midpoint over 14 nights; default midpoint 03:00
- Source: Roenneberg T, Wirz-Justice A, Merrow M. Life between clocks: daily temporal patterns of human chronotypes. J Biol Rhythms. 2003;18(1):80–90.
- Evidence: large questionnaire studies (Munich Chronotype Questionnaire)
- Population caveats: the original uses free days only; Parabolic uses all nights, which shifts the estimate earlier for people woken by alarms
- How we apply it: the circadian curve peaks relative to the person's own sleep midpoint
- Verified: no

## circ.inertia
- Tier: research
- Claim: Alertness is reduced right after waking (sleep inertia) and recovers roughly exponentially over the first one to two hours.
- Sets: INERTIA_DEPTH = 0.3, INERTIA_TAU_MIN = 36, INERTIA_END_MIN = 110
- Source: Åkerstedt T, Folkard S. The three-process model of alertness and its extension to performance, sleep latency, and sleep length. Chronobiol Int. 1997;14(2):115–123. Jewett ME, Wyatt JK, Ritz-De Cecco A, et al. Time course of sleep inertia dissipation in human performance and alertness. J Sleep Res. 1999.
- Evidence: laboratory studies and model fits
- Population caveats: the depth of inertia varies with sleep stage at waking and prior sleep loss
- How we apply it: capacity is multiplied by 1 − 0.3·e^(−minutes since wake / 36) on the day of a known wake time
- Verified: no

## circ.car
- Tier: research
- Claim: Cortisol rises by about 50% in the 30–45 minutes after waking (the cortisol awakening response); this is a normal part of the daily rhythm, not a sign of stress by itself.
- Sets: none; the mainstream view beside peat.stress_rhythm
- Source: Pruessner JC, Wolf OT, Hellhammer DH, et al. Free cortisol levels after awakening: a reliable biological marker for the assessment of adrenocortical activity. Life Sci. 1997;61:2539–2549. Clow A, Hucklebridge F, Stalder T, Evans P, Thorn L. The cortisol awakening response: more than a measure of HPA axis function. Neurosci Biobehav Rev. 2010;35:97–103.
- Evidence: physiological studies; review
- Population caveats: Parabolic cannot measure cortisol; this entry only frames the hypothesis feature
- How we apply it: shown next to peat.stress_rhythm; no constant
- Verified: no
