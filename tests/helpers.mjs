import { test as base, expect } from '@playwright/test';

/* Cada test arranca con un navegador limpio y sin red externa (las tipografías de
 * Google y la CDN de Supabase no hacen falta en modo local). */
export const test = base.extend({
  page: async ({ page }, use) => {
    await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, route => route.abort());
    await use(page);
  },
});
export { expect };

/** Abre la app y espera a que cargue la pantalla de login. */
export async function openApp(page) {
  await page.goto('/index.html');
  await expect(page.locator('#auth-screen')).toBeVisible();
}

/** Crea una cuenta en modo local y espera la lista de tableros. */
export async function signUp(page, { email = 'ana@example.com', password = 'secreto1', name = 'Ana' } = {}) {
  await openApp(page);
  await page.locator('#auth-switch').click();
  await page.locator('input[name=name]').fill(name);
  await page.locator('input[name=email]').fill(email);
  await page.locator('#auth-password').fill(password);
  await page.locator('#auth-submit').click();
  await expect(page.locator('#home-screen')).toBeVisible();
}

/** Crea un tablero desde la lista y espera el editor. */
export async function newBoard(page) {
  await page.locator('#new-board-btn').click();
  await expect(page).toHaveURL(/#\/b\/[\w-]+/);
  await expect(page.locator('#board')).toBeVisible();
  await page.waitForFunction(() => window.WB && window.WB.S.active);
}
