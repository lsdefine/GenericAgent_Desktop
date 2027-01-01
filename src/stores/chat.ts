import { recentTurns } from '../lib/thread-grouping';
import { create } from 'zustand';
import { adoptComposerDraft, deleteComposerDraft } from './composerDrafts';
import { restoreSession, createSession, sendPrompt, pollMessages, cancelGeneration, listSessions, deleteSession as apiDeleteSession, renameSession as apiRenameSession, pinSession as apiPinSession, type PollResult, type Message, type SessionInfo, type SessionModel, setSessionModel } from '../services/chat';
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
  partial?: Message;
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

export const useChatStore = create<ChatState>((set, get) => {
  let livePartial: Message | undefined;
  let rafId: number | null = null;
  let pollTimer: ReturnType<typeof setInterval> | undefined;
  let pollGeneration = 0;
  const turnStartMap = new Map<string, number>();
  const recent = new Map<string, Message[]>();
  let listGeneration = 0;
  // null: streaming; 0: awaiting history; positive: awaiting this user message.
  let pendingTurn: number | null = null;

  function turnState(id: string, running: boolean, last?: Message) {
    const runningSessions = new Set(get().runningSessions);
    if (running) {
      runningSessions.add(id);
      if (!turnStartMap.has(id)) turnStartMap.set(id, last?.createdAt ?? Date.now());
    } else {
      runningSessions.delete(id);
      turnStartMap.delete(id);
    }
    return { runningSessions, turnStartedAt: turnStartMap.get(id) ?? null };
  }

  function stopPolling(turn: number | null = null) {
    if (rafId !== null) cancelAnimationFrame(rafId);
    rafId = null;
    livePartial = undefined;
    pollGeneration++;
    pendingTurn = turn;
    clearInterval(pollTimer);
  }

  function schedulePoll(id: string) {
    // Only poll after a quiet interval. Never consume a pending frame here.
    let seen: Message | undefined;
    pollTimer = setInterval(() => {
      if (pendingTurn !== null || seen === livePartial) void refresh(id, pendingTurn);
      seen = livePartial;
    }, POLL_INTERVAL_MS);
  }

  // A frame only publishes WS text. HTTP owns history, completion and silent-stream recovery.
  function apply(update: PollResult | 'frame' | { earlier: Message[] } | { select: string | null }) {
    if (update === 'frame') {
      rafId = null;
      if (livePartial && livePartial !== get().partial) set({ partial: livePartial });
      return;
    }
    if ('select' in update) {
      const id = update.select;
      const { activeSessionId, messages, sessions, runningSessions } = get();
      if (!id) stopPolling();
      const session = sessions.find(s => s.id === id);
      const restore = session?.loaded === false;
      const cached = id && !restore ? recent.get(id) : null;
      if (id) recent.delete(id);
      if (activeSessionId && messages.length) {
        recent.set(activeSessionId, recentTurns(messages));
        if (recent.size > 50) recent.delete(recent.keys().next().value!);
      }
      set({ activeSessionId: id, loadingSession: restore, model: null, messages: cached ?? [], partial: undefined,
        status: id && (runningSessions.has(id) || session?.status === 'running') ? 'running' : 'idle',
        turnStartedAt: id ? turnStartMap.get(id) ?? null : null });
      return;
    }
    const { messages: history, activeSessionId: id, model } = get();
    if (!id) return;
    if ('earlier' in update) return set({ messages: [...update.earlier, ...history] });

    pendingTurn = null;
    const after = Number(history[history.length - 1]?.id ?? 0);
    const next = update.messages.filter(m => Number(m.id) > after);
    // A cached session may have advanced beyond the tail window.
    const messages = !next.length ? history : Number(next[0].id) > after + 1 ? next : history.concat(next);
    const running = update.status === 'running';
    const snapshot = update.partial;
    const last = messages[messages.length - 1];
    const open = running && last?.role === 'user';
    const since = snapshot?.turn_started ?? (last?.createdAt ?? 0) / 1000;
    if (!open || (livePartial?.turn_started && livePartial.turn_started < since)) livePartial = undefined;
    const partial = open ? livePartial ?? (snapshot && { ...snapshot, id: PARTIAL_MSG_ID }) : undefined;
    set({ messages, partial, loadingSession: false, status: update.status, model: update.model ?? model,
      ...turnState(id, running, open ? last : undefined) });
  }

  async function refresh(id: string, turn: number | null = 0, restore = false) {
    stopPolling(turn);
    const generation = pollGeneration;
    try {
      if (restore) {
        await restoreSession(id);
        void get().loadSessions();
        if (generation !== pollGeneration) return;
      }
      const { messages } = get();
      const after = messages[messages.length - 1]?.id;
      const result = await (after ? pollMessages(id, after) : pollMessages(id));
      if (generation === pollGeneration) apply(result);
    } catch (error) {
      if (generation !== pollGeneration) return;
      if (restore) get().setActiveSession(null);
      if (restore || get().status !== 'running') useNotificationStore.getState().notify({ kind: 'error', message: String(error) });
    } finally {
      if (generation === pollGeneration && get().status === 'running') schedulePoll(id);
    }
  }

  subscribe('partial-update', (data: unknown) => {
    const evt = data as Partial<Message> & { sessionId?: string };
    const { activeSessionId, status, messages, partial } = get();
    if (status !== 'running' || evt.sessionId !== activeSessionId) return;
    const last = livePartial ?? partial ?? messages[messages.length - 1];
    const since = last?.turn_started ?? (last?.createdAt ?? 0) / 1000;
    if (evt.turn_started && evt.turn_started < since) return;

    if (pendingTurn === null && messages[messages.length - 1]?.role !== 'user') return;
    livePartial = {
      id: PARTIAL_MSG_ID, role: 'assistant', status: 'in_progress',
      content: evt.content ?? evt.turn_segs?.join('') ?? '',
      turn_segs: evt.turn_segs, turn_started: evt.turn_started, usageLabel: evt.usageLabel,
    };

    // Buffer WS text until its user message is present, even on a slow bridge.
    if (pendingTurn === null && rafId === null) {
      rafId = requestAnimationFrame(() => apply('frame'));
    }
  });

  // POST and WS announce the same user message, in either order.
  function start(id: string, seq?: number) {
    const { messages } = get();
    if (pendingTurn && (!seq || seq === pendingTurn)) return;
    if (seq && seq > 0 && seq <= Number(messages[messages.length - 1]?.id)) return;
    set({ activeSessionId: id, status: 'running', ...turnState(id, true) });
    if (seq) void refresh(id, seq);
    else {
      stopPolling(0);
      schedulePoll(id);
    }
  }

  subscribe('session-state', (data: unknown) => {
    const evt = data as { sessionId: string; state: string; status: string; seq?: number };
    if (!evt.sessionId) return;
    if (evt.state === 'closed') return removeSession(evt.sessionId);
    const running = evt.status === 'running';
    if (evt.sessionId !== get().activeSessionId || get().loadingSession) {
      set({ runningSessions: turnState(evt.sessionId, running).runningSessions });
    } else if (running) {
      start(evt.sessionId, evt.seq);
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

  onBridgeStatusChange(status => {
    if (status !== 'ready') return;
    const { activeSessionId, loadingSession, loadSessions } = get();
    void loadSessions();
    if (activeSessionId && !loadingSession) void refresh(activeSessionId);
  });
  queueMicrotask(() => get().loadSessions());

  async function updateSession(request: Promise<void>) {
    try {
      await request;
      await get().loadSessions();
    } catch (error) {
      useNotificationStore.getState().notify({ kind: 'error', message: String(error) });
    }
  }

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
        const seq = Number(await sendPrompt(id, text, opts?.files, opts?.images)) || -1;
        if (!current) adoptComposerDraft(id);
        if (get().activeSessionId === current) start(id, seq);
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
      if (id && id === get().activeSessionId && (get().messages.length || get().loadingSession)) return;
      apply({ select: id });
      if (id) void refresh(id, 0, get().loadingSession);
    },

    async loadEarlier() {
      const { activeSessionId: id, messages: [first] } = get();
      if (!id || !(Number(first?.id) > 1)) return;
      try {
        const page = await pollMessages(id, undefined, undefined, first.id);
        if (get().activeSessionId === id && get().messages[0] === first && page.messages.length) {
          apply({ earlier: page.messages });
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

    renameSession: (id, title) => updateSession(apiRenameSession(id, title)),
    pinSession: (id, pinned) => updateSession(apiPinSession(id, pinned)),
  };
});
