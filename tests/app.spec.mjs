import { test, expect, openApp, signUp, newBoard } from './helpers.mjs';

test('registrarse lleva a la lista de tableros en modo local', async ({ page }) => {
  await signUp(page);
  await expect(page.locator('#home-mode')).toBeVisible();
  await expect(page.locator('#home-user')).toContainText('Ana');
});

test('un login con la contraseña incorrecta muestra el error', async ({ page }) => {
  await signUp(page);
  await page.locator('#signout-btn').click();
  await expect(page.locator('#auth-screen')).toBeVisible();
  await page.locator('input[name=email]').fill('ana@example.com');
  await page.locator('#auth-password').fill('incorrecta');
  await page.locator('#auth-submit').click();
  await expect(page.locator('#auth-msg')).toHaveText('Email o contraseña incorrectos.');
});

test('el ojo muestra y oculta la contraseña', async ({ page }) => {
  await openApp(page);
  const input = page.locator('#auth-password');
  await expect(input).toHaveAttribute('type', 'password');
  await page.locator('#pw-toggle').click();
  await expect(input).toHaveAttribute('type', 'text');
  await expect(page.locator('#pw-toggle')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#pw-toggle').click();
  await expect(input).toHaveAttribute('type', 'password');
});

test('dibujar un rectángulo con la herramienta y deshacerlo', async ({ page }) => {
  await signUp(page);
  await newBoard(page);
  await page.keyboard.press('r');
  const box = await page.locator('#board').boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect.poll(() => page.evaluate(() => WB.S.items.map(it => it.kind))).toEqual(['rect']);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  await expect.poll(() => page.evaluate(() => WB.S.items.length)).toBe(0);
  await page.keyboard.press('Control+Shift+z');
  await expect.poll(() => page.evaluate(() => WB.S.items.length)).toBe(1);
});

test('el tablero se guarda solo y se recupera al volver', async ({ page }) => {
  await signUp(page);
  await newBoard(page);
  await page.locator('#title').fill('Plan de lanzamiento');
  await page.locator('#title').press('Enter');
  await page.keyboard.press('n');
  const box = await page.locator('#board').boundingBox();
  await page.mouse.click(box.x + 300, box.y + 300);
  await page.keyboard.press('Escape');
  await page.evaluate(() => WB.flush());
  await page.locator('#home-btn').click();
  await expect(page.locator('.board-card[data-id] .card-title')).toHaveText(['Plan de lanzamiento']);
  await page.locator('.board-card[data-id]').click();
  await expect.poll(() => page.evaluate(() => WB.S.items.map(it => it.kind))).toEqual(['sticky']);
});

test('eliminar un tablero lo manda a la papelera y se puede restaurar', async ({ page }) => {
  await signUp(page);
  await newBoard(page);
  await page.locator('#home-btn').click();
  await page.locator('.board-card[data-id] [data-act=delete]').click();
  await page.locator('#confirm-ok').click();
  await expect(page.locator('.board-card[data-id]')).toHaveCount(0);
  await expect(page.locator('#snackbar-text')).toContainText('papelera');
  await page.locator('#trash-link').click();
  await expect(page.locator('#trash-grid .board-card')).toHaveCount(1);
  await page.locator('#trash-grid [data-trash=restore]').click();
  await expect(page.locator('#trash-grid .board-card')).toHaveCount(0);
  await expect(page.locator('#snackbar-text')).toContainText('volvió a tus tableros');
  // El aviso de abajo puede tapar el enlace «Mis tableros»: se vuelve por la dirección.
  await page.evaluate(() => { location.hash = '#/'; });
  await expect(page.locator('#board-grid .board-card[data-id]')).toHaveCount(1);
});

test('la papelera avisa cuánto falta para eliminar cada tablero', async ({ page }) => {
  await signUp(page);
  await page.evaluate(async () => {
    const b = new LocalBackend();
    await b.init();
    for (const [title, days] of [['Reciente', 0], ['Casi vencido', 29.5]]) {
      const board = await b.createBoard(title, { items: [] });
      await b.trashBoard(board.id);
      const boards = JSON.parse(localStorage.getItem('wb:boards'));
      boards.find(x => x.id === board.id).deleted_at = new Date(Date.now() - days * DAY_MS).toISOString();
      localStorage.setItem('wb:boards', JSON.stringify(boards));
    }
  });
  await page.locator('#trash-link').click();
  await expect(page.locator('#trash-grid .board-card')).toHaveCount(2);
  await expect(page.locator('#trash-grid .board-card', { hasText: 'Reciente' }).locator('.card-meta'))
    .toHaveText('Se elimina en 30 días');
  await expect(page.locator('#trash-grid .board-card', { hasText: 'Casi vencido' }).locator('.card-meta'))
    .toHaveText('Se elimina en menos de un día');
});

test('el nombre del tablero no puede tener más de 80 caracteres y se corta al abrir si es más largo', async ({ page }) => {
  await signUp(page);
  await newBoard(page);
  const longText = 'a'.repeat(300);
  await page.locator('#title').fill(longText);
  const val = await page.locator('#title').inputValue();
  expect(val.length).toBe(80);

  // AC2: given un tablero guardado con un nombre de más de 80 caracteres, when lo abro, then el nombre se muestra cortado a 80 caracteres
  await page.evaluate(async (longTitle) => {
    const b = new LocalBackend();
    await b.init();
    await b.createBoard(longTitle, { items: [] });
  }, longText);
  await page.locator('#home-btn').click();
  await expect(page.locator('.board-card[data-id] .card-title')).toHaveCount(2);
  await page.locator('.board-card[data-id]').first().click();
  const openedVal = await page.locator('#title').inputValue();
  expect(openedVal.length).toBe(80);
});

