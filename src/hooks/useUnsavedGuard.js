import { createContext, useContext, useEffect } from 'react';

// Shared unsaved-changes guard context owned by AppRoutes so both Back
// buttons and BottomNav tabs intercept navigation when a form has unsaved
// edits (PLAN18 follow-up).
export const UnsavedGuardContext = createContext(null);

export function useUnsavedChanges(isDirty) {
  const guard = useContext(UnsavedGuardContext);

  useEffect(() => {
    if (!guard) return undefined;
    guard.setDirty(Boolean(isDirty));
    return () => guard.setDirty(false);
  }, [guard, isDirty]);

  useEffect(() => {
    if (!isDirty || typeof window === 'undefined') return undefined;
    function handleBeforeUnload(event) {
      event.preventDefault();
      event.returnValue = '';
    }
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isDirty]);

  return {
    requestNavigation(proceed) {
      if (guard && isDirty) {
        guard.requestNavigation(proceed);
        return;
      }
      proceed();
    },
  };
}
