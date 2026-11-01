import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { Button, Card, Caps, Note, T } from '@/design/primitives';
import { Screen } from '@/components/screen';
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
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);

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
    if (!deleteConfirmed(typed)) return;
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

  return (
    <Screen title="Your data">
      {demo && <Note>Demo data is on. Turn it off in Settings → Developer to export or delete your own data.</Note>}
      <Card>
        <Caps>Export</Caps>
        <T v="body" c={paper.color.textSecondary}>
          One JSON file with your tasks, projects, focus sessions, check-ins and notes, decisions, time blocks and settings. Calendar events stay in your calendar.
        </T>
        <T v="caption" c={paper.color.textTertiary}>The file includes your check-ins. Parabolic sends it nowhere; you choose where it goes from the share sheet.</T>
        <Button label="Export my data" onPress={exportAll} disabled={demo || busy} />
      </Card>

      <Card>
        <Caps>Delete everything</Caps>
        <T v="body" c={paper.color.textSecondary}>
          Removes everything Parabolic keeps on this phone{storage === 'memory' ? '' : ', including the encrypted database'}. Your calendar is not touched. This can’t be undone.
        </T>
        <TextInput value={typed} onChangeText={setTyped} placeholder={`Type “${DELETE_WORD}” to confirm`} placeholderTextColor={paper.color.textTertiary}
          autoCapitalize="none" autoCorrect={false} accessibilityLabel={`Type ${DELETE_WORD} to confirm`} style={styles.input} editable={!demo} />
        <Button kind="danger" label="Delete everything" onPress={deleteAll} disabled={demo || busy || !deleteConfirmed(typed)} />
      </Card>
      <View style={{ height: 8 }} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  input: {
    height: 48, paddingHorizontal: 16, borderRadius: paper.radius.md, backgroundColor: paper.color.surfaceSolid,
    color: paper.color.textPrimary, fontSize: 15,
  },
});
