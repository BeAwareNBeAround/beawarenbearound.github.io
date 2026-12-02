import { createContext, useContext } from 'react';
import { navigateWithViewTransition } from '../utils/viewTransition';

export const SAVED_FLASH_DURATION_MS = 10_000;

export const SavedFlashContext = createContext({
  showSavedFlash() {},
  clearSavedFlash() {},
});

export function useSavedFlash() {
  return useContext(SavedFlashContext);
}

/**
 * Shared post-Save navigation for all 5 diary record forms (M29-006):
 * - Triggers the 10s global "<Record type> saved [Edit]" flash message.
 * - Edit mode: pops via navigate(-1) when entered from detail or flash [Edit]
 *   (matching Back navigation), else replaces to /diary/entry/:id.
 * - Create mode: redirects to /diary — popping -2 when opened from
 *   /diary → /diary/event → form so the history stack stays clean at ['/diary'].
 */
export function navigateAfterSave({ navigate, location, editingEntry, savedEntry, showSavedFlash }) {
  const id = editingEntry?.id ?? savedEntry?.id;
  const type = editingEntry?.type ?? savedEntry?.type;
  if (id && type) {
    showSavedFlash({ id, type });
  }
  if (editingEntry) {
    if (location.state?.fromDetail || location.state?.fromFlash) {
      navigateWithViewTransition(navigate, -1, 'vt-slide-out-right');
      return;
    }
    navigateWithViewTransition(navigate, `/diary/entry/${editingEntry.id}`, 'vt-slide-out-right', { replace: true });
    return;
  }
  if (location.state?.eventMenuFromDiary) {
    navigateWithViewTransition(navigate, -2, 'vt-slide-out-right');
    return;
  }
  navigateWithViewTransition(navigate, '/diary', 'vt-slide-out-right', { replace: true });
}

/**
 * Shared Back navigation for all 5 diary record forms:
 * - Edit mode: pops via navigate(-1) when entered from detail or flash [Edit],
 *   else replaces to /diary/entry/:id.
 * - Create mode: pops via navigate(-1) when entered from /diary/event,
 *   else navigates to /diary/event.
 */
export function navigateBackFromEditor({ navigate, location, editingEntry }) {
  if (editingEntry) {
    if (location.state?.fromDetail || location.state?.fromFlash) {
      navigateWithViewTransition(navigate, -1, 'vt-slide-out-right');
      return;
    }
    navigateWithViewTransition(navigate, `/diary/entry/${editingEntry.id}`, 'vt-slide-out-right', { replace: true });
    return;
  }
  if (location.state?.fromEventMenu) {
    navigateWithViewTransition(navigate, -1, 'vt-slide-out-right');
    return;
  }
  navigateWithViewTransition(navigate, '/diary/event', 'vt-slide-out-right');
}
