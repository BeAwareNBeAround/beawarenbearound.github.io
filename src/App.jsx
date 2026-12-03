import { useEffect, useMemo, useRef, useState } from 'react';
import { t } from '@lingui/core/macro';
import { useLingui } from '@lingui/react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { activateLocale, i18n } from './i18n/setup';
import { getInstallId } from './services/install';
import { flushPendingPwaReload, setPwaReloadGuard } from './services/pwa';
import { diarySyncCoordinator } from './services/diarySyncCoordinator';
import { useAutoHideChrome } from './hooks/useAutoHideChrome';
import { useClickCounter } from './hooks/useClickCounter';
import { UnsavedGuardContext } from './hooks/useUnsavedGuard';
import { SAVED_FLASH_DURATION_MS, SavedFlashContext } from './hooks/useSavedFlash';
import { EDIT_ROUTES, entryTypeTitle } from './utils/entryPresentation';
import { navigateWithViewTransition } from './utils/viewTransition';
import { AppHeader } from './components/AppHeader';
import { BottomNav } from './components/BottomNav';
import ConfirmDialog from './components/diary/ConfirmDialog';
import FirstAidPage from './pages/FirstAidPage';
import GuideSubViewPage from './pages/GuideSubViewPage';
import DiaryDashboardPage from './pages/DiaryDashboardPage';
import DiaryEntriesPage from './pages/DiaryEntriesPage';
import DiaryEntryDetailPage from './pages/DiaryEntryDetailPage';
import EventMenuPage from './pages/EventMenuPage';
import EventLogPage from './pages/EventLogPage';
import MedicationEventPage from './pages/MedicationEventPage';
import SideEffectsPage from './pages/SideEffectsPage';
import HealthStatePage from './pages/HealthStatePage';
import ProfilePage from './pages/ProfilePage';
import ReportLevelAPage from './pages/ReportLevelAPage';
import ReportLevelBPage from './pages/ReportLevelBPage';
import ResourcePage from './pages/ResourcePage';
import ResourceSocialPage from './pages/ResourceSocialPage';
import ResourceCoursesPage from './pages/ResourceCoursesPage';
import ResourceLegalPage from './pages/ResourceLegalPage';
import EmergencyPage from './pages/EmergencyPage';
import { resolveRouterBasename } from './utils/routerBase';

// App shell (PLAN06 M13): owns the shared chrome (header + bottom nav),
// the route table, and cross-route state. The visit counter is hoisted
// here so the mount-time visit POST fires once per app load; switching
// routes remounts pages without re-counting the visit (production
// total_views semantics unchanged, MEMORY D2/D4). Locale state lives here
// until the useLocale hook lands (M15).
export function AppRoutes() {
  useLingui();
  const navigate = useNavigate();
  const { pathname, key: locationKey } = useLocation();
  const normalizedPath = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  const isReport = normalizedPath.startsWith('/diary/report/');
  const isEmergency = normalizedPath === '/emergency';
  // All Diary sub-views (/diary/* except reports) and Resource sub-views (/resource/*)
  // render their own standardized SubViewLayout top bar instead of the shared AppHeader
  // (BottomNav stays visible).
  const isSubView = (normalizedPath.startsWith('/diary/') && !isReport)
    || normalizedPath.startsWith('/resource/')
    || normalizedPath.startsWith('/guide/');
  const chromeHidden = useAutoHideChrome();
  const [emergencyQuitOpen, setEmergencyQuitOpen] = useState(false);
  const dirtyRef = useRef(false);
  const [pendingNav, setPendingNav] = useState(null);
  const [savedFlash, setSavedFlash] = useState(null);
  const flashKeyRef = useRef(0);

  const savedFlashApi = useMemo(() => ({
    showSavedFlash({ id, type }) {
      flashKeyRef.current += 1;
      setSavedFlash({ key: flashKeyRef.current, id, type });
    },
    clearSavedFlash() {
      setSavedFlash(null);
    },
  }), []);

  useEffect(() => {
    if (!savedFlash) return undefined;
    const timer = setTimeout(() => setSavedFlash(null), SAVED_FLASH_DURATION_MS);
    return () => clearTimeout(timer);
  }, [savedFlash]);

  const unsavedGuard = useMemo(() => ({
    setDirty(flag) {
      dirtyRef.current = Boolean(flag);
      if (!dirtyRef.current) flushPendingPwaReload();
    },
    isDirty() {
      return dirtyRef.current;
    },
    requestNavigation(proceed) {
      if (dirtyRef.current) {
        setPendingNav(() => proceed);
        return;
      }
      proceed();
    },
  }), []);

  useEffect(() => {
    const stopSync = diarySyncCoordinator.start();
    const unsubSync = diarySyncCoordinator.subscribe(() => {
      if (!diarySyncCoordinator.isSyncInFlight() && !isEmergency && !dirtyRef.current) {
        flushPendingPwaReload();
      }
    });
    return () => {
      unsubSync();
      stopSync();
    };
  }, [isEmergency]);

  useEffect(() => {
    setPwaReloadGuard(() => isEmergency || dirtyRef.current || diarySyncCoordinator.isSyncInFlight());
    if (!isEmergency && !dirtyRef.current && !diarySyncCoordinator.isSyncInFlight()) {
      flushPendingPwaReload();
    }
    return () => setPwaReloadGuard(() => false);
  }, [isEmergency]);
  // Captured once at app load so tab switches never change the tracked URL.
  const [targetUrl] = useState(() => window.location.href);
  // Seeded from the activated catalog so shell state and catalogs can
  // never disagree (a same-value setLanguage would skip the re-render).
  const [language, setLanguage] = useState(() => i18n.locale);
  const counter = useClickCounter({
    endpointUrl: import.meta.env.VITE_VISIT_COUNTER_URL,
    targetUrl,
    installId: getInstallId(),
  });

  function changeLanguage(nextLanguage) {
    activateLocale(nextLanguage);
    setLanguage(nextLanguage);
  }

  function navigateHome() {
    navigate('/');
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  function handleQuitEmergency() {
    setEmergencyQuitOpen(false);
    if (locationKey !== 'default') {
      navigate(-1);
      return;
    }
    navigate('/');
  }

  const savedFlashType = savedFlash ? entryTypeTitle(savedFlash.type) : '';

  return (
    <SavedFlashContext.Provider value={savedFlashApi}>
    <UnsavedGuardContext.Provider value={unsavedGuard}>
    <main className={isReport ? 'main--report' : undefined}>
      {!isReport && !isSubView && <AppHeader
        language={language}
        onLanguageChange={changeLanguage}
        onNavigateHome={navigateHome}
        hidden={!isEmergency && chromeHidden}
        emergencyMode={isEmergency}
        onBack={isEmergency ? () => setEmergencyQuitOpen(true) : undefined}
      />}
      <Routes>
        <Route path="/" element={<FirstAidPage counter={counter} language={language} />} />
        <Route path="/guide/setup" element={<GuideSubViewPage variant="setup" />} />
        <Route path="/guide/what-is" element={<GuideSubViewPage variant="what-is" />} />
        <Route path="/guide/faq" element={<GuideSubViewPage variant="faq" />} />
        <Route path="/diary" element={<DiaryDashboardPage />} />
        <Route path="/diary/entries" element={<DiaryEntriesPage />} />
        <Route path="/diary/entry/:id" element={<DiaryEntryDetailPage />} />
        <Route path="/diary/event-log" element={<Navigate to="/diary/event" replace />} />
        {/* ^ legacy M17 menu URL saved by users of the deployed build; M18 renamed the menu */}
        <Route path="/diary/event" element={<EventMenuPage />} />
        <Route path="/diary/event/seizure" element={<EventLogPage key="seizure" variant="seizure" />} />
        <Route path="/diary/event/headache" element={<EventLogPage key="headache" variant="headache" />} />
        <Route path="/diary/event/medication" element={<MedicationEventPage />} />
        <Route path="/diary/event/side-effects" element={<SideEffectsPage />} />
        <Route path="/diary/event/health" element={<HealthStatePage />} />
        <Route path="/diary/profile" element={<ProfilePage />} />
        <Route path="/diary/report/level-a" element={<ReportLevelAPage />} />
        <Route path="/diary/report/level-b" element={<ReportLevelBPage />} />
        <Route path="/resource" element={<ResourcePage />} />
        <Route path="/resource/social" element={<ResourceSocialPage />} />
        <Route path="/resource/courses" element={<ResourceCoursesPage />} />
        <Route
          path="/resource/privacy"
          element={<ResourceLegalPage variant="privacy" language={language} onLanguageChange={changeLanguage} />}
        />
        <Route
          path="/resource/terms"
          element={<ResourceLegalPage variant="terms" language={language} onLanguageChange={changeLanguage} />}
        />
        <Route path="/emergency" element={<EmergencyPage language={language} />} />
      </Routes>
      {!isReport && !isEmergency && <BottomNav hidden={chromeHidden} />}
      {savedFlash && (
        <div role="status" className="saved-flash-toast">
          <span className="saved-flash-text">
            {t({ id: 'diary.flash.saved', message: `${savedFlashType} saved` })}
          </span>
          {savedFlash.id && EDIT_ROUTES[savedFlash.type] && (
            <button
              type="button"
              className="saved-flash-edit-btn"
              onClick={() => {
                const target = `${EDIT_ROUTES[savedFlash.type]}?edit=${savedFlash.id}`;
                setSavedFlash(null);
                navigateWithViewTransition(navigate, target, 'vt-slide-in-right', { state: { fromFlash: true } });
              }}
            >
              {t({ id: 'diary.entry.edit', message: 'Edit' })}
            </button>
          )}
        </div>
      )}
      {pendingNav && (
        <ConfirmDialog
          id="navUnsavedConfirmModal"
          title={t({ id: 'diary.eventLog.unsavedTitle', message: 'Unsaved changes' })}
          prompt={t({ id: 'diary.eventLog.unsavedPrompt', message: 'Are you sure you want to leave without saving?' })}
          cancelLabel={t({ id: 'diary.eventLog.stay', message: 'Stay' })}
          confirmLabel={t({ id: 'diary.eventLog.leave', message: 'Leave' })}
          onCancel={() => setPendingNav(null)}
          onConfirm={() => {
            const proceed = pendingNav;
            dirtyRef.current = false;
            setPendingNav(null);
            proceed();
          }}
        />
      )}
      {isEmergency && emergencyQuitOpen && (
        <ConfirmDialog
          id="emergency-quit-dialog"
          title={t({ id: 'emergency.quitTitle', message: 'Quit Emergency Mode?' })}
          prompt={t({ id: 'emergency.quitPrompt', message: 'Leaving Emergency Mode will stop the seizure timer and voice guide.' })}
          cancelLabel={t({ id: 'emergency.quitCancel', message: 'Cancel' })}
          confirmLabel={t({ id: 'emergency.quitConfirm', message: 'Quit' })}
          onCancel={() => setEmergencyQuitOpen(false)}
          onConfirm={handleQuitEmergency}
        />
      )}
    </main>
    </UnsavedGuardContext.Provider>
    </SavedFlashContext.Provider>
  );
}

export default function App() {
  return (
    <BrowserRouter basename={resolveRouterBasename()}>
      <AppRoutes />
    </BrowserRouter>
  );
}
