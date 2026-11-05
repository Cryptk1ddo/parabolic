import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View, type TextInputInstance } from 'react-native';
import { Press } from '@/components/press';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useNavigation, type Href } from 'expo-router';
import type { NativeStackNavigationProp } from 'expo-router/native-stack';
import type { ParamListBase } from 'expo-router/react-navigation';
import { GlowBackground } from '@/components/home/glow-background';
import { Chip, Icon } from '@/design/primitives';
import { paper } from '@/design/paper-tokens';
import { haptic } from '@/design/motion';
import { PAGE } from '@/components/pages';
import { useStore } from '@/state/store';
import { GROUP_LABEL, GROUP_ORDER, SCREENS, searchResults, type Group, type Hit, type Scope } from '@/state/search';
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
  // Typing stays immediate; the results follow a beat later when the phone is busy, instead of holding up each key.
  const dq = useDeferredValue(q);
  const data = useMemo(() => ({ tasks, projects, events, now, tz: settings.timeZone, settings }), [tasks, projects, events, now, settings]);
  const { hits, total } = useMemo(() => searchResults(dq, scope, data), [dq, scope, data]);
  const typed = dq.trim().length > 0;
  const all = Object.values(total).reduce((a, b) => a + b, 0) - total.actions;

  // The keyboard opens once the screen has faded in: opening it mid-transition resizes the page while it animates.
  const input = useRef<TextInputInstance>(null);
  const navigation = useNavigation<NativeStackNavigationProp<ParamListBase>>();
  useEffect(() => {
    let done = false;
    const focus = () => { if (!done) { done = true; input.current?.focus(); } };
    const sub = navigation.addListener('transitionEnd', focus);
    const fallback = setTimeout(focus, 450);
    return () => { done = true; sub(); clearTimeout(fallback); };
  }, [navigation]);
  const search = (text: string) => { setQ(text); input.current?.focus(); };

  const go = (h: Hit) => {
    haptic.tap();
    addRecent(q);
    const t = h.target;
    if (t.kind === 'page') { requestPage(t.page); router.back(); return; }
    if (t.kind === 'day') { selectDay(t.day); setView('day'); requestPage(PAGE.timeline); router.back(); return; }
    router.replace(t.href as Href);
  };
  // Search on the keyboard opens the best match for what is typed now (the deferred results may still be catching up).
  const submit = () => {
    const first = searchResults(q, scope, data).hits[0];
    if (first) go(first);
  };

  return (
    <SafeAreaView style={styles.screen}>
      <GlowBackground />
      <View style={styles.top}>
        <View style={styles.field}>
          <Icon n="search" s={18} c={paper.color.textPrimary} w={2.2} />
          <TextInput ref={input} value={q} onChangeText={setQ} placeholder="Search tasks, events, settings" placeholderTextColor={paper.color.textTertiary}
            style={styles.input} returnKeyType="search" accessibilityLabel="Search" autoCorrect={false} autoCapitalize="none"
            onSubmitEditing={submit} submitBehavior="submit" />
          {q.length > 0 && (
            <Press accessibilityRole="button" accessibilityLabel="Clear search" hitSlop={12} onPress={() => search('')} style={styles.clear}>
              <Icon n="x" s={12} c={paper.color.bg} w={3} />
            </Press>
          )}
        </View>
        <Press accessibilityRole="button" accessibilityLabel="Cancel search" onPress={() => router.back()} style={styles.cancel}>
          <Text style={styles.cancelText}>Cancel</Text>
        </Press>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.scopes} contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }} keyboardShouldPersistTaps="handled">
        {SCOPES.map(s => {
          // While typing, each scope says how much it holds, so a tap never lands on an empty list by surprise.
          const n = s.value === 'all' ? all : total[s.value];
          return <Chip key={s.value} label={typed ? `${s.label} ${n}` : s.label} on={scope === s.value} onPress={() => setScope(s.value)} />;
        })}
      </ScrollView>

      {/* Read out as results change, for screen readers. */}
      <Text style={styles.live} accessibilityLiveRegion="polite">{typed ? (hits.length ? `${all} result${all === 1 ? '' : 's'}` : 'No results') : ''}</Text>

      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
        {!typed && (
          <>
            {recents.length > 0 && (
              <View style={{ gap: 2 }}>
                <View style={styles.between}>
                  <Text style={styles.caps}>RECENT</Text>
                  <Press accessibilityRole="button" accessibilityLabel="Clear recent searches" onPress={clearRecents} hitSlop={8}><Text style={styles.link}>Clear</Text></Press>
                </View>
                {recents.map(r => (
                  <Press key={r} accessibilityRole="button" accessibilityLabel={`Search again for ${r}`} onPress={() => search(r)} style={styles.recent}>
                    <Icon n="clock" s={18} c={paper.color.textTertiary} />
                    <Text style={styles.recentText}>{r}</Text>
                  </Press>
                ))}
              </View>
            )}
            <View style={{ gap: 10 }}>
              <Text style={styles.caps}>JUMP TO</Text>
              <View style={styles.jump}>
                {SCREENS.slice(1, 6).map(s => (
                  <Press key={s.title} accessibilityRole="button" accessibilityLabel={`Open ${s.title}`} style={styles.jumpChip}
                    onPress={() => go({ id: s.title, group: 'screens', title: s.title, subtitle: s.subtitle, match: null, target: s.target })}>
                    <Text style={styles.jumpText}>{s.title}</Text>
                  </Press>
                ))}
              </View>
            </View>
          </>
        )}

        {typed && hits.length === 0 && (
          <View style={styles.empty}>
            <View style={styles.emptyIcon}><Icon n="search" s={26} c={paper.color.textSecondary} /></View>
            <Text style={styles.emptyTitle}>No matches for “{dq.trim()}”</Text>
            <Text style={styles.emptySub}>
              {scope !== 'all' && all > 0
                ? `Nothing in ${SCOPES.find(x => x.value === scope)!.label.toLowerCase()}, but ${all} elsewhere.`
                : 'Nothing in your tasks, events, settings or screens. Check the spelling, or try fewer letters.'}
            </Text>
            {scope !== 'all' && all > 0 && (
              <Press accessibilityRole="button" accessibilityLabel="Search everything" onPress={() => setScope('all')} style={styles.emptyRow}>
                <View style={styles.rowIcon}><Icon n="search" s={14} c={paper.color.textPrimary} w={2} /></View>
                <Text style={styles.rowTitle}>Search everything</Text>
              </Press>
            )}
            <Press accessibilityRole="button" accessibilityLabel={`Add ${dq.trim()} as a task`} onPress={() => { haptic.tap(); addRecent(dq); router.replace(`/capture?title=${encodeURIComponent(dq.trim())}` as Href); }} style={styles.emptyRow}>
              <View style={[styles.rowIcon, { backgroundColor: paper.color.fabFill }]}><Icon n="plus" s={16} c={paper.color.bg} w={2.4} /></View>
              <Text style={styles.rowTitle} numberOfLines={1}>Add “{dq.trim()}” as a task</Text>
            </Press>
            <Press accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => search('')} style={styles.emptyRow}>
              <View style={styles.rowIcon}><Icon n="x" s={14} c={paper.color.textPrimary} w={2} /></View>
              <Text style={styles.rowTitle}>Clear search</Text>
            </Press>
          </View>
        )}

        {typed && GROUP_ORDER.map(g => {
          const rows = hits.filter(h => h.group === g);
          if (!rows.length) return null;
          const more = g !== 'actions' && scope === 'all' && total[g] > rows.length;
          return (
            <View key={g}>
              <View style={styles.between}>
                <Text style={styles.caps}>{GROUP_LABEL[g].toUpperCase()}</Text>
                {more
                  ? <Press accessibilityRole="button" accessibilityLabel={`See all ${total[g]} ${GROUP_LABEL[g].toLowerCase()} results`} hitSlop={12} onPress={() => setScope(g as Scope)} style={styles.seeAll}>
                      <Text style={styles.link}>See all {total[g]}</Text>
                    </Press>
                  : g !== 'actions' && <Text style={styles.count}>{total[g]}</Text>}
              </View>
              {rows.map(h => (
                <Press key={h.id} accessibilityRole="button" accessibilityLabel={`${h.title}. ${h.subtitle}${h.trailing ? `. ${h.trailing}` : ''}${h.past ? '. Past' : ''}`} onPress={() => go(h)} style={[styles.row, h.past && styles.past]}>
                  <View style={[styles.rowIcon, g === 'actions' && { backgroundColor: paper.color.fabFill }]}><Icon n={GROUP_ICON[g]} s={16} c={g === 'actions' ? paper.color.bg : paper.color.textPrimary} w={g === 'actions' ? 2.4 : 1.8} /></View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={styles.rowTitle} numberOfLines={1}>{highlight(h)}</Text>
                    <Text style={styles.rowSub} numberOfLines={1}>{h.subtitle}</Text>
                  </View>
                  {h.trailing ? <Text style={styles.trail}>{h.trailing}</Text> : <Icon n="right" s={14} c={paper.color.textTertiary} w={2} />}
                </Press>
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
  return (<>{h.title.slice(0, a)}<Text style={{ color: paper.color.accentCobalt }}>{h.title.slice(a, b)}</Text>{h.title.slice(b)}</>);
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: paper.color.bg },
  top: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingTop: 8 },
  field: { flex: 1, height: 52, borderRadius: 999, backgroundColor: paper.color.surfaceChip, borderWidth: 1.5, borderColor: paper.color.accentCobalt, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16 },
  input: { flex: 1, color: paper.color.textPrimary, fontSize: 17, fontWeight: '400', paddingVertical: 0 },
  clear: { width: 20, height: 20, borderRadius: 999, backgroundColor: paper.color.textSecondary, alignItems: 'center', justifyContent: 'center' },
  cancel: { minHeight: 44, justifyContent: 'center' },
  seeAll: { minHeight: 32, justifyContent: 'center' },
  past: { opacity: 0.55 },
  live: { position: 'absolute', width: 1, height: 1, opacity: 0 },
  cancelText: { color: paper.color.textPrimary, fontSize: 15, fontWeight: '700' },
  scopes: { flexGrow: 0, marginTop: 14 },
  body: { padding: 16, gap: 20, paddingBottom: 60 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 32 },
  caps: { color: paper.color.textTertiary, fontSize: 13, fontWeight: '700', letterSpacing: 1 },
  count: { color: paper.color.textTertiary, fontSize: 13, fontWeight: '400' },
  link: { color: paper.color.textSecondary, fontSize: 13, fontWeight: '700' },
  recent: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  recentText: { color: paper.color.textPrimary, fontSize: 15, fontWeight: '400' },
  jump: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  jumpChip: { minHeight: 44, paddingHorizontal: 16, borderRadius: 999, backgroundColor: paper.color.surfaceChip, justifyContent: 'center' },
  jumpText: { color: paper.color.textPrimary, fontSize: 15, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60 },
  rowIcon: { width: 36, height: 36, borderRadius: 999, backgroundColor: paper.color.surfaceChip, alignItems: 'center', justifyContent: 'center' },
  rowTitle: { color: paper.color.textPrimary, fontSize: 15, fontWeight: '700' },
  rowSub: { color: paper.color.textSecondary, fontSize: 13, fontWeight: '400' },
  trail: { color: paper.color.textSecondary, fontSize: 13, fontWeight: '400' },
  empty: { alignItems: 'center', gap: 16, paddingTop: 24 },
  emptyIcon: { width: 64, height: 64, borderRadius: 999, backgroundColor: paper.color.surfaceChip, alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { color: paper.color.textPrimary, fontSize: 20, fontWeight: '700', letterSpacing: -0.4 },
  emptySub: { color: paper.color.textSecondary, fontSize: 15, lineHeight: 20, textAlign: 'center', maxWidth: 300 },
  emptyRow: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, borderRadius: 20, backgroundColor: paper.color.surfaceGlass, borderWidth: 1, borderColor: paper.color.surfaceChip, paddingHorizontal: 16 },
});
