import { Component, createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { isTauri, tauriInvoke } from '../../utils/tauri';

type Renderer = (props: Record<string, unknown>) => ReactNode;
export interface Presentation { chatLayout: Renderer; assistantMessage: Renderer; userMessage: Renderer; composerLayout?: Renderer; question?: Renderer }
export const PresentationContext = createContext<Presentation | null>(null);
export function usePresentation() {
  const view = useContext(PresentationContext);
  if (!view) throw new Error('Missing desktop chat presentation');
  return view;
}

let cached: { js: string; view: Presentation; css: string } | undefined;
async function load() {
  const [js, css] = isTauri() ? await tauriInvoke<[string, string]>('read_chat_view') :
    await Promise.all(['chat-view.js', 'chat.css'].map(async name => {
      const response = await fetch(`/__ga_chat/${name}`, { cache: 'no-store' });
      if (!response.ok) throw new Error(`${name}: ${response.status}`);
      return response.text();
    }));
  if (cached?.js === js && cached.css === css) return cached;
  const url = URL.createObjectURL(new Blob([js], {type: 'text/javascript'}));
  try {
    const view = await import(/* @vite-ignore */ url) as Presentation;
    for (const key of ['chatLayout','assistantMessage','userMessage'] as const)
      if (typeof view[key] !== 'function') throw new Error(`Missing export: ${key}`);
    return cached = { js, view, css };
  } finally { URL.revokeObjectURL(url); }
}

class RenderBoundary extends Component<{children: ReactNode}, {error: string}> {
  state = { error: '' };
  static getDerivedStateFromError(e: unknown) { return {error: String(e)}; }
  render() { return this.state.error ? <pre role="alert">chat-view.js: {this.state.error}</pre> : this.props.children; }
}

export function PresentationHost({ sessionId, children }: {sessionId: string | null | undefined; children: ReactNode}) {
  const [result, setResult] = useState<Awaited<ReturnType<typeof load>>>();
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    load().then(value => { if (active) { setResult(value); setError(''); } }, e => { if (active) setError(String(e)); });
    return () => { active = false; };
  }, [sessionId]);
  if (error) return <pre role="alert">frontends/desktop/chat-view.js / chat.css: {error}</pre>;
  if (!result) return null;
  return <PresentationContext.Provider value={result.view}><style data-ga-chat-css>{result.css}</style>
    <RenderBoundary key={sessionId}>{children}</RenderBoundary></PresentationContext.Provider>;
}
