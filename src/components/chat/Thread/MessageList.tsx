import { memo, useMemo, useRef, useLayoutEffect } from 'react';
import type { Message } from '../../../services/chat';
import { buildThreadGroups, firstVisibleGroup } from '../../../lib/thread-grouping';
import { TurnPair } from './TurnPair';
import { UserMessage } from './UserMessage';
import { InlineError } from './InlineError';

interface Props {
  messages: Message[];
  isRunning: boolean;
  budgetMultiplier: number;
  onShowEarlier: () => void;
  scrollRef: React.RefObject<HTMLDivElement>;
}

export const MessageList = memo(function MessageList({
  messages,
  isRunning,
  budgetMultiplier,
  onShowEarlier,
  scrollRef,
}: Props) {
  const groups = useMemo(() => buildThreadGroups(messages), [messages]);
  const savedDistanceRef = useRef<number | null>(null);

  const hiddenCount = firstVisibleGroup(groups, budgetMultiplier);
  const visibleGroups = groups.slice(hiddenCount);

  // Scroll position restore after expanding earlier messages
  useLayoutEffect(() => {
    if (savedDistanceRef.current !== null && scrollRef?.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight - savedDistanceRef.current;
      savedDistanceRef.current = null;
    }
  });

  const handleShowEarlier = () => {
    const viewport = scrollRef?.current;
    if (viewport) {
      savedDistanceRef.current = viewport.scrollHeight - viewport.scrollTop;
    }
    onShowEarlier();
  };

  if (messages.length === 0) {
    return (
      <div data-slot="thread-empty">
        <p>Send a message to begin.</p>
      </div>
    );
  }

  return (
    <>
      {hiddenCount > 0 && (
        <button data-slot="show-earlier-btn" onClick={handleShowEarlier}>
          Show {hiddenCount} earlier messages
        </button>
      )}
      {visibleGroups.map((group, i) => {
        if (group.kind === 'turn') {
          return (
            <TurnPair
              key={group.assistantMsg.id}
              userMsg={group.userMsg}
              assistantMsg={group.assistantMsg}
              isStreaming={isRunning && i === visibleGroups.length - 1}
            />
          );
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
