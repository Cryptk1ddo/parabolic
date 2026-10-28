import { ScrollView, StyleSheet, Text } from 'react-native';
import { Icon } from '@/design/primitives';
import { paper } from '@/design/paper-tokens';
import { haptic } from '@/design/motion';
import { useHandoffs } from '@/state/handoffs';
import { useStore } from '@/state/store';
import { Row, SectionTitle } from './rows';

const KINDS = [
  { id: 'make:week', title: 'Week summary', sub: 'What got done, what slipped, what is next. From task titles and notes.' },
  { id: 'make:tomorrow', title: 'Plan for tomorrow', sub: 'A proposed order for tomorrow. You approve any change to your plan.' },
] as const;

/** Ask for a finished piece of work. Saved here until an assistant is connected; nothing is generated or sent. */
export function MakeTab({ bottom }: { bottom: number }) {
  const saved = useHandoffs(s => s.handoffs).filter(h => h.kind === 'make');
  const { save, remove } = useHandoffs.getState();
  const request = (k: typeof KINDS[number]) => {
    save({ id: k.id, kind: 'make', title: k.title, autonomy: 'draft', shares: { notes: true, deadline: true }, savedAt: useStore.getState().now });
    haptic.success();
    useStore.getState().showToast('Request saved. Nothing was sent: no assistant is connected.', () => remove(k.id));
  };
  return (
    <ScrollView contentContainerStyle={[styles.body, { paddingBottom: bottom + 92 }]} showsVerticalScrollIndicator={false}>
      <Text style={styles.intro}>Ask for a finished piece of work. It is made when an assistant is connected, and you review it before anything counts.</Text>
      <SectionTitle>Ask for</SectionTitle>
      {KINDS.map((k, i) => (
        <Row key={k.id} last={i === KINDS.length - 1} label={`${k.title}. ${k.sub}`} lead={<Icon n="make" s={22} c={paper.color.textSecondary} w={1.8} />}
          title={k.title} sub={k.sub} action={saved.some(s => s.id === k.id) ? 'Saved' : 'Save request'} onAction={() => { if (!saved.some(s => s.id === k.id)) request(k); }} />
      ))}
      <SectionTitle>Made</SectionTitle>
      <Text style={styles.empty}>{saved.length ? `${saved.length} saved, waiting for an assistant.` : 'Nothing made yet.'}</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: 20, paddingTop: 8 },
  intro: { color: paper.color.textSecondary, fontSize: 15, lineHeight: 21 },
  empty: { color: paper.color.textSecondary, fontSize: 15, lineHeight: 21, paddingVertical: 12 },
});
