import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { VoiceCard } from '@/components/fab/voice-card';
import { Sheet } from '@/components/sheet';
import { peekUtterance, takeUtterance } from '@/voice/pending';

const close = () => { if (router.canGoBack()) router.back(); else router.replace('/'); };

/** Holds the voice card in a sheet until the FAB draws it itself. The words are held in memory only, never in route params. */
export default function VoiceActionSheet() {
  const [said] = useState(peekUtterance);
  const closed = useRef(false);
  useEffect(() => {
    takeUtterance();
    // Opened by a link, or after a restart: there is nothing to show.
    if (said == null && !closed.current) { closed.current = true; close(); }
  }, [said]);
  return <Sheet tone="amber">{said == null ? <View /> : <VoiceCard said={said} onClose={close} />}</Sheet>;
}
