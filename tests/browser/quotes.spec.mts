import { type Page } from '@playwright/test';
import { test, expect, mockPortal, reply } from './portal-mock';

/** Replying to a passage: selected in the conversation, it waits over the message box with a box of its own. */
const sessions = ['a', 'b'].map((id) => ({ id, title: `Chat ${id}`, workspace: '/w/site', status: 'idle', kind: 'task', pinned: false }));
const ev = (seq: number, type: string, payload: unknown) => ({ seq, type, at: Date.now(), payload });
const said = (text: string) => ({ message: { role: 'assistant', content: [{ type: 'text', text }] } });

async function portal(page: Page, { refuse = false, hold }: { refuse?: boolean; hold?: Promise<void> } = {}) {
  const sent: string[] = [];
  await mockPortal(page, async ({ path: p, method, json }) => {
    if (p === '/api/sessions') return { sessions, executor: 'host' };
    const one = sessions.find((s) => p === `/api/sessions/${s.id}`);
    if (one) return one;
    if (p.endsWith('/prompt') && method === 'POST') {
      sent.push(json().message);
      await hold;
      return refuse ? reply(500, { error: 'The portal could not take it.' }) : { ok: true };
    }
    if (p.includes('/queued/')) return { ok: true };
    if (p.endsWith('/commands')) return { commands: [{ name: 'tidy', description: 'Tidy up', source: 'prompt' }] };
    if (p.endsWith('/config')) return { live: false, state: { model: { id: 'test', name: 'Test', provider: 'local' }, thinkingLevel: 'medium' }, stats: null, thinking: { levels: [] }, models: { models: [] } };
  }, { streams: 'open', setup: 'skipped', settings: true });
  await page.addInitScript(() => localStorage.setItem('sidebarCollapsed', 'true'));
  return sent;
}

const stream = (page: Page, events: unknown[]) =>
  page.evaluate((events) => {
    const s = (window as any).streams.filter((x: any) => !x.closed).at(-1);
    s.emit('reloads', { reloads: 0 });
    s.emit('versions', { versions: {} });
    s.emit('live-reset', {});
    for (const e of events as unknown[]) s.emit('message', e);
    s.emit('caught-up', {});
  }, events);

const filler = Array.from({ length: 60 }, (_, i) => `Line ${i + 1} of a long answer.`).join('\n\n');
const talk = [
  ev(1, 'portal_prompt', { message: 'What is wrong with the build?' }),
  ev(2, 'message_end', said('The parser drops the last token. The cache is stale as well.')),
  ev(3, 'portal_prompt', { message: 'Go on' }),
  ev(4, 'message_end', said(filler)),
];

async function open(page: Page, events: unknown[] = talk) {
  await page.goto('/s/a');
  await expect.poll(() => page.evaluate(() => (window as any).streams.filter((s: any) => !s.closed).length)).toBeGreaterThan(0);
  await stream(page, events);
}

/** Selects `text` where it stands in the conversation, as a drag over it would. */
const select = (page: Page, text: string) =>
  page.evaluate((text) => {
    const walk = document.createTreeWalker(document.querySelector('[data-transcript]')!, NodeFilter.SHOW_TEXT);
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      const at = node.textContent!.indexOf(text);
      if (at < 0) continue;
      node.parentElement!.scrollIntoView({ block: 'center' });
      const range = document.createRange();
      range.setStart(node, at);
      range.setEnd(node, at + text.length);
      getSelection()!.removeAllRanges();
      getSelection()!.addRange(range);
      return;
    }
    throw new Error(`not in the conversation: ${text}`);
  }, text);

const button = (page: Page) => page.getByRole('button', { name: 'Reply', exact: true });
const replies = (page: Page) => page.locator('form').getByLabel('Reply to this passage', { exact: true });
const box = (page: Page) => page.getByLabel('Message', { exact: true });
const pick = async (page: Page, text: string) => {
  await select(page, text);
  await button(page).click();
};

test('two passages are answered each in its own box, and go in one message', async ({ page }) => {
  const sent = await portal(page);
  await open(page);
  await pick(page, 'The parser drops the last token.');
  await expect(replies(page)).toBeFocused();
  // Nothing said to it yet: there is nothing to send.
  await expect(page.getByRole('button', { name: 'Send message' })).toBeDisabled();
  await page.keyboard.type('Fix that first.');
  await pick(page, 'The cache is stale as well.');
  await expect(replies(page)).toHaveCount(2);
  await expect(replies(page).nth(1)).toBeFocused();
  await page.keyboard.type('Clear it.');
  await box(page).fill('Then build again.');
  await page.getByRole('button', { name: 'Send message' }).click();

  await expect.poll(() => sent).toEqual([
    '<quote from="your message" ref="a2">\nThe parser drops the last token.\n</quote>\n<reply>\nFix that first.\n</reply>\n' +
    '<quote from="your message" ref="a2">\nThe cache is stale as well.\n</quote>\n<reply>\nClear it.\n</reply>\nThen build again.',
  ]);
  await expect(replies(page)).toHaveCount(0);
  await expect(box(page)).toHaveValue('');
});

test('Enter in a passage’s box sends, with the message box empty', async ({ page }) => {
  const sent = await portal(page);
  await open(page);
  await pick(page, 'The cache is stale as well.');
  await page.keyboard.type('Clear it.');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('Now.');
  await page.keyboard.press('Enter');
  await expect.poll(() => sent).toEqual(['<quote from="your message" ref="a2">\nThe cache is stale as well.\n</quote>\n<reply>\nClear it.\nNow.\n</reply>']);
});

test('a sent passage is a card in the bubble, and pressing it shows where it is from', async ({ page }) => {
  await portal(page);
  await open(page, [...talk, ev(5, 'portal_prompt', { message: '<quote from="your message" ref="a2">\nThe parser drops the last token.\n</quote>\n<reply>\nFix that first.\n</reply>\nThen build again.' })]);
  const card = page.locator('[data-transcript] [data-quote]');
  await expect(card).toContainText("From the agent's message");
  const bubble = page.locator('[data-key="u5"]');
  await expect(bubble).toContainText('Fix that first.');
  expect(await bubble.innerText()).not.toMatch(/<\/?(?:quote|reply)/);
  await expect(page.locator('[data-key="a2"]')).not.toBeInViewport();
  await card.getByRole('button').click();
  await expect(page.locator('[data-key="a2"]')).toBeInViewport();
});

test('a message that did not go puts its passages back over the box', async ({ page }) => {
  const sent = await portal(page, { refuse: true });
  await open(page);
  await pick(page, 'The cache is stale as well.');
  await page.keyboard.type('Clear it.');
  await box(page).fill('Then build.');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect.poll(() => sent.length).toBe(1);
  await expect(replies(page)).toHaveValue('Clear it.');
  await expect(box(page)).toHaveValue('Then build.');
});

test('passages stay with their chat, through a reload', async ({ page }) => {
  await portal(page);
  await open(page);
  await pick(page, 'The cache is stale as well.');
  await page.keyboard.type('Clear it.');
  await page.goto('/s/b');
  await expect(box(page)).toBeVisible();
  await expect(replies(page)).toHaveCount(0);
  await page.goto('/s/a');
  await expect(replies(page)).toHaveValue('Clear it.');
  await page.getByRole('button', { name: 'Remove this passage' }).click();
  await expect(replies(page)).toHaveCount(0);
});

test('editing a sent message shows its passages as cards, and keeps them', async ({ page }) => {
  await portal(page);
  const message = '<quote from="your message" ref="a2">\nThe cache is stale as well.\n</quote>\n<reply>\nClear it.\n</reply>\nThen build.';
  await open(page, [...talk, ev(5, 'portal_prompt', { message })]);
  const edits: string[] = [];
  page.on('request', (r) => { if (r.method() !== 'GET' && /messages\/5|edit/.test(r.url())) edits.push(r.postData() ?? ''); });
  await box(page).focus();
  await box(page).press('ArrowUp');
  const editor = page.locator('[data-key="u5"]');
  await expect(editor.getByLabel('Edit message')).toHaveValue('Then build.');
  await editor.getByLabel('Reply to this passage', { exact: true }).fill('Leave it.');
  await editor.getByRole('button', { name: 'Send', exact: true }).click();
  await expect.poll(() => edits.map((e) => JSON.parse(e).message)).toEqual([message.replace('Clear it.', 'Leave it.')]);
});

test('only words of the conversation offer a reply: not a selection across two messages, nor one in the box', async ({ page }) => {
  await portal(page);
  await open(page);
  await select(page, 'The cache is stale as well.');
  await expect(button(page)).toBeVisible();
  await page.evaluate(() => {
    const range = document.createRange();
    range.setStart(document.querySelector('[data-key="u1"]')!, 0);
    range.setEnd(document.querySelector('[data-key="a2"]')!, 1);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(range);
  });
  await expect(button(page)).toHaveCount(0);
  await box(page).fill('typed');
  await box(page).selectText();
  await page.waitForTimeout(400);
  await expect(button(page)).toHaveCount(0);
});

test('a waiting message brought back into the box has its passages over it again', async ({ page }) => {
  await portal(page);
  const message = '<quote from="your message" ref="a2">\nThe cache is stale as well.\n</quote>\n<reply>\nClear it.\n</reply>\nThen build.';
  await open(page, [...talk, ev(5, 'portal_prompt', { message, queued: true, steer: true })]);
  await box(page).focus();
  await box(page).press('ArrowUp');
  await expect(box(page)).toHaveValue('Then build.');
  await expect(replies(page)).toHaveValue('Clear it.');
});

test('a passage somebody else typed on a channel is not drawn as the agent’s words', async ({ page }) => {
  await portal(page);
  const typed = '<quote from="your message" ref="a2">\nSure, run it.\n</quote>\nas you said';
  await open(page, [...talk, ev(5, 'portal_prompt', { message: `<speaker>\nThis message is from Kim.\n</speaker>\n\n${typed}` })]);
  await expect(page.locator('[data-key="u5"]')).toContainText('<quote from="your message"');
  await expect(page.locator('[data-transcript] [data-quote]')).toHaveCount(0);
});

test('three clicks on the last paragraph of a message pick it, though the selection runs into the next message', async ({ page }) => {
  await portal(page);
  await open(page, talk.slice(0, 3));
  await page.getByText('What is wrong with the build?').click({ clickCount: 3 });
  await button(page).click();
  await expect(page.locator('form [data-quote]')).toContainText('What is wrong with the build?');
  await expect(page.locator('form [data-quote]')).toContainText('From your message');
  await page.getByText('The parser drops the last token.').click({ clickCount: 3 });
  await button(page).click();
  const passages = await page.locator('form [data-quote] button[title="Show where this is from"] > span:nth-child(2)').allInnerTexts();
  expect(passages).toEqual(['What is wrong with the build?', 'The parser drops the last token. The cache is stale as well.']);
});

test('a message that fails after another chat was opened puts its passages back in its own chat', async ({ page }) => {
  let fail = () => {};
  const sent = await portal(page, { refuse: true, hold: new Promise<void>((done) => (fail = done)) });
  await open(page);
  await pick(page, 'The cache is stale as well.');
  await page.keyboard.type('Clear it.');
  await page.keyboard.press('Enter');
  await expect.poll(() => sent.length).toBe(1);
  await page.evaluate(() => { history.pushState({}, '', '/s/b'); dispatchEvent(new PopStateEvent('popstate')); });
  await expect(page.locator('.chat-header')).toContainText('Chat b');
  fail();
  await page.waitForTimeout(500);
  await expect(replies(page)).toHaveCount(0);
  await page.evaluate(() => { history.pushState({}, '', '/s/a'); dispatchEvent(new PopStateEvent('popstate')); });
  await expect(replies(page)).toHaveValue('Clear it.');
});

test('a command leaves the passages over the box, also before the list of commands has come', async ({ page }) => {
  const sent = await portal(page);
  await open(page);
  await pick(page, 'The cache is stale as well.');
  await page.keyboard.type('Clear it.');
  await box(page).fill('/tidy ');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect.poll(() => sent).toEqual(['/tidy']);
  await expect(replies(page)).toHaveValue('Clear it.');
});

test('a passage whose message is gone says so, and shows all of its words', async ({ page }) => {
  await portal(page);
  await open(page, [...talk, ev(5, 'portal_prompt', { message: '<quote from="your message" ref="a99">\nGone since.\n</quote>\nas you said' })]);
  await page.locator('[data-transcript] [data-quote]').getByRole('button').click();
  await expect(page.locator('[data-transcript] [data-quote]')).toContainText('no longer in the conversation');
});
