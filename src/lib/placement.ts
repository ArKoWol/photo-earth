import { useCallback, useRef } from 'react';
import { useLibrary } from '../state/library';
import { useUi } from '../state/ui';
import type { PlaceTarget } from './globe-bus';

/** Create (or reuse by cityId) a place, open it and fly to it. Returned function is stable. */
export function usePlaceAt(): (t: PlaceTarget) => void {
  const { lib, addPlace } = useLibrary();
  const { selectPlace, flyTo } = useUi();
  const ref = useRef({ lib, addPlace, selectPlace, flyTo });
  ref.current = { lib, addPlace, selectPlace, flyTo };
  return useCallback((t: PlaceTarget) => {
    const { lib, addPlace, selectPlace, flyTo } = ref.current;
    const existing = t.cityId !== undefined ? lib.places.find((p) => p.cityId === t.cityId) : undefined;
    if (existing) {
      selectPlace(existing.id);
      flyTo(existing.lon, existing.lat);
      return;
    }
    const p = addPlace({ name: t.name, country: t.country, lon: t.lon, lat: t.lat, cityId: t.cityId });
    selectPlace(p.id);
    flyTo(t.lon, t.lat);
  }, []);
}
