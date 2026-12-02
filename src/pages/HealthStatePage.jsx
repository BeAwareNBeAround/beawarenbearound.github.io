import { useEffect, useState } from 'react';
import { t } from '@lingui/core/macro';
import { useLocation, useNavigate } from 'react-router-dom';
import SubViewLayout from '../components/SubViewLayout';
import CustomItemList from '../components/diary/CustomItemList';
import ConfirmDialog from '../components/diary/ConfirmDialog';
import TagCloud from '../components/diary/TagCloud';
import usePageBodyClass from '../hooks/usePageBodyClass';
import { useEditingEntry } from '../hooks/useEditingEntry';
import { useUnsavedChanges } from '../hooks/useUnsavedGuard';
import { markEntrySaved } from '../utils/entrySavedNotice';
import { navigateWithViewTransition } from '../utils/viewTransition';
import { healthTagOptions } from '../utils/entryPresentation';
import { addEntry, updateEntry } from '../services/diaryEntries';
import { localNowValue } from '../utils/localNowValue';
import '../styles/event-log.css';

export default function HealthStatePage() {
  const navigate = useNavigate();
  const location = useLocation();
  usePageBodyClass('page-event-log');
  const [eventTime, setEventTime] = useState(localNowValue);
  const [selected, setSelected] = useState([]);
  const [customItems, setCustomItems] = useState([]);
  const [notes, setNotes] = useState('');
  const [isDirty, setIsDirty] = useState(false);
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const [saveCount, setSaveCount] = useState(0);
  const [errorCount, setErrorCount] = useState(0);
  useUnsavedChanges(isDirty);

  // Edit mode (?edit=<id>): stored custom item texts become working-catalog
  // items with fresh ids (stored custom items are plain texts, so new ids are
  // safe) and render before the form becomes interactive.
  const { entry: editingEntry, settled } = useEditingEntry((found) => {
    setEventTime(found.time);
    setSelected(found.data.selectedTags);
    setCustomItems(found.data.customItems.map((value) => ({ id: crypto.randomUUID(), value })));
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

  const healthTags = healthTagOptions();

  function toggleTag(id) {
    setIsDirty(true);
    setSelected((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  }

  function addCustomItem() {
    setCustomItems((prev) => [...prev, { id: crypto.randomUUID(), value: '' }]);
    setIsDirty(true);
  }

  function removeCustomItem(id) {
    setCustomItems((prev) => prev.filter((item) => item.id !== id));
    setIsDirty(true);
  }

  function changeCustomItem(id, value) {
    setIsDirty(true);
    setCustomItems((prev) => prev.map((item) => (item.id === id ? { ...item, value } : item)));
  }

  async function handleSave() {
    try {
      const data = { selectedTags: selected, customItems: customItems.map((item) => item.value), notes };
      if (editingEntry) {
        // id/type/createdAt stay immutable; the service bumps updatedAt.
        await updateEntry(editingEntry.id, { time: eventTime, data });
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
      await addEntry({ type: 'health', time: eventTime, data });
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

  return (
    <SubViewLayout
      title={t({ id: 'diary.healthTitle', message: 'Physiological and health conditions' })}
      onBack={handleBack}
      action={settled ? (
        <button type="button" className="subview-action-btn save-btn" onClick={handleSave}>{t({ id: 'diary.eventLog.save', message: 'Save' })}</button>
      ) : null}
    >
      {settled && (
        <>
      <div className="form-section" style={{ marginTop: 0, borderTop: 'none' }}>
        <label className="section-header" htmlFor="event-time">{t({ id: 'diary.recordTime', message: 'Record time' })}</label>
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
        <div className="section-header">{t({ id: 'diary.healthState.selectTitle', message: 'Health conditions (select all that apply)' })}</div>
        <TagCloud tags={healthTags} selected={selected} onToggle={toggleTag} />
        <div style={{ marginTop: '12px' }}>
          <CustomItemList
            listId="custom-health-list"
            items={customItems}
            placeholder={t({ id: 'diary.healthState.customPlaceholder', message: 'Enter custom condition...' })}
            addLabel={t({ id: 'diary.healthState.addCustom', message: '+ Add custom condition' })}
            onAdd={addCustomItem}
            onRemove={removeCustomItem}
            onItemChange={changeCustomItem}
          />
        </div>
      </div>
      <div className="form-section" style={{ marginBottom: '24px' }}>
        <label className="section-header" htmlFor="health-notes">{t({ id: 'diary.healthState.notes', message: 'Health condition notes' })}</label>
        <textarea
          id="health-notes"
          className="textarea-box"
          value={notes}
          onChange={(e) => {
            setNotes(e.target.value);
            setIsDirty(true);
          }}
          placeholder={t({ id: 'diary.healthState.notesPlaceholder', message: 'Enter any additional physiological or health remarks...' })}
        />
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
