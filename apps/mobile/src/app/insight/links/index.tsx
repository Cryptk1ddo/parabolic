import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Screen } from '@/components/screen';
import { LinkListRow } from '@/components/insights/link-range';
import { Verdict } from '@/components/insights/parts/verdict';
import { useLinks } from '@/components/insights/use-links';
import { paper } from '@/design/paper-tokens';
import { COLLECTING_FOOT, LINKS_FOOT, linksPage, type CollectingItem, type LinkRow } from '@/state/insights-links';

/** What goes with your sleep: five fixed questions, the ones that look real first, and what each still needs when it cannot say yet. */
export default function LinksScreen() {
  const { results, adapt } = useLinks();
  const page = useMemo(() => linksPage(results), [results]);
  if (!adapt) return <Screen title="Sleep and work"><Text style={styles.off}>Health signals are off in Settings, so nothing is read or shown here.</Text></Screen>;
  const open = (r: LinkRow) => router.push({ pathname: '/insight/links/[id]', params: { id: r.id } });

  return (
    <Screen title="Sleep and work">
      <Verdict statement={page.statement} reason={page.reason} />
      {page.state === 'collecting' ? (
        <View style={styles.block}>
          <Text style={styles.heading} accessibilityRole="header">What it&apos;s collecting</Text>
          {page.collecting.map(c => <Collecting key={c.id} item={c} />)}
        </View>
      ) : (
        <>
          <Section title="Looks real so far" note="The bar is the likely range and the line is no difference. Each link has its own scale. Tap one to see its days." rows={page.looksReal} onOpen={open} />
          <Section title="Can't tell yet" note="The likely range crosses no difference, so these could be chance." rows={page.cantTell} onOpen={open} />
          {page.tooFew.length > 0 && <Section title="Not enough days yet" rows={page.tooFew} onOpen={open} />}
        </>
      )}
      <Text style={styles.foot}>{page.state === 'collecting' ? COLLECTING_FOOT : LINKS_FOOT}</Text>
    </Screen>
  );
}

function Section({ title, note, rows, onOpen }: { title: string; note?: string; rows: LinkRow[]; onOpen(r: LinkRow): void }) {
  if (rows.length === 0) return null;
  return (
    <View style={styles.block}>
      <Text style={styles.heading} accessibilityRole="header">{title}</Text>
      {note ? <Text style={styles.sub}>{note}</Text> : null}
      {rows.map(r => <LinkListRow key={r.id} row={r} onPress={() => onOpen(r)} />)}
    </View>
  );
}

function Collecting({ item }: { item: CollectingItem }) {
  return (
    <View style={styles.item} accessible accessibilityLabel={`${item.title}. ${item.bars.map(b => b.label).join('. ')}.`}>
      <Text style={styles.cond}>{item.title}</Text>
      <View style={styles.bars}>
        {item.bars.map(b => (
          <View key={b.label} style={styles.bar}>
            <View style={styles.track}><View style={[styles.fill, { width: `${Math.round((b.have / b.need) * 100)}%` }]} /></View>
            <Text style={styles.barLabel}>{b.label}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: paper.space.sm },
  heading: { color: paper.color.textPrimary, fontSize: 17, lineHeight: 22, fontWeight: '700' },
  sub: { color: paper.color.textSecondary, fontSize: 13, lineHeight: 18 },
  off: { color: paper.color.textSecondary, fontSize: 20, lineHeight: 26 },
  foot: { color: paper.color.textTertiary, fontSize: 13, lineHeight: 18 },
  item: { gap: paper.space.sm, paddingVertical: paper.space.sm },
  cond: { color: paper.color.textPrimary, fontSize: 15, lineHeight: 22, fontWeight: '700' },
  bars: { flexDirection: 'row', gap: paper.space.md },
  bar: { flex: 1, gap: 6 },
  track: { height: 6, borderRadius: 3, backgroundColor: paper.color.surfaceChip, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3, backgroundColor: paper.color.accentCobalt },
  barLabel: { color: paper.color.textSecondary, fontSize: 13, lineHeight: 16 },
});
