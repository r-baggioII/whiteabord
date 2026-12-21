import { test, expect, signUp } from './helpers.mjs';

/** Siembra tableros con esos nombres en modo local y vuelve a la lista. */
async function seedBoards(page, titles) {
  await page.evaluate(async names => {
    const b = new LocalBackend();
    await b.init();
    for (const title of names) await b.createBoard(title, { items: [] });
  }, titles);
  await page.reload();
  await expect(page.locator('#home-screen')).toBeVisible();
}

test('la lista tiene un campo de búsqueda con id board-search y el texto de ayuda «Buscar tableros»', async ({ page }) => {
  await signUp(page);
  const input = page.locator('#board-search');
  await expect(input).toBeVisible();
  await expect(input).toHaveAttribute('placeholder', 'Buscar tableros');
});

test('escribir en el campo filtra los tableros por nombre sin distinguir mayúsculas', async ({ page }) => {
  await signUp(page);
  await seedBoards(page, ['Plan 2027', 'Retro', 'plan de ventas']);
  await page.locator('#board-search').fill('plan');
  const titles = await page.locator('#board-grid .board-card[data-id] .card-title').allTextContents();
  expect(titles.sort()).toEqual(['Plan 2027', 'plan de ventas']);
});

test('borrar el texto de búsqueda vuelve a mostrar todos los tableros', async ({ page }) => {
  await signUp(page);
  await seedBoards(page, ['Plan 2027', 'Retro', 'plan de ventas']);
  await page.locator('#board-search').fill('plan');
  await expect(page.locator('#board-grid .board-card[data-id]')).toHaveCount(2);
  await page.locator('#board-search').fill('');
  await expect(page.locator('#board-grid .board-card[data-id]')).toHaveCount(3);
});

test('si ningún tablero coincide con la búsqueda se muestra el mensaje', async ({ page }) => {
  await signUp(page);
  await seedBoards(page, ['Plan 2027', 'Retro']);
  await page.locator('#board-search').fill('zzz');
  await expect(page.locator('#board-grid')).toContainText('Ningún tablero coincide con la búsqueda.');
  await expect(page.locator('#board-grid .board-card[data-id]')).toHaveCount(0);
});