import { expect, test } from '@playwright/test';
import { mockCounterRoute } from './mock-counter';

// Tiny valid 1x1 PNG buffer for testing optional pill photo upload & zoom.
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
  'base64',
);

test.describe('Medication records journey (PLAN18 / M25)', () => {
  test.beforeEach(async ({ page }) => {
    await mockCounterRoute(page);
    await page.setViewportSize({ width: 375, height: 812 });
  });

  test('Profile baseline meds with photo -> FAB medication log -> Recent 5 -> Entries filter -> Detail Edit & Delete', async ({ page }) => {
    // 1. Go to Diary -> Personal medical profile -> add baseline ASM with photo
    await page.goto('/diary');
    await page.locator('.profile-card').click();
    await expect(page).toHaveURL(/\/diary\/profile$/);

    const medsAccordion = page.getByTestId('accordion-meds');
    await medsAccordion.locator('.accordion-header').click();
    await medsAccordion.locator('.add-btn').click();

    const dialog = page.locator('dialog.med-form-dialog');
    await expect(dialog).toBeVisible();

    // Attach optional pill photo via gallery input
    const fileInput = dialog.locator('input[type="file"]').last();
    await fileInput.setInputFiles({ name: 'pill.png', mimeType: 'image/png', buffer: TINY_PNG });

    // Pick Levetiracetam from library & set asymmetric doses (500 morning / 1000 evening)
    await dialog.locator('#med-name-input').fill('Keppra');
    await dialog.locator('.med-search-item').first().click();
    const doseInputs = dialog.locator('.med-slot-edit-row input[type="text"]');
    await doseInputs.nth(0).fill('500');
    await doseInputs.nth(1).fill('1000');
    await dialog.locator('.med-form-submit').click();

    await expect(medsAccordion.locator('.med-regimen-card')).toHaveCount(1);
    await expect(medsAccordion.locator('.med-photo-thumb img')).toBeVisible();

    // Verify persistence across full reload
    await page.reload();
    await medsAccordion.locator('.accordion-header').click();
    await expect(medsAccordion.locator('.med-regimen-card')).toHaveCount(1);

    // 2. Navigate back to Diary -> FAB -> Medication record
    await page.locator('.subview-back-btn').click();
    await expect(page).toHaveURL(/\/diary$/);
    await page.locator('#fabRecord').click();
    await expect(page).toHaveURL(/\/diary\/event$/);
    await page.locator('#btn-meds').click();
    await expect(page).toHaveURL(/\/diary\/event\/medication$/);

    // Derived Morning and Evening slots exist, with pill thumbnail and only Taken / Taken late
    await expect(page.locator('.med-slot-card')).toHaveCount(2);
    await expect(page.locator('.med-status-btn')).toHaveCount(2);
    await expect(page.locator('.med-photo-thumb img')).toBeVisible();

    // Tap photo thumbnail -> zoom lightbox opens and closes
    await page.locator('.med-photo-thumb').first().click();
    await expect(page.locator('dialog.med-photo-lightbox')).toBeVisible();
    await page.locator('.med-photo-close-btn').click();
    await expect(page.locator('dialog.med-photo-lightbox')).toHaveCount(0);

    // Log Morning slot as Taken late with a note
    await page.locator('.med-slot-card').first().click();
    await page.locator('.med-status-btn').nth(1).click();
    await page.locator('#med-notes').fill('Taken after breakfast');
    await page.locator('.subview-action-btn').click();
    // 3. Redirects straight to Diary with flash toast + [Edit] link, and Recent 5 shows the new entry.
    await expect(page).toHaveURL(/\/diary$/);
    const flash = page.getByRole('status');
    await expect(flash).toContainText('服藥記錄已儲存');
    await expect(flash.getByRole('button', { name: '編輯' })).toBeVisible();
    await expect(page.locator('.recent-entry-card')).toHaveCount(1);
    await expect(page.locator('.recent-entry-icon').first()).toHaveText('💊');

    // Clicking [Edit] in the flash message opens the created record in edit mode, and Back returns to Diary.
    await flash.getByRole('button', { name: '編輯' }).click();
    await expect(page).toHaveURL(/\/diary\/event\/medication\?edit=/);
    await page.locator('.subview-back-btn').click();
    await expect(page).toHaveURL(/\/diary$/);

    // 4. Go to All Entries -> test type filter bar
    await page.locator('.see-all-btn').click();
    await expect(page).toHaveURL(/\/diary\/entries$/);
    await expect(page.locator('.recent-entry-card')).toHaveCount(1);

    const filterChips = page.locator('.entries-filter-chip');
    await filterChips.nth(1).click(); // Seizure -> 0 entries
    await expect(page.locator('.recent-entry-card')).toHaveCount(0);
    await expect(page.locator('.recent-empty')).toBeVisible();

    await filterChips.nth(3).click(); // Medication -> 1 entry
    await expect(page.locator('.recent-entry-card')).toHaveCount(1);

    // 5. Open Detail -> Edit -> verify updated -> Delete
    await page.locator('.recent-entry-card').first().click();
    await expect(page).toHaveURL(/\/diary\/entry\//);
    await expect(page.locator('.entry-detail-notes')).toHaveText('Taken after breakfast');
    await expect(page.locator('.med-photo-thumb img')).toBeVisible();

    await page.locator('.edit-btn').click();
    await expect(page).toHaveURL(/\/diary\/event\/medication\?edit=/);
    await page.locator('#med-notes').fill('Updated medication note');
    await page.locator('.subview-action-btn').click();
    await expect(page).toHaveURL(/\/diary\/entry\//);
    await expect(page.locator('.entry-detail-notes')).toHaveText('Updated medication note');

    // Delete with ConfirmDialog
    await page.locator('.delete-btn').click();
    await page.locator('dialog.confirm-dialog .confirm-destructive-btn').click();
    await expect(page).toHaveURL(/\/diary\/entries$/);
    await expect(page.locator('.recent-entry-card')).toHaveCount(0);
  });

  test('zero-config setup shortcut expands & highlights meds in Profile, and unsaved Profile edits block Back and BottomNav', async ({ page }) => {
    await page.goto('/diary/event/medication');
    await page.locator('.med-zero-btn').click();
    await expect(page).toHaveURL(/\/diary\/profile$/);

    const medsAccordion = page.getByTestId('accordion-meds');
    await expect(medsAccordion).toHaveClass(/active/);
    await expect(medsAccordion.locator('.accordion-header')).toHaveAttribute('aria-expanded', 'true');

    // Edit a field in basics without saving -> blocks Back and BottomNav
    const basicsAccordion = page.getByTestId('accordion-basics');
    await basicsAccordion.locator('.accordion-header').click();
    await basicsAccordion.locator('input').first().fill('Dr Wong');

    await page.locator('.subview-back-btn').click();
    const backDialog = page.locator('dialog.confirm-dialog');
    await expect(backDialog).toBeVisible();
    await backDialog.locator('.confirm-cancel-btn').click();
    await expect(page).toHaveURL(/\/diary\/profile$/);

    await page.locator('.bottom-nav a[href="/resource"]').click();
    const navDialog = page.locator('dialog.confirm-dialog');
    await expect(navDialog).toBeVisible();
    await navDialog.locator('.confirm-destructive-btn').click();
    await expect(page).toHaveURL(/\/resource$/);
  });

  test('multi-medicine ad-hoc logging without Profile meds shows calendar dot and edits cleanly (PLAN21 / M28)', async ({ page }) => {
    await page.goto('/diary/event/medication');
    await expect(page.locator('.med-zero-banner')).toBeVisible();

    // First medicine: Keppra 500 mg
    await page.locator('#med-custom-name').fill('Keppra');
    await page.locator('#med-custom-dose').fill('500');

    // Add second medicine: Clobazam 半 粒
    await page.locator('.med-add-item-btn').click();
    await page.locator('#med-custom-name-1').fill('Clobazam');
    await page.locator('#med-custom-unit-1').selectOption('tablet');
    await page.locator('.med-custom-card').nth(1).locator('.med-custom-chip').first().click();

    await page.locator('.subview-action-btn').click();
    await expect(page.getByRole('status')).toBeVisible();

    // Verify green dot appears on today's calendar tile & Recent 5 displays both medicines
    await page.goto('/diary');
    await expect(page.locator('.weekly-calendar:not(.hidden) .calendar-day.today .m-dot.taken')).toHaveCount(1);
    const firstCard = page.locator('.recent-entry-card').first();
    await expect(firstCard).toContainText('Keppra 500 mg');
    await expect(firstCard).toContainText('Clobazam');

    // Open Detail -> Edit -> verify both medicines hydrate cleanly
    await firstCard.click();
    await expect(page.locator('.med-detail-row')).toHaveCount(2);
    await page.locator('.edit-btn').click();
    await expect(page.locator('#med-custom-name')).toHaveValue('Keppra');
    await expect(page.locator('#med-custom-name-1')).toHaveValue('Clobazam');
  });

  test('Profile icon+color, default dose autofill, used-med Delete warning, and past record fallback after deletion (PLAN21 / M28)', async ({ page }) => {
    // 1. Add Profile medication with oval-pill + yellow color + tablet + default dose autofill
    await page.goto('/diary/profile');
    const medsAccordion = page.getByTestId('accordion-meds');
    await medsAccordion.locator('.accordion-header').click();
    await medsAccordion.locator('.add-btn').click();

    const dialog = page.locator('dialog.med-form-dialog');
    await dialog.locator('.med-icon-choice').nth(2).click(); // oval-pill
    await dialog.locator('.med-color-swatch').nth(1).click(); // yellow
    await dialog.locator('#med-name-input').fill('Lamictal');
    await dialog.locator('#med-unit-select').selectOption('tablet');
    await dialog.locator('.med-dose-chip').first().click(); // half / 半

    const slotDoses = dialog.locator('.med-slot-edit-row input[type="text"]');
    const firstVal = await slotDoses.nth(0).inputValue();
    expect(firstVal).toBeTruthy();
    await expect(slotDoses.nth(1)).toHaveValue(firstVal);

    await dialog.locator('.med-form-submit').click();
    await expect(medsAccordion.locator('.med-regimen-card svg[data-med-icon="oval-pill"][data-med-color="yellow"]')).toBeVisible();

    // 2. Log Morning dose via scheduled slot
    await page.goto('/diary/event/medication');
    await page.locator('.med-slot-card').first().click();
    await page.locator('.subview-action-btn').click();
    await expect(page.getByRole('status')).toBeVisible();

    // 3. Return to Profile -> click Delete -> verify usage warning -> confirm Delete
    await page.goto('/diary/profile');
    await medsAccordion.locator('.accordion-header').click();
    await medsAccordion.locator('.med-mini-btn.danger').click();
    const confirmDialog = page.locator('dialog.confirm-dialog');
    await expect(confirmDialog).toBeVisible();
    await expect(confirmDialog.locator('.confirm-dialog-prompt')).toContainText(/調整劑量|调整剂量|Adjust dose/);
    await confirmDialog.locator('.confirm-destructive-btn').click();
    await expect(medsAccordion.locator('.med-regimen-card')).toHaveCount(0);

    // 4. Verify Diary calendar dot is STILL preserved and past record edits cleanly as name+dose+unit
    await page.goto('/diary');
    await expect(page.locator('.weekly-calendar:not(.hidden) .calendar-day.today .m-dot.taken')).toHaveCount(1);

    await page.locator('.recent-entry-card').first().click();
    await expect(page.locator('svg[data-med-icon="oval-pill"][data-med-color="yellow"]')).toBeVisible();
    await page.locator('.edit-btn').click();
    await expect(page.locator('#med-custom-name')).toHaveValue('Lamictal');
    await expect(page.locator('#med-custom-dose')).toHaveValue(firstVal);
    await page.locator('#med-notes').fill('Still editable after deletion');
    await page.locator('.subview-action-btn').click();
    await expect(page.locator('.entry-detail-notes')).toHaveText('Still editable after deletion');
  });
});
