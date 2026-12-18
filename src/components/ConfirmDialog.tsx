import { useEffect, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { tr } from '../i18n';
import './confirm.css';

export interface ConfirmOptions {
  title: string;
  message?: string;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
}

let open = 0;
/** True while a confirm dialog is shown (other key handlers should ignore input). */
export function isConfirmOpen(): boolean { return open > 0; }

let host: HTMLDivElement | null = null;
let root: Root | null = null;

function Dialog({ opts, done }: { opts: ConfirmOptions; done: (ok: boolean) => void }) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    cancelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); done(false); }
      else if (e.key === 'Enter') {
        e.preventDefault(); e.stopImmediatePropagation();
        done(document.activeElement !== cancelRef.current);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [done]);
  return (
    <div className="confirm-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) done(false); }}>
      <div className="confirm-card" role="alertdialog" aria-modal="true">
        <h2>{opts.title}</h2>
        {opts.message && <p>{opts.message}</p>}
        <div className="confirm-actions">
          <button ref={cancelRef} className="confirm-btn" onClick={() => done(false)}>{opts.cancelText ?? tr('confirm.cancel')}</button>
          <button className={'confirm-btn primary' + (opts.danger ? ' danger' : '')} onClick={() => done(true)}>
            {opts.confirmText ?? tr('confirm.ok')}
          </button>
        </div>
      </div>
    </div>
  );
}

export function confirmDialog(opts: ConfirmOptions): Promise<boolean> {
  if (!host) {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  }
  open++;
  return new Promise<boolean>((resolve) => {
    let finished = false;
    const done = (ok: boolean) => {
      if (finished) return;
      finished = true;
      root?.render(null);
      // keep "open" true until the current key event has fully propagated
      setTimeout(() => { open--; }, 0);
      resolve(ok);
    };
    root!.render(<Dialog opts={opts} done={done} />);
  });
}

export function useConfirm(): typeof confirmDialog {
  return confirmDialog;
}
