import { t } from '@lingui/core/macro';
import { useNavigate } from 'react-router-dom';
import SubViewLayout from '../components/SubViewLayout';
import usePageBodyClass from '../hooks/usePageBodyClass';
import { SOCIAL_MEDIA_LINKS } from '../data/resourceLinks';
import { navigateWithViewTransition } from '../utils/viewTransition';
import '../styles/resource.css';

function SocialLogo({ id }) {
  if (id === 'facebook') {
    return (
      <svg
        className="resource-social-icon"
        data-social-icon="facebook"
        aria-hidden="true"
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
      >
        <circle cx="12" cy="12" r="11" fill="#1877F2" />
        <path
          d="M15.12 15.42L15.61 12.22H12.54V10.14C12.54 9.27 12.97 8.42 14.34 8.42H15.73V5.7C15.73 5.7 14.47 5.48 13.26 5.48C10.74 5.48 9.09 7.01 9.09 9.78V12.22H6.28V15.42H9.09V22.7C9.66 22.89 10.26 23 10.89 23C11.46 23 12.01 22.92 12.54 22.77V15.42H15.12Z"
          fill="#FFFFFF"
        />
      </svg>
    );
  }

  if (id === 'instagram') {
    return (
      <svg
        className="resource-social-icon"
        data-social-icon="instagram"
        aria-hidden="true"
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
      >
        <defs>
          <radialGradient id="efhk-ig-grad" cx="30%" cy="107%" r="150%">
            <stop offset="0%" stopColor="#FDF497" />
            <stop offset="5%" stopColor="#FDF497" />
            <stop offset="45%" stopColor="#FD5949" />
            <stop offset="60%" stopColor="#D6249F" />
            <stop offset="90%" stopColor="#285AEB" />
          </radialGradient>
        </defs>
        <rect x="2" y="2" width="20" height="20" rx="5.5" fill="url(#efhk-ig-grad)" />
        <rect x="6.5" y="6.5" width="11" height="11" rx="3.2" stroke="#FFFFFF" strokeWidth="1.6" />
        <circle cx="12" cy="12" r="2.7" stroke="#FFFFFF" strokeWidth="1.6" />
        <circle cx="15.7" cy="8.3" r="0.9" fill="#FFFFFF" />
      </svg>
    );
  }

  return null;
}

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
            <span className="resource-item-label">
              <SocialLogo id={item.id} />
              <span>{item.label}</span>
            </span>
            <span aria-hidden="true">➔</span>
          </a>
        ))}
      </div>
    </SubViewLayout>
  );
}
