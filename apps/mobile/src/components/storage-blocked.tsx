import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button } from '@/design/primitives';
import { paper } from '@/design/paper-tokens';
import { useStore } from '@/state/store';
import { retryStorage } from '@/storage/use-storage';

/**
 * Shown instead of the whole app when the database cannot be opened (PAR-165), so an empty app is never mistaken
 * for the person's own. Nothing is read or written from here; going on without saving is the person's choice.
 */
export function StorageBlocked() {
  const problem = useStore(s => s.storageProblem);
  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.body}>
        <Text style={styles.title} accessibilityRole="header">
          {problem === 'newer'
            ? 'Your data was saved by a newer version of Parabolic. Update the app to open it.'
            : 'Your saved data couldn’t be opened. It has not been deleted.'}
        </Text>
        {problem === 'unencrypted' && <Text style={styles.text}>This build can’t encrypt storage.</Text>}
        <Text style={styles.text}>If you continue without saving, the app starts empty and everything you add is lost when you close it.</Text>
      </View>
      <View style={styles.actions}>
        <Button label="Try again" onPress={retryStorage} />
        <Button kind="secondary" label="Continue without saving" onPress={() => useStore.getState().setStorage('memory')} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: paper.color.bg, paddingHorizontal: paper.space.lg, paddingBottom: paper.space.lg },
  body: { flex: 1, justifyContent: 'center', gap: paper.space.md },
  title: { ...paper.type.headline, color: paper.color.textPrimary },
  text: { color: paper.color.textSecondary, fontSize: 15, lineHeight: 21 },
  actions: { gap: paper.space.md },
});
