import { useEffect, useRef, useState } from 'react';
import { BackHandler, StyleSheet, TextInput, View } from 'react-native';
import { Press } from '@/components/press';
import Animated, { FadeIn } from 'react-native-reanimated';
import { router } from 'expo-router';
import { formatDuration } from '@parabolic/shared';
import { OnboardingFrame, TextLink } from '@/components/onboarding/kit';
import { Button, Card, Caps, Note, Stepper, Icon, T } from '@/design/primitives';
import { paper } from '@/design/paper-tokens';
import { haptic } from '@/design/motion';
import { useCalendarAccess } from '@/calendar/use-calendar-access';
import { useRanking } from '@/state/engine';
import { AREA_SUGGESTIONS, MAX_AREAS } from '@/state/onboarding';
import { useStore } from '@/state/store';

const LAST = 6;
const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
const demandLabel = { low: 'Light', medium: 'Moderate', high: 'Deep' } as const;

export default function Onboarding() {
  const [step, setStep] = useState(0);
  const [areas, setAreas] = useState<string[]>([]);
  const [custom, setCustom] = useState<string[]>([]);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState('');
  const [firstTask, setFirstTask] = useState('');
  const done = useRef(false);
  const complete = useStore(s => s.completeOnboarding);

  const finish = () => {
    if (!done.current) { done.current = true; complete({ areas, firstTask }); }
    setStep(LAST);
  };
  const next = () => setStep(s => Math.min(s + 1, LAST));
  const back = () => setStep(s => Math.max(s - 1, 0));
  const leave = (to?: '/settings') => { router.replace('/'); if (to) router.push(to); else router.push('/feed'); };

  // Android back steps through the flow; on the last screen it opens the feed.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (step === 0) return false;
      if (step === LAST) leave(); else back();
      return true;
    });
    return () => sub.remove();
  }, [step]);

  const toggle = (name: string) => {
    haptic.tick();
    setAreas(a => (a.includes(name) ? a.filter(x => x !== name) : a.length >= MAX_AREAS ? a : [...a, name]));
  };
  const addCustom = () => {
    const name = draft.trim();
    if (name.length >= 2 && ![...AREA_SUGGESTIONS, ...custom].some(x => x.toLowerCase() === name.toLowerCase())) {
      setCustom(c => [...c, name]);
      setAreas(a => (a.length >= MAX_AREAS ? a : [...a, name]));
    }
    setDraft(''); setAdding(false);
  };

  return (
    <Animated.View key={step} entering={FadeIn.duration(220)} style={{ flex: 1, backgroundColor: paper.color.bg }}>
      {step === 0 && <Welcome onStart={next} />}
      {step === 1 && (
        <OnboardingFrame step={1} onBack={back} onSkip={finish} title="Three promises." subtitle="What Parabolic will always do, and never do." footer={<Button label="Continue" onPress={next} />}>
          <Card style={{ paddingHorizontal: 0, paddingVertical: 8, gap: 0 }}>
            <Promise icon="info" title="Always explained" text="Every suggestion shows why it is here, and why now." />
            <Promise icon="check" title="You decide" text="Nothing moves in your plan without your approval, and you can undo it." />
            <Promise icon="lock" title="Private by default" text="Tasks and health data stay on this phone. Nothing is uploaded." last />
          </Card>
        </OnboardingFrame>
      )}
      {step === 2 && <Workday onBack={back} onSkip={finish} onNext={next} />}
      {step === 3 && (
        <OnboardingFrame step={3} onBack={back} onSkip={finish} title="Fit around your meetings." subtitle="Parabolic reads your calendar to find real free time, and never changes it."
          footer={<CalendarFooter onNext={next} />}>
          <Card>
            <Caps>Example morning</Caps>
            <View style={styles.strip}>
              <View style={[styles.block, { width: 52 }]} />
              <View style={[styles.block, styles.open, { flex: 1 }]}><T v="caption" c={paper.color.accentCobalt} style={{ fontWeight: '700' }}>65 min open</T></View>
              <View style={[styles.block, { width: 76 }]} />
            </View>
          </Card>
          <Card>
            <Tag text="Read-only" />
            <Check text="Reads your events to find free time and keep fixed events fixed." />
            <Check text="Never creates, edits or deletes an event." />
            <Check text="Stays on this phone. You can disconnect any time." />
          </Card>
        </OnboardingFrame>
      )}
      {step === 4 && (
        <OnboardingFrame step={4} onBack={back} onSkip={finish} title="What are you working toward?" subtitle="Pick a few areas. Tasks are grouped under them, and you can change them any time."
          footer={<Button label="Continue" onPress={next} />}>
          <View style={styles.chips}>
            {[...AREA_SUGGESTIONS, ...custom].map(name => {
              const on = areas.includes(name);
              return (
                <Press key={name} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={name} onPress={() => toggle(name)} style={[styles.chip, on && styles.chipOn]}>
                  {on && <Icon n="check" s={14} c={paper.color.accentCobalt} w={2.4} />}
                  <T v="body" c={paper.color.textPrimary} style={{ ...paper.type.label, fontWeight: '700' }}>{name}</T>
                </Press>
              );
            })}
            {adding ? (
              <TextInput value={draft} onChangeText={setDraft} onSubmitEditing={addCustom} onBlur={addCustom} autoFocus maxLength={24} returnKeyType="done"
                placeholder="Name it" placeholderTextColor={paper.color.textTertiary} accessibilityLabel="New area name" style={styles.chipInput} />
            ) : (
              <Press accessibilityRole="button" accessibilityLabel="Add your own area" onPress={() => setAdding(true)} style={[styles.chip, styles.chipAdd]}>
                <T v="body" c={paper.color.textSecondary} style={{ ...paper.type.label, fontWeight: '700' }}>+ Add your own</T>
              </Press>
            )}
          </View>
          <T v="caption" c={paper.color.textSecondary}>{areas.length === 0 ? 'Pick at least one, or skip.' : `${areas.length} selected`}</T>
          <View style={{ gap: 10 }}>
            <Caps>First task to finish this week</Caps>
            <TextInput value={firstTask} onChangeText={setFirstTask} placeholder="e.g. Draft the Q4 brief" placeholderTextColor={paper.color.textTertiary}
              accessibilityLabel="First task" style={styles.input} returnKeyType="done" />
            {firstTask.trim().length > 0 && firstTask.trim().length < 3 ? <T v="caption" c={paper.color.accentYellow}>Give it a few more characters.</T> : null}
            {firstTask.trim().length >= 3 && areas.length === 0 ? <T v="caption" c={paper.color.accentYellow}>Pick an area so it has a home.</T> : null}
          </View>
        </OnboardingFrame>
      )}
      {step === 5 && (
        <OnboardingFrame step={5} onBack={back} onSkip={finish} title="Health signals are optional." subtitle="Parabolic works fully without a wearable. Start with how you feel."
          footer={<Button label="Continue" onPress={finish} />}>
          <View style={[styles.choice, { borderColor: paper.color.accentCobalt, backgroundColor: paper.color.surfaceChip }]} accessible accessibilityState={{ selected: true }}
            accessibilityLabel="Self-report and calendar. Selected.">
            <View style={styles.between}>
              <T v="heading" c={paper.color.textPrimary} style={styles.choiceTitle}>Self-report and calendar</T>
              <View style={styles.tick}><Icon n="check" s={12} c={paper.color.bg} w={3} /></View>
            </View>
            <T v="callout" c={paper.color.textSecondary} style={styles.choiceText}>Tell Parabolic how you feel when you want to. It shapes today’s suggestions. Recommended to start.</T>
          </View>
          <View style={styles.choice} accessible accessibilityLabel="Add a wearable later, from Profile, Health intelligence.">
            <View style={styles.between}>
              <T v="heading" c={paper.color.textSecondary} style={styles.choiceTitle}>Add a wearable later</T>
              <Tag text="Profile → Health" neutral />
            </View>
            <T v="callout" c={paper.color.textSecondary} style={styles.choiceText}>Apple Health or Health Connect. Asked one metric at a time, with a reason each time.</T>
          </View>
          <View style={styles.trust}>
            <Icon n="lock" s={18} c={paper.color.textTertiary} />
            <View style={{ flex: 1 }}><Note>Health data never leaves this phone. Signals count only against your own baseline. Planning support, not medical advice.</Note></View>
          </View>
        </OnboardingFrame>
      )}
      {step === LAST && <Ready onFeed={() => leave()} onSettings={() => leave('/settings')} />}
    </Animated.View>
  );
}

function Welcome({ onStart }: { onStart: () => void }) {
  return (
    <OnboardingFrame step={0} large title="Know what to do next." subtitle="One suggestion at a time, shaped by your calendar and how you feel. Always with the reason."
      footer={<><Button label="Get started" onPress={onStart} /><Note>Takes about a minute. Everything stays on this phone.</Note></>}>
      <View style={styles.stack}>
        <View style={[styles.ghost, { left: 28, right: 28, top: 0, opacity: 0.5 }]} />
        <View style={[styles.ghost, { left: 14, right: 14, top: 16, opacity: 0.8 }]} />
        <Card style={styles.previewCard}>
          <View style={styles.between}>
            <T v="eyebrow" c={paper.color.accentCobalt}>Exoplan</T>
            <View style={styles.tagYellow}><T v="caption" c={paper.color.accentYellow} style={{ fontWeight: '700' }}>High priority</T></View>
          </View>
          <T v="title" c={paper.color.textPrimary} style={paper.type.titleSm}>Draft the mission brief</T>
          <View style={styles.why}><T v="callout" c={paper.color.textPrimary}>Why now: you have a 65-minute opening and this fits your energy.</T></View>
        </Card>
      </View>
    </OnboardingFrame>
  );
}

function Workday({ onBack, onSkip, onNext }: { onBack: () => void; onSkip: () => void; onNext: () => void }) {
  const { workdayStart, workdayEnd, minWindowMin } = useStore(s => s.settings);
  const setWorkday = useStore(s => s.setWorkday);
  const setMinWindow = useStore(s => s.setMinWindow);
  const span = 24 * 60 - 6 * 60;
  const left = Math.max(0, Math.min(1, (workdayStart - 6 * 60) / span));
  const width = Math.max(0, Math.min(1 - left, (workdayEnd - workdayStart) / span));
  return (
    <OnboardingFrame step={2} onBack={onBack} onSkip={onSkip} title="When do you work?" subtitle="Suggestions only appear inside these hours. You can change them in Settings."
      footer={<Button label="Continue" onPress={onNext} />}>
      <Card>
        <View style={styles.between}>
          <T v="body" c={paper.color.textPrimary} style={styles.rowTitle}>Day starts</T>
          <Stepper label="Day starts" display={hhmm(workdayStart)} onStep={d => setWorkday(workdayStart + d * 30, workdayEnd)} />
        </View>
        <View style={styles.between}>
          <T v="body" c={paper.color.textPrimary} style={styles.rowTitle}>Day ends</T>
          <Stepper label="Day ends" display={hhmm(workdayEnd)} onStep={d => setWorkday(workdayStart, workdayEnd + d * 30)} />
        </View>
        <View style={styles.rule} />
        <View style={styles.between}>
          <View style={{ flex: 1, gap: 2 }}>
            <T v="body" c={paper.color.textPrimary} style={styles.rowTitle}>Shortest opening</T>
            <T v="caption" c={paper.color.textSecondary}>Shorter gaps are ignored</T>
          </View>
          <Stepper label="Shortest opening" display={`${minWindowMin} min`} onStep={d => setMinWindow(minWindowMin + d * 5)} />
        </View>
      </Card>
      <Card>
        <View style={styles.between}>
          <Caps>Your day</Caps>
          <T v="heading" c={paper.color.textPrimary} style={{ fontSize: 20, lineHeight: 24, fontWeight: '700' }}>{formatDuration(workdayEnd - workdayStart)}</T>
        </View>
        <View style={styles.track} accessibilityLabel={`Working ${hhmm(workdayStart)} to ${hhmm(workdayEnd)}`}>
          <View style={[styles.trackFill, { left: `${left * 100}%`, width: `${width * 100}%` }]} />
        </View>
        <View style={styles.between}>
          {['06', '12', '18', '24'].map(h => <T key={h} v="caption" c={paper.color.textTertiary}>{h}</T>)}
        </View>
      </Card>
    </OnboardingFrame>
  );
}

function Ready({ onFeed, onSettings }: { onFeed: () => void; onSettings: () => void }) {
  const ranking = useRanking();
  const projects = useStore(s => s.projects);
  const top = ranking.ranked[0];
  const count = Math.min(ranking.ranked.length, 5);
  const win = ranking.window;
  const sub = top
    ? `${count} suggestion${count === 1 ? '' : 's'} ${win && !win.later ? `fit your next ${win.minutes}-minute opening` : 'are ready for you'}. Here is the first.`
    : 'Nothing to suggest yet. Add a task from the feed.';
  return (
    <OnboardingFrame step={LAST} title="Your first feed is ready." subtitle={sub}
      footer={<><Button label="See my feed" onPress={onFeed} /><TextLink label="Review my settings" onPress={onSettings} /></>}>
      {top && (
        <Card>
          <View style={styles.between}>
            <T v="eyebrow" c={paper.color.accentCobalt}>{projects.find(p => p.id === top.task.projectId)?.name ?? ''}</T>
            <T v="caption" c={paper.color.textSecondary}>{top.task.estimateMin} min · {demandLabel[top.task.demand]}</T>
          </View>
          <T v="title" c={paper.color.textPrimary} style={paper.type.titleSm}>{top.task.title}</T>
          <View style={styles.why}><T v="callout" c={paper.color.textPrimary}>Why now: {top.reason}</T></View>
        </Card>
      )}
      <Note>You’ll see five suggestions, then a checkpoint, so the feed never turns into endless scrolling.</Note>
    </OnboardingFrame>
  );
}

function Promise({ icon, title, text, last }: { icon: string; title: string; text: string; last?: boolean }) {
  return (
    <>
      <View accessible accessibilityLabel={`${title}. ${text}`} style={styles.promise}>
        <View style={styles.iconTile}><Icon n={icon} s={20} c={paper.color.textPrimary} /></View>
        <View style={{ flex: 1, gap: 2 }}>
          <T v="heading" c={paper.color.textPrimary} style={styles.choiceTitle}>{title}</T>
          <T v="callout" c={paper.color.textSecondary} style={styles.choiceText}>{text}</T>
        </View>
      </View>
      {!last && <View style={[styles.rule, { marginLeft: 74 }]} />}
    </>
  );
}
function Check({ text }: { text: string }) {
  return (
    <View style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start' }}>
      <Icon n="check" s={18} c={paper.color.path} w={2.2} />
      <T v="body" c={paper.color.textPrimary} style={{ flex: 1, ...paper.type.label, fontWeight: '400', lineHeight: 21 }}>{text}</T>
    </View>
  );
}
function Tag({ text, neutral }: { text: string; neutral?: boolean }) {
  return <View style={[styles.tagGreen, neutral && { backgroundColor: paper.color.surfaceChip }]}><T v="caption" c={neutral ? paper.color.textSecondary : paper.color.path} style={{ fontWeight: '700' }}>{text}</T></View>;
}

const styles = StyleSheet.create({
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 44 },
  rowTitle: { ...paper.type.bodyLg, fontWeight: '700' },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: paper.color.surfaceChip },
  strip: { flexDirection: 'row', gap: 6, height: 48 },
  block: { height: 48, borderRadius: paper.radius.sm, backgroundColor: paper.gradient.eventDefault[0], borderWidth: 1, borderColor: paper.color.eventOutline },
  open: { backgroundColor: paper.color.intelFill, borderColor: paper.color.accentCobalt, alignItems: 'center', justifyContent: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  chip: { minHeight: 44, paddingHorizontal: 18, borderRadius: paper.radius.full, backgroundColor: paper.color.surfaceChip, flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: 'transparent' },
  chipOn: { backgroundColor: paper.color.surfaceSelected, borderColor: paper.color.accentCobalt },
  chipAdd: { backgroundColor: 'transparent', borderStyle: 'dashed', borderColor: paper.color.surfaceSelected },
  chipInput: { minHeight: 44, minWidth: 120, paddingHorizontal: 18, borderRadius: paper.radius.full, backgroundColor: paper.color.surfaceChip, color: paper.color.textPrimary, fontSize: 15 },
  input: { minHeight: 56, borderRadius: paper.radius.lg, borderWidth: 1, borderColor: paper.color.surfaceChip, backgroundColor: paper.color.surfaceGlass, paddingHorizontal: 18, color: paper.color.textPrimary, fontSize: 15 },
  choice: { gap: 6, backgroundColor: paper.color.surfaceGlass, borderWidth: 1, borderColor: paper.color.surfaceChip, borderRadius: paper.radius.xl, padding: 20 },
  choiceTitle: { fontSize: 17, lineHeight: 22, fontWeight: '700', letterSpacing: -0.36 },
  choiceText: { fontSize: 15, lineHeight: 19 },
  tick: { width: 22, height: 22, borderRadius: 999, backgroundColor: paper.color.accentCobalt, alignItems: 'center', justifyContent: 'center' },
  trust: { flexDirection: 'row', gap: 12, paddingHorizontal: 6, alignItems: 'flex-start' },
  tagGreen: { alignSelf: 'flex-start', backgroundColor: paper.color.pathFill, borderRadius: paper.radius.full, paddingHorizontal: 10, height: 24, justifyContent: 'center' },
  tagYellow: { backgroundColor: paper.color.surfaceChip, borderRadius: paper.radius.full, paddingHorizontal: 10, height: 24, justifyContent: 'center' },
  promise: { flexDirection: 'row', gap: 14, paddingHorizontal: 20, paddingVertical: 18 },
  iconTile: { width: 40, height: 40, borderRadius: 999, backgroundColor: paper.color.surfaceChip, alignItems: 'center', justifyContent: 'center' },
  stack: { height: 220, marginTop: 24 },
  ghost: { position: 'absolute', height: 120, borderRadius: paper.radius.xl, backgroundColor: paper.color.surfaceChip, borderWidth: 1, borderColor: paper.color.surfaceSelected },
  previewCard: { position: 'absolute', left: 0, right: 0, top: 44, backgroundColor: paper.color.bgFade },
  why: { backgroundColor: paper.color.intelFill, borderWidth: 1, borderColor: paper.color.intelLine, borderRadius: paper.radius.md, padding: 12 },
  track: { height: 10, borderRadius: 5, backgroundColor: paper.color.surfaceChip, overflow: 'hidden' },
  trackFill: { position: 'absolute', top: 0, bottom: 0, borderRadius: 5, backgroundColor: paper.color.accentCobalt },
});

/** Ask for calendar access, or carry on without it: the app works the same, just without your meetings. */
function CalendarFooter({ onNext }: { onNext: () => void }) {
  const { permission, request } = useCalendarAccess();
  if (permission === 'granted') return <><Button label="Continue" onPress={onNext} /><Note>Calendar connected. Choose calendars later in Profile → Calendars.</Note></>;
  return (
    <>
      <Button label="Connect calendar" onPress={async () => { await request(); onNext(); }} />
      <TextLink label="Not now" onPress={onNext} />
    </>
  );
}
