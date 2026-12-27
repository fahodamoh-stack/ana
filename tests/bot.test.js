'use strict';
const { test, afterEach } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { Store } = require('../src/database/store');
const { handleSlash, handleInteraction, createMessageHandler, register, coinDefs, ALIASES } = require('../src/bot');
const { makeApp, cleanup, slash, message } = require('./helpers');

afterEach(cleanup);
const last = (app) => app.sent.at(-1);
const bob = { id: 'u2', bot: false, toString: () => '<@u2>' };

test('daily: parallel claims pay once, again after 24h', async () => {
  const app = makeApp();
  await Promise.all([handleSlash(app, slash(app, 'u1', 'daily')), handleSlash(app, slash(app, 'u1', 'daily'))]);
  assert.equal(app.coins.balance('g', 'u1'), 100);
  app.store.setPath('daily.g.u1', Date.now() - 25 * 3600_000);
  await handleSlash(app, slash(app, 'u1', 'daily'));
  assert.equal(app.coins.balance('g', 'u1'), 200);
});

test('give: success, insufficient, self, bot, parallel overdraw', async () => {
  const app = makeApp();
  app.coins.set('g', 'u1', 100);
  const give = (user, amount) => handleSlash(app, slash(app, 'u1', 'give', { user, amount }));
  await Promise.all([give(bob, 80), give(bob, 80)]);
  await give({ id: 'u1' }, 5);
  await give({ id: 'b', bot: true }, 5);
  assert.equal(app.coins.balance('g', 'u1'), 20);
  assert.equal(app.coins.balance('g', 'u2'), 80);
});

test('admin coin commands require Administrator; coins shows balance', async () => {
  const app = makeApp();
  await handleSlash(app, slash(app, 'u1', 'addcoins', { user: bob, amount: 50 }));
  assert.equal(app.coins.balance('g', 'u2'), 0);
  await handleSlash(app, slash(app, 'u1', 'addcoins', { user: bob, amount: 50 }, true));
  await handleSlash(app, slash(app, 'u1', 'removecoins', { user: bob, amount: 80 }, true));
  assert.equal(app.coins.balance('g', 'u2'), 0);
  await handleSlash(app, slash(app, 'u1', 'coins'));
  assert(last(app).embeds);
});

test('coins reject invalid amounts', () => {
  const app = makeApp();
  app.coins.set('g', 'u1', 10);
  for (const bad of [-5, 0, NaN, 'x']) assert.equal(app.coins.spend('g', 'u1', bad), false);
  app.coins.add('g', 'u1', Infinity);
  assert(Number.isSafeInteger(app.coins.balance('g', 'u1')));
});

test('every prefix alias responds', async () => {
  for (const alias of Object.keys(ALIASES)) {
    const app = makeApp();
    const msg = message(app, 'u1', `.${alias}`, true);
    msg.channel.awaitMessages = async () => null;
    await createMessageHandler(app)(msg);
    assert(app.sent.length > 0, alias);
    assert(!String(app.sent[0].content || '').includes('مجدولة'), alias);
    cleanup();
  }
});

test('help uses the configured prefix; hamza spelling works; cooldown applies', async () => {
  const app = makeApp({ prefix: '$' });
  await createMessageHandler(app)(message(app, 'u1', '$help'));
  assert(last(app).content.includes('`$اسرع`'));
  const handler = createMessageHandler(app);
  await handler(message(app, 'u2', '$أسرع'));
  const n = app.sent.length;
  await handler(message(app, 'u2', '$help'));
  assert.equal(app.sent.length, n);
});

test('resetpoints: admin only, targeted, and typo-safe', async () => {
  const app = makeApp();
  const seed = () => app.store.setPath('games.stats.g', { 111111: { wins: 1 }, 222222: { wins: 2 } });
  const run = (text, admin = true) => createMessageHandler(app)(message(app, 'u1', `.resetpoints ${text}`, admin));
  seed();
  await run('الكل', false);
  await run('oops');
  assert.equal(Object.keys(app.store.getPath('games.stats.g')).length, 2);
  await run('<@111111>');
  assert.deepEqual(Object.keys(app.store.getPath('games.stats.g')), ['222222']);
  await run('الكل');
  assert.equal(app.store.getPath('games.stats.g', null), null);
});

test('register never bulk-overwrites and skips unchanged commands', async () => {
  const app = makeApp();
  const calls = [];
  const existing = [{ id: '1', name: 'coins', equals: () => true }, { id: '2', name: 'daily', equals: () => false }, { id: '3', name: 'other' }];
  const commands = {
    fetch: async () => new Map(existing.map((c) => [c.id, c])),
    create: async (d) => calls.push(`create ${d.name}`),
    edit: async (id, d) => calls.push(`edit ${d.name}`),
    set: async () => assert.fail('set() would delete commands'),
  };
  await register(app, { id: 'g', commands });
  assert.deepEqual(calls, ['edit daily', 'create give', 'create addcoins', 'create removecoins', 'create games']);
  assert.equal(coinDefs().find((c) => c.name === 'addcoins').default_member_permissions, '8');
});

test('interaction errors are reported, not thrown', async () => {
  const app = makeApp();
  app.coins.balance = () => { throw new Error('boom'); };
  const error = console.error;
  console.error = () => {};
  try {
    await handleInteraction(app, { ...slash(app, 'u1', 'coins'), isChatInputCommand: () => true });
  } finally { console.error = error; }
  assert(last(app).content.includes('حدث خطأ'));
});

test('data survives restart, corruption and deletion; old data is kept', () => {
  const app = makeApp();
  const file = path.join(app.dir, 'db.json');
  fs.writeFileSync(file, JSON.stringify({ coins: { g: { u1: '75' } }, custom: { keep: true } }));
  const open = () => new Store(file, { backupIntervalMs: 0 });
  let store = open();
  assert.equal(store.getPath('coins.g.u1'), '75');
  assert.equal(store.getPath('custom.keep'), true);
  store.setPath('coins.g.u1', 90);
  store.close();
  store = open(); // takes a backup of the good file
  const warn = console.warn;
  console.warn = () => {};
  try {
    fs.writeFileSync(file, '{broken');
    assert.equal(open().getPath('coins.g.u1'), 90);
    fs.rmSync(file);
    assert.equal(open().getPath('coins.g.u1'), 90);
  } finally { console.warn = warn; }
});

test('startup cleanup removes only transient records', () => {
  const app = makeApp();
  app.store.setPath('games.sessions.g.a', {});
  app.store.setPath('games.rewards.g.a', {});
  app.store.setPath('games.daily.g.u1', { '2000-01-01': 5 });
  app.coins.set('g', 'u1', 5);
  app.games.cleanupStale();
  assert.equal(app.store.getPath('games.sessions', null), null);
  assert.deepEqual(app.store.getPath('games.daily.g.u1'), {});
  assert.equal(app.coins.balance('g', 'u1'), 5);
});
