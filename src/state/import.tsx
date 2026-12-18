import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLibrary } from './library';

export interface ImportState {
  phase: 'idle' | 'preparing' | 'importing' | 'done';
  done: number;
  total: number;
  failed: number;
  added: number;
  placeId: string | null;
}

interface ImportApi {
  state: ImportState;
  /** Queue files for a place (merges into a running import). Also starts the card immediately. */
  importFiles(placeId: string, files: File[]): Promise<void>;
  /** The file picker was opened: show "preparing" if the window regains focus but no `change` follows soon. */
  pickerOpened(): void;
  pickerCancelled(): void;
}

const IDLE: ImportState = { phase: 'idle', done: 0, total: 0, failed: 0, added: 0, placeId: null };
const Ctx = createContext<ImportApi | null>(null);

const FOCUS_GRACE_MS = 200;
const PREPARING_TIMEOUT_MS = 60_000;
const DONE_VISIBLE_MS = 2500;
const CHUNK = 2;

function isImageFile(f: File): boolean {
  return f.type.startsWith('image/') || /\.(heic|heif)$/i.test(f.name);
}

export function ImportProvider({ children }: { children: ReactNode }) {
  const { addPhotos } = useLibrary();
  const addRef = useRef(addPhotos);
  addRef.current = addPhotos;
  const [state, setState] = useState<ImportState>(IDLE);
  const running = useRef(false);
  // Pending files, each tagged with the place it was queued for so switching places mid-import can't misfile them.
  const queue = useRef<{ placeId: string; file: File }[]>([]);
  const doneTimer = useRef<number | undefined>(undefined);
  const prepTimers = useRef<number[]>([]);
  const cleanupFocus = useRef<(() => void) | null>(null);

  const clearPrep = useCallback(() => {
    prepTimers.current.forEach((t) => window.clearTimeout(t));
    prepTimers.current = [];
    cleanupFocus.current?.();
    cleanupFocus.current = null;
  }, []);

  const hidePreparing = useCallback(() => {
    clearPrep();
    setState((s) => (s.phase === 'preparing' ? IDLE : s));
  }, [clearPrep]);

  const pickerOpened = useCallback(() => {
    clearPrep();
    const onFocus = () => {
      window.removeEventListener('focus', onFocus);
      cleanupFocus.current = null;
      // `change` normally fires right after focus returns; only show "preparing" if it is late.
      prepTimers.current.push(window.setTimeout(() => {
        setState((s) => (s.phase === 'idle' || s.phase === 'done' ? { ...IDLE, phase: 'preparing' } : s));
        prepTimers.current.push(window.setTimeout(hidePreparing, PREPARING_TIMEOUT_MS));
      }, FOCUS_GRACE_MS));
    };
    window.addEventListener('focus', onFocus);
    cleanupFocus.current = () => window.removeEventListener('focus', onFocus);
  }, [clearPrep, hidePreparing]);

  const importFiles = useCallback(async (placeId: string, list: File[]) => {
    clearPrep();
    const files = list.filter(isImageFile);
    if (!files.length) { hidePreparing(); return; }
    queue.current.push(...files.map((file) => ({ placeId, file })));
    if (running.current) {
      setState((s) => ({ ...s, total: s.total + files.length }));
      return;
    }
    running.current = true;
    window.clearTimeout(doneTimer.current);
    setState({ phase: 'importing', done: 0, total: files.length, failed: 0, added: 0, placeId });
    let failedAll = 0;
    let addedAll = 0;
    try {
      while (queue.current.length) {
        const pid = queue.current[0].placeId;
        const chunk: File[] = [];
        while (chunk.length < CHUNK && queue.current.length && queue.current[0].placeId === pid) {
          chunk.push(queue.current.shift()!.file);
        }
        setState((s) => ({ ...s, placeId: pid }));
        let reported = 0;
        try {
          const res = await addRef.current(pid, chunk, (ok) => {
            reported++;
            if (!ok) failedAll++; else addedAll++;
            setState((s) => ({ ...s, done: s.done + 1, failed: ok ? s.failed : s.failed + 1, added: ok ? s.added + 1 : s.added }));
          });
          void res;
        } catch (e) {
          console.error('import failed', e);
          const rest = chunk.length - reported;
          if (rest > 0) {
            failedAll += rest;
            setState((s) => ({ ...s, done: s.done + rest, failed: s.failed + rest }));
          }
        }
      }
    } finally {
      running.current = false;
      setState((s) => ({ ...s, phase: 'done', done: s.total }));
      doneTimer.current = window.setTimeout(() => setState((s) => (s.phase === 'done' ? IDLE : s)), DONE_VISIBLE_MS);
    }
  }, [clearPrep, hidePreparing]);

  useEffect(() => () => { window.clearTimeout(doneTimer.current); clearPrep(); }, [clearPrep]);

  const api = useMemo<ImportApi>(() => ({ state, importFiles, pickerOpened, pickerCancelled: hidePreparing }), [state, importFiles, pickerOpened, hidePreparing]);
  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

export function useImport(): ImportApi {
  const v = useContext(Ctx);
  if (!v) throw new Error('useImport must be used within ImportProvider');
  return v;
}
