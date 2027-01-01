import { useState, useRef, useEffect } from 'react';

export function useSmoothReveal(fullText: string, isStreaming: boolean): string {
  const [displayed, setDisplayed] = useState(fullText);
  const target = useRef(fullText);
  const animate = isStreaming && fullText.startsWith(displayed) && fullText.length - displayed.length <= 5000;

  useEffect(() => {
    target.current = fullText;
    if (!animate) setDisplayed(fullText);
  }, [fullText, animate]);

  // New chunks extend the target without restarting the current reveal window.
  const pending = animate && displayed !== fullText;
  useEffect(() => {
    if (!pending) return;
    let start = performance.now();
    let from = displayed.length;
    let last = 0;
    function tick() {
      const now = performance.now();
      const elapsed = now - start;
      const text = target.current;
      const count = text.length - from;
      let end = from + Math.ceil(Math.max(elapsed / 33, count * elapsed / 240));
      if ((text.codePointAt(end - 1) ?? 0) > 0xffff) end++; // Keep surrogate pairs together.
      if (end >= text.length || elapsed - last >= 33) {
        last = elapsed;
        setDisplayed(text.slice(0, end));
        if (end >= text.length) {
          from = text.length;
          start = now;
          last = 0;
        }
      }
      frame = requestAnimationFrame(tick);
    }
    let frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [pending]);

  return animate ? displayed : fullText;
}
