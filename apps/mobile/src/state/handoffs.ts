import { create } from 'zustand';

export type Autonomy = 'draft' | 'check_in' | 'report';

/**
 * A brief the user prepared. With no assistant connected nothing is sent: a handoff is saved on the phone
 * and waits. `shares` is exactly what would be included, chosen by the user.
 */
export interface Handoff {
  id: string;
  kind: 'task' | 'make';
  title: string;
  taskId?: string;
  autonomy: Autonomy;
  shares: { notes: boolean; deadline: boolean };
  savedAt: number;
}

interface HandoffStore {
  handoffs: Handoff[];
  save(h: Handoff): void;
  remove(id: string): void;
}

export const useHandoffs = create<HandoffStore>(set => ({
  handoffs: [],
  save: h => set(s => ({ handoffs: [h, ...s.handoffs.filter(x => x.id !== h.id)] })),
  remove: id => set(s => ({ handoffs: s.handoffs.filter(h => h.id !== id) })),
}));

export type AssistantId = 'claude' | 'chatgpt' | 'grok';
export const ASSISTANTS: { id: AssistantId; name: string }[] = [
  { id: 'claude', name: 'Claude Duet' },
  { id: 'chatgpt', name: 'ChatGPT Dots' },
  { id: 'grok', name: 'Grok Bot' },
];

/** Which assistant the Delegate screen speaks to. Choosing one connects nothing: no provider exists yet. */
export const useAssistant = create<{ id: AssistantId; set(id: AssistantId): void }>(set => ({ id: 'grok', set: id => set({ id }) }));
