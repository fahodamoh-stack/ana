'use strict';

const fs = require('fs');
const path = require('path');
const { Client, GatewayIntentBits, Partials } = require('discord.js');
const { createApp } = require('./src/app');
const { attach } = require('./src/bot');

function loadEnv(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return;
    throw err;
  }
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
}

async function main() {
  loadEnv(path.join(__dirname, '.env'));
  const config = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8'));
  if (process.env.GUILD_ID) config.guildId = process.env.GUILD_ID;
  const token = process.env.DISCORD_TOKEN;
  if (!token) throw new Error('Missing DISCORD_TOKEN');

  const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent], partials: [Partials.Channel] });
  const app = createApp({ client, config, rootDir: __dirname });
  app.games.cleanupStale();
  attach(app, client);

  let closing = false;
  const shutdown = async (signal, code = 0) => {
    if (closing) return;
    closing = true;
    console.log(`[shutdown] ${signal}`);
    app.games.clearTimers();
    app.store.close();
    await client.destroy().catch(() => {});
    process.exit(code);
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('unhandledRejection', (err) => console.error('[unhandledRejection]', err));
  process.on('uncaughtException', (err) => { console.error(err); shutdown('uncaughtException', 1); });

  await client.login(token);
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
