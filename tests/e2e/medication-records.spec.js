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
    await expect(page.getByRole('status')).toBeVisible();

    // 3. Verify in Diary Recent 5
    await page.locator('.subview-back-btn').click();
    await page.locator('.subview-back-btn').click();
    await expect(page).toHaveURL(/\/diary$/);
    await expect(page.locator('.recent-entry-card')).toHaveCount(1);
    await expect(page.locator('.recent-entry-icon').first()).toHaveText('💊');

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
});
