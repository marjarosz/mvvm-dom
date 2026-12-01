import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
    
    await page.goto('./');
    await expect(page.locator('#asyncValidHost input')).toBeVisible();
});

test('async validation distinguishes invalid names, service failures and a successful submit', async ({ page }) => {

    const host = page.locator('#asyncValidHost');
    const input = host.getByLabel('Username', { exact: true });
    const status = host.locator('.chip');
    await input.fill('ab');
    await expect(status).toHaveText('invalid');
    await expect(host.locator('#async-username-error')).toContainText('3–20');
    await input.fill('anna');
    await expect(status).toHaveText('invalid');
    await expect(host.locator('#async-username-error')).toHaveText('This username is already taken.');
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    await expect(input).toHaveAttribute('aria-errormessage', 'async-username-error');
    await expect(input).toHaveAccessibleDescription(/This username is already taken/);
    await input.fill('offline');
    await expect(status).toHaveText('error');
    await expect(host.locator('.async-service-error')).toContainText('service is unavailable');
    await expect(host.locator('#async-username-error')).toHaveText('This username is already taken.');
    await input.fill('river');
    await expect(status).toHaveText('valid');
    await expect(input).toHaveAttribute('aria-invalid', 'false');
    await expect(input).toHaveAttribute('aria-describedby', 'async-username-help');
    await expect(input).not.toHaveAttribute('aria-errormessage');
    await expect(host.locator('.async-service-error')).toBeEmpty();
    await host.getByRole('button', { name: 'Validate account' }).click();
    await expect(host.locator('.async-submission')).toContainText('Account “river” validated');

});

test('editing while pending replaces the request and keeps the current name', async ({ page }) => {

    const host = page.locator('#asyncValidHost');
    const input = host.getByLabel('Username', { exact: true });
    await input.fill('anna');
    await expect(host.locator('.chip')).toHaveText('pending');
    await expect(input).not.toHaveClass(/\bok\b/);
    await expect(input).not.toHaveClass(/\binvalid\b/);
    await expect(input).toHaveAttribute('aria-busy', 'true');
    await expect(host.getByRole('button', { name: 'Validate account' })).toBeDisabled();
    await expect(input).toBeEnabled();
    await input.fill('river');
    await expect(host.locator('.chip')).toHaveText('valid');
    // Outlive the old 1.4s simulated request to detect a stale result.
    await page.waitForTimeout(1500);
    await expect(host.locator('.async-validation-feedback')).toContainText('“river” is available.');
    await expect(host.locator('#async-username-error')).toBeEmpty();
    await expect(host.getByRole('button', { name: 'Validate account' })).toBeEnabled();
    await expect(input).toHaveAttribute('aria-busy', 'false');

});

test('reset disposes a pending check and the source includes the async decorator', async ({ page }) => {

    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    const host = page.locator('#asyncValidHost');
    await host.getByLabel('Username', { exact: true }).fill('anna');
    await expect(host.locator('.chip')).toHaveText('pending');
    await page.locator('[data-reset="validation"]').click();
    await expect(host.getByLabel('Username', { exact: true })).toHaveValue('');
    await page.waitForTimeout(1500);
    await expect(host.locator('.chip')).toHaveText('idle');
    await expect(host.locator('#async-username-error')).toBeEmpty();
    await page.locator('#validation summary').click();
    await expect(page.locator('#validation pre').last()).toContainText('@validateAsync');
    expect(errors).toEqual([]);

});
