import { create } from 'zustand';

export type PageId = 'chat' | 'services' | 'collab' | 'token';

interface AppState {
  activePage: PageId | 'external';
  externalPage: { id: string; params?: unknown } | null;
  openExternalPage: (id: string, params?: unknown) => void;
  sidebarCollapsed: boolean;
  servicesTab: string;
  setPage: (page: PageId) => void;
  setServicesTab: (tab: string) => void;
  toggleSidebar: () => void;
}

export const useAppStore = create<AppState>((set) => ({
  activePage: 'chat',
  externalPage: null,
  openExternalPage: (id, params) => set({ activePage: 'external', externalPage: { id, params } }),
  sidebarCollapsed: false,
  servicesTab: 'channels',

  setPage: (page) => set({ activePage: page, externalPage: null }),
  setServicesTab: (tab) => set({ servicesTab: tab }),
  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
}));

// Legacy interop: listen for ga:go-page CustomEvent from vanilla app.js
if (typeof window !== 'undefined') {
  window.addEventListener('ga:go-page', ((e: CustomEvent<{ page: PageId }>) => {
    useAppStore.getState().setPage(e.detail.page);
  }) as EventListener);
}
