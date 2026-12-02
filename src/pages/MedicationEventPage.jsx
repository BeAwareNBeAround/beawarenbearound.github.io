import { t } from '@lingui/core/macro';
import { useNavigate } from 'react-router-dom';
import SubViewLayout from '../components/SubViewLayout';
import usePageBodyClass from '../hooks/usePageBodyClass';
import { navigateWithViewTransition } from '../utils/viewTransition';
import '../styles/event-log.css';

export default function MedicationEventPage() {
  const navigate = useNavigate();
  usePageBodyClass('page-event-log');

  return (
    <SubViewLayout
      title={t({ id: 'diary.meds', message: 'Medication record' })}
      onBack={() => navigateWithViewTransition(navigate, '/diary/event', 'vt-slide-out-right')}
    >
      <div className="coming-soon-card">
        <div className="coming-soon-icon" aria-hidden="true">💊</div>
        <p className="coming-soon-text">{t({ id: 'diary.comingSoon', message: 'Coming soon' })}</p>
      </div>
    </SubViewLayout>
  );
}
