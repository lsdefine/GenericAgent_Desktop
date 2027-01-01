import { recentTurns } from '../lib/thread-grouping';
import { create } from 'zustand';
import { adoptComposerDraft, deleteComposerDraft } from './composerDrafts';
import { restoreSession, createSession, sendPrompt, pollMessages, cancelGeneration, listSessions, deleteSession as apiDeleteSession, renameSession as apiRenameSession, pinSession as apiPinSession, type Message, type SessionInfo, type SessionModel, setSessionModel } from '../services/chat';
import { subscribe, onBridgeStatusChange } from '../services/ws';
import { useNotificationStore } from './notifications';

const PARTIAL_MSG_ID = '__partial__';
const POLL_INTERVAL_MS = 1000;

export interface SendOptions {
  files?: { name: string; path: string; size?: number }[];
  images?: { name: string; path: string; base64?: string }[];
}

interface ChatState {
  activeSessionId: string | null;
  loadingSession: boolean;
  model: SessionModel | null;
  selectModel: (no: number) => Promise<void>;
  messages: Message[];
  status: 'idle' | 'running';
  sessions: SessionInfo[];
  runningSessions: Set<string>;
  turnStartedAt: number | null;

  newSession: () => Promise<void>;
  sendMessage: (text: string, opts?: SendOptions) => Promise<boolean>;
  cancel: () => Promise<void>;
  setActiveSession: (id: string | null) => void;
  loadEarlier: () => Promise<void>;
  loadSessions: () => Promise<void>;
  deleteSession: (id: string) => Promise<void>;
  renameSession: (id: string, title: string) => Promise<void>;
  pinSession: (id: string, pinned: boolean) => Promise<void>;
}

// rAF throttle state for partial updates (WS path)
let livePartial: Message | undefined;
let rafId: number | null = null;

// Fallback polling state
let pollTimer: ReturnType<typeof setInterval> | null = null;
let pollGeneration = 0;

// Per-session turn start timestamps — persists across session switches
const turnStartMap = new Map<string, number>();

export const useChatStore = create<ChatState>((set, get) => {
  function mergeMessages(current: Message[], incoming: Message[], partial?: Message): Message[] {
    if (!incoming.length && !partial && current[current.length - 1]?.id !== PARTIAL_MSG_ID) return current;
    const merged = current.filter(m => m.id !== PARTIAL_MSG_ID);
    const last = Number(merged[merged.length - 1]?.id);
    // A cached session may have advanced by more than a page. Never join across a gap.
    if (Number(incoming[0]?.id) > last + 1) merged.length = 0;
    for (const m of incoming) if (!merged.some(prev => prev.id === m.id)) merged.push(m);
    if (partial) merged.push({ ...partial, id: PARTIAL_MSG_ID, status: 'in_progress' });
    return merged;
  }

  function inferTurnStart(messages: Message[]): number {
    // Find the last user message's createdAt as the best approximation of turn start
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === 'user' && messages[i].createdAt) {
        return messages[i].createdAt!;
      }
    }
    return Date.now();
  }

  const recent = new Map<string, Message[]>();
  let listGeneration = 0;
  let sendGeneration = -1;

  function turnState(id: string, running: boolean, messages: Message[] = []) {
    const runningSessions = new Set(get().runningSessions);
    if (running) {
      runningSessions.add(id);
      if (!turnStartMap.has(id)) turnStartMap.set(id, inferTurnStart(messages));
    } else {
      runningSessions.delete(id);
      turnStartMap.delete(id);
    }
    return { runningSessions, turnStartedAt: turnStartMap.get(id) ?? null };
  }

  function clearPartial() {
    if (rafId !== null) cancelAnimationFrame(rafId);
    rafId = null;
    livePartial = undefined;
  }

  function stopPolling() {
    pollGeneration++;
    if (pollTimer !== null) { clearInterval(pollTimer); pollTimer = null; }
    clearPartial();
  }

  function schedulePoll(id: string) {
    pollTimer = setInterval(() => refresh(id), POLL_INTERVAL_MS);
  }

  // One in-flight snapshot per selection/turn. Only completed messages have a cursor.
  async function refresh(id: string, restore = false) {
    stopPolling();
    const generation = pollGeneration;
    try {
      if (restore) {
        await restoreSession(id);
        void get().loadSessions();
        if (generation !== pollGeneration) return;
      }
      const after = get().messages.reduce((n, m) => Math.max(n, Number(m.id) || 0), 0);
      const result = await (after ? pollMessages(id, String(after)) : pollMessages(id));
      if (generation !== pollGeneration) return;
      // Keep newer WS text received during this request, but always accept completion.
      const live = livePartial;
      clearPartial();
      const snapshot = result.partial;
      const preferLive = live && result.status === 'running' && (snapshot
        ? (live.turn_started ?? 0) >= (snapshot.turn_started ?? 0) && !snapshot.content.startsWith(live.content)
        : !result.messages.some(m => m.role === 'assistant' || m.role === 'error'));
      const messages = mergeMessages(get().messages, result.messages, preferLive ? live : snapshot);
      set({ loadingSession: false, messages, status: result.status, model: result.model ?? get().model,
        ...turnState(id, result.status === 'running', messages) });
    } catch (error) {
      if (generation !== pollGeneration) return;
      if (restore) get().setActiveSession(null);
      if (restore || get().status !== 'running') useNotificationStore.getState().notify({ kind: 'error', message: String(error) });
    } finally {
      if (generation === sendGeneration) sendGeneration = -1;
      if (generation === pollGeneration && get().status === 'running') schedulePoll(id);
    }
  }

  // Real-time partial updates via WebSocket — rAF throttled (faster path)
  subscribe('partial-update', (data: unknown) => {
    const evt = data as Partial<Message> & { sessionId?: string };
    const { activeSessionId, status, messages } = get();
    if (status !== 'running' || evt.sessionId !== activeSessionId) return;
    const last = livePartial ?? messages[messages.length - 1];
    const since = last?.turn_started ?? (last?.createdAt ?? 0) / 1000;
    if (evt.turn_started && evt.turn_started < since) return;

    livePartial = {
      id: PARTIAL_MSG_ID,
      role: 'assistant',
      content: evt.content ?? evt.turn_segs?.join('') ?? '',
      status: 'in_progress',
      turn_segs: evt.turn_segs,
      turn_started: evt.turn_started,
      usageLabel: evt.usageLabel,
    };

    if (rafId === null) {
      rafId = requestAnimationFrame(() => {
        rafId = null;
        set({ messages: mergeMessages(get().messages, [], livePartial) });
      });
    }
  });

  // On session-state change
  subscribe('session-state', (data: unknown) => {
    const evt = data as { sessionId: string; state: string; status: string };
    if (!evt.sessionId) return;
    if (evt.state === 'closed') return removeSession(evt.sessionId);
    const running = evt.status === 'running';
    if (evt.sessionId !== get().activeSessionId || get().loadingSession) {
      set({ runningSessions: turnState(evt.sessionId, running).runningSessions });
    } else if (running) {
      if (pollGeneration === sendGeneration) return; // Keep the post-send refresh in flight.
      stopPolling();
      set({ status: 'running', ...turnState(evt.sessionId, true) });
      schedulePoll(evt.sessionId);
    } else {
      // An idle event can precede task_done. Confirm readiness before enabling send.
      void refresh(evt.sessionId);
    }
    if (evt.status === 'idle' || evt.status === 'error') void get().loadSessions();
  });
  function removeSession(id: string) {
    if (get().activeSessionId === id) get().setActiveSession(null);
    recent.delete(id);
    deleteComposerDraft(id);
    turnStartMap.delete(id);
    const runningSessions = new Set(get().runningSessions);
    runningSessions.delete(id);
    set((s) => ({ runningSessions, sessions: s.sessions.filter((ss) => ss.id !== id) }));
  }

  queueMicrotask(() => get().loadSessions());

  return {
    loadingSession: false,
    activeSessionId: null,
    model: null,
    messages: [],
    status: 'idle',
    sessions: [],
    runningSessions: new Set(),
    turnStartedAt: null,

    async selectModel(no: number) {
      if (get().loadingSession) return;
      const id = get().activeSessionId;
      if (!id) return set({ model: { llmNo: no, current: null, isMixin: false } });
      try {
        const model = await setSessionModel(id, no);
        if (get().activeSessionId === id) set({ model });
      } catch (error) {
        useNotificationStore.getState().notify({ kind: 'error', message: String(error) });
      }
    },

    async newSession() {
      get().setActiveSession(null);
    },

    async sendMessage(text: string, opts?: SendOptions) {
      if (get().loadingSession) return false;
      const current = get().activeSessionId;
      try {
        if (get().status === 'running') throw new Error('当前会话正在运行，请完成后再发送；输入已保留。');
        const id = current ?? await createSession(get().model?.llmNo);
        if (get().activeSessionId !== current) throw new Error('会话已切换，请在当前会话重新发送。');
        await sendPrompt(id, text, opts?.files, opts?.images);
        if (!current) adoptComposerDraft(id);
        if (get().activeSessionId === current) {
          set({ activeSessionId: id, status: 'running', ...turnState(id, true) });
          void refresh(id);
          sendGeneration = pollGeneration;
        }
        const orderAt = Date.now() / 1000;
        set(s => ({ sessions: s.sessions.map(ss => ss.id === id ? { ...ss, orderAt } : ss) }));
        void get().loadSessions();
        return true;
      } catch (error) {
        useNotificationStore.getState().notify({ kind: 'error', message: `发送未确认，输入已保留；请检查会话后重试：${String(error)}` });
        // A lost response may still mean acceptance. Re-read, never auto-resend.
        if (!current) void get().loadSessions();
        else if (get().activeSessionId === current) void refresh(current);
        return false;
      }
    },

    async cancel() {
      const { activeSessionId } = get();
      if (!activeSessionId) return;
      await cancelGeneration(activeSessionId);
    },

    setActiveSession(id: string | null) {
      const { activeSessionId, messages, sessions, runningSessions } = get();
      if (id && id === activeSessionId && (messages.length || get().loadingSession)) return;
      stopPolling();
      const session = sessions.find(s => s.id === id);
      const restore = session?.loaded === false;
      const cached = id && !restore ? recent.get(id) : null;
      if (id) recent.delete(id);
      if (activeSessionId && messages.length) {
        recent.set(activeSessionId, recentTurns(messages));
        if (recent.size > 50) recent.delete(recent.keys().next().value!);
      }
      set({ activeSessionId: id, loadingSession: restore, model: null, messages: cached ?? [],
        status: id && (runningSessions.has(id) || session?.status === 'running') ? 'running' : 'idle',
        turnStartedAt: id ? turnStartMap.get(id) ?? null : null });
      if (id) void refresh(id, restore);
    },

    async loadEarlier() {
      const { activeSessionId: id, messages: [first] } = get();
      if (!id || !(Number(first?.id) > 1)) return;
      try {
        const page = await pollMessages(id, undefined, undefined, first.id);
        if (get().activeSessionId === id && get().messages[0] === first && page.messages.length) {
          set({ messages: [...page.messages, ...get().messages] });
        }
      } catch (error) {
        useNotificationStore.getState().notify({ kind: 'error', message: String(error) });
      }
    },

    async loadSessions() {
      const generation = ++listGeneration;
      try {
        const sessions = await listSessions();
        if (generation !== listGeneration) return;
        const order = new Map(get().sessions.map(s => [s.id, s.orderAt ?? s.updatedAt]));
        for (const s of sessions) {
          s.orderAt = order.get(s.id) ?? s.updatedAt;
          if (s.loaded === false) recent.delete(s.id);
        }
        const active = sessions.find(s => s.id === get().activeSessionId);
        if (active?.loaded === false && !get().loadingSession) get().setActiveSession(null);
        set({ sessions });
      } catch {}
    },

    async deleteSession(id: string) {
      try {
        await apiDeleteSession(id);
        removeSession(id);
      } catch (error) {
        useNotificationStore.getState().notify({ kind: 'error', message: String(error) });
      }
    },

    async renameSession(id: string, title: string) {
      set((s) => ({
        sessions: s.sessions.map((ss) =>
          ss.id === id ? { ...ss, title, untitled: false } : ss,
        ),
      }));
      try { await apiRenameSession(id, title); } catch {}
    },

    async pinSession(id: string, pinned: boolean) {
      set((s) => ({
        sessions: s.sessions.map((ss) =>
          ss.id === id ? { ...ss, pinned } : ss,
        ),
      }));
      try { await apiPinSession(id, pinned); } catch {}
    },
  };
});

// Reload session list whenever the bridge (re)connects.
onBridgeStatusChange((status) => {
  if (status === 'ready') {
    useChatStore.getState().loadSessions();
  }
});
