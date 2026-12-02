import { describe, expect, it } from 'vitest';
import { activateLocale } from '../i18n/setup';
import {
  DEFAULT_MEDICATION_ICON,
  DEFAULT_MEDICATION_ICON_COLOR,
  MEDICATION_ICON_COLORS,
  MEDICATION_ICON_TYPES,
  MEDICATION_UNITS,
  doseSuggestionsForUnit,
  formatMedicationDose,
  medicationUnitLabel,
} from './medicationDisplay';

describe('medicationDisplay helpers', () => {
  it('exposes the 4 icon types, 7 colors, defaults, and expanded units', () => {
    expect(MEDICATION_ICON_TYPES).toEqual(['capsule', 'round-pill', 'oval-pill', 'liquid-bottle']);
    expect(DEFAULT_MEDICATION_ICON).toBe('capsule');
    expect(MEDICATION_ICON_COLORS.map((c) => c.id)).toEqual([
      'white',
      'yellow',
      'orange',
      'pink',
      'blue',
      'green',
      'purple',
    ]);
    expect(DEFAULT_MEDICATION_ICON_COLOR).toBe('blue');
    expect(MEDICATION_UNITS).toEqual(['mg', 'ml', 'mcg', 'tablet', 'capsule', 'drop', 'packet']);
  });

  it('localizes unit labels across en, zh-HK, and zh-CN', () => {
    activateLocale('en');
    expect(medicationUnitLabel('mg')).toBe('mg');
    expect(medicationUnitLabel('ml')).toBe('ml');
    expect(medicationUnitLabel('mcg')).toBe('mcg');
    expect(medicationUnitLabel('tablet')).toBe('tablet');
    expect(medicationUnitLabel('capsule')).toBe('capsule');
    expect(medicationUnitLabel('drop')).toBe('drop');
    expect(medicationUnitLabel('packet')).toBe('packet');
    expect(medicationUnitLabel('custom')).toBe('custom');

    activateLocale('zh-HK');
    expect(medicationUnitLabel('tablet')).toBe('粒');
    expect(medicationUnitLabel('capsule')).toBe('膠囊');
    expect(medicationUnitLabel('drop')).toBe('滴');
    expect(medicationUnitLabel('packet')).toBe('包');

    activateLocale('zh-CN');
    expect(medicationUnitLabel('tablet')).toBe('粒');
    expect(medicationUnitLabel('capsule')).toBe('胶囊');
    expect(medicationUnitLabel('drop')).toBe('滴');
    expect(medicationUnitLabel('packet')).toBe('包');

    activateLocale('en');
  });

  it('formats dose + localized unit cleanly', () => {
    activateLocale('zh-HK');
    expect(formatMedicationDose('1', 'tablet')).toBe('1 粒');
    expect(formatMedicationDose('半', 'tablet')).toBe('半 粒');
    expect(formatMedicationDose('500', 'mg')).toBe('500 mg');
    expect(formatMedicationDose('', 'mg')).toBe('');

    activateLocale('en');
    expect(formatMedicationDose('1', 'tablet')).toBe('1 tablet');
    expect(formatMedicationDose('0.5', 'capsule')).toBe('0.5 capsule');
  });

  it('returns unit-aware and locale-aware dose suggestions', () => {
    expect(doseSuggestionsForUnit('tablet', 'zh-HK')).toContain('半');
    expect(doseSuggestionsForUnit('tablet', 'zh-HK')).toContain('1');
    expect(doseSuggestionsForUnit('tablet', 'en')).toContain('0.5');
    expect(doseSuggestionsForUnit('tablet', 'en')).not.toContain('半');
    expect(doseSuggestionsForUnit('mg', 'zh-HK')).toEqual(['25', '50', '100', '200', '250', '500', '1000']);
    expect(doseSuggestionsForUnit('ml', 'en')).toEqual(['1', '2.5', '5', '10', '15']);
    expect(doseSuggestionsForUnit('drop', 'zh-HK')).toEqual(['1', '2', '3', '5', '10']);
    expect(doseSuggestionsForUnit('packet', 'zh-HK')).toContain('半');
  });
});
