import { useCallback, useState } from 'react';
import { Linking, StyleSheet, Text } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { File } from 'expo-file-system';
import { Button, ProgressBar, Segmented } from '@/design/primitives';
import { Screen } from '@/components/screen';
import { Group, NavRow, profileText } from '@/components/profile/parts';
import { haptic } from '@/design/motion';
import { paper } from '@/design/paper-tokens';
import { LABS } from '@/state/labs';
import { useStore } from '@/state/store';
import { VOICE_LANGUAGES, deviceLocale, voiceLangFor } from '@/voice/language';
import { PACK_DOWNLOAD_BYTES, PACK_INSTALLED_BYTES, megabytes } from '@/voice/pack';
import { usePack } from '@/voice/use-voice-pack';
import { asr } from '../../modules/parabolic-asr/src';

const UPSTREAM = 'https://github.com/dkaraush/tinyasr/tree/c2e03f26442ab2e4b9e14c3919a85eede2f86d84';
const APACHE = 'https://www.apache.org/licenses/LICENSE-2.0';

const ABOUT: { title: string; status: string; url: string }[] = [
  { title: 'TinyASR', status: 'By Telegram · Apache-2.0 licence', url: APACHE },
  { title: 'Source code', status: 'Version c2e03f2', url: UPSTREAM },
  { title: 'Training data', status: 'Trained mainly on YODAS v3 · CC BY 3.0', url: 'https://creativecommons.org/licenses/by/3.0/' },
  { title: 'Silero VAD', status: 'Finds where speech is · MIT licence', url: 'https://github.com/snakers4/silero-vad/blob/master/LICENSE' },
];

const network = () => {
  try {
    return asr?.network() ?? null;
  } catch {
    return null;
  }
};

/** The language talking is heard in, and the voice pack that hears it (ADR 0012). Nothing downloads without a press. */
export default function VoiceScreen() {
  const saved = useStore(s => s.voiceLang);
  const setVoiceLang = useStore(s => s.setVoiceLang);
  const toast = useStore(s => s.showToast);
  const view = usePack(s => s.view);
  const refresh = usePack(s => s.refresh);
  const install = usePack(s => s.install);
  const cancel = usePack(s => s.cancel);
  const remove = usePack(s => s.remove);
  const importFiles = usePack(s => s.importFiles);
  const [net, setNet] = useState(network);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useFocusEffect(useCallback(() => {
    setConfirming(false);
    setNet(network());
    refresh();
  }, [refresh]));

  const download = (allowMetered: boolean) => {
    setNet(network());
    void install(allowMetered);
  };

  // After a failed delete or import the pack may still be there: look before downloading it again.
  const retry = () => {
    refresh();
    if (usePack.getState().view.kind === 'failed') download(false);
  };

  const deletePack = async () => {
    setConfirming(false);
    setDeleting(true);
    await remove();
    setDeleting(false);
  };

  const importPack = async () => {
    try {
      const picked = await File.pickFileAsync({ multipleFiles: true });
      if (!picked.canceled) await importFiles(picked.result.map(f => f.uri));
    } catch {
      toast('Couldn’t open those files.');
    }
  };

  const open = (url: string) => { haptic.tap(); Linking.openURL(url).catch(() => toast('Could not open that link.')); };

  const mobileData = (net === 'metered' || (view.kind === 'failed' && view.metered))
    && <Button kind="secondary" label="Use mobile data this time" onPress={() => download(true)} />;
  const offline = net === 'offline' && <Text style={styles.small}>You’re offline. Connect to the internet to download.</Text>;
  const deleteButtons = confirming ? (
    <>
      <Button kind="danger" icon="trash" label="Confirm delete" onPress={deletePack} />
      <Button kind="secondary" label="Keep it" onPress={() => setConfirming(false)} />
    </>
  ) : <Button kind="danger" icon="trash" label="Delete voice pack" onPress={() => setConfirming(true)} />;

  return (
    <Screen title="Voice">
      <Group title="Language" flush={false}>
        <Segmented label="Voice language" value={voiceLangFor(saved, deviceLocale())} options={VOICE_LANGUAGES} onChange={setVoiceLang} />
      </Group>

      <Group title="Voice pack" flush={false}>
        {view.kind === 'unsupported' && <Text style={profileText.lede}>Talking isn’t available in this version of the app. You can type instead.</Text>}

        {(view.kind === 'absent' || view.kind === 'corrupt') && (
          <>
            <Text style={profileText.lede}>
              {view.kind === 'corrupt'
                ? 'The voice pack is damaged. Download it again to talk.'
                : `Download the voice pack to talk instead of type. ${megabytes(PACK_DOWNLOAD_BYTES)} to download, ${megabytes(PACK_INSTALLED_BYTES)} on this phone. Your speech is recognised here and never sent anywhere.`}
            </Text>
            {offline}
            <Button icon="download" label="Download on Wi-Fi" onPress={() => download(false)} />
            {mobileData}
            {view.kind === 'corrupt' && deleteButtons}
          </>
        )}

        {view.kind === 'busy' && (deleting ? <Text style={profileText.lede} accessibilityLiveRegion="polite">Deleting the voice pack…</Text> : (
          <>
            <Text style={profileText.lede} accessibilityLiveRegion="polite">{view.phase === 'download' ? 'Downloading the voice pack…' : 'Checking the files…'}</Text>
            <ProgressBar value={view.fraction} label="Voice pack progress" />
            <Button kind="secondary" label="Cancel" onPress={cancel} />
          </>
        ))}

        {view.kind === 'failed' && (
          <>
            <Text style={styles.problem} accessibilityLiveRegion="polite">{view.message}</Text>
            {offline}
            <Button icon="refresh" label="Try again" onPress={retry} />
            {mobileData}
          </>
        )}

        {view.kind === 'installed' && (
          <>
            <Text style={profileText.lede}>Downloaded, {megabytes(view.bytes)} on this phone. Your speech is recognised here and never sent anywhere.</Text>
            {deleteButtons}
          </>
        )}
      </Group>

      {(__DEV__ || LABS) && view.kind !== 'unsupported' && view.kind !== 'busy' && (
        <Group title="Developer" flush={false}>
          <Text style={styles.small}>Pick both voice pack files already on this phone.</Text>
          <Button kind="secondary" label="Import voice pack files" onPress={importPack} />
        </Group>
      )}

      <Group title="About">
        {ABOUT.map(a => <NavRow key={a.title} icon="info" title={a.title} status={a.status} onPress={() => open(a.url)} />)}
      </Group>
    </Screen>
  );
}

const styles = StyleSheet.create({
  small: { color: paper.color.textTertiary, fontSize: 13, lineHeight: 18 },
  problem: { color: paper.color.danger, fontSize: 15, lineHeight: 22 },
});
