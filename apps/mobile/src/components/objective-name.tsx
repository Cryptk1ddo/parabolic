import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { Button } from '@/design/primitives';
import { haptic } from '@/design/motion';
import { paper } from '@/design/paper-tokens';

/**
 * The one field an objective has: its name. Used to add one and to rename one. `onSave` answers with what is wrong,
 * or null once saved. Without `onDone` there is nothing to cancel back to.
 */
export function ObjectiveName({ initial = '', action, onSave, onDone }: { initial?: string; action: string; onSave(name: string): string | null; onDone?(): void }) {
  const [name, setName] = useState(initial);
  const [error, setError] = useState('');
  const save = () => {
    const problem = onSave(name);
    if (problem) { setError(problem); haptic.warn(); return; }
    haptic.success();
    onDone?.();
  };
  return (
    <View style={styles.form}>
      <TextInput value={name} onChangeText={t => { setName(t); setError(''); }} onSubmitEditing={save} autoFocus maxLength={40} returnKeyType="done"
        placeholder="e.g. Learn Italian" placeholderTextColor={paper.color.textTertiary} accessibilityLabel="Objective name" style={styles.input} />
      {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
      <Button label={action} onPress={save} />
      {onDone && <Button kind="secondary" label="Cancel" onPress={onDone} />}
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: 10, alignSelf: 'stretch' },
  input: { minHeight: 56, paddingHorizontal: 16, borderRadius: paper.radius.md, backgroundColor: paper.color.surfaceSolid, color: paper.color.textPrimary, fontSize: 17 },
  error: { color: paper.color.danger, fontSize: 15, lineHeight: 19 },
});
