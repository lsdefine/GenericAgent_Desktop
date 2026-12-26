import { useRef, useMemo } from 'react';
import { useI18n } from '../../../i18n';
import { useChatStore } from '../../../stores/chat';

const NEW_COUNT = 7;
const FOLLOWUP_COUNT = 5;

function pickRandom(max: number): number {
  return Math.floor(Math.random() * max);
}

export function usePlaceholder() {
  const { t } = useI18n();
  const activeSessionId = useChatStore((s) => s.activeSessionId);
  const last = useChatStore(s => s.messages[s.messages.length - 1]);
  const model = useChatStore(s => s.model?.llmNo);
  const turn = last?.role === 'assistant' && last.status === 'completed' ? last.id : null;
  const hasMessages = !!last;

  const rolledRef = useRef<{ sessionId: string | null; index: number; wasNew: boolean }>({
    sessionId: null,
    index: pickRandom(NEW_COUNT),
    wasNew: true,
  });

  const text = useMemo(() => {
    const prev = rolledRef.current;

    if (prev.sessionId !== activeSessionId) {
      const isNew = !hasMessages;
      const count = isNew ? NEW_COUNT : FOLLOWUP_COUNT;
      const index = pickRandom(count);
      rolledRef.current = { sessionId: activeSessionId, index, wasNew: isNew };
      const pool = isNew ? 'new' : 'followUp';
      return t(`composer.placeholder.${pool}.${index}`);
    }

    const pool = prev.wasNew ? 'new' : 'followUp';
    return t(`composer.placeholder.${pool}.${prev.index}`);
  }, [activeSessionId, hasMessages, t]);

  const turnStartedAt = useChatStore(s => s.turnStartedAt);
  return { text, sid: activeSessionId, turn, model, last, turnStartedAt };
}
