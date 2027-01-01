/**
 * Composer Rich Editor — DOM utilities for contentEditable input.
 * Not a React component. Pure DOM manipulation functions.
 */

// ═══ DOM → PlainText round-trip ═══

export function composerPlainText(el: HTMLElement): string {
  let text = '';
  for (const node of el.childNodes) {
    if (node.nodeType === Node.TEXT_NODE) {
      text += node.textContent || '';
    } else if (node instanceof HTMLElement) {
      if (node.tagName === 'BR') {
        text += '\n';
      } else {
        const inner = composerPlainText(node);
        if (inner) text += '\n' + inner;
      }
    }
  }
  return text;
}

// ═══ DOM Normalization ═══

export function normalizeComposerDom(el: HTMLElement): void {
  const children = Array.from(el.childNodes);
  for (const child of children) {
    if (child instanceof HTMLElement) {
      if (child.tagName === 'BR') continue;
      // Unwrap browser-inserted divs/paragraphs: move their children up
      if (child.tagName === 'DIV' || child.tagName === 'P') {
        const br = document.createElement('br');
        el.insertBefore(br, child);
        while (child.firstChild) {
          el.insertBefore(child.firstChild, child);
        }
        el.removeChild(child);
      }
    }
  }
  // Merge adjacent text nodes
  el.normalize();
}

// ═══ Caret Utils ═══

export function placeCaretEnd(el: HTMLElement): void {
  const range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(false);
  const sel = window.getSelection();
  if (sel) {
    sel.removeAllRanges();
    sel.addRange(range);
  }
}
