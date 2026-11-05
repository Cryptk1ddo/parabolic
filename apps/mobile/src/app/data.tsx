import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { Button, Card, Icon } from '@/design/primitives';
import { Screen } from '@/components/screen';
import { Group, IconMark, Pill, profileText } from '@/components/profile/parts';
import { haptic } from '@/design/motion';
import { paper } from '@/design/paper-tokens';
import { DELETE_WORD, buildExport, deleteConfirmed, exportFileName } from '@/state/export';
import { useStore } from '@/state/store';
import { shareExport } from '@/storage/export-file';
import { deleteAllData } from '@/storage/use-storage';

/** Export everything Parabolic keeps, or delete all of it. Both start here, and only here. */
export default function DataScreen() {
  const demo = useStore(s => s.demo);
  const storage = useStore(s => s.storage);
  const toast = useStore(s => s.showToast);
  const tasks = useStore(s => s.tasks.length);
  const projects = useStore(s => s.projects.length);
  const sessions = useStore(s => s.sessions.length);
  const checkIns = useStore(s => s.reports.length);
  const decisions = useStore(s => s.recommendations.filter(r => r.decision != null).length);
  const estimateDays = useStore(s => s.estimateDays.length);
  const blocks = useStore(s => s.events.filter(e => e.source === 'parabolic').length);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const armed = deleteConfirmed(typed);

  const exportAll = async () => {
    const s = useStore.getState();
    const tz = s.settings.timeZone;
    try {
      setBusy(true);
      const r = await shareExport(exportFileName(s.now, tz), buildExport(s, s.now, tz));
      if (r === 'unavailable') toast('Sharing isn’t available on this device.');
    } catch {
      toast('Couldn’t create the export. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const deleteAll = async () => {
    if (!armed) return;
    try {
      setBusy(true);
      await deleteAllData();
      haptic.success();
      router.dismissAll();
      router.replace('/onboarding');
    } catch {
      setBusy(false);
      toast('Couldn’t delete your data. Nothing was removed; try again.');
    }
  };

  const kept: [string, number][] = [
    ['Tasks', tasks], ['Objectives', projects], ['Focus sessions', sessions],
    ['Check-ins', checkIns], ['Decisions', decisions], ['Time blocks', blocks], ['Daily estimates', estimateDays],
  ];

  return (
    <Screen title="Your data">
      <Card style={styles.hero}>
        <View style={styles.heroHead}>
          <IconMark icon="shield" size={28} />
          <Pill label={demo ? 'Demo data' : storage === 'memory' ? 'Memory only' : 'Encrypted'} tint={!demo && storage === 'memory' ? 'amber' : 'plain'} />
        </View>
        <Text style={styles.headline}>Everything Parabolic keeps is on this phone</Text>
        <Text style={profileText.lede}>
          {storage === 'memory' ? 'The encrypted database couldn’t open, so this session runs from memory and nothing is saved.' : 'Saved in an encrypted database, never uploaded and left out of cloud backups.'}
        </Text>
        {demo && <Text style={styles.demo}>Demo data is on. Turn it off in Settings → Developer to export or delete your own data.</Text>}
      </Card>

      <Group title="What’s kept" flush={false} note="Calendar events stay in your calendar and are read fresh, so they aren’t kept or exported.">
        <View style={styles.grid}>
          {kept.map(([label, n]) => (
            <View key={label} style={styles.cell} accessible accessibilityLabel={`${label}: ${n}`}>
              <Text style={styles.cellN}>{n}</Text>
              <Text style={styles.cellLabel}>{label}</Text>
            </View>
          ))}
        </View>
      </Group>

      <Group title="Export" flush={false}>
        <View style={styles.lead}>
          <Icon n="download" s={20} />
          <Text style={[profileText.lede, { flex: 1 }]}>One JSON file with all of the above, plus your settings and what the planner has learned.</Text>
        </View>
        <Text style={styles.small}>The file includes your check-ins. Parabolic sends it nowhere; you choose where it goes from the share sheet.</Text>
        <Button label="Export my data" icon="download" onPress={exportAll} disabled={demo || busy} />
      </Group>

      <Group title="Delete everything" flush={false}>
        <View style={styles.lead}>
          <Icon n="trash" s={20} c={paper.color.danger} />
          <Text style={[profileText.lede, { flex: 1 }]}>
            Removes everything Parabolic keeps on this phone{storage === 'memory' ? '' : ', including the encrypted database'}. Your calendar is not touched. <Text style={{ color: paper.color.danger, fontWeight: '700' }}>This can’t be undone.</Text>
          </Text>
        </View>
        <TextInput value={typed} onChangeText={setTyped} placeholder={`Type “${DELETE_WORD}” to confirm`} placeholderTextColor={paper.color.textTertiary}
          autoCapitalize="none" autoCorrect={false} accessibilityLabel={`Type ${DELETE_WORD} to confirm`} editable={!demo}
          style={[styles.input, armed && styles.inputArmed]} />
        <Button kind="danger" icon="trash" label="Delete everything" onPress={deleteAll} disabled={demo || busy || !armed} style={armed ? styles.dangerArmed : undefined} />
      </Group>
      <View style={{ height: 8 }} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { gap: 12 },
  heroHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headline: { ...paper.type.title, color: paper.color.textPrimary },
  demo: { color: paper.color.textSecondary, fontSize: 13, lineHeight: 18 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 16 },
  cell: { width: '33.33%', gap: 2 },
  cellN: { color: paper.color.textPrimary, fontSize: 22, lineHeight: 28, fontWeight: '700', fontVariant: ['tabular-nums'] },
  cellLabel: { color: paper.color.textSecondary, fontSize: 13 },
  lead: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  small: { color: paper.color.textTertiary, fontSize: 13, lineHeight: 18 },
  input: {
    height: 48, paddingHorizontal: 16, borderRadius: paper.radius.md, backgroundColor: paper.color.surfaceSolid,
    color: paper.color.textPrimary, fontSize: 15, borderWidth: 1, borderColor: 'transparent',
  },
  inputArmed: { borderColor: paper.color.danger },
  dangerArmed: { backgroundColor: paper.color.dangerFill },
});
