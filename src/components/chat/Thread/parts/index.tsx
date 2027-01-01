import { createElement as h, memo } from 'react';
import type { ParsedSegment } from '../../agentProtocol';
import { MarkdownPart } from './MarkdownPart';
import { ThinkingPart } from './ThinkingPart';
import { ToolPart } from './ToolPart';
import { ResultPart } from './ResultPart';
import { SummaryPart } from './SummaryPart';
import { useStore } from 'zustand';
import { useChatStore } from '../../../../stores/chat';
import { getComposerDraft } from '../../../../stores/composerDrafts';
import { usePresentation } from '../../presentation';

function Question({ segment, messageId }: { segment: ParsedSegment; messageId: string }) {
  const render = usePresentation().question;
  const current = useChatStore(s => s.status === 'idle' && s.messages[s.messages.length - 1]?.id === messageId);
  const draft = getComposerDraft(useChatStore(s => s.activeSessionId));
  const sending = useStore(draft, s => s.sending);
  const send = useChatStore(s => s.sendMessage);
  return render ? render({ h, ...segment, current, draft, sending, send }) : <div>{segment.content}</div>;
}

interface Props {
  segments: ParsedSegment[];
  isStreaming: boolean;
  messageId?: string;
}

export const MessageParts = memo(function MessageParts({ segments, isStreaming, messageId = '' }: Props) {
  if (segments.length === 0) return null;

  // Stale part fallback: when message is settled, force inFlight to false
  const resolvedSegments = isStreaming ? segments : segments.map(seg =>
    seg.inFlight ? { ...seg, inFlight: false } : seg
  );

  return (
    <div data-slot="aui_assistant-message-content">
      {resolvedSegments.map((seg, i) => {
        const segKey = `${messageId}-${i}`;
        switch (seg.type) {
          case 'prose':
            return <MarkdownPart key={i} content={seg.content} isStreaming={isStreaming && i === resolvedSegments.length - 1} />;
          case 'thinking':
            return <ThinkingPart key={i} content={seg.content} isStreaming={!!seg.inFlight || isStreaming} />;
          case 'tool':
            return <ToolPart key={i} name={seg.label || 'tool'} content={seg.content} inFlight={!!seg.inFlight} segmentKey={segKey} isStreaming={isStreaming} />;
          case 'result':
            return <ResultPart key={i} content={seg.content} inFlight={!!seg.inFlight} segmentKey={segKey} isStreaming={isStreaming} />;
          case 'summary':
            return <SummaryPart key={i} content={seg.content} />;
          case 'approval':
            return <Question key={i} segment={seg} messageId={messageId} />;
          default:
            return null;
        }
      })}
    </div>
  );
});
