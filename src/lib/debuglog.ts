// Diagnostic event log for QA builds only (VITE_DEBUG_LOG=1). Appends to $APPDATA/debug.log.
import { bus } from './globe-bus';

const lines: string[] = [];
const t0 = performance.now();

function desc(t: EventTarget | null): string {
  if (!(t instanceof Element)) return String(t && (t as object).constructor?.name);
  const cls = typeof t.className === 'string' ? t.className : (t.className as SVGAnimatedString)?.baseVal;
  return `${t.tagName.toLowerCase()}${t.id ? '#' + t.id : ''}${cls ? '.' + cls.trim().split(/\s+/).slice(0, 3).join('.') : ''}`;
}

export function dlog(...parts: unknown[]) {
  const s = parts.map((p) => (typeof p === 'string' ? p : JSON.stringify(p))).join(' ');
  lines.push(`${((performance.now() - t0) / 1000).toFixed(2)} ${s}`);
}

function mapState() {
  const m = bus.map;
  if (!m) return 'no-map';
  const p = m.getPadding();
  return {
    z: +m.getZoom().toFixed(2),
    moving: m.isMoving(),
    dragPan: m.dragPan.isEnabled(),
    active: m.dragPan.isActive(),
    pad: [p.left, p.right],
    body: document.body.className,
  };
}

export function initDebugLog() {
  if (import.meta.env.VITE_DEBUG_LOG !== '1') return;
  dlog('=== start', navigator.userAgent);
  addEventListener('error', (e) => dlog('ERROR', e.message, e.filename, e.lineno));
  addEventListener('unhandledrejection', (e) => dlog('REJECT', String((e.reason as Error)?.stack ?? e.reason)));
  const ce = console.error, cw = console.warn;
  console.error = (...a) => { dlog('console.error', a.map((x) => (x as Error)?.stack ?? String(x)).join(' ')); ce(...a); };
  console.warn = (...a) => { dlog('console.warn', a.map((x) => (x as Error)?.message ?? String(x)).join(' ')); cw(...a); };

  let downAt = 0, moves = 0;
  const ev = (type: string) =>
    document.addEventListener(type, (e) => {
      const me = e as MouseEvent;
      if (type === 'mousemove' || type === 'pointermove') {
        if (!downAt) return;
        if (++moves > 3) return;
      }
      if (type === 'mousedown') { downAt = performance.now(); moves = 0; }
      if (type === 'mouseup') downAt = 0;
      const at = 'clientX' in me ? [Math.round(me.clientX), Math.round(me.clientY)] : '';
      const top = 'clientX' in me ? desc(document.elementFromPoint(me.clientX, me.clientY)) : '';
      dlog(type, desc(e.target), at, top ? 'top=' + top : '', e.defaultPrevented ? 'PREVENTED' : '',
        type === 'mousedown' || type === 'pointerdown' ? mapState() : '');
    }, true);
  ['pointerdown', 'pointerup', 'pointercancel', 'mousedown', 'mouseup', 'mousemove', 'click', 'dragstart', 'dragend',
    'selectstart', 'gotpointercapture', 'lostpointercapture', 'contextmenu', 'blur', 'focus'].forEach(ev);
  addEventListener('blur', () => dlog('window blur'));
  addEventListener('focus', () => dlog('window focus'));

  const hook = setInterval(() => {
    const m = bus.map;
    if (!m) return;
    clearInterval(hook);
    for (const t of ['movestart', 'moveend', 'dragstart', 'dragend', 'zoomstart', 'zoomend'] as const) {
      m.on(t, (e: { originalEvent?: Event }) => dlog('map.' + t, e.originalEvent ? 'user' : 'code', mapState()));
    }
    m.on('error', (e: { error?: Error }) => dlog('map.error', e.error?.stack ?? String(e.error)));
    const cv = m.getCanvas();
    cv.addEventListener('webglcontextlost', () => dlog('WEBGL CONTEXT LOST', mapState()));
    cv.addEventListener('webglcontextrestored', () => dlog('webgl context restored'));
    m.on('webglcontextlost', () => dlog('map.webglcontextlost'));
    let renders = 0;
    m.on('render', () => { renders++; });
    setInterval(() => {
      if (renders) dlog('renders/2s', renders, 'canvas', cv.width + 'x' + cv.height);
      renders = 0;
    }, 2000);
    const gl = (cv.getContext('webgl2') ?? cv.getContext('webgl')) as WebGLRenderingContext | null;
    dlog('gl', gl ? (gl.isContextLost() ? 'LOST' : 'ok') : 'none', 'dpr', devicePixelRatio);
    dlog('map hooked', mapState());
  }, 200);

  void import('@tauri-apps/api/event').then(({ listen }) =>
    listen<{ fraction: number; height: number }>('photo-earth://menubar', (e) =>
      dlog(`menubar f=${e.payload.fraction.toFixed(2)} h=${e.payload.height}`)),
  ).catch(() => {});

  void (async () => {
    const { BaseDirectory, writeTextFile } = await import('@tauri-apps/plugin-fs');
    const opts = { baseDir: BaseDirectory.AppData };
    await writeTextFile('debug.log', '', opts).catch(() => {});
    setInterval(() => {
      if (!lines.length) return;
      const chunk = lines.splice(0).join('\n') + '\n';
      void writeTextFile('debug.log', chunk, { ...opts, append: true }).catch(() => {});
    }, 500);
  })();
}
