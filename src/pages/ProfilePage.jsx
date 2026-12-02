import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import SubViewLayout from '../components/SubViewLayout';
import ContactCard from '../components/diary/ContactCard';
import CustomItemList from '../components/diary/CustomItemList';
import InvestigationCard from '../components/diary/InvestigationCard';
import MedicationSection from '../components/diary/MedicationSection';
import TagGroup from '../components/diary/TagGroup';
import usePageBodyClass from '../hooks/usePageBodyClass';
import { useUnsavedChanges } from '../hooks/useUnsavedGuard';
import { navigateWithViewTransition } from '../utils/viewTransition';
import { profileMessages } from './profileMessages';
import '../styles/profile.css';

function Accordion({ id, icon, title, defaultOpen = false, highlighted = false, children }) {
  const [open, setOpen] = useState(defaultOpen);
  const [isHighlighted, setIsHighlighted] = useState(highlighted);
  const sectionRef = useRef(null);

  useEffect(() => {
    if (!highlighted) return undefined;
    sectionRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    const timer = setTimeout(() => setIsHighlighted(false), 1800);
    return () => clearTimeout(timer);
  }, [highlighted]);

  return (
    <section
      ref={sectionRef}
      className={`accordion-item${open ? ' active' : ''}${isHighlighted ? ' is-highlighted' : ''}`}
      data-testid={`accordion-${id}`}
    >
      <button
        type="button"
        className="accordion-header"
        aria-expanded={open}
        aria-controls={`profile-${id}`}
        onClick={() => setOpen(!open)}
      >
        <span className="header-left">
          <span className="card-icon" aria-hidden="true">{icon}</span>
          <span className="card-title">{title}</span>
        </span>
        <span className="toggle-icon" aria-hidden="true">▼</span>
      </button>
      <div className="accordion-content" id={`profile-${id}`} hidden={!open}>
        {children}
      </div>
    </section>
  );
}

function Field({ label, placeholder, onChange }) {
  return (
    <label className="label">
      {label}
      <input type="text" className="form-control" placeholder={placeholder} onChange={onChange} />
    </label>
  );
}

export default function ProfilePage() {
  const navigate = useNavigate();
  const location = useLocation();
  usePageBodyClass('page-profile');
  const m = profileMessages();
  const [saved, setSaved] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const timer = useRef();
  const sequence = useRef(0);
  const [contacts, setContacts] = useState([{ id: 'initial', initial: true, phone: '' }]);
  const [investigations, setInvestigations] = useState([{ id: 'initial', initial: true }]);
  const [selected, setSelected] = useState([]);
  const [auras, setAuras] = useState([]);
  const [triggers, setTriggers] = useState([]);

  const { requestNavigation } = useUnsavedChanges(isDirty);

  useEffect(() => () => clearTimeout(timer.current), []);

  function markDirty() {
    setIsDirty(true);
  }
  function save() {
    clearTimeout(timer.current);
    setIsDirty(false);
    setSaved(true);
    timer.current = setTimeout(() => setSaved(false), 2000);
  }
  function add(setter, extra = {}) {
    sequence.current += 1;
    setIsDirty(true);
    setter((prev) => [...prev, { id: sequence.current, ...extra }]);
  }
  function remove(setter, id) {
    setIsDirty(true);
    setter((prev) => prev.filter((item) => item.id !== id));
  }
  function toggle(id) {
    setIsDirty(true);
    setSelected((prev) => (prev.includes(id) ? prev.filter((tag) => tag !== id) : [...prev, id]));
  }
  const tags = (prefix, count) => Array.from({ length: count }, (_, i) => m[`${prefix}${i + 1}`]);

  function goBack() {
    requestNavigation(() => navigateWithViewTransition(navigate, '/diary', 'vt-slide-out-right'));
  }

  const openSection = location.state?.openSection;
  const highlightSection = location.state?.highlightSection;

  return (
    <SubViewLayout
      title={m.title}
      onBack={goBack}
      backLabel={m.back}
      action={<button type="button" className="subview-action-btn save-btn" onClick={save}>{m.save}</button>}
    >
      <Accordion id="basics" icon="🏥" title={m.basics} defaultOpen={openSection === 'basics'} highlighted={highlightSection === 'basics'}>
        <div className="row">
          <div className="col"><Field label={m.doctor} placeholder={m.doctorExample} onChange={markDirty} /></div>
          <div className="col"><Field label={m.hospital} placeholder={m.hospitalExample} onChange={markDirty} /></div>
        </div>
        <div className="input-group"><Field label={m.conditions} placeholder={m.conditionsPlaceholder} onChange={markDirty} /></div>
        <div className="input-group"><Field label={m.surgeries} placeholder={m.surgeriesPlaceholder} onChange={markDirty} /></div>
        <div className="input-group"><Field label={m.allergies} placeholder={m.allergiesPlaceholder} onChange={markDirty} /></div>
      </Accordion>
      <Accordion id="meds" icon="💊" title={m.meds} defaultOpen={openSection === 'meds'} highlighted={highlightSection === 'meds'}>
        <MedicationSection hint={m.medsHint} addLabel={m.addMed} />
      </Accordion>
      <Accordion id="contacts" icon="🆘" title={m.contacts} defaultOpen={openSection === 'contacts'} highlighted={highlightSection === 'contacts'}>
        <div id="contact-list" onChange={markDirty}>
          {contacts.map((contact) => (
            <ContactCard
              key={contact.id}
              contact={contact}
              onPhoneChange={(phone) => {
                setIsDirty(true);
                setContacts((prev) => prev.map((c) => (c.id === contact.id ? { ...c, phone } : c)));
              }}
              onRemove={() => remove(setContacts, contact.id)}
            />
          ))}
        </div>
        <button type="button" className="add-btn" onClick={() => add(setContacts, { phone: '' })}>{m.addContact}</button>
      </Accordion>
      <Accordion id="auras" icon="✨" title={m.auras} defaultOpen={openSection === 'auras'} highlighted={highlightSection === 'auras'}>
        <TagGroup idPrefix="a" tags={tags('a', 8)} selected={selected} onToggle={toggle} />
        <CustomItemList
          listId="custom-aura-list"
          items={auras}
          placeholder={m.auraPlaceholder}
          addLabel={m.addAura}
          onAdd={() => add(setAuras)}
          onRemove={(id) => remove(setAuras, id)}
          onItemChange={markDirty}
        />
      </Accordion>
      <Accordion id="triggers" icon="🎯" title={m.triggers} defaultOpen={openSection === 'triggers'} highlighted={highlightSection === 'triggers'}>
        <div className="label">{m.triggerLabel}</div>
        <TagGroup idPrefix="t" tags={tags('t', 7)} selected={selected} onToggle={toggle} />
        <div className="label">{m.lifeLabel}</div>
        <TagGroup idPrefix="l" tags={tags('l', 8)} selected={selected} onToggle={toggle} />
        <CustomItemList
          listId="custom-trigger-list"
          items={triggers}
          placeholder={m.triggerPlaceholder}
          addLabel={m.addCustom}
          onAdd={() => add(setTriggers)}
          onRemove={(id) => remove(setTriggers, id)}
          onItemChange={markDirty}
        />
      </Accordion>
      <Accordion id="investigations" icon="🔬" title={m.investigations} defaultOpen={openSection === 'investigations'} highlighted={highlightSection === 'investigations'}>
        <div id="investigation-list" onChange={markDirty}>
          {investigations.map((investigation) => (
            <InvestigationCard
              key={investigation.id}
              investigation={investigation}
              onRemove={() => remove(setInvestigations, investigation.id)}
            />
          ))}
        </div>
        <button type="button" className="add-btn" onClick={() => add(setInvestigations)}>{m.addInvestigation}</button>
      </Accordion>
      {saved && <div role="status" className="profile-toast">{m.saved}</div>}
    </SubViewLayout>
  );
}
