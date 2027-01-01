// @vitest-environment happy-dom
import { vi, it, expect, beforeEach, afterEach } from 'vitest';
const handlers = vi.hoisted(() => new Map<string, (event: unknown) => void>());
vi.mock('../services/chat', () => ({
  createSession: vi.fn(), sendPrompt: vi.fn(), pollMessages: vi.fn(),
  cancelGeneration: vi.fn(), listSessions: vi.fn(async () => []), deleteSession: vi.fn(),
  renameSession: vi.fn(), pinSession: vi.fn(), setSessionModel: vi.fn(), restoreSession: vi.fn(),
}));
vi.mock('../services/ws', () => ({
  subscribe: vi.fn((name, handler) => handlers.set(name, handler)), onBridgeStatusChange: vi.fn(),
}));
import { useChatStore } from '../stores/chat';
import * as api from '../services/chat';
const state = useChatStore.getState;
const emit = (status: string) => handlers.get('session-state')!({ sessionId: 'a', status });
const result = (status: 'idle' | 'running'): api.PollResult => ({ messages: [], status });
function deferred<T>() {
  let resolve!: (value: T) => void;
  return { promise: new Promise<T>(r => { resolve = r; }), resolve };
}
beforeEach(() => {
  state().setActiveSession(null);
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date', 'requestAnimationFrame', 'cancelAnimationFrame'] });
  useChatStore.setState({ activeSessionId: 'a', status: 'idle', runningSessions: new Set(), messages: [] });
  vi.mocked(api.pollMessages).mockResolvedValue(result('idle'));
});
afterEach(() => { vi.useRealTimers(); state().setActiveSession(null); });

it('late running poll cannot resurrect a stopped turn', async () => {
  const old = deferred<api.PollResult>();
  vi.mocked(api.pollMessages).mockReturnValueOnce(old.promise);
  emit('running');
  await vi.advanceTimersByTimeAsync(1000);
  emit('idle');
  await vi.advanceTimersByTimeAsync(0);
  old.resolve(result('running'));
  await vi.advanceTimersByTimeAsync(0);
  expect(state().status).toBe('idle');
  expect(state().turnStartedAt).toBeNull();
  expect(state().runningSessions.has('a')).toBe(false);
});

it('fallback polling clears the sidebar when the stop event was lost', async () => {
  emit('running');
  await vi.advanceTimersByTimeAsync(1000);
  expect(state().status).toBe('idle');
  expect(state().runningSessions.has('a')).toBe(false);
});

it('slow polling never overlaps within a turn', async () => {
  const pending = deferred<api.PollResult>();
  vi.mocked(api.pollMessages).mockReturnValue(pending.promise);
  emit('running');
  await vi.advanceTimersByTimeAsync(4000);
  expect(api.pollMessages).toHaveBeenCalledTimes(1);
  pending.resolve(result('idle'));
  await vi.advanceTimersByTimeAsync(0);
});

it('a poll from a previous turn cannot stop a newly started turn', async () => {
  const old = deferred<api.PollResult>();
  vi.mocked(api.pollMessages).mockReturnValueOnce(old.promise);
  emit('running');
  await vi.advanceTimersByTimeAsync(1000);
  emit('idle');
  emit('running');
  old.resolve(result('idle'));
  await vi.advanceTimersByTimeAsync(0);
  expect(state().status).toBe('running');
  expect(state().runningSessions.has('a')).toBe(true);
});

it('a stale poll is ignored even after switching away and back to the same session', async () => {
  const old = deferred<api.PollResult>();
  vi.mocked(api.pollMessages).mockReturnValueOnce(old.promise);
  emit('running');
  await vi.advanceTimersByTimeAsync(1000);
  state().setActiveSession(null);
  state().setActiveSession('a');
  await vi.advanceTimersByTimeAsync(0);
  old.resolve(result('running'));
  await vi.advanceTimersByTimeAsync(0);
  expect(state().status).toBe('idle');
});

it('polling retries after transient errors and still clears running state', async () => {
  vi.mocked(api.pollMessages).mockRejectedValueOnce(new Error('offline'));
  emit('running');
  await vi.advanceTimersByTimeAsync(1000);
  expect(state().status).toBe('running');
  await vi.advanceTimersByTimeAsync(1000);
  expect(api.pollMessages).toHaveBeenCalledTimes(2);
  expect(state().status).toBe('idle');
  expect(state().runningSessions.has('a')).toBe(false);
});

const user: api.Message = { id: '1', role: 'user', content: 'hi', status: 'completed' };
const answer = (content: string, turn_started = 20): api.Message => ({
  id: '2', role: 'assistant', content, turn_started, status: 'in_progress',
});
const push = (text: string, turn = 20) => handlers.get('partial-update')!({ sessionId: 'a', ...answer(text, turn) });
const start = (seq = 1) => handlers.get('session-state')!({ sessionId: 'a', status: 'running', seq });
const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

it('coalesces WS bursts without polling or copying history, then recovers from silence', async () => {
  vi.mocked(api.pollMessages).mockResolvedValueOnce({ status: 'running', messages: [user] })
    .mockResolvedValueOnce({ status: 'running', messages: [user], partial: answer('recovered') });
  start(); await tick();
  const history = state().messages;
  push('a'); push('b');
  expect(state().partial).toBeUndefined();
  await tick(1000);
  expect(state().partial?.content).toBe('b');
  expect(api.pollMessages).toHaveBeenCalledTimes(1);
  await tick(1000);
  expect(state().messages).toBe(history);
  expect(state().partial?.content).toBe('recovered');
});

it('buffers live text until its prompt arrives; stale HTTP and WS cannot replace it', async () => {
  const first = deferred<api.PollResult>();
  vi.mocked(api.pollMessages).mockReturnValueOnce(first.promise);
  start(); push('live'); await tick(30);
  expect(state().partial).toBeUndefined();
  first.resolve({ status: 'running', messages: [user], partial: answer('unrelated') });
  await tick(); push('old', 10); await tick(30);
  expect(state().messages).toEqual([user]);
  expect(state().partial?.content).toBe('live');
});

it('commits the final answer once even if task_done lags and a frame is queued', async () => {
  const done = { ...answer('done'), status: 'completed' } as const;
  useChatStore.setState({ status: 'running', messages: [user] });
  vi.mocked(api.pollMessages).mockResolvedValueOnce({ status: 'running', messages: [user, done] });
  push('queued'); emit('idle'); await tick(); push('late'); await tick(30);
  expect(state().messages).toEqual([user, done]);
  expect(state().partial).toBeUndefined();
});

it('does not join a cached page across a gap or cache live text', async () => {
  useChatStore.setState({ messages: [user], partial: answer('live') });
  state().setActiveSession(null);
  vi.mocked(api.pollMessages).mockResolvedValueOnce({ status: 'idle', messages: [{ ...user, id: '51' }] });
  state().setActiveSession('a');
  expect(state().partial).toBeUndefined();
  await tick();
  expect(state().messages.map(m => m.id)).toEqual(['51']);
});

it('accepts a new turn only alongside its user message', async () => {
  const next = deferred<api.PollResult>();
  useChatStore.setState({ status: 'running', messages: [user], partial: answer('first') });
  vi.mocked(api.pollMessages).mockReturnValueOnce(next.promise);
  start(3); push('second', 30); await tick(30);
  expect(state().partial?.content).toBe('first');
  next.resolve({ status: 'running', messages: [
    { ...answer('done'), status: 'completed' }, { ...user, id: '3' },
  ], partial: answer('snapshot', 30) });
  await tick();
  expect(state().messages.map(m => m.id)).toEqual(['1', '2', '3']);
  expect(state().partial?.content).toBe('second');
});

it('ignores a late POST acknowledgement after completion', async () => {
  const ack = deferred<string>();
  vi.mocked(api.sendPrompt).mockReturnValueOnce(ack.promise);
  const sent = state().sendMessage('hi');
  vi.mocked(api.pollMessages).mockResolvedValueOnce({ status: 'idle', messages: [user, { ...answer('ok'), status: 'completed' }] });
  start(); await tick(); ack.resolve('1'); await sent;
  expect(state().status).toBe('idle');
  expect(api.pollMessages).toHaveBeenCalledTimes(1);
});

it('prepends history without overwriting the live answer', async () => {
  useChatStore.setState({ status: 'running', messages: [{ ...user, id: '3' }] });
  vi.mocked(api.pollMessages).mockResolvedValueOnce({ status: 'idle', messages: [user] });
  push('live'); await tick(30); await state().loadEarlier();
  expect(state().messages.map(m => m.id)).toEqual(['1', '3']);
  expect(state().partial?.content).toBe('live');
});

it('discards a queued frame when leaving a session', async () => {
  useChatStore.setState({ status: 'running', messages: [user] });
  push('queued'); state().setActiveSession('b'); await tick(30);
  expect(state().partial).toBeUndefined();
  expect(state().messages).toEqual([]);
});
