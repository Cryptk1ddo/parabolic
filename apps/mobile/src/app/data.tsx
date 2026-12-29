import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { MONTH_NAMES, formatHM, toWall } from '@parabolic/shared';
import { Button, Card, Icon } from '@/design/primitives';
import { Screen } from '@/components/screen';
import { Group, IconMark, Pill, profileText } from '@/components/profile/parts';
import { haptic } from '@/design/motion';
import { paper } from '@/design/paper-tokens';
import { DELETE_WORD, buildExport, deleteConfirmed, exportFileName, exportIncomplete } from '@/state/export';
import { TOO_LARGE, parseImport, type ImportResult } from '@/state/import';
import { useStore } from '@/state/store';
import { useWeather } from '@/state/weather';
import { shareExport } from '@/storage/export-file';
import { pickImportText } from '@/storage/import-file';
import { deleteAllData } from '@/storage/use-storage';

type Backup = Extract<ImportResult, { ok: true }>;

/** Export everything Parabolic keeps, import it back, or delete all of it. All three start here, and only here. */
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
  const goals = useStore(s => s.milestones.length);
  const unreadable = useStore(s => s.unreadable);
  const tz = useStore(s => s.settings.timeZone);
  const memory = storage === 'memory';
  const incomplete = exportIncomplete({ storage, unreadable });
  const [typed, setTyped] = useState('');
  const [backup, setBackup] = useState<Backup | null>(null);
  const [problem, setProblem] = useState('');
  const importUndo = useStore(s => s.importUndo);
  const [undoing, setUndoing] = useState(false);
  const [busy, setBusy] = useState(false);
  const armed = deleteConfirmed(typed);

  const exportAll = async () => {
    const s = useStore.getState();
    const tz = s.settings.timeZone;
    try {
      setBusy(true);
      // In memory mode the city is only in the forecast store.
      const data = buildExport({ ...s, weatherPlace: s.weatherPlace ?? useWeather.getState().place }, s.now, tz);
      const r = await shareExport(exportFileName(s.now, tz), data);
      if (r === 'unavailable') toast('Sharing isn’t available on this device.');
    } catch {
      toast('Couldn’t create the export. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const pickBackup = async () => {
    setProblem('');
    setBackup(null);
    try {
      setBusy(true);
      const text = await pickImportText();
      if (text == null) return;
      const r = parseImport(text);
      if (r.ok) setBackup(r);
      else setProblem(r.problem);
    } catch (e) {
      setProblem(e instanceof Error && e.message === TOO_LARGE ? TOO_LARGE : 'Couldn’t read that file. Nothing was changed.');
    } finally {
      setBusy(false);
    }
  };

  const replaceData = () => {
    if (!backup) return;
    setBackup(null);
    useStore.getState().restoreBackup(backup.data);
    haptic.success();
  };

  const dayAndTime = (at: number) => {
    const w = toWall(at, tz);
    return `${w.day} ${MONTH_NAMES[w.month - 1]} ${w.year} at ${formatHM(at, tz)}`;
  };

  const undoImport = () => {
    setUndoing(false);
    useStore.getState().clearToast();
    importUndo?.run();
    toast('Import undone. Your data is as it was before.');
    haptic.success();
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
    ['Tasks', tasks], ['Objectives', projects], ['Goals', goals], ['Focus sessions', sessions],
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
          {memory ? 'The encrypted database couldn’t open, so this session runs from memory and nothing is saved.' : 'Saved in an encrypted database, never uploaded and left out of cloud backups.'}
        </Text>
        {unreadable > 0 && (
          <Text style={styles.demo}>
            {unreadable === 1 ? '1 saved record couldn’t be read. It is' : `${unreadable} saved records couldn’t be read. They are`} still on this phone, but not shown here or included in an export. Delete everything removes {unreadable === 1 ? 'it' : 'them'}.
          </Text>
        )}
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
        <Text style={styles.small}>The file isn’t encrypted and includes your health readings and check-ins. Parabolic sends it nowhere; you choose where it goes from the share sheet.</Text>
        {incomplete && (
          <Text style={styles.demo}>
            {memory ? 'This export only holds what you added since opening the app. Your saved data isn’t in it.' : 'This export won’t be complete: the records that couldn’t be read are left out.'}
          </Text>
        )}
        <Button label="Export my data" icon="download" onPress={exportAll} disabled={demo || busy} />
      </Group>

      <Group title="Import a backup" flush={false}>
        <Text style={profileText.lede}>Brings back an export file. It replaces what’s on this phone; your calendar, health connection and time zone stay as they are.</Text>
        {(demo || memory) && <Text style={styles.small}>Import is off while nothing is being saved.</Text>}
        {!backup && <Button kind="secondary" label="Import a backup" onPress={pickBackup} disabled={demo || memory || busy} />}
        {problem ? <Text style={[styles.demo, { color: paper.color.danger }]} accessibilityLiveRegion="polite">{problem}</Text> : null}
        {backup && !demo && !memory && (
          <View style={styles.confirm} accessibilityLiveRegion="polite">
            <Text style={styles.headline}>This replaces everything on this phone</Text>
            <Text style={profileText.lede}>
              Exported {dayAndTime(Date.parse(backup.exportedAt))}. Tasks: {backup.data.tasks.length}. Objectives: {backup.data.projects.length}. Goals: {backup.data.milestones.length}. Focus sessions: {backup.data.sessions.length}. Check-ins: {backup.data.reports.length}.
            </Text>
            {backup.incomplete && <Text style={styles.demo}>This export is marked incomplete: some data was missing when it was made.</Text>}
            <Button kind="secondary" icon="download" label="Export my current data first" onPress={exportAll} disabled={busy} />
            <Button kind="danger" label="Replace my data" onPress={replaceData} disabled={busy} />
            <Button kind="secondary" label="Cancel" onPress={() => setBackup(null)} />
          </View>
        )}
        {importUndo && !backup && !demo && !memory && (
          <View style={styles.confirm}>
            <Text style={profileText.lede}>
              You imported a backup on {dayAndTime(importUndo.at)}. Until you close the app, you can go back to what was here before. Anything you’ve changed since then is lost.
            </Text>
            {undoing ? (
              <>
                <Button kind="danger" label="Go back to before the import" onPress={undoImport} disabled={busy} />
                <Button kind="secondary" label="Cancel" onPress={() => setUndoing(false)} />
              </>
            ) : <Button kind="secondary" icon="undo" label="Undo the import" onPress={() => setUndoing(true)} disabled={busy} />}
          </View>
        )}
      </Group>

      <Group title="Delete everything" flush={false}>
        <View style={styles.lead}>
          <Icon n="trash" s={20} c={paper.color.danger} />
          <Text style={[profileText.lede, { flex: 1 }]}>
            Removes everything Parabolic keeps on this phone, including the encrypted database. Your calendar is not touched. <Text style={{ color: paper.color.danger, fontWeight: '700' }}>This can’t be undone.</Text>
          </Text>
        </View>
        {memory && <Text style={styles.small}>Not available now: your saved data couldn’t be opened, so it can’t be deleted from here. Close Parabolic and open it again.</Text>}
        <TextInput value={typed} onChangeText={setTyped} placeholder={`Type “${DELETE_WORD}” to confirm`} placeholderTextColor={paper.color.textTertiary}
          autoCapitalize="none" autoCorrect={false} accessibilityLabel={`Type ${DELETE_WORD} to confirm`} editable={!demo && !memory}
          style={[styles.input, armed && styles.inputArmed]} />
        <Button kind="danger" icon="trash" label="Delete everything" onPress={deleteAll} disabled={demo || memory || busy || !armed} style={armed ? styles.dangerArmed : undefined} />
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
  confirm: { gap: 12 },
  lead: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  small: { color: paper.color.textTertiary, fontSize: 13, lineHeight: 18 },
  input: {
    height: 48, paddingHorizontal: 16, borderRadius: paper.radius.md, backgroundColor: paper.color.surfaceSolid,
    color: paper.color.textPrimary, fontSize: 15, borderWidth: 1, borderColor: 'transparent',
  },
  inputArmed: { borderColor: paper.color.danger },
  dangerArmed: { backgroundColor: paper.color.dangerFill },
});
