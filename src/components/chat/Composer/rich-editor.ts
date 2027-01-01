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
      if (node.dataset.refText) {
        text += node.dataset.refText;
      } else if (node.tagName === 'BR') {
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
      if (child.dataset.refText) continue;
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

export function placeCaretAt(el: HTMLElement, offset: number): void {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let pos = 0;
  let node: Text | null = null;
  while (walker.nextNode()) {
    node = walker.currentNode as Text;
    const len = node.textContent?.length || 0;
    if (pos + len >= offset) {
      const range = document.createRange();
      range.setStart(node, offset - pos);
      range.collapse(true);
      const sel = window.getSelection();
      if (sel) { sel.removeAllRanges(); sel.addRange(range); }
      return;
    }
    pos += len;
  }
  placeCaretEnd(el);
}

export function getCaretOffset(el: HTMLElement): number {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return 0;
  const range = sel.getRangeAt(0).cloneRange();
  range.selectNodeContents(el);
  range.setEnd(sel.getRangeAt(0).startContainer, sel.getRangeAt(0).startOffset);
  return range.toString().length;
}

// ═══ Skill Chip ═══

export function skillChipElement(id: string, prompt: string): HTMLSpanElement {
  const chip = document.createElement('span');
  chip.contentEditable = 'false';
  chip.dataset.refText = prompt;
  chip.dataset.skillId = id;
  chip.className = 'skill-chip';
  chip.textContent = `/${id}`;
  return chip;
}

export function replaceWithSkillChip(el: HTMLElement, id: string, prompt: string): void {
  el.textContent = '';
  const chip = skillChipElement(id, prompt);
  el.appendChild(chip);
  const space = document.createTextNode(' ');
  el.appendChild(space);
  placeCaretEnd(el);
}
