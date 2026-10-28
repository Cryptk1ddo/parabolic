import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { useShallow } from 'zustand/react/shallow';
import { Icon } from '@/design/primitives';
import { paper } from '@/design/paper-tokens';
import { haptic } from '@/design/motion';
import { useRanking } from '@/state/engine';
import { morningBrief } from '@/state/delegate';
import { useStore } from '@/state/store';
import { ChatTab } from './chat-tab';
import { MakeTab } from './make-tab';
import { TasksTab } from './tasks-tab';

type Tab = 'chat' | 'tasks' | 'make';
const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'chat', label: 'Chat', icon: 'chat' }, { id: 'tasks', label: 'Tasks', icon: 'tasks' }, { id: 'make', label: 'Make', icon: 'make' },
];

/** Delegate: Chat, Tasks and Make behind a floating tab bar. Opened from the FAB menu. */
export function DelegateScreen() {
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState<Tab>('chat');
  const { now, tz, tasks, events } = useStore(useShallow(s => ({ now: s.now, tz: s.settings.timeZone, tasks: s.tasks, events: s.events })));
  const top = useRanking().ranked[0];
  const brief = useMemo(
    () => morningBrief({ now, tz, tasks, events, top: top ? { title: top.task.title, reason: top.reason } : undefined }),
    [now, tz, tasks, events, top],
  );
  const bottom = insets.bottom;
  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" hitSlop={6} onPress={() => { haptic.tap(); if (router.canGoBack()) router.back(); else router.replace('/'); }} style={styles.back}>
          <Icon n="left" s={22} c={paper.color.textPrimary} w={2} />
        </Pressable>
        <Text style={styles.title} accessibilityRole="header">Delegate</Text>
        <View style={styles.back} />
      </View>

      {tab === 'chat' && <ChatTab brief={brief} bottom={bottom} />}
      {tab === 'tasks' && <TasksTab bottom={bottom} />}
      {tab === 'make' && <MakeTab bottom={bottom} />}

      <View style={[styles.tabs, { bottom: bottom + 12 }]} accessibilityRole="tablist">
        {TABS.map(t => {
          const on = t.id === tab;
          return (
            <Pressable key={t.id} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={t.label}
              onPress={() => { haptic.tick(); setTab(t.id); }} style={[styles.tab, on && styles.tabOn]}>
              <Icon n={t.icon} s={20} c={on ? paper.color.textPrimary : paper.color.textTertiary} w={on ? 2 : 1.8} />
              <Text style={[styles.tabText, on && { color: paper.color.textPrimary, fontWeight: '700' }]}>{t.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: paper.color.bg },
  header: { height: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12 },
  back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  title: { color: paper.color.textPrimary, fontSize: 17, fontWeight: '700' },
  tabs: { position: 'absolute', alignSelf: 'center', flexDirection: 'row', gap: 4, padding: 4, borderRadius: 32, backgroundColor: paper.color.menu },
  tab: { width: 96, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', gap: 3 },
  tabOn: { backgroundColor: paper.color.surfaceSelected },
  tabText: { color: paper.color.textTertiary, fontSize: 12, fontWeight: '500' },
});
