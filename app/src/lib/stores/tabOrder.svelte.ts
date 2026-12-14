import * as actions from './coreActions';
import type { PageId } from './coreLogic';
import {
  applyTabOrder,
  closeTabInList,
  loadTabOrder,
  openTabInList,
  reorderTabs,
  saveTabOrder,
  tabOrderStorageKey,
  type TabRef
} from './tabLogic';

function storageHandle(): Storage | null {
  return typeof localStorage !== 'undefined' ? localStorage : null;
}

function windowId(): string {
  return typeof window !== 'undefined' ? window.name || 'main' : 'main';
}

export function openTabWithOrder(tabs: TabRef[], ref: TabRef): TabRef[] {
  const next = openTabInList(tabs, ref);
  return applyTabOrder(next, loadTabOrder(storageHandle(), tabOrderStorageKey(windowId())));
}

export function reorderAndSaveTabs(tabs: TabRef[], fromIndex: number, toIndex: number): TabRef[] {
  const next = reorderTabs(tabs, fromIndex, toIndex);
  if (next !== tabs) {
    saveTabOrder(storageHandle(), tabOrderStorageKey(windowId()), next);
  }
  return next;
}

export interface TabStoreTarget {
  openTabs: TabRef[];
  activeTab: TabRef | null;
  activeOrchId: number | null;
  shellOrchByPane: Record<number, number>;
  page: PageId;
  onOpenPending: ((id: number) => void) | null;
  openOrchestrator: (orchId: number) => void;
  openWorker: (workerId: number) => void;
  openShell: (paneId: number) => void;
}

export function closeTabAction(
  store: TabStoreTarget,
  ref: TabRef,
  activeOverride?: TabRef | null
): void {
  const active = activeOverride !== undefined ? activeOverride : store.activeTab;
  const res = closeTabInList(store.openTabs, ref, active);
  store.openTabs = res.tabs;
  if (ref.kind === 'shell') {
    const { [ref.id]: _, ...rest } = store.shellOrchByPane;
    store.shellOrchByPane = rest;
    void actions.killPane(ref.id).catch(() => {});
  }
  const next = res.nextActive;
  if (next?.kind === 'orch') store.openOrchestrator(next.id);
  else if (next?.kind === 'worker') store.openWorker(next.id);
  else if (next?.kind === 'pending') store.onOpenPending?.(next.id);
  else if (next) store.openShell(next.id);
  else if (store.activeOrchId != null) store.openOrchestrator(store.activeOrchId);
  else store.page = 'home';
}
