import { createElement as h, useCallback, useRef } from 'react';
import { useChatStore, type SendOptions } from '../../stores/chat';
import { useBridgeStatus } from '../../hooks/useBridgeStatus';
import { useI18n } from '../../i18n';
import { Thread } from './Thread';
import { Composer } from './Composer';
import { ModelSelector } from './Composer/ModelSelector';
import { EmptyState } from './EmptyState';
import type { SkillDef } from './Composer/skills';
import type { RichEditorHandle } from './Composer/RichEditorInput';
import { getComposerDraft } from '../../stores/composerDrafts';
import { PresentationHost, usePresentation } from './presentation';

export function ChatView() {
  const id = useChatStore(s => s.activeSessionId);
  return <PresentationHost sessionId={id}><ChatBody /></PresentationHost>;
}

function ChatBody() {
  const view = usePresentation();
  const { t } = useI18n();
  const bridgeStatus = useBridgeStatus();
  const activeSessionId = useChatStore((s) => s.activeSessionId);
  const status = useChatStore((s) => s.status);
  const loading = useChatStore((s) => s.loadingSession);
  const messages = useChatStore((s) => s.messages);
  const sendMessage = useChatStore((s) => s.sendMessage);
  const cancel = useChatStore((s) => s.cancel);
  const composerEditorRef = useRef<RichEditorHandle>(null);

  const handleSend = useCallback(
    (text: string, opts?: SendOptions) => {
      return sendMessage(text, opts);
    },
    [sendMessage],
  );

  const handlePresetClick = useCallback((skill: SkillDef) => {
    composerEditorRef.current?.setSkillChip(skill.id, skill.prompt);
    composerEditorRef.current?.focus();
  }, []);

  const isEmpty = messages.length === 0 && status === 'idle';
  const showOffline = isEmpty && bridgeStatus !== 'ready';

  return view.chatLayout({ h, empty: isEmpty, body: loading ? (
        <div className="ga-chat-offline" role="status">正在恢复会话…</div>
      ) : showOffline ? (
        <div className="ga-chat-offline">
          <span>{bridgeStatus === 'connecting' ? t('bridge.connecting') : t('bridge.offline')}</span>
        </div>
      ) : isEmpty ? (
        <EmptyState onPresetClick={handlePresetClick} />
      ) : (
        <Thread />
      ), composer: <Composer
        key={activeSessionId ?? "new"}
        draft={getComposerDraft(activeSessionId)}
        onSend={handleSend}
        onStop={cancel}
        disabled={loading}
        isGenerating={status === 'running'}
        editorRef={composerEditorRef}
        modelSelector={<ModelSelector />}
      />
  });
}
