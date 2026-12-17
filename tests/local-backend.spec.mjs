import { test, expect, openApp } from './helpers.mjs';

test.beforeEach(async ({ page }) => openApp(page));

const run = (page, fn) => page.evaluate(fn);

test('valida el email y la contraseña al registrarse', async ({ page }) => {
  const errors = await run(page, async () => {
    const b = new LocalBackend();
    const err = p => p.then(() => null, e => e.message);
    return [
      await err(b.signUp({ email: 'no-es-email', password: 'secreto1' })),
      await err(b.signUp({ email: 'a@b.co', password: '123' })),
      await err(b.signUp({ email: ' A@B.co ', password: 'secreto1' })),
      await err(b.signUp({ email: 'a@b.co', password: 'secreto1' })),
    ];
  });
  expect(errors).toEqual([
    'El email no es válido.',
    'La contraseña tiene que tener al menos 6 caracteres.',
    null,
    'Ya existe una cuenta con ese email.',
  ]);
});

test('ingresa solo con la contraseña correcta y no la guarda en claro', async ({ page }) => {
  const r = await run(page, async () => {
    const b = new LocalBackend();
    await b.signUp({ email: 'ana@example.com', password: 'secreto1', name: 'Ana' });
    await b.signOut();
    const wrong = await b.signIn({ email: 'ana@example.com', password: 'otra-clave' }).then(() => 'ok', e => e.message);
    const user = await b.signIn({ email: 'ANA@example.com', password: 'secreto1' });
    return { wrong, user, stored: localStorage.getItem('wb:users') };
  });
  expect(r.wrong).toBe('Email o contraseña incorrectos.');
  expect(r.user).toMatchObject({ email: 'ana@example.com', name: 'Ana' });
  expect(r.stored).not.toContain('secreto1');
});

test('el nombre por defecto es la parte del email antes de la arroba', async ({ page }) => {
  const user = await run(page, async () => (await new LocalBackend().signUp({ email: 'luis@example.com', password: 'secreto1' })).user);
  expect(user.name).toBe('luis');
});

test('papelera: eliminar, restaurar y vencer a los 30 días', async ({ page }) => {
  const r = await run(page, async () => {
    const b = new LocalBackend();
    await b.signUp({ email: 'ana@example.com', password: 'secreto1' });
    const board = await b.createBoard('Plan', { items: [] });
    await b.trashBoard(board.id);
    const afterTrash = { list: (await b.listBoards()).length, trash: (await b.listTrash()).length };
    await b.restoreBoard(board.id);
    const afterRestore = { list: (await b.listBoards()).length, trash: (await b.listTrash()).length };
    await b.trashBoard(board.id);
    const boards = JSON.parse(localStorage.getItem('wb:boards'));
    boards[0].deleted_at = new Date(Date.now() - 31 * DAY_MS).toISOString();
    localStorage.setItem('wb:boards', JSON.stringify(boards));
    const afterExpiry = { trash: (await b.listTrash()).length, data: localStorage.getItem(`wb:board:${board.id}`) };
    return { afterTrash, afterRestore, afterExpiry };
  });
  expect(r).toEqual({
    afterTrash: { list: 0, trash: 1 },
    afterRestore: { list: 1, trash: 0 },
    afterExpiry: { trash: 0, data: null },
  });
});

test('compartir: la persona invitada ve el tablero y no puede borrarlo', async ({ page }) => {
  const r = await run(page, async () => {
    const owner = new LocalBackend();
    await owner.signUp({ email: 'ana@example.com', password: 'secreto1' });
    const board = await owner.createBoard('Compartido', { items: [] });
    const err = p => p.then(() => null, e => e.message);
    const self = await err(owner.addMember(board.id, 'ANA@example.com'));
    await owner.addMember(board.id, 'Luis@Example.com');
    const twice = await err(owner.addMember(board.id, 'luis@example.com'));
    const guest = new LocalBackend();
    await guest.signUp({ email: 'luis@example.com', password: 'secreto1' });
    const seen = await guest.listBoards();
    const del = await err(guest.trashBoard(board.id));
    return { self, twice, seen: seen.map(b => [b.title, b.role]), del };
  });
  expect(r).toEqual({
    self: 'Ya sos dueño de este tablero.',
    twice: 'Esa persona ya tiene acceso.',
    seen: [['Compartido', 'editor']],
    del: 'Solo quien creó el tablero puede hacer esto.',
  });
});

test('un tablero en la papelera deja de verse para las personas invitadas', async ({ page }) => {
  const seen = await run(page, async () => {
    const owner = new LocalBackend();
    await owner.signUp({ email: 'ana@example.com', password: 'secreto1' });
    const board = await owner.createBoard('Compartido', { items: [] });
    await owner.addMember(board.id, 'luis@example.com');
    await owner.trashBoard(board.id);
    const guest = new LocalBackend();
    await guest.signUp({ email: 'luis@example.com', password: 'secreto1' });
    return [(await guest.listBoards()).length, await guest.getBoard(board.id)];
  });
  expect(seen).toEqual([0, null]);
});

test('un tablero sigue en la papelera hasta que pasan los 30 días', async ({ page }) => {
  const trash = await run(page, async () => {
    const b = new LocalBackend();
    await b.signUp({ email: 'ana@example.com', password: 'secreto1' });
    const board = await b.createBoard('Plan', { items: [] });
    await b.trashBoard(board.id);
    const boards = JSON.parse(localStorage.getItem('wb:boards'));
    boards[0].deleted_at = new Date(Date.now() - 29 * DAY_MS).toISOString();
    localStorage.setItem('wb:boards', JSON.stringify(boards));
    return (await b.listTrash()).map(t => t.title);
  });
  expect(trash).toEqual(['Plan']);
});

test('la lista muestra primero los tableros modificados hace menos', async ({ page }) => {
  const titles = await run(page, async () => {
    const b = new LocalBackend();
    await b.signUp({ email: 'ana@example.com', password: 'secreto1' });
    const viejo = await b.createBoard('Viejo', { items: [] });
    await b.createBoard('Medio', { items: [] });
    await new Promise(r => setTimeout(r, 5));
    await b.createBoard('Nuevo', { items: [] });
    await new Promise(r => setTimeout(r, 5));
    await b.saveBoard(viejo.id, { title: 'Editado' });
    return (await b.listBoards()).map(x => x.title);
  });
  expect(titles).toEqual(['Editado', 'Nuevo', 'Medio']);
});
