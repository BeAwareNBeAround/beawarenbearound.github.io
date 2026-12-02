import { useCallback, useEffect, useRef, useState } from 'react';
import { t } from '@lingui/core/macro';
import { useLocation, useNavigate } from 'react-router-dom';
import SubViewLayout from '../components/SubViewLayout';
import EntryCard from '../components/diary/EntryCard';
import usePageBodyClass from '../hooks/usePageBodyClass';
import { ENTRY_ICONS, entryTypeTitle } from '../utils/entryPresentation';
import { navigateWithViewTransition } from '../utils/viewTransition';
import { listEntries } from '../services/diaryEntries';
import '../styles/entries-list.css';
import '../styles/entry-cards.css';

// Only PAGE_SIZE cards are mounted at a time: an IntersectionObserver on the
// bottom sentinel loads the next page as the user scrolls (PLAN12: the full
// list never renders the whole history at once).
const PAGE_SIZE = 25;
const FILTER_TYPES = ['all', 'seizure', 'headache', 'medication', 'sideEffects', 'health'];

export default function DiaryEntriesPage() {
  const navigate = useNavigate();
  const location = useLocation();
  usePageBodyClass('page-diary-entries');
  const [activeType, setActiveType] = useState('all');
  const [entries, setEntries] = useState([]);
  const [status, setStatus] = useState('loading'); // loading | ready | error
  const [hasMore, setHasMore] = useState(false);
  // Set by the detail page after a confirmed delete (router navigation state).
  const [deletedToast, setDeletedToast] = useState(Boolean(location.state?.deleted));
  const sentinelRef = useRef(null);
  const loadingRef = useRef(false);
  const requestIdRef = useRef(0);

  useEffect(() => {
    if (!deletedToast) return undefined;
    const timer = setTimeout(() => setDeletedToast(false), 2000);
    return () => clearTimeout(timer);
  }, [deletedToast]);

  const loadNextPage = useCallback((before, typeFilter) => {
    if (before && loadingRef.current) return;
    loadingRef.current = true;
    const reqId = ++requestIdRef.current;
    const queryType = typeFilter === 'all' ? undefined : typeFilter;
    listEntries({ limit: PAGE_SIZE, before, type: queryType })
      .then((page) => {
        if (reqId !== requestIdRef.current) return;
        loadingRef.current = false;
        setEntries((prev) => (before ? [...prev, ...page] : page));
        setHasMore(page.length === PAGE_SIZE);
        setStatus('ready');
      })
      .catch(() => {
        if (reqId !== requestIdRef.current) return;
        loadingRef.current = false;
        setStatus('error');
      });
  }, []);

  useEffect(() => {
    loadNextPage(undefined, activeType);
  }, [loadNextPage, activeType]);

  // Re-armed whenever the rendered list changes, so the sentinel keeps
  // firing until the store is exhausted.
  useEffect(() => {
    if (status !== 'ready' || !hasMore) return undefined;
    const sentinel = sentinelRef.current;
    if (!sentinel) return undefined;
    const observer = new IntersectionObserver((records) => {
      if (!records.some((record) => record.isIntersecting)) return;
      const last = entries[entries.length - 1];
      if (last) loadNextPage([last.time, last.id], activeType);
    }, { rootMargin: '200px' });
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [status, hasMore, entries, loadNextPage, activeType]);

  function goBack() {
    navigateWithViewTransition(navigate, '/diary', 'vt-slide-out-right');
  }

  return (
    <SubViewLayout
      title={t({ id: 'diary.entries.title', message: 'All entries' })}
      onBack={goBack}
      containerId="appContainer"
    >
      <div className="entries-filter-bar" role="group" aria-label={t({ id: 'diary.entries.filterLabel', message: 'Filter entries by type' })}>
        {FILTER_TYPES.map((type) => {
          const label = type === 'all'
            ? t({ id: 'diary.entries.filterAll', message: 'All' })
            : `${ENTRY_ICONS[type]} ${entryTypeTitle(type)}`;
          return (
            <button
              key={type}
              type="button"
              className={activeType === type ? 'entries-filter-chip active' : 'entries-filter-chip'}
              aria-pressed={activeType === type}
              onClick={() => setActiveType(type)}
            >
              {label}
            </button>
          );
        })}
      </div>

      {status === 'loading' ? null : status === 'error' ? (
        <p className="recent-records-unavailable">{t({ id: 'diary.recordsUnavailable', message: 'Records unavailable — this device could not open its diary storage.' })}</p>
      ) : (
        <>
          {entries.length === 0 ? (
            <p className="recent-empty">
              {activeType === 'all'
                ? t({ id: 'diary.entries.empty', message: 'No entries yet. Saved records will appear here.' })
                : t({ id: 'diary.entries.emptyFiltered', message: 'No matching entries for this filter.' })}
            </p>
          ) : (
            <div className="recent-entries-list">
              {entries.map((entry) => <EntryCard key={entry.id} entry={entry} />)}
            </div>
          )}
          {entries.length > 0 && (hasMore
            ? <div ref={sentinelRef} className="entries-sentinel" aria-hidden="true" />
            : <div className="entries-end">{t({ id: 'diary.entries.end', message: '— End of list —' })}</div>)}
        </>
      )}
      {deletedToast && <div role="status" className="entries-toast">{t({ id: 'diary.entry.deleted', message: 'Entry deleted' })}</div>}
    </SubViewLayout>
  );
}
