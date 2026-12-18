import { useEffect, useState } from 'react';
import { getStore } from '../store';

const cache = new Map<string, string>();
const inflight = new Map<string, Promise<string>>();

/** Resolve (and cache) a store URL for a photo key. */
export function resolvePhotoUrl(key: string): Promise<string> {
  const hit = cache.get(key);
  if (hit) return Promise.resolve(hit);
  let p = inflight.get(key);
  if (!p) {
    p = getStore().photoUrl(key).then((u) => {
      cache.set(key, u);
      inflight.delete(key);
      return u;
    }, (e) => {
      inflight.delete(key);
      throw e;
    });
    inflight.set(key, p);
  }
  return p;
}

export function usePhotoUrl(key: string | null | undefined, enabled = true): string | undefined {
  const [, force] = useState(0);
  const cached = key ? cache.get(key) : undefined;
  useEffect(() => {
    if (!key || !enabled || cache.has(key)) return;
    let alive = true;
    resolvePhotoUrl(key).then(() => { if (alive) force((n) => n + 1); }).catch((e) => console.error('photoUrl failed', e));
    return () => { alive = false; };
  }, [key, enabled]);
  return cached;
}
