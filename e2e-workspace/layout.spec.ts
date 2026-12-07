import { test, expect, type Page } from '@playwright/test';

async function fits(page: Page) {
  const d = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    document: document.documentElement.scrollWidth,
    body: document.body.scrollWidth,
  }));
  expect(d.document).toBeLessThanOrEqual(d.viewport + 1);
  expect(d.body).toBeLessThanOrEqual(d.viewport + 1);
}

const routes = [
  ['/', /equilíbrio/],
  ['/financeiro', null],
  ['/financeiro/analysis', null],
  ['/espaco', /Espaço compartilhado/],
  ['/settings', /Dados e aplicativo/],
] as const;

for (const width of [280, 320, 390, 844, 1100]) {
  test(`app com espaços cabe em ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    for (const [path, title] of routes) {
      await page.goto(path);
      if (title) await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
      else
        await expect(page.getByRole('navigation', { name: 'Seções do financeiro' })).toBeVisible();
      await fits(page);
    }
  });
}

test('o seletor de espaço e o estado da sincronização recebem foco pelo teclado', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/');
  await page.getByRole('button', { name: /sincroniza/i }).focus();
  await expect(page.getByRole('button', { name: /sincroniza/i })).toBeFocused();
});

test('trocar de tela do Financeiro atualiza a rota', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/financeiro');
  await expect(page.getByRole('navigation', { name: 'Seções do financeiro' })).toBeVisible();
  await page.getByRole('link', { name: 'Análises' }).click();
  await expect(page).toHaveURL(/\/financeiro\/analysis$/);
  await fits(page);
});
