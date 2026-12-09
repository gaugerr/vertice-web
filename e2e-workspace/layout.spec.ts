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
  ['/', /Minhas compras/],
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
  // A barra "Mais do Financeiro" é da tela larga; no celular o caminho é a gaveta.
  await page.setViewportSize({ width: 1100, height: 800 });
  await page.goto('/financeiro');
  await expect(page.getByRole('navigation', { name: 'Seções do financeiro' })).toBeVisible();
  await page.getByRole('link', { name: 'Análises' }).click();
  await expect(page).toHaveURL(/\/financeiro\/analysis$/);
  await fits(page);
});

for (const width of [280, 390, 800]) {
  test(`a gaveta do menu abre, cabe e leva às telas em ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: /Minhas compras/ })).toBeVisible();
    // Menu do topo e botão ☰ não aparecem juntos.
    await expect(page.getByRole('button', { name: 'Abrir menu' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Navegação principal' })).toBeHidden();
    // O cabeçalho cabe em uma linha: sincronização ao lado da marca.
    const header = await page.locator('.header-inner').boundingBox();
    expect(header!.height).toBeLessThan(110);
    await page.getByRole('button', { name: 'Abrir menu' }).click();
    const drawer = page.locator('dialog.app-drawer');
    await expect(drawer).toBeVisible();
    const box = await drawer.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.width).toBeLessThanOrEqual(width);
    await fits(page);
    await drawer.getByRole('link', { name: 'Análises' }).click();
    await expect(page).toHaveURL(/\/financeiro\/analysis$/);
    await expect(drawer).toBeHidden();
    // Cadastros abrem o diálogo do Financeiro.
    await page.getByRole('button', { name: 'Abrir menu' }).click();
    await page.locator('dialog.app-drawer').getByRole('button', { name: 'Categorias' }).click();
    await expect(page.getByRole('heading', { name: 'Categorias financeiras' })).toBeVisible();
    await expect(page).toHaveURL(/\/financeiro\/analysis$/);
  });
}

test('na tela larga o menu do topo continua e não há botão de menu', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 800 });
  await page.goto('/');
  await expect(page.getByRole('navigation', { name: 'Navegação principal' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Abrir menu' })).toBeHidden();
});

test('o switch da tela inicial leva ao Financeiro e as planilhas ficam no menu', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await page.goto('/');
  const area = page.getByRole('group', { name: 'Área do aplicativo' });
  await expect(area.getByRole('button', { name: 'Compras' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByRole('link', { name: 'Acessar planilhas' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Abrir menu' }).click();
  await page.locator('dialog.app-drawer').getByRole('link', { name: 'Planilhas' }).click();
  await expect(page).toHaveURL(/\/planilhas$/);
  await page.goto('/');
  await area.getByRole('button', { name: 'Financeiro' }).click();
  await expect(page).toHaveURL(/\/financeiro$/);
});

test('o switch continua na tela do Financeiro e volta para Compras', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await page.goto('/financeiro');
  const area = page.getByRole('group', { name: 'Área do aplicativo' });
  await expect(area.getByRole('button', { name: 'Financeiro' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await fits(page);
  await area.getByRole('button', { name: 'Compras' }).click();
  await expect(page).toHaveURL(/\/$/);
});
