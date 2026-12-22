import { test, expect, signUp } from './helpers.mjs';

/* QA del menú de orden de la lista de tableros (AC1–AC4 del pedido del cliente):
 * menú con «Nombre» y «Último modificado», defecto «Último modificado»,
 * reordenamiento al elegir y memoria de la elección entre visitas. */

const cardTitles = page => page.locator('#board-grid .board-card[data-id] .card-title');

/** Siembra tableros con nombres y «última modificación» distintos (minutos atrás). */
async function seedBoards(page, boards) {
  await page.evaluate(async (list) => {
    const b = new LocalBackend();
    await b.init();
    for (const [title, minutesAgo] of list) {
      const board = await b.createBoard(title, { items: [] });
      const all = JSON.parse(localStorage.getItem('wb:boards'));
      all.find(x => x.id === board.id).updated_at = new Date(Date.now() - minutesAgo * 60000).toISOString();
      localStorage.setItem('wb:boards', JSON.stringify(all));
    }
  }, boards);
  await page.reload();
  await expect(page.locator('#boards-main')).toBeVisible();
}

test('AC1: arriba de la lista hay un menú con «Nombre» y «Último modificado»', async ({ page }) => {
  await signUp(page);
  const sort = page.locator('select#boards-sort');
  await expect(sort).toBeVisible();
  await expect(sort.locator('option')).toHaveText(['Último modificado', 'Nombre']);
  await expect(sort.locator('option')).toHaveCount(2);

  // El menú está arriba de la lista de tableros.
  const sortBox = await sort.boundingBox();
  const gridBox = await page.locator('#board-grid').boundingBox();
  expect(sortBox.y + sortBox.height).toBeLessThanOrEqual(gridBox.y);
});

test('AC2: sin opción previa el menú muestra «Último modificado» y la lista viene así ordenada', async ({ page }) => {
  await signUp(page);
  expect(await page.evaluate(() => localStorage.getItem('wb:boards-sort'))).toBeNull();
  await seedBoards(page, [['Alfa', 10], ['Beta', 2], ['Gamma', 30]]);

  await expect(page.locator('select#boards-sort')).toHaveValue('updated');
  await expect(page.locator('select#boards-sort option:checked')).toHaveText('Último modificado');
  // Del más modificado al menos modificado: Beta (2 min), Alfa (10), Gamma (30).
  await expect(cardTitles(page)).toHaveText(['Beta', 'Alfa', 'Gamma']);
});

test('AC3: al elegir una opción la lista se reordena según lo elegido', async ({ page }) => {
  await signUp(page);
  await seedBoards(page, [['Alfa', 10], ['Beta', 2], ['Gamma', 30]]);
  await expect(cardTitles(page)).toHaveText(['Beta', 'Alfa', 'Gamma']);

  await page.locator('select#boards-sort').selectOption({ label: 'Nombre' });
  await expect(cardTitles(page)).toHaveText(['Alfa', 'Beta', 'Gamma']);

  await page.locator('select#boards-sort').selectOption({ label: 'Último modificado' });
  await expect(cardTitles(page)).toHaveText(['Beta', 'Alfa', 'Gamma']);
});

test('AC4: la opción elegida se recuerda al volver a entrar a la lista', async ({ page }) => {
  await signUp(page);
  await seedBoards(page, [['Alfa', 10], ['Beta', 2], ['Gamma', 30]]);
  await page.locator('select#boards-sort').selectOption({ label: 'Nombre' });
  await expect(cardTitles(page)).toHaveText(['Alfa', 'Beta', 'Gamma']);

  // Entrar a un tablero y volver a la lista.
  await cardTitles(page).first().click();
  await expect(page.locator('#board')).toBeVisible();
  await page.locator('#home-btn').click();
  await expect(page.locator('#boards-main')).toBeVisible();
  await expect(page.locator('select#boards-sort')).toHaveValue('title');
  await expect(cardTitles(page)).toHaveText(['Alfa', 'Beta', 'Gamma']);

  // Cerrar la aplicación y volver a entrar.
  await page.reload();
  await expect(page.locator('#boards-main')).toBeVisible();
  await expect(page.locator('select#boards-sort')).toHaveValue('title');
  await expect(cardTitles(page)).toHaveText(['Alfa', 'Beta', 'Gamma']);
});