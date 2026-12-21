import { test, expect, signUp } from './helpers.mjs';

/** Crea tableros en modo local y vuelve a la lista. */
async function seed(page, titles) {
  await page.evaluate(async names => {
    const b = new LocalBackend();
    await b.init();
    for (const title of names) await b.createBoard(title, { items: [] });
  }, titles);
  await page.reload();
  await expect(page.locator('#home-screen')).toBeVisible();
}

/** Títulos de las tarjetas de tableros propios que se ven en la lista. */
async function visibleTitles(page) {
  return (await page.locator('#board-grid .board-card[data-id] .card-title').allTextContents())
    .map(t => t.trim()).sort();
}

test('AC1: la lista tiene un campo de búsqueda #board-search con el texto de ayuda «Buscar tableros»', async ({ page }) => {
  await signUp(page);
  const input = page.locator('#board-search');
  await expect(input).toBeVisible();
  await expect(input).toHaveAttribute('placeholder', 'Buscar tableros');
  await expect(input).toBeEditable();
  // Está arriba de la lista de tableros.
  const box = await input.boundingBox();
  const grid = await page.locator('#board-grid').boundingBox();
  expect(box.y + box.height).toBeLessThanOrEqual(grid.y);
});

test('AC2: escribir «plan» deja ver solo «Plan 2027» y «plan de ventas»', async ({ page }) => {
  await signUp(page);
  await seed(page, ['Plan 2027', 'Retro', 'plan de ventas']);
  await page.locator('#board-search').pressSequentially('plan');
  expect(await visibleTitles(page)).toEqual(['Plan 2027', 'plan de ventas']);
});

test('AC2: el filtro no distingue mayúsculas al escribir «PLAN» o «Plan»', async ({ page }) => {
  await signUp(page);
  await seed(page, ['Plan 2027', 'Retro', 'plan de ventas']);
  for (const q of ['PLAN', 'Plan', 'plan', 'PLAN DE VENTAS']) {
    await page.locator('#board-search').fill(q);
    const expected = q === 'PLAN DE VENTAS' ? ['plan de ventas'] : ['Plan 2027', 'plan de ventas'];
    expect(await visibleTitles(page)).toEqual(expected);
  }
});

test('AC3: al borrar el texto de búsqueda vuelven a verse todos los tableros', async ({ page }) => {
  await signUp(page);
  await seed(page, ['Plan 2027', 'Retro', 'plan de ventas']);
  await page.locator('#board-search').fill('plan');
  expect(await visibleTitles(page)).toEqual(['Plan 2027', 'plan de ventas']);
  await page.locator('#board-search').press('Control+a');
  await page.locator('#board-search').press('Backspace');
  expect(await visibleTitles(page)).toEqual(['Plan 2027', 'Retro', 'plan de ventas']);
});

test('AC4: si ningún tablero coincide se ve el mensaje «Ningún tablero coincide con la búsqueda.»', async ({ page }) => {
  await signUp(page);
  await seed(page, ['Plan 2027', 'Retro']);
  await page.locator('#board-search').fill('zzz');
  await expect(page.locator('#board-grid')).toContainText('Ningún tablero coincide con la búsqueda.');
  await expect(page.locator('#board-grid .board-card[data-id]')).toHaveCount(0);
});

test('AC4: el mensaje desaparece cuando la búsqueda vuelve a tener coincidencias', async ({ page }) => {
  await signUp(page);
  await seed(page, ['Plan 2027', 'Retro']);
  await page.locator('#board-search').fill('zzz');
  await expect(page.locator('#board-grid')).toContainText('Ningún tablero coincide con la búsqueda.');
  await page.locator('#board-search').fill('re');
  await expect(page.locator('#board-grid')).not.toContainText('Ningún tablero coincide con la búsqueda.');
  expect(await visibleTitles(page)).toEqual(['Retro']);
});

test('fuera de alcance: la búsqueda no mira el contenido de los tableros', async ({ page }) => {
  await signUp(page);
  await page.evaluate(async () => {
    const b = new LocalBackend();
    await b.init();
    await b.createBoard('Retro', { items: [{ type: 'shape', kind: 'text', id: 't1', x: 0, y: 0, w: 100, h: 40, text: 'zebra' }] });
    await b.createBoard('Plan 2027', { items: [] });
  });
  await page.reload();
  await expect(page.locator('#home-screen')).toBeVisible();
  await page.locator('#board-search').fill('zebra');
  await expect(page.locator('#board-grid')).toContainText('Ningún tablero coincide con la búsqueda.');
  await expect(page.locator('#board-grid .board-card[data-id]')).toHaveCount(0);
});