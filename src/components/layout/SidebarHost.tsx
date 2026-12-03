import * as React from 'react';
import { Dropdown, Input, Modal } from '@douyinfe/semi-ui';
import { IconSearchStroked } from '@douyinfe/semi-icons';
import { Codicon } from '../../lib/icons';
import { useI18n } from '../../i18n';
import { isTauri, tauriInvoke } from '../../utils/tauri';
import { useAppStore, type PageId } from '../../stores/app';
import { useChatStore } from '../../stores/chat';
import { useSettingsStore } from '../../stores/settings';
import { LeftSidebar } from './LeftSidebar';
import legacyCss from './legacy-sidebar.css?inline';

const runtime = { h: React.createElement, Fragment: React.Fragment, useState: React.useState,
  useEffect: React.useEffect, useRef: React.useRef, useCallback: React.useCallback,
  Input, IconSearchStroked, Codicon, Dropdown, Modal };
const actions = {
  navigate: (page: PageId) => useAppStore.getState().setPage(page),
  openSettings: () => useSettingsStore.getState().open(),
  newSession() { void useChatStore.getState().newSession(); actions.navigate('chat'); },
  selectSession(id: string) { useChatStore.getState().setActiveSession(id); actions.navigate('chat'); },
  renameSession: (id: string, title: string) => useChatStore.getState().renameSession(id, title),
  deleteSession: (id: string) => useChatStore.getState().deleteSession(id),
  pinSession: (id: string, pinned: boolean) => useChatStore.getState().pinSession(id, pinned),
};
function useSurfaceProps(module: SidebarModule | null) {
  const sessions = useChatStore(s => s.sessions);
  const activeSessionId = useChatStore(s => s.activeSessionId);
  const runningSessions = useChatStore(s => s.runningSessions);
  const activePage = useAppStore(s => s.activePage);
  const externalPage = useAppStore(s => s.externalPage);
  return { runtime, ...useI18n(), state: { sessions, activeSessionId, runningSessions, activePage, externalPage },
    actions: { ...actions, openPage(id: string, params?: unknown) {
      if (module?.pages && Object.prototype.hasOwnProperty.call(module.pages, id)) useAppStore.getState().openExternalPage(id, params);
    } }, params: externalPage?.params };
}
type Surface = React.ComponentType<ReturnType<typeof useSurfaceProps>>;
type SidebarModule = { apiVersion: 1; Sidebar: Surface; pages?: Record<string, Surface> };
type Loaded = { module: SidebarModule; css: string };
export async function loadSidebar(): Promise<Loaded | null> {
  let pair: [string, string] | null;
  if (isTauri()) pair = await tauriInvoke('read_sidebar_view');
  else {
    const read = (name: string) => fetch(`/__ga_chat/${name}`, { cache: 'no-store' });
    const js = await read('sidebar.js');
    if (js.status === 404) return null;
    if (!js.ok) throw Error(`sidebar.js: ${js.status}`);
    const css = await read('sidebar.css');
    if (!css.ok) throw Error(`sidebar.css: ${css.status}`);
    pair = [await js.text(), await css.text()];
  }
  if (!pair) return null;
  const url = URL.createObjectURL(new Blob([pair[0]], { type: 'text/javascript' }));
  try {
    const module = await import(/* @vite-ignore */ url) as SidebarModule;
    if (module.apiVersion !== 1 || typeof module.Sidebar !== 'function' || (module.pages !== undefined &&
      (!module.pages || typeof module.pages !== 'object' || Array.isArray(module.pages) ||
        Object.values(module.pages).some(page => typeof page !== 'function')))) throw Error('Invalid sidebar v1 module');
    return { module, css: pair[1] };
  } finally { URL.revokeObjectURL(url); }
}
const Context = React.createContext<{ loaded: Loaded | null; revision: number }>({ loaded: null, revision: 0 });
const reloadEvent = 'ga:reload-sidebar';
export function SidebarHost({ children }: { children: React.ReactNode }) {
  const [revision, reload] = React.useReducer((r: number) => r + 1, 0);
  const [loaded, setLoaded] = React.useState<Loaded | null>(null);
  React.useEffect(() => {
    function key(e: KeyboardEvent) {
      if (!e.repeat && (e.ctrlKey || e.metaKey) && e.altKey && e.code === 'KeyR') { e.preventDefault(); reload(); }
    }
    window.addEventListener(reloadEvent, reload); window.addEventListener('keydown', key);
    return () => { window.removeEventListener(reloadEvent, reload); window.removeEventListener('keydown', key); };
  }, []);
  React.useEffect(() => {
    let current = true;
    loadSidebar().then(value => { if (current) setLoaded(value); }, error => {
      if (current) { console.warn('External sidebar unavailable; using built-in navigation:', error); setLoaded(null); }
    });
    return () => { current = false; };
  }, [revision]);
  return <Context.Provider value={{ loaded, revision }}>{loaded && <style data-ga-sidebar-css>{loaded.css}</style>}{children}</Context.Provider>;
}
class Boundary extends React.Component<{ children: React.ReactNode; fallback: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error) { console.warn('External desktop UI failed:', error); }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}
function Legacy() { return <><style>{legacyCss}</style><LeftSidebar /></>; }
export function ProjectSidebar() {
  const { loaded, revision } = React.useContext(Context);
  const props = useSurfaceProps(loaded?.module ?? null);
  if (!loaded) return <Legacy />;
  const Sidebar = loaded.module.Sidebar;
  return <Boundary key={revision} fallback={<Legacy />}><Sidebar {...props} /></Boundary>;
}
export function ProjectPage() {
  const { loaded, revision } = React.useContext(Context);
  const props = useSurfaceProps(loaded?.module ?? null);
  const id = props.state.externalPage?.id;
  const pages = loaded?.module.pages;
  const Page = id && pages && Object.prototype.hasOwnProperty.call(pages, id) ? pages[id] : null;
  const back = <button type="button" onClick={() => actions.navigate('chat')}>{props.t('nav.chat')}</button>;
  return Page ? <Boundary key={`${revision}:${id}`} fallback={back}><Page {...props} /></Boundary> : back;
}
