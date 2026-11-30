import { Fragment, createElement as h, memo, useRef, useState, useLayoutEffect } from 'react';
import { matchSkillPrefix } from '../Composer/skills';
import { BRIDGE_BASE } from '../../../services/constants';

import { usePresentation } from '../presentation';

interface Props {
  content: string;
  msgId?: string;
  images?: { name: string; path: string }[];
  files?: { name: string; path: string; size?: number }[];
}

export const UserMessage = memo(function UserMessage({ content, msgId, images, files }: Props) {
  const view = usePresentation();
  const textRef = useRef<HTMLDivElement>(null);
  const [clamped, setClamped] = useState(false);

  useLayoutEffect(() => {
    const el = textRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      setClamped(el.scrollHeight > el.clientHeight + 2);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return view.userMessage({ h, Fragment, content, msgId, images, files, skill: matchSkillPrefix(content),
    textRef, clamped, imageUrl: (path: string) => path.startsWith('data:') ? path : `${BRIDGE_BASE}/upload/raw?path=${encodeURIComponent(path)}` });
});
