# Parabolic FAB: morph + hold-to-talk

Tap opens the morph dial. Press and hold turns the FAB into a walkie-talkie. On a desktop, click and hold the + with the mouse. Everything is an interruptible spring.

# Parabolic

**18** *November*

MON  
16

TUE  
17

WED  
18

THU  
19

FRI  
20

SAT  
21

SUN  
22

Add your city for the forecast

Good morning.\
You have *0* events,\
0 meetings and\
0 tasks today.

Now

**How are you today?**  
Check in: energy and tiredness. Takes ten seconds

Open Activity

# Parabolic

**18** *November*

MON  
16

TUE  
17

WED  
18

THU  
19

FRI  
20

SAT  
21

SUN  
22

Add your city for the forecast

Good morning.\
You have *0* events,\
0 meetings and\
0 tasks today.

Now

**How are you today?**  
Check in: energy and tiredness. Takes ten seconds

Open Activity

2 CHANGES READY **0:00**

**Call Marco** Task · Tomorrow, 10:00 *NEW*

**Deep work → afternoon** 14:00–16:00 · no conflicts *MOVE*

Slide to cancel

## Hold · Walkie-talkie

Hold the FAB for 260 ms: a ring charges around it, then the shell stretches left into a 332×64 dock while the white head stays under your thumb. The waveform streams your voice, the transcript types in word by word, and releasing turns the transcript into the assistant card.

Hold, then slide left 100 px to cancel or up 70 px to lock hands-free. Release in place to send. Use the replay buttons to see each path.

### Sequence

| t | event | spring |
| --- | --- | --- |
| 0 ms | Press: FAB → .86, ring charges | k900 ζ.7 · ring k260 ζ1 |
| 260 ms | Commit: haptic 18 ms, shock ring ×3.4, shell 52×52 → 332×64, orb pops (+6 velocity) | k430 ζ.62 · orb k700 ζ.45 |
| +55 ms / tick | Level sample → 30 bars, each bar its own spring; glow follows level | bar k420 ζ.55 · level k300 ζ.55 |
| drag ← | Orb follows 1:1 to −130 px. Armed at −100 (haptic 12+20 ms), dock tints red | drag k520 ζ.78 |
| drag ↑ | Capsule fills to −70 px. Lock: shackle snaps, orb returns as send, × slides in | lock k600 ζ.5 |
| release | Shell collapses at +40 ms. Transcript becomes the card: font 25 → 15 px, bottom 212 → 104 | back k520 ζ.8 · card k360 ζ.78 |
| +260 ms | Skeleton rows open (80 ms stagger), resolve at +1500, actions at +2000 | row k480 ζ.62 |

### Spring sheet

| Spring | stiffness | ζ | damping |
| --- | --- | --- | --- |
| press | 900 | 0.7 | 42.0 |
| ring | 260 | 1 | 32.2 |
| shell | 430 | 0.62 | 25.7 |
| orb | 700 | 0.45 | 23.8 |
| level | 300 | 0.55 | 19.1 |
| bar | 420 | 0.55 | 22.5 |
| drag | 520 | 0.78 | 35.6 |
| lock | 600 | 0.5 | 24.5 |
| back | 520 | 0.8 | 36.5 |
| card | 360 | 0.78 | 29.6 |
| row | 480 | 0.62 | 27.2 |

Mass is 1 throughout. The damping coefficient is 2ζ√k.

### Porting

```
// Jetpack Compose
spring(dampingRatio = ζ, stiffness = k)
// Reanimated / Framer Motion
withSpring(v, { stiffness: k, damping: 2*ζ*√k, mass: 1 })
// SwiftUI
.interpolatingSpring(stiffness: k, damping: 2*ζ*√k)
```

```
// gesture state machine
idle ─down─▶ arm ─260ms─▶ live ─┬─up──────────▶ think ─▶ reply
              │                 ├─↑ 70px──▶ lock ─send─▶ think
              └─up/move─▶ idle  └─← 100px+up▶ cancel ─▶ idle
```

Production notes: never animate `backdrop-filter`; crossfade a pre-blurred snapshot. Retarget springs instead of restarting tweens and keep velocity on reversal. Drive bars from one audio-level stream (RMS, 50–60 ms) and give each bar its own spring. One haptic per state change, never per frame.