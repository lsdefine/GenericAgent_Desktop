import { useI18n } from '../../../i18n';
import { useChatStore } from '../../../stores/chat';

export function usePlaceholder() {
  const { t } = useI18n();
  const activeSessionId = useChatStore((s) => s.activeSessionId);
  const last = useChatStore(s => s.partial ?? s.messages[s.messages.length - 1]);
  const model = useChatStore(s => s.model?.llmNo);
  const turn = last?.role === 'assistant' && last.status === 'completed' ? last.id : null;

  const turnStartedAt = useChatStore(s => s.turnStartedAt);
  return { text: t('composer.placeholder'), sid: activeSessionId, turn, model, last, turnStartedAt };
}
