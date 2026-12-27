/**
 * DUKAAN PRO — MOBILE RESPONSIVE & iOS SAFE-AREA E2E TESTS
 *
 * Verifies every major page, header, bottom navigation bar, action button,
 * and modal dialog on an iPhone-sized mobile viewport (393x852):
 *  - Zero horizontal overflow (scrollWidth <= innerWidth)
 *  - Top headers & mobile menus visible and tappable
 *  - Bottom navigation bar visible and functional
 *  - Action buttons stay 100% within the viewport (no right-edge clipping)
 *  - Modals/Dialogs stay within viewport bounds (never clipped behind Dynamic Island)
 *  - Customer Profile modal header, Printer button, and Close button do not overlap
 */

import { test, expect, Page, Locator } from '@playwright/test';

const EMAIL_A = process.env.E2E_TEST_EMAIL || 'test.cashier@example.com';
const PASS_A = process.env.E2E_TEST_PASSWORD || 'TestPassword123!';

async function loginMobile(page: Page) {
  await page.goto('/login');
  await page.waitForSelector('input[type="email"]', { state: 'visible', timeout: 20000 });
  await assertNoHorizontalOverflow(page, '/login');

  await page.fill('input[type="email"]', EMAIL_A);
  await page.fill('input[type="password"]', PASS_A);
  await page.click('button[type="submit"]');
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 25000 });
}

async function assertNoHorizontalOverflow(page: Page, contextLabel: string) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));

  expect(
    metrics.scrollWidth,
    `[${contextLabel}] Horizontal overflow detected: scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`
  ).toBeLessThanOrEqual(metrics.innerWidth + 1);
}

async function assertInsideViewport(page: Page, locator: Locator, label: string, margin = 0) {
  await expect(locator, `[${label}] should be visible`).toBeVisible({ timeout: 15000 });
  const viewport = page.viewportSize()!;

  await expect
    .poll(
      async () => {
        const box = await locator.boundingBox();
        if (!box) return 'no-box';
        if (box.x < -1) return `left-clipped:${box.x.toFixed(1)}`;
        if (box.x + box.width > viewport.width + 1)
          return `right-clipped:${(box.x + box.width).toFixed(1)}>${viewport.width}`;
        if (box.y < margin - 1) return `top-clipped:${box.y.toFixed(1)}<${margin}`;
        if (box.y + box.height > viewport.height - margin + 1)
          return `bottom-clipped:${(box.y + box.height).toFixed(1)}>${viewport.height - margin}`;
        return 'ok';
      },
      { message: `[${label}] should stay within mobile viewport`, timeout: 6000 }
    )
    .toBe('ok');

  const box = await locator.boundingBox();
  return box!;
}

test.describe('Mobile Responsive & Safe-Area Audit (iPhone 393x852)', () => {
  test.use({
    viewport: { width: 393, height: 852 },
    isMobile: true,
    hasTouch: true,
    actionTimeout: 15_000,
  });
  test.setTimeout(90_000);

  test('Full mobile walkthrough across all pages and modals', async ({ page }) => {
    await test.step('1. Login page & authentication', async () => {
      await loginMobile(page);
    });

    await test.step('2. Dashboard overview, header, bottom nav & drawer', async () => {
      await expect(page.locator('header').first()).toBeVisible({ timeout: 15000 });
      await assertNoHorizontalOverflow(page, '/dashboard');

      const header = page.locator('header').first();
      await assertInsideViewport(page, header, 'Dashboard Header');

      const menuTrigger = header.locator('button').first();
      await assertInsideViewport(page, menuTrigger, 'Dashboard Hamburger Button');

      const bottomNav = page.locator('nav').last();
      await assertInsideViewport(page, bottomNav, 'Mobile Bottom Nav');
      const bottomNavItems = bottomNav.locator('a, button');
      await expect(bottomNavItems).toHaveCount(5);

      // Open drawer from More/Kale button and navigate to Expenses
      await bottomNavItems.last().click();
      const sheet = page.locator('[data-slot="sheet-content"]');
      await assertInsideViewport(page, sheet, 'Mobile Sidebar Sheet');

      await sheet.locator('a[href="/dashboard/expenses"]').click();
      await expect(page).toHaveURL(/\/dashboard\/expenses/, { timeout: 15000 });
      await expect(sheet).toBeHidden({ timeout: 5000 });
    });

    await test.step('3. Expenses page & Add Expense modal', async () => {
      await page.waitForTimeout(500);
      await assertNoHorizontalOverflow(page, '/dashboard/expenses');

      const recordExpenseBtn = page.locator('button', { hasText: /Record Expense|Diiwaangali Kharash/i });
      await expect(recordExpenseBtn).toBeEnabled({ timeout: 15000 });
      await assertInsideViewport(page, recordExpenseBtn, 'Expenses: Record Expense Button');

      await recordExpenseBtn.click();
      const expenseDialog = page.locator('[data-slot="dialog-content"]');
      await assertInsideViewport(page, expenseDialog, 'Expenses: Add Expense Dialog', 8);
      await page.keyboard.press('Escape');
      await expect(expenseDialog).toBeHidden({ timeout: 5000 });
    });

    await test.step('4. Customers page, Add Customer & Customer Profile modal', async () => {
      await page.goto('/dashboard/customers');
      await page.waitForSelector('h2', { state: 'visible', timeout: 15000 });
      await page.waitForTimeout(800);
      await assertNoHorizontalOverflow(page, '/dashboard/customers');

      const importCustBtn = page.locator('button', { hasText: /Import CSV|QuickBooks/i }).first();
      const addCustBtn = page.locator('button', { hasText: /Add Customer|Macmiil Cusub/i }).first();
      await expect(addCustBtn).toBeEnabled({ timeout: 15000 });
      await assertInsideViewport(page, importCustBtn, 'Customers: Import CSV Button');
      await assertInsideViewport(page, addCustBtn, 'Customers: Add Customer Button');

      await addCustBtn.click();
      const addCustDialog = page.locator('[data-slot="dialog-content"]');
      await assertInsideViewport(page, addCustDialog, 'Customers: Add Customer Dialog', 8);
      await page.keyboard.press('Escape');
      await expect(addCustDialog).toBeHidden({ timeout: 5000 });

      const firstCustomerCard = page.locator('[data-testid="customer-mobile-card"]').first();
      if (await firstCustomerCard.isVisible().catch(() => false)) {
        await assertInsideViewport(page, firstCustomerCard, 'Customers: First Mobile Card');
        await firstCustomerCard.click();
        const profileDialog = page.locator('[data-slot="dialog-content"]').first();
        await assertInsideViewport(page, profileDialog, 'Customers: Profile Modal', 8);

        const headerButtons = profileDialog.locator('button').filter({ has: page.locator('svg') });
        const printBtnBox = await headerButtons.nth(0).boundingBox();
        const closeBtnBox = await headerButtons.nth(1).boundingBox();
        expect(printBtnBox).not.toBeNull();
        expect(closeBtnBox).not.toBeNull();
        expect(
          printBtnBox!.x + printBtnBox!.width,
          'Printer button and Close button must not overlap'
        ).toBeLessThanOrEqual(closeBtnBox!.x + 1);

        // Tap Printer button -> verify Balance Statement Modal opens cleanly on mobile with Debt Items section!
        await headerButtons.nth(0).click();
        const statementDialog = page.locator('[data-slot="dialog-content"]', {
          hasText: /Balance Statement|Warqadda Deynta/i,
        });
        await assertInsideViewport(page, statementDialog, 'Customers: Balance Statement Modal', 8);
        await expect(
          statementDialog.locator('text=/Items Taken on Debt|Alaabta Deynta lagu Qaatay/i')
        ).toBeVisible({ timeout: 10000 });
        await assertInsideViewport(
          page,
          statementDialog.locator('button', { hasText: /Share \/ Image|Dir \/ Sawir/i }),
          'Statement: Share/Image Button'
        );
        await assertInsideViewport(
          page,
          statementDialog.locator('button', { hasText: /Save \/ PDF|PDF \/ Daabac/i }),
          'Statement: Save/PDF Button'
        );
        await page.keyboard.press('Escape');
        await expect(statementDialog).toBeHidden({ timeout: 5000 });

        // Tap Delete Profile button -> verify iOS-safe confirmation dialog opens & cancels cleanly
        await profileDialog.locator('button', { hasText: /Delete Profile/i }).click();
        const confirmDeleteDialog = page.locator('[data-slot="dialog-content"]', {
          hasText: /Delete Customer\?|Ma tirtiraysaa Macmiilkan\?/i,
        });
        await assertInsideViewport(page, confirmDeleteDialog, 'Customers: Delete Confirm Dialog', 8);
        await confirmDeleteDialog.locator('button', { hasText: /Cancel|Maya/i }).click();
        await expect(confirmDeleteDialog).toBeHidden({ timeout: 5000 });

        // Close profile modal
        await headerButtons.nth(1).click();
        await expect(profileDialog).toBeHidden({ timeout: 5000 });
      }
    });

    await test.step('5. Inventory page & Add Product modal', async () => {
      await page.goto('/dashboard/inventory');
      await page.waitForSelector('h2', { state: 'visible', timeout: 15000 });
      await page.waitForTimeout(800);
      await assertNoHorizontalOverflow(page, '/dashboard/inventory');

      const importInvBtn = page.locator('button', { hasText: /Import CSV|QuickBooks/i }).first();
      const addProdBtn = page.locator('button', { hasText: /Add Product|Ku dar|Badeeco/i }).first();
      await expect(addProdBtn).toBeEnabled({ timeout: 15000 });
      await assertInsideViewport(page, importInvBtn, 'Inventory: Import Button');
      await assertInsideViewport(page, addProdBtn, 'Inventory: Add Product Button');

      await addProdBtn.click();
      const addProdDialog = page.locator('[data-slot="dialog-content"]');
      await assertInsideViewport(page, addProdDialog, 'Inventory: Add Product Dialog', 8);
      await page.keyboard.press('Escape');
      await expect(addProdDialog).toBeHidden({ timeout: 5000 });

      // Verify Mobile Inventory Card has Edit & Delete buttons 100% inside viewport!
      const firstInvCard = page.locator('[data-testid="inventory-mobile-card"]').first();
      if (await firstInvCard.isVisible().catch(() => false)) {
        await assertInsideViewport(page, firstInvCard, 'Inventory: First Mobile Card');
        const editBtn = firstInvCard.locator('button', { hasText: /Edit|Bedel/i });
        const deleteBtn = firstInvCard.locator('button').last();
        await assertInsideViewport(page, editBtn, 'Inventory: Mobile Edit Button');
        await assertInsideViewport(page, deleteBtn, 'Inventory: Mobile Delete Button');

        // Tap Edit to verify Edit Product modal opens cleanly
        await editBtn.click();
        const editProdDialog = page.locator('[data-slot="dialog-content"]');
        await assertInsideViewport(page, editProdDialog, 'Inventory: Edit Product Dialog', 8);
        await page.keyboard.press('Escape');
        await expect(editProdDialog).toBeHidden({ timeout: 5000 });
      }
    });

    await test.step('6. Invoices page', async () => {
      await page.goto('/dashboard/invoices');
      await page.waitForSelector('h2', { state: 'visible', timeout: 15000 });
      await page.waitForTimeout(800);
      await assertNoHorizontalOverflow(page, '/dashboard/invoices');
    });

    await test.step('7. Settings page (Profile & Financial tabs)', async () => {
      await page.goto('/dashboard/settings');
      await page.waitForSelector('h2', { state: 'visible', timeout: 15000 });
      await page.waitForTimeout(800);
      await assertNoHorizontalOverflow(page, '/dashboard/settings');

      const saveSettingsBtn = page.locator('button', { hasText: /Save All Changes|Kaydi Isbedelka/i });
      await assertInsideViewport(page, saveSettingsBtn, 'Settings: Save Button');

      const financeTab = page.locator('[role="tab"]').nth(1);
      await financeTab.click();
      await page.waitForTimeout(300);
      await assertNoHorizontalOverflow(page, '/dashboard/settings (Financial Tab)');
    });

    await test.step('8. POS page, floating cart drawer & checkout modal', async () => {
      await page.goto('/pos');
      await expect(page.locator('text=/Cashier Layout|Meesha Iibka/i')).toBeVisible({ timeout: 20000 });
      await page.waitForTimeout(800);
      await assertNoHorizontalOverflow(page, '/pos');

      const posHeader = page.locator('header').first();
      await assertInsideViewport(page, posHeader, 'POS Header');

      const scanBtn = page.locator('button', { hasText: /Scan Barcode|Scan Barkood/i });
      await assertInsideViewport(page, scanBtn, 'POS: Scan Barcode Button');

      // Use force: true because the floating cart button has CSS animate-bounce
      const floatingCartBtn = page.locator('div.fixed button').last();
      await assertInsideViewport(page, floatingCartBtn, 'POS: Floating Cart Button');
      await floatingCartBtn.click({ force: true });
      await page.waitForTimeout(400);

      const proceedBtn = page.locator('button', { hasText: /Proceed to Payment|Guda-Gal Lacagta/i });
      await assertInsideViewport(page, proceedBtn, 'POS: Cart Proceed Button');
    });
  });
});
