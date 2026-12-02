import usePageBodyClass from '../hooks/usePageBodyClass';

export default function EmergencyPage() {
  usePageBodyClass('page-emergency');
  return <div className="emergency-workspace" />;
}
