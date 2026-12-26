'use strict';

const path = require('path');
const { Store } = require('./database/store');
const { Coins } = require('./systems/coins');
const Games = require('./games');

function createApp({ client, config, rootDir }) {
  const dataFile = config.dataFile || path.join(rootDir, 'data', 'db.json');
  const store = new Store(dataFile);
  const app = { client, config, store, rootDir, guildId: config.guildId && config.guildId !== '0' ? config.guildId : null };
  app.coins = new Coins(store);
  app.games = new Games(app);
  return app;
}

module.exports = { createApp };
