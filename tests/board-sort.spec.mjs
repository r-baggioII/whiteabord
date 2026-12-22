import { test, expect, signUp } from './helpers.mjs';

/* El menú de orden de la lista de tableros: «Nombre» y «Último modificado»,
 * con «Último modificado» por defecto y la elección recordada entre visitas. */

const titles = page => page.locator('#board-grid .board-card[data-id] .card-title');

/** Crea tableros con nombres y horas de última modificación distintas (minutos atrás). */
async function seed(page, boards) {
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

test('arriba de la lista hay un menú de orden con «Último modificado» y «Nombre»', async ({ page }) => {
  await signUp(page);
  const menu = page.locator('#boards-sort');
  await expect(menu).toBeVisible();
  await expect(menu.locator('option')).toHaveText(['Último modificado', 'Nombre']);
});

test('sin una opción elegida, la lista entra ordenada por último modificado', async ({ page }) => {
  await signUp(page);
  await seed(page, [['Alfa', 10], ['Beta', 2], ['Gamma', 30]]);
  await expect(page.locator('#boards-sort')).toHaveValue('updated');
  await expect(titles(page)).toHaveText(['Beta', 'Alfa', 'Gamma']);
});

test('al elegir «Nombre» la lista se reordena por el nombre del tablero', async ({ page }) => {
  await signUp(page);
  await seed(page, [['Alfa', 10], ['Beta', 2], ['Gamma', 30]]);
  await page.locator('#boards-sort').selectOption('title');
  await expect(page.locator('#boards-sort')).toHaveValue('title');
  await expect(titles(page)).toHaveText(['Alfa', 'Beta', 'Gamma']);
  await page.locator('#boards-sort').selectOption('updated');
  await expect(titles(page)).toHaveText(['Beta', 'Alfa', 'Gamma']);
});

test('la opción de orden elegida se recuerda al volver a entrar', async ({ page }) => {
  await signUp(page);
  await seed(page, [['Alfa', 10], ['Beta', 2], ['Gamma', 30]]);
  await page.locator('#boards-sort').selectOption('title');
  await expect(titles(page)).toHaveText(['Alfa', 'Beta', 'Gamma']);

  // Entrar a un tablero y volver a la lista.
  await titles(page).first().click();
  await expect(page.locator('#board')).toBeVisible();
  await page.locator('#home-btn').click();
  await expect(page.locator('#boards-sort')).toHaveValue('title');
  await expect(titles(page)).toHaveText(['Alfa', 'Beta', 'Gamma']);

  // Y al volver a abrir la aplicación.
  await page.reload();
  await expect(page.locator('#boards-main')).toBeVisible();
  await expect(page.locator('#boards-sort')).toHaveValue('title');
  await expect(titles(page)).toHaveText(['Alfa', 'Beta', 'Gamma']);
});