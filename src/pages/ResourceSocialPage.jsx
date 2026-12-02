import { t } from '@lingui/core/macro';
import { useNavigate } from 'react-router-dom';
import SubViewLayout from '../components/SubViewLayout';
import usePageBodyClass from '../hooks/usePageBodyClass';
import { SOCIAL_MEDIA_LINKS } from '../data/resourceLinks';
import { navigateWithViewTransition } from '../utils/viewTransition';
import '../styles/resource.css';

export default function ResourceSocialPage() {
  const navigate = useNavigate();
  usePageBodyClass('page-resource');

  return (
    <SubViewLayout
      title={t({ id: 'resource.social.title', message: 'Social media' })}
      onBack={() => navigateWithViewTransition(navigate, '/resource', 'vt-slide-out-right')}
      containerId="resourceSocialContainer"
    >
      <div className="resource-list">
        {SOCIAL_MEDIA_LINKS.map((item) => (
          <a
            key={item.id}
            href={item.href}
            target="_blank"
            rel="noopener noreferrer"
            className="resource-item"
          >
            <span>{item.label}</span>
            <span aria-hidden="true">➔</span>
          </a>
        ))}
      </div>
    </SubViewLayout>
  );
}
