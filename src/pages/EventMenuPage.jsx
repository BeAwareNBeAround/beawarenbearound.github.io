import { t } from '@lingui/core/macro';
import { useLocation, useNavigate } from 'react-router-dom';
import SubViewLayout from '../components/SubViewLayout';
import usePageBodyClass from '../hooks/usePageBodyClass';
import { navigateWithViewTransition } from '../utils/viewTransition';
import '../styles/event-log.css';

export default function EventMenuPage() {
  const navigate = useNavigate();
  const location = useLocation();
  usePageBodyClass('page-event-log');

  const menuItems = [
    {
      id: 'btn-attack',
      icon: '⚡',
      label: t({ id: 'diary.seizure', message: 'Seizure record' }),
      path: '/diary/event/seizure',
    },
    {
      id: 'btn-headache',
      icon: '🤕',
      label: t({ id: 'diary.headache', message: 'Headache record' }),
      path: '/diary/event/headache',
    },
    {
      id: 'btn-meds',
      icon: '💊',
      label: t({ id: 'diary.meds', message: 'Medication record' }),
      path: '/diary/event/medication',
    },
    {
      id: 'btn-side',
      icon: '😵‍💫',
      label: t({ id: 'diary.sideEffects', message: 'Side effects' }),
      path: '/diary/event/side-effects',
    },
    {
      id: 'btn-health',
      icon: '⏳',
      label: t({ id: 'diary.health', message: 'Physiology and health' }),
      path: '/diary/event/health',
    },
  ];

  return (
    <SubViewLayout
      title={t({ id: 'diary.eventLog.title', message: 'New Entry' })}
      onBack={() => (location.state?.fromDiary
        ? navigateWithViewTransition(navigate, -1, 'vt-slide-out-right')
        : navigateWithViewTransition(navigate, '/diary', 'vt-slide-out-right'))}
    >
      <div className="event-menu-list">
        {menuItems.map((item) => (
          <button
            key={item.id}
            type="button"
            id={item.id}
            className="event-menu-btn"
            onClick={() => navigateWithViewTransition(navigate, item.path, 'vt-slide-in-right', {
              state: { fromEventMenu: true, eventMenuFromDiary: Boolean(location.state?.fromDiary) },
            })}
          >
            <span className="event-menu-icon" aria-hidden="true">{item.icon}</span>
            <span className="event-menu-label">{item.label}</span>
          </button>
        ))}
      </div>
    </SubViewLayout>
  );
}
