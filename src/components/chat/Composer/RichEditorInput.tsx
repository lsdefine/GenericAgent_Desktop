import { useRef, useCallback, useEffect, useImperativeHandle, forwardRef } from 'react';
import { composerPlainText, normalizeComposerDom, placeCaretEnd } from './rich-editor';

export interface RichEditorHandle {
  focus: () => void;
  clear: () => void;
  getText: () => string;
  setText: (text: string) => void;
  getElement: () => HTMLDivElement | null;
}

interface Props {
  placeholder: string;
  disabled: boolean;
  onInput: (plainText: string) => void;
  onKeyDown: (e: React.KeyboardEvent) => void;
  onPasteFiles?: (files: File[]) => void;
}

export const RichEditorInput = forwardRef<RichEditorHandle, Props>(function RichEditorInput(
  { placeholder, disabled, onInput, onKeyDown, onPasteFiles },
  ref,
) {
  const editorRef = useRef<HTMLDivElement>(null);
  const isComposingRef = useRef(false);

  useImperativeHandle(ref, () => ({
    focus() {
      editorRef.current?.focus();
    },
    clear() {
      if (editorRef.current) editorRef.current.textContent = '';
    },
    getText: () => editorRef.current ? composerPlainText(editorRef.current) : '',
    setText(text: string) {
      const el = editorRef.current;
      if (!el) return;
      el.textContent = text;
      placeCaretEnd(el);
      onInput(text);
    },
    getElement() {
      return editorRef.current;
    },
  }));

  const handleInput = useCallback(() => {
    const el = editorRef.current;
    if (isComposingRef.current || !el) return;
    normalizeComposerDom(el);
    onInput(composerPlainText(el));
  }, [onInput]);

  const handleCompositionStart = useCallback(() => {
    isComposingRef.current = true;
  }, []);

  const handleCompositionEnd = useCallback(() => {
    isComposingRef.current = false;
    handleInput();
  }, [handleInput]);

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (isComposingRef.current || e.nativeEvent.isComposing || e.keyCode === 229) return;
    onKeyDown(e);
  }, [onKeyDown]);

  const handlePaste = useCallback((e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;

    // Check for images
    const imageFiles: File[] = [];
    for (const item of Array.from(items)) {
      if (item.type.startsWith('image/') && item.type !== 'image/svg+xml') {
        const file = item.getAsFile();
        if (file) imageFiles.push(file);
      }
    }
    if (imageFiles.length > 0) {
      e.preventDefault();
      onPasteFiles?.(imageFiles);
      return;
    }

    // For text, paste as plain text only
    const text = e.clipboardData.getData('text/plain');
    if (text) {
      e.preventDefault();
      document.execCommand('insertText', false, text);
    }
  }, [onPasteFiles]);

  // Auto-resize via measured height
  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      const height = entries[0]?.borderBoxSize?.[0]?.blockSize ?? el.offsetHeight;
      el.style.setProperty('--editor-scroll-height', `${height}px`);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={editorRef}
      data-slot="composer-rich-input"
      contentEditable={!disabled}
      role="textbox"
      aria-multiline="true"
      aria-placeholder={placeholder}
      data-placeholder={placeholder}
      suppressContentEditableWarning
      onInput={handleInput}
      onKeyDown={handleKeyDown}
      onCompositionStart={handleCompositionStart}
      onCompositionEnd={handleCompositionEnd}
      onPaste={handlePaste}
    />
  );
});
