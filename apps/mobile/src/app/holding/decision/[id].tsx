import { StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { formatHM } from '@parabolic/shared';
import { Press } from '@/components/press';
import { Sheet } from '@/components/sheet';
import { useDecide, useOrg } from '@/components/holding/hooks';
import { paper } from '@/design/paper-tokens';
import { haptic } from '@/design/motion';
import { useStore } from '@/state/store';

const C = paper.color;

/**
 * One decision, in full (Paper: "Holding co. (Delegate) / 3 Decision open"): why, what it touches, what it costs,
 * the way back, and what happens if you say no. Approving queues the mission; declining cancels it. Both undo.
 */
export default function DecisionSheet() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const org = useOrg();
  const tz = useStore(s => s.settings.timeZone);
  const decideIt = useDecide();
  const d = org?.decisions.find(x => x.id === id);
  if (!org || !d) {
    return (
      <Sheet title="Already decided" tone="amber">
        <Text style={styles.value}>This decision is no longer waiting. Its mission shows what happened next.</Text>
      </Sheet>
    );
  }
  const mission = org.missions.find(m => m.id === d.missionId);
  const agent = org.agents.find(a => a.id === mission?.agentId);
  const act = (verdict: 'approved' | 'declined') => { if (decideIt(d.id, verdict)) router.back(); };
  const rows: [string, string | undefined, boolean?][] = [
    ['Why', d.why], ['Touches', d.touches], ['Cost', d.cost], ['Undo', d.reversible, true], ['If not', d.ifNot],
  ];

  return (
    <Sheet tone="amber" footer={{ label: d.action, onPress: () => act('approved') }}
      footerExtra={(
        <View style={styles.extra}>
          <Press accessibilityRole="button" accessibilityLabel={`Ask Atlas why ${agent?.name ?? 'the agent'} wants this`} style={styles.small}
            onPress={() => { haptic.tap(); router.push('/delegate'); }}>
            <Text style={styles.smallLabel}>Ask why</Text>
          </Press>
          <Press accessibilityRole="button" accessibilityLabel={`Decline: ${d.title}`} style={styles.small} onPress={() => act('declined')}>
            <Text style={[styles.smallLabel, { color: C.danger }]}>Decline</Text>
          </Press>
        </View>
      )}>
      <View style={styles.head}>
        <Text style={styles.eyebrow}>Needs you · {d.source.label} asked at {formatHM(d.source.at, tz)}{org.demo ? ' · Demo data' : ''}</Text>
        <Text style={styles.title} accessibilityRole="header">{d.title}</Text>
      </View>
      <View>
        {rows.filter(([, v]) => v).map(([k, v, good], i, all) => (
          <View key={k} style={[styles.row, i < all.length - 1 && styles.line]} accessible accessibilityLabel={`${k}: ${v}`}>
            <Text style={styles.key}>{k}</Text>
            <Text style={[styles.value, good && { color: C.textPrimary }]}>{v}</Text>
          </View>
        ))}
      </View>
      {d.evidence?.length ? (
        <View style={styles.evidence}>
          {d.evidence.map(e => (
            <View key={e.label} style={styles.tile} accessible accessibilityLabel={`${e.kind}: ${e.label}`}>
              <Text style={styles.tileKind}>{e.kind}</Text>
              <Text style={styles.tileLabel} numberOfLines={1}>{e.label}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  head: { gap: 8 },
  eyebrow: { color: C.accentYellow, fontSize: 13, fontWeight: '700', lineHeight: 17 },
  title: { color: C.textPrimary, fontSize: 30, fontWeight: '800', letterSpacing: -0.9, lineHeight: 36 },
  row: { flexDirection: 'row', gap: 16, paddingVertical: 14 },
  line: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.hairline },
  key: { width: 80, color: C.textTertiary, fontSize: 13, fontWeight: '700', lineHeight: 21 },
  value: { flex: 1, color: C.textSecondary, fontSize: 15, lineHeight: 21 },
  evidence: { flexDirection: 'row', gap: 8 },
  tile: { flex: 1, gap: 4, padding: 14, borderRadius: 16, backgroundColor: C.surfaceChip },
  tileKind: { color: C.textTertiary, fontSize: 13, lineHeight: 16 },
  tileLabel: { color: C.textPrimary, fontSize: 15, fontWeight: '700', lineHeight: 20 },
  extra: { flexDirection: 'row', gap: 8 },
  small: { flex: 1, height: 44, borderRadius: 999, backgroundColor: C.surfaceChip, alignItems: 'center', justifyContent: 'center' },
  smallLabel: { color: C.textPrimary, fontSize: 15, fontWeight: '700' },
});
