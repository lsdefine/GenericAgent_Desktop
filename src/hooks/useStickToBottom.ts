import { useRef, useState, useCallback, useLayoutEffect } from 'react';

const BOTTOM_THRESHOLD = 64;

export function useStickToBottom(sessionKey?: string | null, turnKey?: string) {
  const scrollRef = useRef<HTMLDivElement>(null!);
  const [isAtBottom, setIsAtBottom] = useState(true);
  const stickingRef = useRef(true);

  const scrollToBottom = useCallback((behavior: 'instant' | 'smooth' = 'instant') => {
    const el = scrollRef.current;
    if (!el) return;
    if (behavior === 'smooth') el.scrollTo({ top: el.scrollHeight, behavior });
    else el.scrollTop = el.scrollHeight;
    stickingRef.current = true;
    setIsAtBottom(true);
  }, []);

  const stopScroll = useCallback(() => { stickingRef.current = false; }, []);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (sessionKey) scrollToBottom();

    let lastTop = el.scrollTop;
    const onScroll = () => {
      const top = el.scrollTop;
      const up = top < lastTop;
      lastTop = top;
      // Downward frames of a smooth jump must not cancel following.
      if (stickingRef.current && !up) return;
      stickingRef.current = el.scrollHeight - top - el.clientHeight <= BOTTOM_THRESHOLD;
      setIsAtBottom(stickingRef.current);
    };
    let frame: number | undefined;
    const follow = () => {
      if (!stickingRef.current || frame !== undefined) return;
      frame = requestAnimationFrame(() => {
        frame = undefined;
        if (stickingRef.current) {
          el.scrollTop = el.scrollHeight;
          lastTop = el.scrollTop;
        }
      });
    };
    const observer = new MutationObserver(follow);
    observer.observe(el, { childList: true, subtree: true, characterData: true });
    const resize = new ResizeObserver(follow);
    resize.observe(el);
    if (sessionKey && el.firstElementChild) resize.observe(el.firstElementChild);
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      el.removeEventListener('scroll', onScroll);
      observer.disconnect();
      resize.disconnect();
      if (frame !== undefined) cancelAnimationFrame(frame);
    };
  }, [sessionKey, turnKey, scrollToBottom]);

  return { scrollRef, isAtBottom, scrollToBottom, stopScroll };
}
