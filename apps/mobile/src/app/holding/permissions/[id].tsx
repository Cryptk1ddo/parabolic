import { StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Press } from '@/components/press';
import { HoldingFrame } from '@/components/holding/frame';
import { useOrg } from '@/components/holding/hooks';
import { Icon, Stepper } from '@/design/primitives';
import { paper } from '@/design/paper-tokens';
import { haptic } from '@/design/motion';
import { LEVEL_LABEL, LOCKED_RULES, stepSpend, type Level, type Permission } from '@/state/holding';
import { useHolding } from '@/state/holding-store';

const C = paper.color;
const LEVELS: Level[] = ['alone', 'ask', 'never'];
const ON: Record<Level, { bg: string; fg: string }> = {
  alone: { bg: C.surfaceSelected, fg: C.textPrimary },
  ask: { bg: C.surfaceSelected, fg: C.accentYellow },
  never: { bg: '#FF7D6E33', fg: C.danger },
};

/**
 * What one agent may do (Paper: "Holding co. (Delegate) / 15 Edit permissions"): Alone, Ask or Never per action,
 * a spending limit per mission, and Parabolic's own rules, which no setting changes.
 */
export default function PermissionsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const org = useOrg();
  const agent = org?.agents.find(a => a.id === id);
  if (!org || !agent) return <HoldingFrame><Text style={styles.title}>This agent is no longer in your organisation.</Text></HoldingFrame>;

  const groups = new Map<string, Permission[]>();
  for (const p of agent.permissions ?? []) groups.set(p.group, [...(groups.get(p.group) ?? []), p]);
  const limit = agent.spendLimit ?? null;

  return (
    <HoldingFrame right={org.demo ? <Text style={styles.meta}>Demo data</Text> : undefined}>
      <Text style={styles.title} accessibilityRole="header">What {agent.name} may do</Text>
      <Text style={styles.body}>Changes apply to its next step, not work already done.</Text>

      {[...groups].map(([group, ps]) => (
        <View key={group}>
          <Text style={styles.group} accessibilityRole="header">{group}</Text>
          {ps.map((p, i) => (
            <View key={p.id} style={[styles.row, i < ps.length - 1 && styles.line]}>
              <Text style={styles.label}>{p.label}</Text>
              <View style={styles.seg} accessibilityRole="radiogroup" accessibilityLabel={p.label}>
                {LEVELS.map(l => {
                  const on = p.level === l;
                  return (
                    <Press key={l} to={0.94} accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={`${p.label}: ${LEVEL_LABEL[l]}`}
                      style={[styles.segItem, on && { backgroundColor: ON[l].bg }]}
                      onPress={() => { if (on) return; haptic.tick(); useHolding.getState().setPermission(agent.id, p.id, l); }}>
                      <Text style={[styles.segLabel, on && { color: ON[l].fg, fontWeight: '700' }]}>{LEVEL_LABEL[l]}</Text>
                    </Press>
                  );
                })}
              </View>
            </View>
          ))}
        </View>
      ))}

      <Text style={styles.group} accessibilityRole="header">Spending</Text>
      <View style={styles.row}>
        <View style={styles.grow}>
          <Text style={styles.label}>Model costs per mission</Text>
          <Text style={styles.meta}>{limit == null ? 'No limit set' : 'Above this, it stops and asks'}</Text>
        </View>
        <Stepper label="Spending limit per mission" display={limit == null ? 'None' : `$${limit}`}
          onStep={dir => useHolding.getState().setSpendLimit(agent.id, stepSpend(limit ?? 5, dir))} />
      </View>

      <Text style={styles.group} accessibilityRole="header">Parabolic’s rules · same for every agent</Text>
      {LOCKED_RULES.map((r, i) => (
        <View key={r.label} style={[styles.row, i < LOCKED_RULES.length - 1 && styles.line]} accessible accessibilityLabel={`${r.label}: ${LEVEL_LABEL[r.level]}. Locked`}>
          <Icon n="lock" s={16} c={C.textTertiary} />
          <Text style={[styles.label, styles.grow, { color: C.textSecondary }]}>{r.label}</Text>
          <Text style={styles.locked}>{LEVEL_LABEL[r.level]}</Text>
        </View>
      ))}
    </HoldingFrame>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  title: { color: C.textPrimary, fontSize: 30, fontWeight: '800', letterSpacing: -0.9, lineHeight: 36 },
  body: { color: C.textSecondary, fontSize: 15, lineHeight: 21, marginTop: 6 },
  meta: { color: C.textTertiary, fontSize: 13, lineHeight: 17 },
  group: { color: C.textTertiary, fontSize: 13, fontWeight: '700', marginTop: 24, marginBottom: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56 },
  line: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.hairline },
  label: { flex: 1, color: C.textPrimary, fontSize: 15, lineHeight: 20 },
  seg: { flexDirection: 'row', padding: 3, borderRadius: 999, backgroundColor: C.surfaceChip },
  segItem: { minWidth: 52, height: 38, paddingHorizontal: 8, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  segLabel: { color: C.textSecondary, fontSize: 13 },
  locked: { color: C.textSecondary, fontSize: 13, fontWeight: '700' },
});
