import { describe, expect, it } from 'vitest';
import { activateLocale } from '../../i18n/setup';
import { calendarLabel } from './calendarLabel';

describe('calendarLabel', () => {
  it('announces taken, late, missed, and unrecorded counts in English', () => {
    activateLocale('en');
    const label = calendarLabel(
      { meds: ['taken', 'late', 'missed', ''], eventDot: true, lines: ['period', 'illness'] },
      'Mon 14',
    );
    expect(label).toBe('Mon 14, Taken: 1, Late: 1, Missed: 1, Not recorded: 1, Seizure/Headache, Period, Illness/Stress');
  });

  it('localizes late count in zh-HK and zh-CN', () => {
    activateLocale('zh-HK');
    expect(calendarLabel({ meds: ['late'], eventDot: false, lines: [] }, '一 14')).toBe('一 14, 遲服: 1');

    activateLocale('zh-CN');
    expect(calendarLabel({ meds: ['late'], eventDot: false, lines: [] }, '一 14')).toBe('一 14, 迟服: 1');
  });
});
