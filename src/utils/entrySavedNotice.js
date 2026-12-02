// StrictMode-safe one-shot saved notice for edit-mode saves that pop back to
// DiaryEntryDetailPage via navigate(-1) (which cannot attach location.state).
// Callers read with hasEntrySaved(id) inside useState (pure) and clear with
// clearEntrySaved(id) inside useEffect so React StrictMode double-invocations
// never lose the toast.
const savedEntryIds = new Set();

export function markEntrySaved(id) {
  if (id) savedEntryIds.add(id);
}

export function hasEntrySaved(id) {
  return Boolean(id) && savedEntryIds.has(id);
}

export function clearEntrySaved(id) {
  if (id) savedEntryIds.delete(id);
}
