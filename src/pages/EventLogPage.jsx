import { useEffect, useState } from 'react';
import { t } from '@lingui/core/macro';
import { useLocation, useNavigate } from 'react-router-dom';
import SubViewLayout from '../components/SubViewLayout';
import ConfirmDialog from '../components/diary/ConfirmDialog';
import OptionGroup from '../components/diary/OptionGroup';
import TagCloud from '../components/diary/TagCloud';
import usePageBodyClass from '../hooks/usePageBodyClass';
import { useEditingEntry } from '../hooks/useEditingEntry';
import { useUnsavedChanges } from '../hooks/useUnsavedGuard';
import { markEntrySaved } from '../utils/entrySavedNotice';
import { navigateWithViewTransition } from '../utils/viewTransition';
import { auraTagOptions, patternOptions, severityOptions, triggerTagOptions } from '../utils/entryPresentation';
import { addEntry, updateEntry } from '../services/diaryEntries';
import { localNowValue } from '../utils/localNowValue';
import '../styles/event-log.css';

export default function EventLogPage({ variant = 'seizure' }) {
  const isHeadache = variant === 'headache';
  const navigate = useNavigate();
  const location = useLocation();
  usePageBodyClass('page-event-log');
  const [eventTime, setEventTime] = useState(localNowValue);
  const [severity, setSeverity] = useState('major');
  const [pattern, setPattern] = useState('single');
  const [auras, setAuras] = useState([]);
  const [triggers, setTriggers] = useState([]);
  const [clusterCount, setClusterCount] = useState(2);
  const [notes, setNotes] = useState('');
  const [isDirty, setIsDirty] = useState(false);
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const [saveCount, setSaveCount] = useState(0);
  const [errorCount, setErrorCount] = useState(0);
  useUnsavedChanges(isDirty);

  // Edit mode (?edit=<id>): the seed runs in the hook's load chain, before
  // `settled` flips and the form renders.
  const { entry: editingEntry, settled } = useEditingEntry((found) => {
    setEventTime(found.time);
    setSeverity(found.data.severity);
    setPattern(found.data.pattern);
    setClusterCount(found.data.clusterCount);
    setAuras(found.data.auras);
    setTriggers(found.data.triggers);
    setNotes(found.data.notes);
  });

  useEffect(() => {
    if (!saveCount) return undefined;
    const timer = setTimeout(() => setSaveCount(0), 2000);
    return () => clearTimeout(timer);
  }, [saveCount]);

  useEffect(() => {
    if (!errorCount) return undefined;
    const timer = setTimeout(() => setErrorCount(0), 2000);
    return () => clearTimeout(timer);
  }, [errorCount]);

  function selectSeverity(value) {
    if (value !== severity) setIsDirty(true);
    setSeverity(value);
  }
  function selectPattern(value) {
    if (value !== pattern) setIsDirty(true);
    setPattern(value);
    if (value === 'single') setClusterCount(2);
  }
  function toggleAura(id) {
    setIsDirty(true);
    setAuras((previous) => {
      if (previous.includes(id)) return previous.filter((item) => item !== id);
      if (id === 'none') return [id];
      return [...previous.filter((item) => item !== 'none'), id];
    });
  }
  function toggleTrigger(id) {
    setIsDirty(true);
    setTriggers((previous) => previous.includes(id) ? previous.filter((item) => item !== id) : [...previous, id]);
  }
  async function handleSave() {
    try {
      const payload = { time: eventTime, data: { severity, pattern, clusterCount, auras, triggers, notes } };
      if (editingEntry) {
        // id/type/createdAt stay immutable; the service bumps updatedAt.
        await updateEntry(editingEntry.id, payload);
        setIsDirty(false);
        // Back to the detail view that Edit came from; it hosts the toast.
        if (location.state?.fromDetail) {
          markEntrySaved(editingEntry.id);
          navigateWithViewTransition(navigate, -1, 'vt-slide-out-right');
        } else {
          navigateWithViewTransition(navigate, `/diary/entry/${editingEntry.id}`, 'vt-slide-out-right', { replace: true, state: { saved: true } });
        }
        return;
      }
      await addEntry({ type: isHeadache ? 'headache' : 'seizure', ...payload });
      setIsDirty(false);
      setSaveCount((count) => count + 1);
    } catch {
      setErrorCount((count) => count + 1);
    }
  }
  function leaveToMenu() {
    setLeaveConfirmOpen(false);
    if (editingEntry) {
      if (location.state?.fromDetail) {
        navigateWithViewTransition(navigate, -1, 'vt-slide-out-right');
        return;
      }
      navigateWithViewTransition(navigate, `/diary/entry/${editingEntry.id}`, 'vt-slide-out-right', { replace: true });
      return;
    }
    navigateWithViewTransition(navigate, '/diary/event', 'vt-slide-out-right');
  }
  function handleBack() {
    if (isDirty) {
      setLeaveConfirmOpen(true);
      return;
    }
    leaveToMenu();
  }
  const severityGroup = severityOptions(isHeadache);
  const patternGroup = patternOptions(isHeadache);
  const auraTags = auraTagOptions();
  const triggerTags = triggerTagOptions();

  const headerTitle = isHeadache
    ? t({ id: 'diary.headache', message: 'Headache record' })
    : t({ id: 'diary.seizure', message: 'Seizure record' });
  const timeLabel = isHeadache
    ? t({ id: 'diary.headacheLog.time', message: 'Headache time' })
    : t({ id: 'diary.eventLog.time', message: 'Seizure time' });
  const severitySectionHeader = isHeadache
    ? t({ id: 'diary.headacheLog.severityPattern', message: 'Headache severity and pattern' })
    : t({ id: 'diary.eventLog.severityPattern', message: 'Seizure severity and pattern' });
  const notesLabel = isHeadache
    ? t({ id: 'diary.headacheLog.notes', message: 'Headache description / notes' })
    : t({ id: 'diary.eventLog.notes', message: 'Seizure description / notes' });

  return (
    <SubViewLayout
      title={headerTitle}
      onBack={handleBack}
      action={settled ? (
        <button type="button" className="subview-action-btn save-btn" onClick={handleSave}>{t({ id: 'diary.eventLog.save', message: 'Save' })}</button>
      ) : null}
    >
      {settled && (
        <>
      <div className="form-section" style={{ marginTop: 0, borderTop: 'none' }}>
        <label className="section-header" htmlFor="event-time">{timeLabel}</label>
        <input
          id="event-time"
          type="datetime-local"
          className="datetime-picker"
          value={eventTime}
          onChange={(e) => {
            setEventTime(e.target.value);
            setIsDirty(true);
          }}
        />
      </div>
      <div className="form-section">
        <div className="section-header">{severitySectionHeader}</div>
        <OptionGroup id="severity-group" options={severityGroup} value={severity} onSelect={selectSeverity} />
        <OptionGroup id="pattern-group" options={patternGroup} value={pattern} onSelect={selectPattern} />
        <div className={`cluster-counter${pattern === 'cluster' ? ' show' : ''}`} id="cluster-counter" hidden={pattern !== 'cluster'}>
          <span className="stepper-label">{t({ id: 'diary.eventLog.estimatedCount', message: 'Estimated number of seizures' })}</span>
          <div className="stepper-controls">
            <button
              type="button"
              className="step-btn"
              aria-label={t({ id: 'diary.eventLog.decrease', message: 'Decrease seizure count' })}
              onClick={() => {
                setIsDirty(true);
                setClusterCount((count) => Math.max(2, count - 1));
              }}
            >
              −
            </button>
            <span className="step-value" id="attack-count">{clusterCount}</span>
            <button
              type="button"
              className="step-btn"
              aria-label={t({ id: 'diary.eventLog.increase', message: 'Increase seizure count' })}
              onClick={() => {
                setIsDirty(true);
                setClusterCount((count) => count + 1);
              }}
            >
              +
            </button>
          </div>
        </div>
      </div>
      <div className="form-section">
        <div className="section-header">{t({ id: 'diary.eventLog.auras', message: 'Auras (select all that apply)' })}</div>
        <TagCloud tags={auraTags} selected={auras} onToggle={toggleAura} />
      </div>
      <div className="form-section">
        <div className="section-header">{t({ id: 'diary.eventLog.triggers', message: 'Triggers (select all that apply)' })}</div>
        <TagCloud tags={triggerTags} selected={triggers} onToggle={toggleTrigger} />
      </div>
      <div className="form-section" style={{ marginBottom: '24px' }}>
        <label className="section-header" htmlFor="event-notes">{notesLabel}</label>
        <textarea
          id="event-notes"
          className="textarea-box"
          value={notes}
          onChange={(e) => {
            setNotes(e.target.value);
            setIsDirty(true);
          }}
          placeholder={t({ id: 'diary.eventLog.notesPlaceholder', message: 'For example: left hand twitching, confused for about 2 minutes...' })}
        />
        <div className="help-text">{t({ id: 'diary.eventLog.videoHelp', message: '💡 If you just made an emergency recording, the video will be attached below automatically.' })}</div>
      </div>
        </>
      )}
      {leaveConfirmOpen && (
        <ConfirmDialog
          id="leaveConfirmModal"
          title={t({ id: 'diary.eventLog.unsavedTitle', message: 'Unsaved changes' })}
          prompt={t({ id: 'diary.eventLog.unsavedPrompt', message: 'Are you sure you want to leave without saving?' })}
          cancelLabel={t({ id: 'diary.eventLog.stay', message: 'Stay' })}
          confirmLabel={t({ id: 'diary.eventLog.leave', message: 'Leave' })}
          onCancel={() => setLeaveConfirmOpen(false)}
          onConfirm={leaveToMenu}
        />
      )}
      {saveCount > 0 && <div role="status" className="event-log-toast">{t({ id: 'diary.eventLog.saved', message: 'Entry saved!' })}</div>}
      {errorCount > 0 && <div role="status" className="event-log-toast">{t({ id: 'diary.eventLog.saveError', message: 'Could not save the record. Storage is unavailable on this device.' })}</div>}
    </SubViewLayout>
  );
}
