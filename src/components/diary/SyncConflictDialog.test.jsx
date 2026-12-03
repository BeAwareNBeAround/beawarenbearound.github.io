import { fireEvent, render, screen } from '@testing-library/react';
import { I18nProvider } from '@lingui/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { activateLocale, i18n } from '../../i18n/setup';
import { ENTRIES_STORE, tombstoneKey } from '../../services/diaryDb';
import SyncConflictDialog from './SyncConflictDialog';

describe('SyncConflictDialog (PLAN25 M34-002)', () => {
  beforeEach(() => {
    activateLocale('en');
  });

  it('displays local vs remote details, supports bulk selection, and submits per-conflict resolutions', () => {
    const conflicts = [
      {
        key: tombstoneKey(ENTRIES_STORE, 'e1'),
        store: ENTRIES_STORE,
        id: 'e1',
        kind: 'edit-edit',
        localRecord: { id: 'e1', type: 'seizure', time: '2026-09-14T10:00', updatedAt: '2026-09-14T10:05:00.000Z', data: { notes: 'Local note' } },
        remoteRecord: { id: 'e1', type: 'seizure', time: '2026-09-14T10:00', updatedAt: '2026-09-14T10:06:00.000Z', data: { notes: 'Drive note' } },
        localDeletedAt: null,
        remoteDeletedAt: null,
      },
      {
        key: tombstoneKey(ENTRIES_STORE, 'e2'),
        store: ENTRIES_STORE,
        id: 'e2',
        kind: 'edit-delete',
        localRecord: { id: 'e2', type: 'headache', time: '2026-09-14T11:00', updatedAt: '2026-09-14T11:05:00.000Z', data: { notes: 'Still on phone' } },
        remoteRecord: null,
        localDeletedAt: null,
        remoteDeletedAt: '2026-09-14T11:10:00.000Z',
      },
    ];
    const onResolve = vi.fn();
    const onCancel = vi.fn();

    render(
      <I18nProvider i18n={i18n}>
        <SyncConflictDialog conflicts={conflicts} onResolve={onResolve} onCancel={onCancel} />
      </I18nProvider>,
    );

    expect(screen.getByText(/Local note/)).toBeInTheDocument();
    expect(screen.getByText(/Drive note/)).toBeInTheDocument();
    expect(screen.getByText(/Still on phone/)).toBeInTheDocument();

    const applyBtn = screen.getByRole('button', { name: 'Apply & sync' });
    expect(applyBtn).toBeDisabled();

    // Bulk select all local, then override first to Keep both
    fireEvent.click(screen.getByRole('button', { name: 'Keep all from this device' }));
    expect(applyBtn).not.toBeDisabled();

    fireEvent.click(screen.getByRole('radio', { name: 'Keep both' }));
    fireEvent.click(applyBtn);

    expect(onResolve).toHaveBeenCalledWith({
      [conflicts[0].key]: 'keep-both',
      [conflicts[1].key]: 'keep-local',
    });
  });
});
