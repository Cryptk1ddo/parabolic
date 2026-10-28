import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { Press } from '@/components/press';
import { Icon } from '@/design/primitives';
import { haptic } from '@/design/motion';
import { paper } from '@/design/paper-tokens';
import { useWeather } from '@/state/weather';
import { openMeteo } from '@/weather/open-meteo';
import type { Place } from '@/weather/types';

interface Result { q: string; status: 'done' | 'error'; places: Place[] }

/** Pick the city the forecast is for. Only the typed name is sent, to find it; the place is kept rounded to about 11 km. */
export default function WeatherCity() {
  const current = useWeather(s => s.place);
  const [query, setQuery] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  const q = query.trim();

  useEffect(() => {
    if (q.length < 2) return;
    const ctl = new AbortController();
    const id = setTimeout(() => {
      openMeteo.search(q, ctl.signal).then(
        places => setResult({ q, status: 'done', places }),
        () => { if (!ctl.signal.aborted) setResult({ q, status: 'error', places: [] }); },
      );
    }, 350);
    return () => { clearTimeout(id); ctl.abort(); };
  }, [q]);

  const fresh = result != null && result.q === q;
  const choose = (p: Place | null) => { haptic.tick(); void useWeather.getState().setPlace(p); router.back(); };

  return (
    <View style={styles.screen}>
      <View style={styles.field}>
        <Icon n="search" s={18} c={paper.color.textPrimary} w={2.2} />
        <TextInput value={query} onChangeText={setQuery} autoFocus placeholder="Search for a city" placeholderTextColor={paper.color.textTertiary}
          style={styles.input} accessibilityLabel="City" autoCorrect={false} returnKeyType="search" />
      </View>

      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 24 }}>
        {q.length < 2 && !current && <Text style={styles.hint}>Type at least two letters. The forecast and the umbrella reminder use this city.</Text>}
        {q.length >= 2 && !fresh && <Text style={styles.hint}>Searching</Text>}
        {fresh && result.status === 'error' && <Text style={styles.hint}>Can’t reach the weather service. Check your connection and try again.</Text>}
        {fresh && result.status === 'done' && result.places.length === 0 && <Text style={styles.hint}>No city found for “{q}”.</Text>}
        {fresh && result.places.map((p, i) => (
          <Press key={`${p.name}${p.lat}${p.lon}${i}`} to={0.98} accessibilityRole="button" accessibilityLabel={`${p.name}${p.detail ? `, ${p.detail}` : ''}`} onPress={() => choose(p)} style={styles.row}>
            <Icon n="pin" s={18} c={paper.color.textSecondary} w={1.8} />
            <View style={{ flex: 1 }}>
              <Text style={styles.name}>{p.name}</Text>
              {p.detail ? <Text style={styles.detail}>{p.detail}</Text> : null}
            </View>
          </Press>
        ))}
        {current && q.length < 2 && (
          <Press to={0.98} accessibilityRole="button" accessibilityLabel={`Remove ${current.name}`} onPress={() => choose(null)} style={styles.row}>
            <Icon n="x" s={18} c={paper.color.danger} w={2} />
            <Text style={[styles.name, { color: paper.color.danger }]}>Remove {current.name}</Text>
          </Press>
        )}
      </ScrollView>

      <Text style={styles.note}>
        Only the city name you type is sent to Open-Meteo, to find it. The forecast then uses the city’s position rounded to about 11 km. Nothing about your tasks, calendar or health leaves the phone.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: paper.color.sheet, paddingHorizontal: paper.space.lg, paddingTop: 28, gap: 12 },
  field: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 48, paddingHorizontal: 14, borderRadius: paper.radius.full, backgroundColor: paper.color.surfaceChip },
  input: { flex: 1, color: paper.color.textPrimary, fontSize: 17, height: 48 },
  hint: { color: paper.color.textSecondary, fontSize: 15, lineHeight: 21, paddingVertical: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: paper.color.surfaceChip },
  name: { color: paper.color.textPrimary, fontSize: 17, fontWeight: '700' },
  detail: { color: paper.color.textSecondary, fontSize: 14 },
  note: { color: paper.color.textTertiary, fontSize: 12.5, lineHeight: 17, paddingBottom: 24 },
});
