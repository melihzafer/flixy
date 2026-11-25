import { type Page, expect, test } from '@playwright/test';

// BE-27: new-user / returning-user / search-detail-settings YAML akislarinin
// (Maestro, cihaz) web karsiliklari. Supabase ve TMDB agi tamamen sahte
// yanitlarla degistirilir; gercek hesap olusturulmaz, CI'da gizli anahtar gerekmez.

const USER = {
  id: '00000000-0000-4000-8000-000000000001',
  aud: 'authenticated',
  role: 'authenticated',
  email: 'qa@flixy.test',
  app_metadata: { provider: 'email' },
  user_metadata: {},
  created_at: '2026-01-01T00:00:00Z',
};

async function mockBackends(page: Page) {
  await page.route('**/api.themoviedb.org/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '{"results":[]}' }),
  );
  // Okuma sorgulari bos doner; yazma/RPC cagrilari basarili sayilir
  await page.route('**/rest/v1/**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: route.request().method() === 'GET' ? '[]' : 'null',
    }),
  );
}

async function settle(page: Page) {
  await page.waitForLoadState('domcontentloaded');
  await page.waitForTimeout(1_000);
}

test.describe('User journeys (web)', () => {
  test('new user: validation, then sign-up asks to confirm the email', async ({ page }) => {
    await mockBackends(page);
    let signupBody: { email?: string; password?: string } = {};
    await page.route('**/auth/v1/signup**', async (route) => {
      signupBody = route.request().postDataJSON() ?? {};
      // Oturumsuz kullanici: e-posta onayi beklenir
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(USER),
      });
    });

    await page.goto('/welcome');
    await settle(page);
    await page.getByRole('button', { name: 'Create account', exact: true }).click();
    await expect(page).toHaveURL(/\/sign-up$/);

    // Bos gonderim: dogrulama hatalari, yonlendirme yok
    await page.getByRole('button', { name: 'Create account', exact: true }).click();
    await expect(page.getByText('Please enter a valid email address.')).toBeVisible();
    await expect(page).toHaveURL(/\/sign-up$/);

    await page.getByPlaceholder('you@example.com').fill('qa+journey@flixy.test');
    await page.getByPlaceholder('Your password').fill('Test1234!');
    await page.getByRole('button', { name: 'Create account', exact: true }).click();

    await expect(page.getByText('Confirm your email to finish signing up.')).toBeVisible({
      timeout: 15_000,
    });
    expect(signupBody.email).toBe('qa+journey@flixy.test');
  });

  test('returning user: wrong password shows an error, correct one leaves sign-in', async ({
    page,
  }) => {
    await mockBackends(page);
    let attempts = 0;
    await page.route('**/auth/v1/token**', async (route) => {
      attempts += 1;
      if (attempts === 1) {
        await route.fulfill({
          status: 400,
          contentType: 'application/json',
          body: JSON.stringify({
            error: 'invalid_grant',
            error_description: 'Invalid login credentials',
          }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          access_token: 'e2e-access-token',
          token_type: 'bearer',
          expires_in: 3600,
          expires_at: Math.floor(Date.now() / 1000) + 3600,
          refresh_token: 'e2e-refresh-token',
          user: USER,
        }),
      });
    });
    await page.route('**/auth/v1/user**', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(USER) }),
    );

    await page.goto('/sign-in');
    await settle(page);
    await page.getByPlaceholder('you@example.com').fill('qa@flixy.test');
    await page.getByPlaceholder('Your password').fill('wrong-password');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByText('Email or password is incorrect.')).toBeVisible({
      timeout: 15_000,
    });
    await expect(page).toHaveURL(/\/sign-in$/);

    await page.getByPlaceholder('Your password').fill('Test1234!');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page).not.toHaveURL(/\/sign-in$/, { timeout: 15_000 });
    expect(attempts).toBe(2);
  });

  test('search, detail and settings: search recovers from empty results, routes stay reachable', async ({
    page,
  }) => {
    await mockBackends(page);

    await page.goto('/search');
    await settle(page);
    const box = page.getByRole('textbox', { name: /Search titles/ });
    await box.fill('Inception');
    // Sahte katalog bos: kullanici anlasilir bir bos durum gormeli
    await expect(page.getByText(/No results for/)).toBeVisible({ timeout: 15_000 });

    // Aramayi temizle ve tekrar dene; ekran takili kalmamali
    await box.fill('');
    await box.fill('Heat');
    await expect(page.getByText(/No results for/)).toBeVisible({ timeout: 15_000 });

    // Detay: bilinmeyen baslik hata ekranina duser ve geri donus sunar
    await page.goto('/title/999999');
    await settle(page);
    await expect(page.getByText('Something went wrong')).toBeVisible();

    // Ayarlar ekranlari acilir (oturumsuz ise karsilama/giris yonlendirmesi de kabul)
    for (const route of ['/settings', '/settings-services', '/settings-genres']) {
      await page.goto(route);
      await settle(page);
      await expect(page.locator('body')).not.toBeEmpty();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        (page.viewportSize()?.width ?? 1280) + 2,
      );
    }
  });
});
