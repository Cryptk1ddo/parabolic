/**
 * The plus button of the main screens (docs/PLAN_LIQUIDFAB.md): LiquidFab wired to dictation, the proposal and the
 * store. It wraps the pages, so they recede behind it. Nothing is written until Apply.
 */
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { openFocus } from '@/components/focus/open';
import { LiquidFab, type FabChange, type LiquidFabHandle } from '@/components/liquid-fab';
import { Icon } from '@/design/primitives';
import { paper } from '@/design/paper-tokens';
import { dictatedTitle } from '@/state/fab-hold';
import type { Utterance } from '@/state/voice-action';
import { replyView, type ReplyView } from '@/state/voice-reply';
import { fabPlace, useFabActions, type FabInset } from './actions';
import { AdjustSheet } from './adjust-sheet';
import { useProposal, type Chosen } from './use-proposal';
import { useVoiceSession } from './use-voice-session';

const CAP_HELD = '30 seconds is the most. Let go to add.';
const CAP_LOCKED = '30 seconds is the most. Tap send to add.';

export function VoiceFab({ children, hidden, inset }: { children: ReactNode; hidden?: boolean; inset?: FabInset }) {
  const { items, addTask, onNoVoice } = useFabActions();
  const fab = useRef<LiquidFabHandle>(null);
  const stop = useCallback(() => fab.current?.stop(), []);
  const session = useVoiceSession({ stop, onNoVoice });
  const proposal = useProposal(session.said);
  const { shown, world, stale, check } = proposal;
  const live = useMemo(() => (shown && world ? replyView(shown, world, { stale, check }) : null), [shown, world, stale, check]);
  // A card on its way out keeps what it showed, for as long as its words are held.
  const [frozen, setFrozen] = useState<ReplyView | null>(null);
  const view = session.said ? frozen ?? live : null;
  const [adjusting, setAdjusting] = useState<{ said: Utterance; initial: Chosen } | null>(null);
  const closeAdjust = useCallback(() => setAdjusting(null), []);

  // By content, so a clock tick that changes nothing keeps the rows' identity.
  const rows = view ? JSON.stringify(view.rows.map(({ key, title, subtitle, tag }) => ({ key, title, subtitle, tag }))) : null;
  const changes = useMemo(() => (rows == null ? null : JSON.parse(rows) as FabChange[]), [rows]);
  const dial = useMemo(() => items.map(a => ({
    key: a.key, title: a.title, subtitle: a.subtitle, icon: <Icon n={a.icon} s={20} c={paper.color.textPrimary} />,
  })), [items]);

  /** The words go to where they can be edited: Capture, or the card with its other times and tasks. */
  const adjust = () => {
    const said = session.said;
    if (!said || !shown || !view || proposal.approved || !session.finishSession()) return;
    setFrozen(view);
    stop();
    if (view.adjust === 'capture' && shown.kind === 'capture') {
      router.push({ pathname: '/capture', params: { title: dictatedTitle(shown.text), ...(check ? { check: '1' } : {}) } });
      return;
    }
    const text = proposal.draft;
    // Words taken from “Did you mean” were chosen, not guessed.
    setAdjusting({ said: { ...said, text, sure: said.sure || text !== said.text }, initial: proposal.pending ? {} : proposal.chosen });
  };

  const apply = () => {
    if (!session.active() || proposal.approve() !== 'done') return false;
    session.finishSession();
    setFrozen(view);
    if (shown?.kind === 'focus') openFocus(shown.task.id);
    return true;
  };

  /** A choice row reads the same words with that choice; it writes nothing. */
  const pressRow = (key: string) => {
    const pick = view?.rows.find(r => r.key === key)?.pick;
    if (!pick) adjust();
    else if ('text' in pick) proposal.setDraft(pick.text);
    else proposal.choose(pick);
  };

  const code = session.lang === 'ru' ? 'RU' : 'EN';

  return (
    <View style={styles.root}>
      <View style={styles.root} importantForAccessibility={adjusting ? 'no-hide-descendants' : 'auto'} accessibilityElementsHidden={!!adjusting}>
        <LiquidFab ref={fab} {...fabPlace(inset)} hidden={hidden}
          items={dial} addLabel="Add a task" onAdd={addTask} onSelect={(key, at) => items.find(a => a.key === key)?.run(at)}
          level={session.level} transcript={session.said ? proposal.draft : session.words}
          talkStatus={{ held: session.capped ? CAP_HELD : `Listening · ${code}`, locked: session.capped ? CAP_LOCKED : `Hands-free · ${code}` }}
          changes={changes} message={view?.message} note={view?.note} applyLabel={view?.applyLabel}
          canApply={!!view?.canApply && !proposal.pending}
          onTalkStart={() => { setFrozen(null); session.start(); }} onTalkEnd={session.end}
          onApply={apply} onAdjust={adjust} onChangePress={pressRow}
          onDiscard={() => { setFrozen(view); session.discard(); }}
          onSettled={() => { session.settled(); setFrozen(null); }}>
          {children}
        </LiquidFab>
      </View>
      {adjusting && <AdjustSheet said={adjusting.said} initial={adjusting.initial} onClose={closeAdjust} />}
    </View>
  );
}

const styles = StyleSheet.create({ root: { flex: 1 } });
