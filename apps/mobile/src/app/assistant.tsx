import { useMemo, useState, type ReactNode } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { MONTHLY_LIMIT_OPTIONS, formatUsd, isOverMonthlyLimit, monthlySpend } from '@parabolic/agent';
import { testConnection, type FetchLike } from '@/assistant/openai-compatible';
import { secureVault } from '@/assistant/vault';
import { Screen } from '@/components/screen';
import { Figure, Group, IconMark, InfoRow, Pill, Pledge, profileText } from '@/components/profile/parts';
import { Button, Card, Segmented, Toggle } from '@/design/primitives';
import { haptic } from '@/design/motion';
import { paper } from '@/design/paper-tokens';
import {
  ASSISTANT_MODEL_DEFAULT, ASSISTANT_NAME_DEFAULT, ASSISTANT_NAME_MAX, assistantAddress, assistantProblem, consentCovers, hostOf, testLine, useAssistant,
} from '@/state/assistant';
import { connectAssistant, disconnectAssistant } from '@/state/plan-connection';
import { useStore } from '@/state/store';

const TEST_TIMEOUT_MS = 15_000;
const platformFetch: FetchLike = (url, init) => fetch(url, init);
const LIMIT_OPTIONS = MONTHLY_LIMIT_OPTIONS.map(v => ({ value: v === null ? 'off' : String(v), label: v === null ? 'Off' : `$${v}` }));
const formatTokens = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1_000 ? `${(n / 1_000).toFixed(1)}k` : String(n));

/**
 * Connect the assistant that drafts plans (PAR-139, ADR 0007): Hermes on the person's own machine, or anything else
 * that speaks the OpenAI chat format. This is also the consent screen: it names what is sent and what never is,
 * and connecting records consent for that one address. Disconnecting revokes it and deletes the address and key.
 */
export default function AssistantScreen() {
  const status = useAssistant(s => s.status);
  const saved = useAssistant(s => s.saved);
  const consent = useStore(s => s.assistantConsent);
  const demo = useStore(s => s.demo);
  const agentEvents = useStore(s => s.agentEvents);
  const now = useStore(s => s.now);
  const timeZone = useStore(s => s.settings.timeZone);
  const monthlyLimitUsd = useStore(s => s.assistantMonthlyLimitUsd);
  const setMonthlyLimit = useStore(s => s.setAssistantMonthlyLimit);
  const toast = useStore(s => s.showToast);
  const [name, setName] = useState(ASSISTANT_NAME_DEFAULT);
  const [address, setAddress] = useState('');
  const [key, setKey] = useState('');
  const [model, setModel] = useState(ASSISTANT_MODEL_DEFAULT);
  const [allowed, setAllowed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  /** The last test succeeded: its line reads as plain news, not as something to fix. */
  const [good, setGood] = useState(false);

  const connected = saved != null && consentCovers(consent, saved.baseUrl);
  const shownName = (saved?.name ?? name).trim() || 'The assistant';
  const spend = useMemo(() => monthlySpend(agentEvents, now, timeZone), [agentEvents, now, timeZone]);
  const overLimit = isOverMonthlyLimit(spend.usd, monthlyLimitUsd);
  const totalTokens = spend.inputTokens + spend.outputTokens;
  const limitValue = monthlyLimitUsd === null ? 'off' : String(monthlyLimitUsd);
  const edit = (set: (v: string) => void) => (v: string) => { set(v); setNote(''); setGood(false); };
  const onLimitChange = (v: string) => {
    setMonthlyLimit(v === 'off' ? null : Number(v));
  };

  const test = async () => {
    const target = saved ?? (() => { const a = assistantAddress(address); return a.ok && key.trim() ? { baseUrl: a.baseUrl, key: key.trim() } : null; })();
    if (!target) { setNote(assistantProblem({ name, address, key, model, allowed: true }) ?? ''); setGood(false); haptic.warn(); return; }
    setBusy(true);
    const result = await testConnection({ baseUrl: target.baseUrl, key: target.key, fetch: platformFetch, timeoutMs: TEST_TIMEOUT_MS });
    setBusy(false);
    setNote(testLine(result, shownName));
    setGood(result === 'ok');
    if (result === 'ok') haptic.success(); else haptic.warn();
  };
  const connect = async () => {
    const problem = assistantProblem({ name, address, key, model, allowed });
    const a = assistantAddress(address);
    if (problem || !a.ok) { setNote(problem ?? ''); setGood(false); haptic.warn(); return; }
    setBusy(true);
    const ok = await connectAssistant({ name: name.trim(), baseUrl: a.baseUrl, model: model.trim(), key: key.trim() }, secureVault);
    setBusy(false);
    if (!ok) { setNote('Couldn’t save the key on this phone, so nothing was connected.'); setGood(false); haptic.warn(); return; }
    setKey('');
    setNote('');
    haptic.success();
    toast(`${name.trim()} connected. Nothing is sent until you ask for a plan.`);
  };
  const disconnect = async () => {
    setBusy(true);
    await disconnectAssistant(secureVault);
    setBusy(false);
    setAllowed(false);
    setNote('');
    toast('Disconnected. The address and key were deleted from this phone.');
  };

  return (
    <Screen title="Assistant">
      <Card style={styles.hero}>
        <View style={styles.heroHead}>
          <IconMark icon="spark" size={28} />
          <Pill label={status === 'loading' ? 'Checking' : connected ? 'Connected' : 'Not connected'} />
        </View>
        <Text style={styles.headline}>{connected && saved ? `${saved.name} at ${hostOf(saved.baseUrl)}` : 'Optional. It drafts plans; you approve them'}</Text>
        <Text style={profileText.lede}>
          {connected
            ? 'When you ask for a plan, the goal is sent there and a draft comes back. Nothing is added until you approve it, and the phone decides when each task happens.'
            : 'Connect an assistant you run yourself, such as Hermes on your own machine, to break a goal into tasks. Without one, Parabolic works the same and you add tasks yourself.'}
        </Text>
        {demo && <Text style={styles.demo}>Demo data is on. Demo goals always go to the built-in demo assistant and are never sent.</Text>}
      </Card>

      <Group title="What is sent when you ask for a plan" inset={58}>
        <InfoRow icon="target" title="The goal and its “done when”" detail="As you wrote them. If you type something private into a goal, it is sent as written." />
        <InfoRow icon="calendar" title="Two dates" detail="Today’s date and the goal’s due date. No times, no time zone." />
        <InfoRow icon="layers" title="The objective’s name" detail="Only when you include it for that request." />
      </Group>
      <Group title="What is never sent" flush={false}>
        <Pledge icon="lock">Health readings, check-ins and anything worked out from them.</Pledge>
        <Pledge icon="lock">Your calendar, your schedule and your other tasks.</Pledge>
        <Pledge icon="info">The assistant keeps what it is sent. Deleting your data in Parabolic doesn’t delete it there.</Pledge>
      </Group>

      <Group title="Spend this month" flush={false} note="Estimated from tokens reported by the assistant. When this month’s total reaches the limit, Parabolic stops and asks before sending another request.">
        <View style={{ gap: 16 }}>
          <View style={styles.figures}>
            <Figure
              value={formatUsd(spend.usd)}
              label={monthlyLimitUsd !== null ? (overLimit ? `Of ${formatUsd(monthlyLimitUsd)} · limit reached` : `Of ${formatUsd(monthlyLimitUsd)} limit`) : 'Estimated spend'}
              color={overLimit ? paper.color.accentYellow : paper.color.textPrimary}
            />
            <Figure value={String(spend.replies)} label={spend.replies === 1 ? 'Reply' : 'Replies'} />
            {totalTokens > 0 && <Figure value={formatTokens(totalTokens)} label="Tokens" />}
          </View>
          {spend.unpricedReplies > 0 && (
            <Text style={styles.small}>
              {spend.unpricedReplies} {spend.unpricedReplies === 1 ? 'reply used' : 'replies used'} a model not in the price table, so {spend.unpricedReplies === 1 ? 'its cost isn’t' : 'their cost isn’t'} in the dollar total.
            </Text>
          )}
          <View style={{ gap: 8 }}>
            <Text style={styles.label}>Monthly limit</Text>
            <Segmented value={limitValue} options={LIMIT_OPTIONS} onChange={onLimitChange} label="Monthly spend limit" />
          </View>
        </View>
      </Group>

      {connected && saved ? (
        <Group title="Connection" flush={false}>
          <View style={{ gap: 12 }}>
            <Text style={styles.small}>Model name: {saved.model}. The key is stored in this phone’s secure storage and is never shown, exported or logged.</Text>
            {note ? <Text style={[styles.note, good && styles.noteGood]} accessibilityLiveRegion="polite">{note}</Text> : null}
            <Button kind="secondary" label="Test connection" onPress={test} disabled={busy} />
            <Button kind="danger" icon="trash" label="Disconnect and delete the key" onPress={disconnect} disabled={busy} />
          </View>
        </Group>
      ) : (
        <Group title="Connect" flush={false}>
          <View style={{ gap: 16 }}>
            <Field label="Address" hint="An https address this phone can reach, for example through your own tunnel or private network. Hermes listens on its own machine only until you expose it.">
              <TextInput value={address} onChangeText={edit(setAddress)} placeholder="https://hermes.example.net" placeholderTextColor={paper.color.textTertiary}
                accessibilityLabel="Assistant address" style={styles.input} autoCapitalize="none" autoCorrect={false} keyboardType="url" inputMode="url" />
            </Field>
            <Field label="Key" hint="The API key your assistant expects. Kept in this phone’s secure storage only.">
              <TextInput value={key} onChangeText={edit(setKey)} placeholder="Key" placeholderTextColor={paper.color.textTertiary}
                accessibilityLabel="Assistant key" style={styles.input} autoCapitalize="none" autoCorrect={false} secureTextEntry />
            </Field>
            <Field label="Name">
              <TextInput value={name} onChangeText={edit(setName)} placeholder={ASSISTANT_NAME_DEFAULT} placeholderTextColor={paper.color.textTertiary}
                accessibilityLabel="Assistant name" style={styles.input} maxLength={ASSISTANT_NAME_MAX} />
            </Field>
            <Field label="Model name" hint="Hermes answers to hermes-agent unless you renamed its profile.">
              <TextInput value={model} onChangeText={edit(setModel)} placeholder={ASSISTANT_MODEL_DEFAULT} placeholderTextColor={paper.color.textTertiary}
                accessibilityLabel="Model name" style={styles.input} autoCapitalize="none" autoCorrect={false} />
            </Field>
            <Toggle label="Allow sending" hint="Goal text and dates go to this address when you ask for a plan" value={allowed} onChange={v => { setAllowed(v); setNote(''); }} />
            {note ? <Text style={[styles.note, good && styles.noteGood]} accessibilityLiveRegion="polite">{note}</Text> : null}
            <Button kind="secondary" label="Test connection" onPress={test} disabled={busy} />
            <Button label="Connect" onPress={connect} disabled={busy} />
            <Text style={styles.small}>Testing asks the address for its model list with your key. It sends no goal text.</Text>
          </View>
        </Group>
      )}
    </Screen>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <View style={{ gap: 8 }}>
      <Text style={styles.label}>{label}</Text>
      {children}
      {hint ? <Text style={styles.small}>{hint}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { gap: 10 },
  heroHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headline: { color: paper.color.textPrimary, fontSize: 20, lineHeight: 26, fontWeight: '700', letterSpacing: -0.4 },
  demo: { color: paper.color.accentYellow, fontSize: 13, lineHeight: 18 },
  figures: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  label: { color: paper.color.textSecondary, fontSize: 13, fontWeight: '700' },
  input: { minHeight: 48, paddingHorizontal: 16, paddingVertical: 12, borderRadius: paper.radius.md, backgroundColor: paper.color.surfaceSolid, color: paper.color.textPrimary, fontSize: 15, lineHeight: 21 },
  small: { color: paper.color.textTertiary, fontSize: 13, lineHeight: 18 },
  note: { color: paper.color.accentYellow, fontSize: 15, lineHeight: 21 },
  noteGood: { color: paper.color.textPrimary },
});
