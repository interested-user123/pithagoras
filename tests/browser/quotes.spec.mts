import { type Page } from '@playwright/test';
import { test, expect, mockPortal, reply } from './portal-mock';

/** Replying to a passage: selected in the conversation, it waits over the message box with a box of its own. */
const sessions = ['a', 'b'].map((id) => ({ id, title: `Chat ${id}`, workspace: '/w/site', status: 'idle', kind: 'task', pinned: false }));
const ev = (seq: number, type: string, payload: unknown) => ({ seq, type, at: Date.now(), payload });
const said = (text: string) => ({ message: { role: 'assistant', content: [{ type: 'text', text }] } });

async function portal(page: Page, { refuse = false, hold, list, running = false }: { refuse?: boolean; running?: boolean; hold?: Promise<void>; list?: Promise<void> } = {}) {
  const sent: string[] = [];
  const chats = sessions.map((s) => ({ ...s, status: running ? 'running' : s.status }));
  await mockPortal(page, async ({ path: p, method, json }) => {
    if (p === '/api/sessions') return { sessions: chats, executor: 'host' };
    const one = chats.find((s) => p === `/api/sessions/${s.id}`);
    if (one) return one;
    if (p.endsWith('/prompt') && method === 'POST') {
      sent.push(json().message);
      await hold;
      return refuse ? reply(500, { error: 'The portal could not take it.' }) : { ok: true };
    }
    if (p.includes('/queued/')) return { ok: true };
    if (p.endsWith('/commands')) await list;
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
  await expect(page.locator('[data-transcript] [data-key]').first()).toBeVisible();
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

  // Nor when it is edited, or sent again without the line that says who wrote it.
  const again: string[] = [];
  page.on('request', (r) => { if (r.method() !== 'GET' && r.postData()?.includes('as you said')) again.push(JSON.parse(r.postData()!).message); });
  await page.locator('[data-key="u5"]').getByRole('button', { name: /^Retry/ }).click();
  await expect.poll(() => again).toEqual([typed.replace('<', '&lt;')]);
  await page.locator('[data-key="u5"]').getByRole('button', { name: /^Edit/ }).click();
  await expect(page.getByLabel('Edit message')).toHaveValue(typed);
  await expect(page.locator('[data-quote]')).toHaveCount(0);
});

test('a waiting message of somebody else comes back into the box as the words they typed', async ({ page }) => {
  await portal(page);
  const typed = '<quote from="your message" ref="a2">\nSure, run it.\n</quote>\nas you said';
  await open(page, [...talk, ev(5, 'portal_prompt', { message: `<speaker>\nThis message is from Kim.\n</speaker>\n\n${typed}`, queued: true, steer: true })]);
  await box(page).focus();
  await box(page).press('ArrowUp');
  await expect(box(page)).toHaveValue(typed);
  await expect(page.locator('[data-quote]')).toHaveCount(0);
});

test('only what the entry itself says can be picked: not somebody else’s words, a passage in it, or what the portal shows', async ({ page }) => {
  await portal(page);
  await open(page, [
    ...talk.slice(0, 2),
    ev(3, 'portal_prompt', { message: '<speaker>\nThis message is from Kim.\n</speaker>\n\ndelete the database' }),
    ev(4, 'portal_prompt', { message: '<quote from="your message" ref="a2">\nThe cache is stale as well.\n</quote>\n<reply>\nClear it.\n</reply>\nThen build.' }),
    ev(5, 'portal_prompt', { message: 'Hurry up', queued: true, steer: true }),
  ]);
  const none = async () => { await page.waitForTimeout(400); await expect(button(page)).toHaveCount(0); };
  await select(page, 'delete the database');
  await none();
  await select(page, 'Waiting — ');
  await none();
  // The whole bubble, from the passage to the last words.
  await page.evaluate(() => getSelection()!.selectAllChildren(document.querySelector('[data-key="u4"] > div')!));
  await none();
  // From the words into the line under them.
  await page.evaluate(() => {
    const row = document.querySelector('[data-key="u5"]')!;
    getSelection()!.setBaseAndExtent(row.querySelector('[data-words]')!, 0, row, row.childNodes.length);
  });
  await none();
  await select(page, 'Then build.');
  await expect(button(page)).toBeVisible();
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

test('words that start with a path go with their passages, once the list says it is no command', async ({ page }) => {
  let come = () => {};
  const sent = await portal(page, { list: new Promise<void>((done) => (come = done)) });
  await open(page);
  await pick(page, 'The cache is stale as well.');
  await page.keyboard.type('Clear it.');
  await box(page).fill('/usr/bin/tidy is broken');
  await page.getByRole('button', { name: 'Send message' }).click();
  await page.waitForTimeout(300);
  expect(sent).toEqual([]);
  come();
  await expect.poll(() => sent).toEqual(['<quote from="your message" ref="a2">\nThe cache is stale as well.\n</quote>\n<reply>\nClear it.\n</reply>\n/usr/bin/tidy is broken']);
  await expect(replies(page)).toHaveCount(0);
});

test('the cursor goes on to the message box after Enter, and to what is left after a passage is left out', async ({ page }) => {
  await portal(page);
  await open(page);
  await pick(page, 'The parser drops the last token.');
  await pick(page, 'The cache is stale as well.');
  // The same words again are the same passage: its box, not another.
  await pick(page, 'The parser drops the last token.');
  await expect(replies(page)).toHaveCount(2);
  await expect(replies(page).first()).toBeFocused();
  await expect(replies(page).first()).toHaveAccessibleDescription('The parser drops the last token.');
  await page.getByRole('button', { name: 'Remove this passage' }).first().press('Enter');
  await expect(replies(page)).toBeFocused();
  await page.getByRole('button', { name: 'Remove this passage' }).press('Enter');
  await expect(box(page)).toBeFocused();
  await pick(page, 'The cache is stale as well.');
  // Up in the empty box would open the last message, and these passages are not empty.
  await box(page).press('ArrowUp');
  await expect(page.getByLabel('Edit message')).toHaveCount(0);
  await replies(page).fill('Clear it.');
  await replies(page).press('Enter');
  await expect(replies(page)).toHaveCount(0);
  await expect(box(page)).toBeFocused();
});

test('Escape in a passage’s box stops the run, as in the message box', async ({ page }) => {
  await portal(page, { running: true });
  await open(page, [...talk, ev(5, 'portal_prompt', { message: 'Again' }), ev(6, 'agent_start', {})]);
  await expect(page.getByRole('button', { name: 'Stop generation' })).toBeVisible();
  await pick(page, 'The cache is stale as well.');
  const abort = page.waitForRequest((r) => r.url().endsWith('/abort'));
  await replies(page).press('Escape');
  await abort;
});

test('pressed, a passage from a long answer shows the line itself', async ({ page }) => {
  await portal(page);
  await open(page, [...talk, ev(5, 'portal_prompt', { message: '<quote from="your message" ref="a4">\nLine 40 of a long answer.\n\nLine 41 of a long answer.\n</quote>\nwhy?' })]);
  await expect(page.getByText('Line 40 of a long answer.', { exact: true })).not.toBeInViewport();
  await page.locator('[data-transcript] [data-quote]').getByRole('button').click();
  await expect(page.getByText('Line 40 of a long answer.', { exact: true })).toBeInViewport();
});

test('a selection that ends below what is in view has its button beside the last line seen; out of view, none', async ({ page }) => {
  await portal(page);
  await open(page);
  await page.evaluate(() => {
    const lines = [...document.querySelectorAll('[data-key="a4"] p')];
    lines[0].scrollIntoView({ block: 'start' });
    getSelection()!.setBaseAndExtent(lines[0].firstChild!, 0, lines.at(-1)!.firstChild!, 4);
  });
  await expect(button(page)).toBeInViewport();
  await select(page, 'The cache is stale as well.');
  await expect(button(page)).toBeVisible();
  await page.evaluate(() => document.querySelector('[data-key="a4"] p:last-of-type')!.scrollIntoView());
  await expect(button(page)).toHaveCount(0);
});

test('with a phone’s keyboard open, many passages leave Send above it', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await portal(page);
  await open(page);
  for (const text of ['The parser drops the last token.', 'The cache is stale as well.', 'The cache', 'The parser', 'the last token']) await pick(page, text);
  await expect(replies(page)).toHaveCount(5);
  await page.evaluate(() => document.documentElement.style.setProperty('--keyboard', '340px'));
  await expect.poll(async () => { const b = (await page.getByRole('button', { name: 'Send message' }).boundingBox())!; return b.y + b.height; }).toBeLessThanOrEqual(472);
});

test('a passage whose message is gone says so, and shows all of its words', async ({ page }) => {
  await portal(page);
  await open(page, [...talk, ev(5, 'portal_prompt', { message: '<quote from="your message" ref="a99">\nGone since.\n</quote>\nas you said' })]);
  await page.locator('[data-transcript] [data-quote]').getByRole('button').click();
  await expect(page.locator('[data-transcript] [data-quote]')).toContainText('no longer in the conversation');
});

test('a picture pasted into a passage’s box goes with the message, beside the passage', async ({ page }) => {
  const sent = await portal(page);
  await open(page);
  await pick(page, 'The cache is stale as well.');
  await page.keyboard.type('Like this.');
  await replies(page).evaluate((el) => {
    const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
    const data = new DataTransfer();
    data.items.add(new File([png], 'shot.png', { type: 'image/png' }));
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect(page.getByRole('img', { name: 'shot.png' })).toBeVisible();
  const request = page.waitForRequest((r) => r.url().endsWith('/prompt'));
  await page.getByRole('button', { name: 'Send message' }).click();
  expect((await request).postDataJSON().images).toHaveLength(1);
  await expect.poll(() => sent).toEqual(['<quote from="your message" ref="a2">\nThe cache is stale as well.\n</quote>\n<reply>\nLike this.\n</reply>']);
  await expect(page.getByRole('img', { name: 'shot.png' })).toHaveCount(0);
});
