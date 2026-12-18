import type { Store } from './Store';
import { TauriStore } from './TauriStore';
import { BrowserStore } from './BrowserStore';

export type { Store } from './Store';

let instance: Store | null = null;

export function getStore(): Store {
  if (!instance) {
    instance = '__TAURI_INTERNALS__' in window ? new TauriStore() : new BrowserStore();
  }
  return instance;
}
