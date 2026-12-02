import {
  DEFAULT_MEDICATION_ICON,
  DEFAULT_MEDICATION_ICON_COLOR,
  MEDICATION_ICON_TYPES,
  getMedicationIconColor,
} from '../../utils/medicationDisplay';

// Crisp inline SVG medication icons with customizable pill/bottle color
// (PLAN21 M28). Supports: capsule, round-pill, oval-pill, liquid-bottle.
export default function MedicationIcon({
  icon = DEFAULT_MEDICATION_ICON,
  color = DEFAULT_MEDICATION_ICON_COLOR,
  size = 24,
  className = '',
}) {
  const iconType = MEDICATION_ICON_TYPES.includes(icon) ? icon : DEFAULT_MEDICATION_ICON;
  const palette = getMedicationIconColor(color);
  const colorId = palette.id;

  return (
    <svg
      viewBox="0 0 32 32"
      width={size}
      height={size}
      className={className}
      aria-hidden="true"
      data-med-icon={iconType}
      data-med-color={colorId}
    >
      {iconType === 'capsule' && (
        <g transform="rotate(-35 16 16)">
          <rect x="6" y="10" width="20" height="12" rx="6" fill={palette.accent} stroke={palette.stroke} strokeWidth="2" />
          <path d="M16 10h4a6 6 0 0 1 0 12h-4V10z" fill={palette.fill} stroke={palette.stroke} strokeWidth="2" />
          <line x1="16" y1="10" x2="16" y2="22" stroke={palette.stroke} strokeWidth="1.8" />
        </g>
      )}

      {iconType === 'round-pill' && (
        <g>
          <circle cx="16" cy="16" r="10.5" fill={palette.fill} stroke={palette.stroke} strokeWidth="2" />
          <line x1="9" y1="23" x2="23" y2="9" stroke={palette.stroke} strokeWidth="1.8" strokeLinecap="round" opacity="0.65" />
          <path d="M10.5 11.5a7 7 0 0 1 5.5-2.5" fill="none" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" opacity="0.7" />
        </g>
      )}

      {iconType === 'oval-pill' && (
        <g transform="rotate(-25 16 16)">
          <rect x="5" y="9.5" width="22" height="13" rx="6.5" fill={palette.fill} stroke={palette.stroke} strokeWidth="2" />
          <line x1="16" y1="10" x2="16" y2="22" stroke={palette.stroke} strokeWidth="1.8" opacity="0.65" />
          <path d="M9.5 13h4" fill="none" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" opacity="0.75" />
        </g>
      )}

      {iconType === 'liquid-bottle' && (
        <g>
          {/* Cap */}
          <rect x="11.5" y="4" width="9" height="4.5" rx="1.5" fill={palette.stroke} />
          {/* Neck */}
          <rect x="12.5" y="8.5" width="7" height="2.5" fill={palette.accent} stroke={palette.stroke} strokeWidth="1.6" />
          {/* Bottle body */}
          <rect x="8.5" y="11" width="15" height="16.5" rx="3.5" fill={palette.accent} stroke={palette.stroke} strokeWidth="2" />
          {/* Liquid level */}
          <path d="M9.5 18.5h13v5.5a2.5 2.5 0 0 1-2.5 2.5h-8a2.5 2.5 0 0 1-2.5-2.5v-5.5z" fill={palette.fill} />
          {/* Label cross */}
          <rect x="11.5" y="14" width="9" height="7" rx="1.2" fill="#FFFFFF" stroke={palette.stroke} strokeWidth="1.2" />
          <line x1="16" y1="15.5" x2="16" y2="19.5" stroke={palette.stroke} strokeWidth="1.5" strokeLinecap="round" />
          <line x1="14" y1="17.5" x2="18" y2="17.5" stroke={palette.stroke} strokeWidth="1.5" strokeLinecap="round" />
        </g>
      )}
    </svg>
  );
}
