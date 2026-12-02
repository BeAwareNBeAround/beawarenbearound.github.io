import { t } from '@lingui/core/macro';
import { useNavigate } from 'react-router-dom';
import SubViewLayout from '../components/SubViewLayout';
import usePageBodyClass from '../hooks/usePageBodyClass';
import { navigateWithViewTransition } from '../utils/viewTransition';
import '../styles/resource.css';

export default function ResourceCoursesPage() {
  const navigate = useNavigate();
  usePageBodyClass('page-resource');

  return (
    <SubViewLayout
      title={t({ id: 'resource.courses.title', message: 'Online courses' })}
      onBack={() => navigateWithViewTransition(navigate, '/resource', 'vt-slide-out-right')}
      containerId="resourceCoursesContainer"
    >
      <div className="coming-soon-card">
        <div className="coming-soon-icon" aria-hidden="true">📚</div>
        <p className="coming-soon-text">{t({ id: 'diary.comingSoon', message: 'Coming soon' })}</p>
      </div>
    </SubViewLayout>
  );
}
