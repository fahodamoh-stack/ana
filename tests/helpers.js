'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../src/app');

const made = [];

// Fails on anything Discord would reject: too many rows/buttons, duplicate ids, bad builders.
function checkPayload(p) {
  if (!p || typeof p !== 'object') return p;
  const rows = (p.components || []).map((r) => r.toJSON());
  assert(rows.length <= 5, 'too many rows');
  const ids = [];
  for (const row of rows) {
    assert(row.components.length >= 1 && row.components.length <= 5, 'bad row size');
    for (const c of row.components) { assert(c.custom_id.length <= 100); ids.push(c.custom_id); }
  }
  assert.strictEqual(new Set(ids).size, ids.length, `duplicate custom ids: ${ids}`);
  for (const e of p.embeds || []) assert(!/\?{3,}|undefined|NaN/.test(JSON.stringify(e.toJSON())), JSON.stringify(e.toJSON()));
  assert(!/\?{3,}|undefined|NaN/.test(p.content || ''), p.content);
  return p;
}

function makeApp(config = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ana-'));
  const sent = [];
  const record = async (p) => { sent.push(checkPayload(p)); return { id: 'm1' }; };
  const client = { channels: { fetch: async () => ({ messages: { fetch: async () => ({ edit: record }) } }) } };
  const app = createApp({ client, rootDir: dir, config: { prefix: '.', dataFile: path.join(dir, 'db.json'), ...config } });
  Object.assign(app, { sent, record, dir });
  made.push(app);
  return app;
}

function cleanup() {
  for (const app of made.splice(0)) {
    try { app.games.clearTimers(); } catch (_) {}
    try { app.store.close(); } catch (_) {}
    try { fs.rmSync(app.dir, { recursive: true, force: true }); } catch (_) {}
  }
}

function button(app, user, customId, admin = false) {
  return {
    guildId: 'g', channelId: 'c', customId, user: { id: user }, memberPermissions: { has: () => admin },
    reply: app.record, update: app.record, followUp: app.record, deferUpdate: async () => {}, fetchReply: async () => ({ id: 'm1' }),
  };
}

function slash(app, user, commandName, opts = {}, admin = false) {
  return {
    ...button(app, user, undefined, admin), commandName,
    options: { getUser: () => opts.user || null, getInteger: () => opts.amount, getSubcommand: () => opts.sub, getString: (n) => opts[n] || null },
  };
}

function message(app, user, content, admin = false) {
  return {
    guild: {}, guildId: 'g', channelId: 'c', content, author: { id: user, bot: false },
    member: { permissions: { has: () => admin } }, reply: app.record, channel: { send: app.record },
  };
}

module.exports = { makeApp, cleanup, button, slash, message };
