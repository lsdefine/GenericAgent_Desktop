import type { Message } from '../services/chat';

export const PAGE_TURNS = 10;

export function recentTurns(messages: Message[]): Message[] {
  let left = PAGE_TURNS;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === 'user' && --left === 0) return messages.slice(i);
  }
  return messages;
}

export type ThreadGroup =
  | { kind: 'turn'; userMsg: Message; assistantMsg: Message }
  | { kind: 'standalone'; msg: Message };

export function buildThreadGroups(messages: Message[]): ThreadGroup[] {
  const groups: ThreadGroup[] = [];
  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i];
    if (msg.role === 'user' && messages[i + 1]?.role === 'assistant') {
      groups.push({ kind: 'turn', userMsg: msg, assistantMsg: messages[++i] });
    } else if (msg.role === 'assistant') {
      groups.push({
        kind: 'turn',
        userMsg: { id: '__synthetic__', role: 'user', content: '', status: 'completed' },
        assistantMsg: msg,
      });
    } else {
      groups.push({ kind: 'standalone', msg });
    }
  }
  return groups;
}

// Estimate cost before parsing. Even an oversized turn gets its own page.
export function firstVisibleGroup(groups: ThreadGroup[], pages: number): number {
  if (!isFinite(pages)) return 0;
  let used = 0;
  for (let i = groups.length - 1; i >= 0; i--) {
    const g = groups[i];
    const msg = g.kind === 'turn' ? g.assistantMsg : g.msg;
    const chars = msg.content.length + (g.kind === 'turn' ? g.userMsg.content.length : 0);
    const cost = Math.max(1, msg.turn_segs?.length ?? 0, Math.ceil(chars / 1024));
    if (used && used + cost > 300) {
      if (--pages === 0) return i + 1;
      used = 0;
    }
    used += cost;
  }
  return 0;
}
