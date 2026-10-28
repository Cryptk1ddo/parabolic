import { useMemo, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { useShallow } from 'zustand/react/shallow';
import { Icon } from '@/design/primitives';
import { paper } from '@/design/paper-tokens';
import { haptic } from '@/design/motion';
import { useRanking } from '@/state/engine';
import { morningBrief } from '@/state/delegate';
import { ASSISTANTS, useAssistant } from '@/state/handoffs';
import { Press } from '@/components/press';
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
  const [menu, setMenu] = useState(false);
  const assistant = useAssistant(s => s.id);
  const name = ASSISTANTS.find(a => a.id === assistant)!.name;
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
        <Press accessibilityRole="button" accessibilityLabel="Back" hitSlop={6} onPress={() => { haptic.tap(); if (router.canGoBack()) router.back(); else router.replace('/'); }} style={styles.round}>
          <Icon n="left" s={22} c={paper.color.textPrimary} w={2} />
        </Press>
        <Press accessibilityRole="button" accessibilityLabel={`Assistant: ${name}. Change.`} accessibilityState={{ expanded: menu }} onPress={() => { haptic.tick(); setMenu(m => !m); }} style={styles.namePill}>
          <Text style={styles.name} numberOfLines={1}>{name}</Text>
          <View style={{ transform: [{ rotate: menu ? '180deg' : '0deg' }] }}><Icon n="down" s={18} c={paper.color.textPrimary} w={2} /></View>
        </Press>
        <Press accessibilityRole="button" accessibilityLabel="What this assistant can see" hitSlop={6}
          onPress={() => { haptic.tap(); Alert.alert('What it can see', 'Only what you choose per handoff: the task title, notes and deadline, and files you add. Your calendar, meals, energy and health never leave this phone.'); }} style={styles.round}>
          <Icon n="more" s={22} c={paper.color.textPrimary} w={2} />
        </Press>
      </View>

      {tab === 'chat' && <ChatTab brief={brief} bottom={bottom} name={name} />}
      {tab === 'tasks' && <TasksTab bottom={bottom} />}
      {tab === 'make' && <MakeTab bottom={bottom} />}

      <View style={[styles.tabs, { bottom: bottom + 12 }]} accessibilityRole="tablist">
        {TABS.map(t => {
          const on = t.id === tab;
          return (
            <Press key={t.id} to={0.92} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={t.label}
              onPress={() => { haptic.tick(); setTab(t.id); }} style={[styles.tab, on && styles.tabOn]}>
              <Icon n={t.icon} s={20} c={on ? paper.color.textPrimary : paper.color.textTertiary} w={on ? 2 : 1.8} />
              <Text style={[styles.tabText, on && { color: paper.color.textPrimary, fontWeight: '700' }]}>{t.label}</Text>
            </Press>
          );
        })}
      </View>

      {menu && (
        <>
          <Pressable accessibilityRole="button" accessibilityLabel="Close menu" style={StyleSheet.absoluteFill} onPress={() => setMenu(false)} />
          <Animated.View entering={FadeIn.duration(140)} exiting={FadeOut.duration(100)} style={[styles.menu, { top: insets.top + 56 }]} accessibilityViewIsModal>
            {ASSISTANTS.map(a => {
              const on = a.id === assistant;
              return (
                <Press key={a.id} to={0.97} accessibilityRole="menuitem" accessibilityState={{ selected: on }} accessibilityLabel={`${a.name}. Not connected.`}
                  onPress={() => { haptic.tick(); useAssistant.getState().set(a.id); setMenu(false); }} style={[styles.menuItem, on && styles.menuItemOn]}>
                  <View style={{ flex: 1, gap: 1 }}>
                    <Text style={styles.menuName}>{a.name}</Text>
                    <Text style={styles.menuSub}>Not connected</Text>
                  </View>
                  {on && <Icon n="check" s={16} c={paper.color.accentCyan} w={2.6} />}
                </Press>
              );
            })}
          </Animated.View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: paper.color.bg },
  header: { height: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20 },
  round: { width: 44, height: 44, borderRadius: 22, backgroundColor: paper.color.surfaceGlass, borderWidth: StyleSheet.hairlineWidth, borderColor: paper.color.surfaceChip, alignItems: 'center', justifyContent: 'center' },
  namePill: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 2, paddingHorizontal: 14, borderRadius: 22, backgroundColor: paper.color.surfaceGlass, borderWidth: StyleSheet.hairlineWidth, borderColor: paper.color.surfaceChip },
  name: { color: paper.color.textPrimary, fontSize: 17, fontWeight: '700' },
  tabs: { position: 'absolute', alignSelf: 'center', flexDirection: 'row', gap: 4, padding: 4, borderRadius: 32, backgroundColor: paper.color.menu },
  tab: { width: 96, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', gap: 3 },
  tabOn: { backgroundColor: paper.color.surfaceSelected },
  tabText: { color: paper.color.textTertiary, fontSize: 12, fontWeight: '500' },
  menu: { position: 'absolute', left: 72, width: 240, borderRadius: 20, backgroundColor: paper.color.menu, padding: 6, borderWidth: StyleSheet.hairlineWidth, borderColor: paper.color.surfaceChip },
  menuItem: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, borderRadius: 14 },
  menuItemOn: { backgroundColor: paper.color.surfaceChip },
  menuName: { color: paper.color.textPrimary, fontSize: 16, fontWeight: '700' },
  menuSub: { color: paper.color.textTertiary, fontSize: 12 },
});
