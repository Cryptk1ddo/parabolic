/**
 * The assistant the person has connected (PAR-139, ADR 0007): its address, model and key, and the consent that
 * allows sending to it. The address and key live only in the phone's secure storage, behind `Vault`; they are never
 * written to the database, an export or a log (ADR 0006). This module holds them in memory while the app runs.
 */
import { create } from 'zustand';
import type { Consent } from '@parabolic/shared';
import type { TestResult } from '../assistant/openai-compatible';

export interface SavedAssistant {
  /** What the person calls it; it appears in controls ("Ask Hermes for a plan"). */
  name: string;
  /** Ends in `/v1`. */
  baseUrl: string;
  model: string;
  key: string;
  /**
   * Whether the person has said this machine is their own (decision D2, ADR 0011). Left out means no. No screen
   * sets it yet, so every connected assistant counts as remote and receives no engine results.
   */
  ownership?: 'remote' | 'user_owned';
}

/** Secure storage for the one saved assistant. The app passes the Keystore-backed one; tests pass their own. */
export interface Vault {
  read(): Promise<SavedAssistant | null>;
  write(a: SavedAssistant): Promise<void>;
  clear(): Promise<void>;
}

export const ASSISTANT_NAME_DEFAULT = 'Hermes';
/** Hermes's API server answers to this name unless a profile renames it. */
export const ASSISTANT_MODEL_DEFAULT = 'hermes-agent';
export const ASSISTANT_NAME_MAX = 24;

/* ---------- Address ---------- */

const ADDRESS = /^https:\/\/([^\s/?#@]+)((?:\/[^\s?#]*)?)$/i;

/** The host, for display. */
export const hostOf = (baseUrl: string) => ADDRESS.exec(baseUrl)?.[1] ?? baseUrl;

/**
 * Checks a typed address and returns the API base, ending in `/v1`. HTTPS only: Android blocks plain HTTP, and the
 * key would travel readable. No sign-in details, query or fragment in the address.
 */
export function assistantAddress(text: string): { ok: true; baseUrl: string; host: string } | { ok: false; problem: string } {
  const t = text.trim();
  if (!t) return { ok: false, problem: 'Enter the address of your assistant.' };
  if (/^http:\/\//i.test(t)) return { ok: false, problem: 'Use an https:// address. Plain http is blocked on Android, and the key would travel unprotected.' };
  const m = ADDRESS.exec(/^[a-z][a-z0-9+.-]*:\/\//i.test(t) ? t : `https://${t}`);
  if (!m || !m[1] || !/^[a-z0-9.-]+(:\d{1,5})?$/i.test(m[1])) return { ok: false, problem: 'That doesn’t look like an address. Example: https://hermes.example.net' };
  const path = (m[2] ?? '').replace(/\/+$/, '');
  return { ok: true, baseUrl: `https://${m[1].toLowerCase()}${/\/v1$/i.test(path) ? path : `${path}/v1`}`, host: m[1].toLowerCase() };
}

/** Why the form cannot be saved yet, or null. */
export function assistantProblem(f: { name: string; address: string; key: string; model: string; allowed: boolean }): string | null {
  const a = assistantAddress(f.address);
  if (!a.ok) return a.problem;
  if (!f.key.trim()) return 'Enter the key your assistant expects.';
  if (!f.name.trim()) return 'Give it a name.';
  if (!f.model.trim()) return 'Enter the model name it answers to.';
  if (!f.allowed) return 'Turn on “Allow sending” to connect.';
  return null;
}

/** What "Test connection" found, in a sentence. */
export function testLine(r: TestResult, name: string): string {
  return {
    ok: `${name} answered and accepted the key.`,
    auth: `${name} answered, but didn’t accept the key.`,
    not_found: 'Something answered at that address, but not an assistant. Check the address.',
    offline: 'No answer from that address. Check that the machine is on and reachable from this phone.',
    timeout: 'No answer in time. Check that the machine is on and reachable from this phone.',
    server: `${name} answered with an error on its side.`,
  }[r];
}

/* ---------- Consent ---------- */

export const ASSISTANT_CONSENT_VERSION = '1';
export const ASSISTANT_PURPOSE = 'Send a goal’s name, its “done when” and its dates to the assistant you connected, to get a draft plan. The objective’s name only when you include it.';
/** Consent is for one address: connecting a different one asks again. */
export const assistantPermission = (baseUrl: string) => `assistant:${hostOf(baseUrl)}:send:goal,done_when,dates,objective_name`;

export function assistantConsent(baseUrl: string, at: number): Consent {
  return { permission: assistantPermission(baseUrl), purpose: ASSISTANT_PURPOSE, version: ASSISTANT_CONSENT_VERSION, grantedAt: at };
}

/**
 * A second consent, for one address: to receive the two engine results a brief can carry. Its permission names
 * them, so consent to send a goal never covers it, and consent for one address never covers another.
 */
export const ASSISTANT_DERIVED_PURPOSE = 'Send today’s readiness and the focus minutes that fit today, both worked out on this phone, to the assistant you run on your own machine, so its plans fit the day.';
export const assistantDerivedPermission = (baseUrl: string) => `assistant:${hostOf(baseUrl)}:send:engine_readiness,engine_focus_minutes`;

export function assistantDerivedConsent(baseUrl: string, at: number): Consent {
  return { permission: assistantDerivedPermission(baseUrl), purpose: ASSISTANT_DERIVED_PURPOSE, version: ASSISTANT_CONSENT_VERSION, grantedAt: at };
}

export function derivedConsentCovers(consent: Consent | null, baseUrl: string): boolean {
  return consent != null && consent.revokedAt == null && consent.version === ASSISTANT_CONSENT_VERSION && consent.permission === assistantDerivedPermission(baseUrl);
}

/** Whether the recorded consent allows sending to this address today. */
export function consentCovers(consent: Consent | null, baseUrl: string): boolean {
  return consent != null && consent.revokedAt == null && consent.version === ASSISTANT_CONSENT_VERSION && consent.permission === assistantPermission(baseUrl);
}

/* ---------- The saved assistant, in memory ---------- */

interface AssistantState {
  /** `loading` until secure storage has been read once. */
  status: 'loading' | 'none' | 'connected';
  saved: SavedAssistant | null;
  /** Reads secure storage. A read that fails leaves the app not connected; it never throws. */
  load(vault: Vault): Promise<void>;
  /** Saves to secure storage first, so memory never holds what was not saved. False when saving failed. */
  save(a: SavedAssistant, vault: Vault): Promise<boolean>;
  /** Forgets the assistant in memory at once, then deletes it from secure storage. */
  forget(vault: Vault): Promise<void>;
}

export const useAssistant = create<AssistantState>(set => ({
  status: 'loading',
  saved: null,
  async load(vault) {
    const saved = await vault.read().catch(() => null);
    set({ saved, status: saved ? 'connected' : 'none' });
  },
  async save(a, vault) {
    try { await vault.write(a); } catch { return false; }
    set({ saved: a, status: 'connected' });
    return true;
  },
  async forget(vault) {
    set({ saved: null, status: 'none' });
    await vault.clear().catch(() => undefined);
  },
}));

/** Reads what a vault stored. Anything that is not a complete saved assistant reads as none. */
export function parseSaved(text: string | null): SavedAssistant | null {
  if (!text) return null;
  try {
    const v: unknown = JSON.parse(text);
    if (typeof v !== 'object' || v === null) return null;
    const { name, baseUrl, model, key, ownership } = v as Record<string, unknown>;
    if (typeof name !== 'string' || typeof baseUrl !== 'string' || typeof model !== 'string' || typeof key !== 'string') return null;
    if (!key || !assistantAddress(baseUrl).ok) return null;
    // Only the exact word counts; anything else is a remote server.
    return { name, baseUrl, model, key, ...(ownership === 'user_owned' ? { ownership: 'user_owned' as const } : {}) };
  } catch {
    return null;
  }
}
