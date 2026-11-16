/** A provider that returns canned replies, for tests and demo mode. Calls no network. */
import type { ModelProvider, ModelRequest, ModelResult } from './ports';

export function scriptedProvider(replies: ModelResult[]): ModelProvider & { readonly calls: { req: ModelRequest; model: string }[] } {
  const calls: { req: ModelRequest; model: string }[] = [];
  let next = 0;
  return {
    id: 'scripted',
    label: 'Scripted',
    calls,
    async complete(req, model) {
      calls.push({ req, model });
      const r = replies[next];
      next += 1;
      return r ?? { status: 'failed', kind: 'server' };
    },
  };
}
