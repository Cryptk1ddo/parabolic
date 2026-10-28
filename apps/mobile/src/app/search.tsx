import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, type Href } from 'expo-router';
import { GlowBackground } from '@/components/home/glow-background';
import { Chip, Icon } from '@/design/primitives';
import { paper } from '@/design/paper-tokens';
import { haptic } from '@/design/motion';
import { useStore } from '@/state/store';
import { GROUP_LABEL, GROUP_ORDER, SCREENS, searchAll, type Group, type Hit, type Scope } from '@/state/search';
import { useShallow } from 'zustand/react/shallow';

const SCOPES: { value: Scope; label: string }[] = [
  { value: 'all', label: 'All' }, { value: 'tasks', label: 'Tasks' }, { value: 'events', label: 'Events' },
  { value: 'settings', label: 'Settings' }, { value: 'screens', label: 'Screens' },
];
const GROUP_ICON: Record<Group, string> = { tasks: 'check', events: 'calendar', screens: 'right', settings: 'sliders', actions: 'plus' };

export default function SearchScreen() {
  const [q, setQ] = useState('');
  const [scope, setScope] = useState<Scope>('all');
  const { tasks, projects, events, now, settings, recents, addRecent, clearRecents, requestPage, selectDay, setView } = useStore(useShallow(s => ({
    tasks: s.tasks, projects: s.projects, events: s.events, now: s.now, settings: s.settings, recents: s.recentSearches,
    addRecent: s.addRecentSearch, clearRecents: s.clearRecentSearches, requestPage: s.requestPage, selectDay: s.selectDay, setView: s.setTimelineView,
  })));
  const hits = useMemo(() => searchAll(q, scope, { tasks, projects, events, now, tz: settings.timeZone, settings }), [q, scope, tasks, projects, events, now, settings]);
  const typed = q.trim().length > 0;

  const go = (h: Hit) => {
    haptic.tap();
    addRecent(q);
    const t = h.target;
    if (t.kind === 'page') { requestPage(t.page); router.back(); return; }
    if (t.kind === 'day') { selectDay(t.day); setView('day'); requestPage(2); router.back(); return; }
    router.replace(t.href as Href);
  };

  return (
    <SafeAreaView style={styles.screen}>
      <GlowBackground />
      <View style={styles.top}>
        <View style={styles.field}>
          <Icon n="search" s={18} c={paper.color.textPrimary} w={2.2} />
          <TextInput value={q} onChangeText={setQ} autoFocus placeholder="Search tasks, events, settings" placeholderTextColor={paper.color.textTertiary}
            style={styles.input} returnKeyType="search" accessibilityLabel="Search" autoCorrect={false} />
          {typed && (
            <Pressable accessibilityRole="button" accessibilityLabel="Clear search" hitSlop={8} onPress={() => setQ('')} style={styles.clear}>
              <Icon n="x" s={12} c={paper.color.bg} w={3} />
            </Pressable>
          )}
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Cancel search" onPress={() => router.back()} style={styles.cancel}>
          <Text style={styles.cancelText}>Cancel</Text>
        </Pressable>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.scopes} contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }} keyboardShouldPersistTaps="handled">
        {SCOPES.map(s => <Chip key={s.value} label={s.label} on={scope === s.value} onPress={() => setScope(s.value)} />)}
      </ScrollView>

      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
        {!typed && (
          <>
            {recents.length > 0 && (
              <View style={{ gap: 2 }}>
                <View style={styles.between}>
                  <Text style={styles.caps}>RECENT</Text>
                  <Pressable accessibilityRole="button" accessibilityLabel="Clear recent searches" onPress={clearRecents} hitSlop={8}><Text style={styles.link}>Clear</Text></Pressable>
                </View>
                {recents.map(r => (
                  <Pressable key={r} accessibilityRole="button" accessibilityLabel={`Search again for ${r}`} onPress={() => setQ(r)} style={styles.recent}>
                    <Icon n="clock" s={18} c={paper.color.textTertiary} />
                    <Text style={styles.recentText}>{r}</Text>
                  </Pressable>
                ))}
              </View>
            )}
            <View style={{ gap: 10 }}>
              <Text style={styles.caps}>JUMP TO</Text>
              <View style={styles.jump}>
                {SCREENS.slice(1, 6).map(s => (
                  <Pressable key={s.title} accessibilityRole="button" accessibilityLabel={`Open ${s.title}`} style={styles.jumpChip}
                    onPress={() => go({ id: s.title, group: 'screens', title: s.title, subtitle: s.subtitle, match: null, target: s.target })}>
                    <Text style={styles.jumpText}>{s.title}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          </>
        )}

        {typed && hits.length === 0 && (
          <View style={styles.empty}>
            <View style={styles.emptyIcon}><Icon n="search" s={26} c={paper.color.textSecondary} /></View>
            <Text style={styles.emptyTitle}>No matches for “{q.trim()}”</Text>
            <Text style={styles.emptySub}>Nothing in your tasks, events, settings or screens. Check the spelling, or try fewer letters.</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Add as a task" onPress={() => { haptic.tap(); router.replace(`/capture?title=${encodeURIComponent(q.trim())}` as Href); }} style={styles.emptyRow}>
              <View style={[styles.rowIcon, { backgroundColor: paper.color.fabFill }]}><Icon n="plus" s={16} c={paper.color.bg} w={2.4} /></View>
              <Text style={styles.rowTitle}>Add “{q.trim()}” as a task</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => setQ('')} style={styles.emptyRow}>
              <View style={styles.rowIcon}><Icon n="x" s={14} c={paper.color.textPrimary} w={2} /></View>
              <Text style={styles.rowTitle}>Clear search</Text>
            </Pressable>
          </View>
        )}

        {typed && GROUP_ORDER.map(g => {
          const rows = hits.filter(h => h.group === g);
          if (!rows.length) return null;
          return (
            <View key={g}>
              <View style={styles.between}><Text style={styles.caps}>{GROUP_LABEL[g].toUpperCase()}</Text><Text style={styles.count}>{rows.length}</Text></View>
              {rows.map(h => (
                <Pressable key={h.id} accessibilityRole="button" accessibilityLabel={`${h.title}. ${h.subtitle}${h.trailing ? `. ${h.trailing}` : ''}`} onPress={() => go(h)} style={({ pressed }) => [styles.row, pressed && { opacity: paper.opacity.pressed }]}>
                  <View style={[styles.rowIcon, g === 'actions' && { backgroundColor: paper.color.fabFill }]}><Icon n={GROUP_ICON[g]} s={16} c={g === 'actions' ? paper.color.bg : paper.color.textPrimary} w={g === 'actions' ? 2.4 : 1.8} /></View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={styles.rowTitle} numberOfLines={1}>{highlight(h)}</Text>
                    <Text style={styles.rowSub} numberOfLines={1}>{h.subtitle}</Text>
                  </View>
                  {h.trailing ? <Text style={styles.trail}>{h.trailing}</Text> : <Icon n="right" s={14} c={paper.color.textTertiary} w={2} />}
                </Pressable>
              ))}
            </View>
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}

function highlight(h: Hit) {
  if (!h.match) return h.title;
  const [a, b] = h.match;
  return (<>{h.title.slice(0, a)}<Text style={{ color: paper.color.accentCyan }}>{h.title.slice(a, b)}</Text>{h.title.slice(b)}</>);
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: paper.color.bg },
  top: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingTop: 8 },
  field: { flex: 1, height: 52, borderRadius: 26, backgroundColor: paper.color.surfaceChip, borderWidth: 1.5, borderColor: paper.color.accentCyan, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16 },
  input: { flex: 1, color: paper.color.textPrimary, fontSize: 17, fontWeight: '400', paddingVertical: 0 },
  clear: { width: 20, height: 20, borderRadius: 10, backgroundColor: paper.color.textSecondary, alignItems: 'center', justifyContent: 'center' },
  cancel: { minHeight: 44, justifyContent: 'center' },
  cancelText: { color: paper.color.textPrimary, fontSize: 16, fontWeight: '700' },
  scopes: { flexGrow: 0, marginTop: 14 },
  body: { padding: 16, gap: 20, paddingBottom: 60 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 32 },
  caps: { color: paper.color.textTertiary, fontSize: 12, fontWeight: '700', letterSpacing: 1 },
  count: { color: paper.color.textTertiary, fontSize: 12, fontWeight: '400' },
  link: { color: paper.color.textSecondary, fontSize: 13, fontWeight: '700' },
  recent: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  recentText: { color: paper.color.textPrimary, fontSize: 16, fontWeight: '400' },
  jump: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  jumpChip: { minHeight: 44, paddingHorizontal: 16, borderRadius: 22, backgroundColor: paper.color.surfaceChip, justifyContent: 'center' },
  jumpText: { color: paper.color.textPrimary, fontSize: 14, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60 },
  rowIcon: { width: 36, height: 36, borderRadius: 18, backgroundColor: paper.color.surfaceChip, alignItems: 'center', justifyContent: 'center' },
  rowTitle: { color: paper.color.textPrimary, fontSize: 16, fontWeight: '700' },
  rowSub: { color: paper.color.textSecondary, fontSize: 13, fontWeight: '400' },
  trail: { color: paper.color.textSecondary, fontSize: 13, fontWeight: '400' },
  empty: { alignItems: 'center', gap: 16, paddingTop: 24 },
  emptyIcon: { width: 64, height: 64, borderRadius: 32, backgroundColor: paper.color.surfaceChip, alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { color: paper.color.textPrimary, fontSize: 20, fontWeight: '700', letterSpacing: -0.4 },
  emptySub: { color: paper.color.textSecondary, fontSize: 14, lineHeight: 20, textAlign: 'center', maxWidth: 300 },
  emptyRow: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, borderRadius: 20, backgroundColor: paper.color.surfaceGlass, borderWidth: 1, borderColor: paper.color.surfaceChip, paddingHorizontal: 16 },
});
