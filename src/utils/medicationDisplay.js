// Shared medication icon definitions, color palette, unit localization, and
// unit-aware dosage suggestions (PLAN21 M28).
import { t } from '@lingui/core/macro';

export const MEDICATION_ICON_TYPES = ['capsule', 'round-pill', 'oval-pill', 'liquid-bottle'];
export const DEFAULT_MEDICATION_ICON = 'capsule';

export const MEDICATION_ICON_COLORS = [
  { id: 'white', fill: '#FFFFFF', accent: '#E5E7EB', stroke: '#6B7280' },
  { id: 'yellow', fill: '#FDE047', accent: '#FEF08A', stroke: '#A16207' },
  { id: 'orange', fill: '#FB923C', accent: '#FED7AA', stroke: '#C2410C' },
  { id: 'pink', fill: '#F472B6', accent: '#FBCFE8', stroke: '#BE185D' },
  { id: 'blue', fill: '#60A5FA', accent: '#BFDBFE', stroke: '#1D4ED8' },
  { id: 'green', fill: '#4ADE80', accent: '#BBF7D0', stroke: '#15803D' },
  { id: 'purple', fill: '#C084FC', accent: '#E9D5FF', stroke: '#7E22CE' },
];
export const DEFAULT_MEDICATION_ICON_COLOR = 'blue';

export const MEDICATION_UNITS = ['mg', 'ml', 'mcg', 'tablet', 'capsule', 'drop', 'packet'];

export function getMedicationIconColor(colorId) {
  return MEDICATION_ICON_COLORS.find((c) => c.id === colorId) ?? MEDICATION_ICON_COLORS.find((c) => c.id === DEFAULT_MEDICATION_ICON_COLOR);
}

export function medicationIconLabel(iconType) {
  switch (iconType) {
    case 'capsule':
      return t({ id: 'medication.icon.capsule', message: 'Capsule' });
    case 'round-pill':
      return t({ id: 'medication.icon.roundPill', message: 'Round pill' });
    case 'oval-pill':
      return t({ id: 'medication.icon.ovalPill', message: 'Oval pill' });
    case 'liquid-bottle':
      return t({ id: 'medication.icon.liquidBottle', message: 'Liquid medicine' });
    default:
      return iconType;
  }
}

export function medicationColorLabel(colorId) {
  switch (colorId) {
    case 'white':
      return t({ id: 'medication.color.white', message: 'White' });
    case 'yellow':
      return t({ id: 'medication.color.yellow', message: 'Yellow' });
    case 'orange':
      return t({ id: 'medication.color.orange', message: 'Orange' });
    case 'pink':
      return t({ id: 'medication.color.pink', message: 'Pink' });
    case 'blue':
      return t({ id: 'medication.color.blue', message: 'Blue' });
    case 'green':
      return t({ id: 'medication.color.green', message: 'Green' });
    case 'purple':
      return t({ id: 'medication.color.purple', message: 'Purple' });
    default:
      return colorId;
  }
}

export function medicationUnitLabel(unit) {
  switch (unit) {
    case 'tablet':
      return t({ id: 'medication.unit.tablet', message: 'tablet' });
    case 'capsule':
      return t({ id: 'medication.unit.capsule', message: 'capsule' });
    case 'drop':
      return t({ id: 'medication.unit.drop', message: 'drop' });
    case 'packet':
      return t({ id: 'medication.unit.packet', message: 'packet' });
    case 'mg':
    case 'ml':
    case 'mcg':
      return unit;
    default:
      return unit ?? '';
  }
}

export function formatMedicationDose(dose, unit) {
  const cleanDose = String(dose ?? '').trim();
  if (!cleanDose) return '';
  const unitText = medicationUnitLabel(unit);
  return unitText ? `${cleanDose} ${unitText}` : cleanDose;
}

export function doseSuggestionsForUnit(unit, locale = 'zh-HK') {
  const isZh = typeof locale === 'string' && locale.toLowerCase().startsWith('zh');
  const half = isZh ? '半' : '0.5';
  switch (unit) {
    case 'tablet':
    case 'capsule':
      return [half, '1', '1.5', '2', '3'];
    case 'mg':
      return ['25', '50', '100', '200', '250', '500', '1000'];
    case 'ml':
      return ['1', '2.5', '5', '10', '15'];
    case 'mcg':
      return ['50', '100', '250', '500'];
    case 'drop':
      return ['1', '2', '3', '5', '10'];
    case 'packet':
      return [half, '1', '2'];
    default:
      return ['1', '2', '5'];
  }
}
