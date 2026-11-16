/**
 * Where the connected assistant's address and key are kept: the Keychain / Android Keystore through
 * expo-secure-store, readable only while the phone is unlocked and never copied to another device. One item, so
 * deleting it removes the address and the key together.
 */
import * as SecureStore from 'expo-secure-store';
import { parseSaved, type Vault } from '@/state/assistant';

const ITEM = 'parabolic.assistant';
const SECURE = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

export const secureVault: Vault = {
  async read() {
    return parseSaved(await SecureStore.getItemAsync(ITEM));
  },
  async write(a) {
    await SecureStore.setItemAsync(ITEM, JSON.stringify(a), SECURE);
  },
  async clear() {
    await SecureStore.deleteItemAsync(ITEM);
  },
};
