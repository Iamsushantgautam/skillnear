import { useSyncExternalStore, useCallback } from 'react';
import { DESKTOP_MEDIA_QUERY } from '../utils/routes';

/**
 * Dynamically tracks the shared SkillNear desktop breakpoint (`>= 1024px`),
 * staying accurate across window resizes and page refreshes.
 */
export default function useIsDesktopViewport(query = DESKTOP_MEDIA_QUERY) {
  const subscribe = useCallback(
    (onStoreChange) => {
      if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
        return () => {};
      }
      const mq = window.matchMedia(query);
      if (typeof mq.addEventListener === 'function') {
        mq.addEventListener('change', onStoreChange);
        return () => mq.removeEventListener('change', onStoreChange);
      }
      if (typeof mq.addListener === 'function') {
        mq.addListener(onStoreChange);
        return () => mq.removeListener(onStoreChange);
      }
      return () => {};
    },
    [query]
  );

  const getSnapshot = useCallback(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia(query).matches;
  }, [query]);

  return useSyncExternalStore(subscribe, getSnapshot, () => false);
}
