import { type Page } from '@playwright/test';
import { test, expect } from './portal-mock';

// The strip of your messages at the side of a long chat (PromptNav): pointed at with a mouse, and held with a finger.

const scroller = (page: Page) => page.locator('.chat-list').locator('..');
const scrollTop = (page: Page) => scroller(page).evaluate((el) => el.scrollTop);
const frames = (page: Page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
const nav = (page: Page) => page.locator('[data-prompt-nav]');
const loupe = (page: Page) => page.locator('[data-prompt-nav-loupe]');
/** Waits until a jump has come to rest. */
async function settled(page: Page) {
  let was = -1;
  let now = await scrollTop(page);
  while (was !== now) {
    was = now;
    await page.waitForTimeout(150);
    now = await scrollTop(page);
  }
}
/** How far below the top of the chat the row of a message starts, in px, once a jump has come to rest. */
async function rowTop(page: Page, text: string) {
  await settled(page);
  return page.evaluate((t) => {
    const box = document.querySelector('.chat-list')!.parentElement!;
    const row = [...document.querySelectorAll<HTMLElement>('[data-key]')].find((r) => r.textContent?.startsWith(t))!;
    return row.getBoundingClientRect().top - box.getBoundingClientRect().top;
  }, text);
}
/** The middle of each mark of the strip, as [x, y] on the page: the first is the opening message, then Question 1, 2, … */
const marks = (page: Page) => nav(page).locator('[data-mark]').evaluateAll((ms) => ms.map((m) => { const b = m.getBoundingClientRect(); return [b.right - 2, b.top + b.height / 2]; }));

async function open(page: Page, store: Record<string, string> = {}, turns = 10) {
  await page.addInitScript((s) => { localStorage.setItem('animations', 'off'); for (const k in s) localStorage.setItem(k, s[k]); }, store);
  await page.goto(`/tests/chat.html?phase=reasoning&turns=${turns}`);
  await expect(page.getByText('And the last one?')).toBeVisible();
  await expect(nav(page)).toBeVisible();
  await frames(page);
}

test.describe('with a mouse', () => {
  test.beforeEach(async ({ page }) => page.setViewportSize({ width: 1100, height: 700 }));

  test('pointing at the strip lists every message, as wide as Settings says, and a click jumps to one', async ({ page }) => {
    await open(page, { 'pithagoras.promptNavWidth': '240' });
    await nav(page).hover();
    const list = nav(page).locator('ul');
    await expect(list.getByRole('button')).toHaveCount(12);
    expect(Math.round((await list.boundingBox())!.width)).toBe(240);
    await list.getByRole('button', { name: /^Question 3:/ }).click();
    expect(Math.abs((await rowTop(page, 'Question 3:')) - 12)).toBeLessThanOrEqual(2);
  });

  test('at the end of the chat the last message is the one marked, wherever it starts', async ({ page }) => {
    // Tall, so that the last message starts below the upper third of the chat.
    await page.setViewportSize({ width: 1100, height: 1400 });
    await open(page);
    await settled(page);
    const lit = () => nav(page).locator('[data-mark]').evaluateAll((ms) => ms.map((m) => m.classList.contains('bg-accent')));
    await expect.poll(async () => (await lit()).lastIndexOf(true)).toBe(11);
    expect((await lit()).filter(Boolean)).toHaveLength(1);
  });

  test('the message marked is the one whose part of the chat is at the top of what is seen', async ({ page }) => {
    await open(page);
    const lit = () => nav(page).locator('[data-mark]').evaluateAll((ms) => ms.map((m) => m.classList.contains('bg-accent')).lastIndexOf(true));
    // Question 7 starts a little below the top: what is read there is still the answer to Question 6.
    await scroller(page).evaluate((el) => {
      const row = [...el.querySelectorAll<HTMLElement>('[data-key]')].find((r) => r.textContent?.startsWith('Question 7:'))!;
      el.scrollTop += row.getBoundingClientRect().top - el.getBoundingClientRect().top - 60;
    });
    await expect.poll(lit).toBe(6);
    // Scrolled on until it is at the top: now it is Question 7.
    await scroller(page).evaluate((el) => (el.scrollTop += 60));
    await expect.poll(lit).toBe(7);
  });

  test('a mark that moves on by more than one lights up those it passes, in turn', async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 1400 });
    await open(page, { animations: 'on' });
    await settled(page);
    const lit = () => nav(page).locator('[data-mark]').evaluateAll((ms) => ms.map((m) => m.classList.contains('bg-accent')).lastIndexOf(true));
    // A little above the end, where the message before the last is marked; then back at the end.
    await scroller(page).evaluate((el) => (el.scrollTop -= 150));
    await expect.poll(lit).toBeLessThan(10);
    const from = await lit();
    await scroller(page).evaluate((el) => (el.scrollTop = el.scrollHeight));
    const lighting = await nav(page).locator('[data-mark]').evaluateAll((ms) =>
      ms.flatMap((m, i) => (m.getAnimations().some((a) => !(a instanceof CSSTransition)) ? [i] : [])));
    expect(lighting).toEqual(Array.from({ length: 10 - from }, (_, k) => from + 1 + k));
    await expect.poll(lit).toBe(11);
  });

  test('at the end of a long run, with none of the messages drawn, the last of them is the one marked', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('animations', 'off'));
    await page.goto('/tests/chat.html?phase=reasoning&turns=10&tail=60');
    await expect(page.getByText('Run, part 60:')).toBeVisible();
    await frames(page);
    // Only the end of the chat is drawn: none of the questions is.
    await expect(page.locator('[data-key]', { hasText: /^(Question \d+:|And the last one\?)/ })).toHaveCount(0);
    const lit = () => nav(page).locator('[data-mark]').evaluateAll((ms) => ms.map((m) => m.classList.contains('bg-accent')).lastIndexOf(true));
    await expect.poll(lit).toBe(11);
  });

  test('under the marks, the end of the chat is a click away, while it is out of sight', async ({ page }) => {
    await open(page);
    const end = nav(page).locator('[data-prompt-nav-end]');
    const left = () => scroller(page).evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight);
    await expect(end).toBeDisabled();
    await scroller(page).evaluate((el) => (el.scrollTop = 0));
    await expect(end).toBeEnabled();
    await end.click();
    await expect.poll(left).toBeLessThanOrEqual(2);
    await expect(end).toBeDisabled();
  });

  test('the list ends with the way to the end, while it is out of sight', async ({ page }) => {
    await open(page);
    await scroller(page).evaluate((el) => (el.scrollTop = 0));
    await nav(page).hover();
    const left = () => scroller(page).evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight);
    await nav(page).locator('ul').getByRole('button', { name: 'Latest output' }).click();
    await expect.poll(left).toBeLessThanOrEqual(2);
  });

  test('a message above what is drawn of a long chat is drawn, and then jumped to', async ({ page }) => {
    await open(page, {}, 40);
    // Only the end of the chat is drawn at first: the first question has no row yet.
    await expect(page.locator('[data-key]', { hasText: /^Question 1:/ })).toHaveCount(0);
    await nav(page).hover();
    await nav(page).locator('ul').getByRole('button', { name: /^Question 1:/ }).click();
    await expect(page.locator('[data-key]', { hasText: /^Question 1:/ })).toHaveCount(1);
    expect(Math.abs((await rowTop(page, 'Question 1:')) - 12)).toBeLessThanOrEqual(2);
  });

  test('the keyboard opens the list too', async ({ page }) => {
    await open(page);
    await nav(page).getByRole('button', { name: 'Your messages' }).focus();
    await page.keyboard.press('Enter');
    await expect(nav(page).locator('ul').getByRole('button')).toHaveCount(12);
  });

  test('with only the one pointed at, a mark shows just its message', async ({ page }) => {
    await open(page, { 'pithagoras.promptNavOne': '1' });
    await nav(page).getByRole('button', { name: /^Question 3:/ }).hover();
    await expect(nav(page).getByText(/^Question 3:/)).toBeVisible();
    await expect(nav(page).getByText(/^Question 4:/)).toHaveCount(0);
  });
});

test.describe('with a finger', () => {
  test.use({ hasTouch: true });
  test.beforeEach(async ({ page }) => page.setViewportSize({ width: 390, height: 760 }));

  async function finger(page: Page) {
    const cdp = await page.context().newCDPSession(page);
    return (type: 'touchStart' | 'touchMove' | 'touchEnd', x = 0, y = 0) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  }

  test('held, a loupe shows the message under the finger, and letting go jumps there', async ({ page }) => {
    await open(page, { 'pithagoras.promptNavSmall': '1' });
    const m = await marks(page);
    const touch = await finger(page);
    await touch('touchStart', m[8][0], m[8][1]);
    await frames(page);
    await expect(loupe(page)).toContainText('Question 8:');
    await touch('touchMove', m[3][0], m[3][1]);
    await frames(page);
    await expect(loupe(page)).toContainText('Question 3:');
    await touch('touchEnd');
    await expect(loupe(page)).toHaveCount(0);
    expect(Math.abs((await rowTop(page, 'Question 3:')) - 12)).toBeLessThanOrEqual(2);
  });

  test('off the strip the loupe goes, and letting go there jumps nowhere', async ({ page }) => {
    await open(page, { 'pithagoras.promptNavSmall': '1' });
    const m = await marks(page);
    const touch = await finger(page);
    const before = await scrollTop(page);
    await touch('touchStart', m[8][0], m[8][1]);
    await frames(page);
    await expect(loupe(page)).toBeVisible();
    await touch('touchMove', m[0][0], m[0][1] - 150);
    await frames(page);
    await expect(loupe(page)).toHaveCount(0);
    await touch('touchMove', m[5][0], m[5][1]);
    await frames(page);
    await expect(loupe(page)).toContainText('Question 5:');
    await touch('touchMove', m[11][0], m[11][1] + 150);
    await frames(page);
    await expect(loupe(page)).toHaveCount(0);
    await touch('touchEnd');
    await page.waitForTimeout(400);
    expect(await scrollTop(page)).toBe(before);
  });
});
