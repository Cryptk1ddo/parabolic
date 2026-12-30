/**
 * The plus button on web. LiquidFab draws with Skia, whose CanvasKit this app does not load, and talking is not
 * offered here: a plain plus with the same actions.
 */
import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Press } from '@/components/press';
import { paper } from '@/design/paper-tokens';
import { Icon, T } from '@/design/primitives';
import { home } from '@/design/home-tokens';
import { fabPlace, useFabActions, type FabInset } from './actions';

export function VoiceFab({ children, hidden, inset }: { children: ReactNode; hidden?: boolean; inset?: FabInset }) {
  const { items, addTask } = useFabActions();
  const [open, setOpen] = useState(false);
  const { rightInset, bottomInset } = fabPlace(inset);
  const size = home.layout.fab;
  const right = 46 + rightInset - size / 2;
  const bottom = 56 + bottomInset - size / 2;
  const rows = [{ key: 'task', title: 'Add a task', icon: 'plus', run: addTask }, ...items];

  return (
    <View style={styles.root}>
      {children}
      {!hidden && open && (
        <View style={[styles.list, { right, bottom: bottom + size + paper.space.sm }]}>
          {[...rows].reverse().map(a => (
            <Press key={a.key} accessibilityRole="button" accessibilityLabel={a.title} style={styles.row} onPress={() => { setOpen(false); a.run(); }}>
              <Icon n={a.icon} s={20} />
              <T v="body">{a.title}</T>
            </Press>
          ))}
        </View>
      )}
      {!hidden && (
        <Press accessibilityRole="button" accessibilityLabel={open ? 'Close' : 'Open quick actions'} accessibilityState={{ expanded: open }}
          style={[styles.fab, { right, bottom, width: size, height: size, borderRadius: size / 2 }]} onPress={() => setOpen(o => !o)}>
          <Icon n={open ? 'x' : 'plus'} s={22} c={paper.color.bg} />
        </Press>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  fab: { position: 'absolute', alignItems: 'center', justifyContent: 'center', backgroundColor: paper.color.textPrimary },
  list: { position: 'absolute', gap: paper.space.xs, padding: paper.space.sm, borderRadius: paper.radius.lg, backgroundColor: paper.color.sheet },
  row: { flexDirection: 'row', alignItems: 'center', gap: paper.space.md, minHeight: 44, paddingHorizontal: paper.space.sm },
});
