import { useRef } from 'react';

// Tabs that have been shown at least once. A panel stays mounted after its
// first visit so its local state (in-flight chase guards, page, size unit)
// survives switching tabs, while never-visited panels cost nothing.
export function useVisitedTabs<T>(activeTab: T): ReadonlySet<T> {
  const visitedRef = useRef<Set<T>>(new Set());
  if (!visitedRef.current.has(activeTab)) {
    visitedRef.current = new Set(visitedRef.current).add(activeTab);
  }
  return visitedRef.current;
}
