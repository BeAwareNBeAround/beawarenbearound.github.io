import { t } from '@lingui/core/macro';
import './SubViewLayout.css';

export function SubViewHeader({ title, onBack, backLabel, action }) {
  const resolvedBackLabel = backLabel ?? t({ id: 'diary.eventLog.back', message: '← Back' });

  return (
    <header className="subview-header diary-subheader">
      <div className="subview-header-inner">
        <button type="button" className="subview-back-btn back-btn" onClick={onBack}>
          {resolvedBackLabel}
        </button>
        <h1 className="subview-header-title header-title">{title}</h1>
        <div className="subview-header-action">{action || null}</div>
      </div>
    </header>
  );
}

export default function SubViewLayout({
  title,
  onBack,
  backLabel,
  action,
  containerId,
  className,
  contentClassName,
  children,
}) {
  const layoutClass = className ? `subview-layout ${className}` : 'subview-layout';
  const contentClass = contentClassName ? `app-container ${contentClassName}` : 'app-container';

  return (
    <div className={layoutClass}>
      <SubViewHeader title={title} onBack={onBack} backLabel={backLabel} action={action} />
      <div className={contentClass} id={containerId}>
        {children}
      </div>
    </div>
  );
}
