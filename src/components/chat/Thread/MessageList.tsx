import { useI18n } from '../../../i18n';
import { useChatStore } from '../../../stores/chat';
import { memo, useMemo, useRef, useLayoutEffect, useEffect, useCallback, useState } from 'react';
import type { Message } from '../../../services/chat';
import { buildThreadGroups, firstVisibleGroup } from '../../../lib/thread-grouping';
import { TurnPair } from './TurnPair';
import { UserMessage } from './UserMessage';
import { InlineError } from './InlineError';

interface Props {
  messages: Message[];
  budgetMultiplier: number;
  onShowEarlier: () => void;
  scrollRef: React.RefObject<HTMLDivElement>;
}

export const MessageList = memo(function MessageList({
  messages,
  budgetMultiplier,
  onShowEarlier,
  scrollRef,
}: Props) {
  const partial = useChatStore(s => s.partial);
  const groups = useMemo(() => buildThreadGroups(messages), [messages]);
  const { lang } = useI18n();
  const [loading, setLoading] = useState(false);
  // Only a new history page or an explicit expansion changes the visible boundary.
  const hiddenCount = useMemo(() => firstVisibleGroup(groups, budgetMultiplier),
    [messages[0]?.id, budgetMultiplier]);
  const visibleGroups = groups.slice(hiddenCount);
  const hasEarlier = hiddenCount > 0 || Number(messages[0]?.id) > 1;
  const button = useRef<HTMLButtonElement>(null);
  const anchor = useRef<{ el: Element; top: number } | null>(null);

  const handleShowEarlier = useCallback(async () => {
    const el = button.current?.nextElementSibling;
    if (!el || loading) return;
    anchor.current = { el, top: el.getBoundingClientRect().top };
    onShowEarlier();
    if (!hiddenCount) {
      setLoading(true);
      await useChatStore.getState().loadEarlier();
      setLoading(false);
    }
  }, [hiddenCount, loading, onShowEarlier]);

  const first = visibleGroups[0];
  useLayoutEffect(() => {
    const a = anchor.current;
    if (a?.el.isConnected && scrollRef.current) {
      scrollRef.current.scrollTop += a.el.getBoundingClientRect().top - a.top;
    }
    anchor.current = null;
  }, [first?.kind === 'turn' ? first.assistantMsg.id : first?.msg.id, scrollRef]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !hasEarlier || loading) return;
    let last = el.scrollTop;
    const scroll = () => {
      if (el.scrollTop < last && el.scrollTop < 64) void handleShowEarlier();
      last = el.scrollTop;
    };
    el.addEventListener('scroll', scroll);
    return () => el.removeEventListener('scroll', scroll);
  }, [scrollRef, handleShowEarlier, hasEarlier, loading]);

  if (messages.length === 0) {
    return (
      <div data-slot="thread-empty">
        <p>Send a message to begin.</p>
      </div>
    );
  }

  return (
    <>
      {hasEarlier && (
        <button ref={button} data-slot="show-earlier-btn" disabled={loading} onClick={handleShowEarlier}>
          {loading ? '…' : lang === 'zh' ? '加载更早的消息' : 'Show earlier messages'}
        </button>
      )}
      {visibleGroups.map((group, i) => {
        if (group.kind === 'turn') {
          return <TurnPair key={group.assistantMsg.id} userMsg={group.userMsg} assistantMsg={group.assistantMsg} isStreaming={false} />;
        }
        if (partial && i === visibleGroups.length - 1 && group.msg.role === 'user') {
          return <TurnPair key={group.msg.id} userMsg={group.msg} assistantMsg={partial} isStreaming />;
        }
        if (group.msg.role === 'user') {
          return (
            <div key={group.msg.id} data-slot="aui_turn-pair">
              <UserMessage content={group.msg.content} msgId={group.msg.id} images={group.msg.images} files={group.msg.files} />
            </div>
          );
        }
        if (group.msg.role === 'error') {
          return <InlineError key={group.msg.id} error={group.msg.content} msgId={group.msg.id} />;
        }
        return (
          <div key={group.msg.id} data-slot="standalone-message" data-status={group.msg.status}>
            {group.msg.content}
          </div>
        );
      })}
    </>
  );
});
