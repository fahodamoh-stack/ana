'use strict';

const fs = require('fs');
const path = require('path');
const { Client, GatewayIntentBits, Events, SlashCommandBuilder, EmbedBuilder, MessageFlags, Partials } = require('discord.js');
const { createApp } = require('./src/app');

const EPH = MessageFlags.Ephemeral;

function loadEnv(file) {
  try {
    const text = fs.readFileSync(file, 'utf8');
    for (const line of text.split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
    }
  } catch (_) {}
}

function coinDefs() {
  return [
    new SlashCommandBuilder().setName('coins').setDescription('Show your coins').addUserOption(o=>o.setName('user').setDescription('User')),
    new SlashCommandBuilder().setName('daily').setDescription('Claim daily coins'),
    new SlashCommandBuilder().setName('give').setDescription('Give coins to a user')
      .addUserOption(o=>o.setName('user').setDescription('User').setRequired(true))
      .addIntegerOption(o=>o.setName('amount').setDescription('Amount').setRequired(true).setMinValue(1)),
    new SlashCommandBuilder().setName('addcoins').setDescription('Admin: add coins')
      .addUserOption(o=>o.setName('user').setDescription('User').setRequired(true))
      .addIntegerOption(o=>o.setName('amount').setDescription('Amount').setRequired(true).setMinValue(1)),
    new SlashCommandBuilder().setName('removecoins').setDescription('Admin: remove coins')
      .addUserOption(o=>o.setName('user').setDescription('User').setRequired(true))
      .addIntegerOption(o=>o.setName('amount').setDescription('Amount').setRequired(true).setMinValue(1)),
  ].map(b=>b.toJSON());
}

async function register(app, guild) {
  const defs = [...coinDefs(), ...app.games.definitions().map(b=>b.toJSON())];
  const names = new Set(defs.map(d => d.name));
  let existing = [];
  try { existing = [...(await guild.commands.fetch()).values()]; } catch (_) { existing = []; }
  const keep = existing.filter(c => !names.has(c.name)).map(c => c.toJSON());
  const merged = [...keep, ...defs];
  await guild.commands.set(merged);
  console.log(`[slash] registered ${defs.length} app commands (${keep.length} existing kept) in ${guild.id}`);
}

async function handleSlash(app, interaction) {
  const name = interaction.commandName;
  if (name === 'games') return app.games.handleSlash(interaction);
  const gid = interaction.guildId;
  if (name === 'coins') {
    const user = interaction.options.getUser('user') || interaction.user;
    const bal = app.coins.balance(gid, user.id);
    return interaction.reply({ embeds:[new EmbedBuilder().setColor(0x2b2d31).setTitle('Coins').setDescription(`${user} has **${bal}** coins.`)], flags: EPH });
  }
  if (name === 'daily') {
    const key = `daily.${gid}.${interaction.user.id}`;
    const last = Number(app.store.getPath(key, 0)) || 0;
    const now = Date.now();
    if (now - last < 24*60*60*1000) {
      const left = 24*60*60*1000 - (now-last);
      const hrs = Math.ceil(left/3600000);
      return interaction.reply({ content:`You already claimed daily. Try again in ~${hrs}h.`, flags: EPH });
    }
    const amount = 100;
    app.coins.add(gid, interaction.user.id, amount);
    app.store.setPath(key, now);
    return interaction.reply({ content:`✅ You claimed **${amount}** coins. Balance: **${app.coins.balance(gid, interaction.user.id)}**`, flags: EPH });
  }
    if (name === 'give') {
    const user = interaction.options.getUser('user', true);
    const amount = interaction.options.getInteger('amount', true);
    const res = app.coins.transfer(gid, interaction.user.id, user.id, amount);
    if (!res.ok) {
      if (res.reason === 'self_transfer') return interaction.reply({ content:'?? ????? ????? ????? ?????.', flags: EPH });
      if (res.reason === 'insufficient') return interaction.reply({ content:`????? ??? ????. ??????: ${res.balance || 0}`, flags: EPH });
      return interaction.reply({ content:'???? ??? ????.', flags: EPH });
    }
    return interaction.reply({ content:`? ?? ????? **${res.amount}** ????? ??? ${user}.`, allowedMentions:{parse:[]} });
  }
  if (name === 'addcoins' || name === 'removecoins') {
    if (!interaction.memberPermissions?.has('Administrator')) return interaction.reply({ content:'Admins only.', flags: EPH });
    const user = interaction.options.getUser('user', true);
    const amount = interaction.options.getInteger('amount', true);
    if (name === 'addcoins') { app.coins.add(gid, user.id, amount); return interaction.reply({ content:`Added **${amount}** coins to ${user}. Balance: **${app.coins.balance(gid,user.id)}**`, allowedMentions:{parse:[]} }); }
    app.coins.remove(gid, user.id, amount);
    return interaction.reply({ content:`Removed up to **${amount}** coins from ${user}. Balance: **${app.coins.balance(gid,user.id)}**`, allowedMentions:{parse:[]} });
  }
  return interaction.reply({ content:'Unknown command.', flags: EPH });
}

async function main() {
  loadEnv(path.join(__dirname, '.env'));
  const config = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8'));
  const token = process.env.DISCORD_TOKEN;
  if (!token) throw new Error('Missing DISCORD_TOKEN');

  const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent], partials: [Partials.Channel] });
  const app = createApp({ client, config, rootDir: __dirname });

  client.once(Events.ClientReady, async () => {
    console.log(`[ready] ${client.user.tag}`);
    const guildId = config.guildId && config.guildId !== '0' ? config.guildId : client.guilds.cache.first()?.id;
    if (guildId) {
      const guild = client.guilds.cache.get(guildId) || await client.guilds.fetch(guildId).catch(()=>null);
      if (guild) await register(app, guild);
    }
  });

  client.on(Events.InteractionCreate, async (interaction) => {
    try {
      if (interaction.isChatInputCommand()) return await handleSlash(app, interaction);
      const id = interaction.customId || '';
      if (id.startsWith('g:')) return await app.games.handleComponent(interaction);
    } catch (err) {
      console.error(err);
      try {
        const body = { content: '??? ??? ????? ????? ?????. ???? ??? ????.', flags: EPH };
        if (interaction.deferred || interaction.replied) await interaction.followUp(body); else await interaction.reply(body);
      } catch (_) {}
    }
  });

  client.on(Events.MessageCreate, async (message) => {
    try {
      if (!message.guild || message.author.bot) return;
      const prefix = config.prefix || '!';
      const raw = String(message.content || '').trim();
      if (!raw.startsWith(prefix)) {
        if (app.games?.handleMessage) await app.games.handleMessage(message);
        return;
      }
      const body = raw.slice(prefix.length).trim();
      const name = body.split(/\s+/)[0]?.toLowerCase();
      const rest = body.slice(name?.length || 0).trim();
      const alias = {
        'help':'help','مساعدة':'help',
        'نقاطي':'points','points':'points',
        'leaderboard':'leaderboard','المتصدرين':'leaderboard',
        'resetpoints':'resetpoints',
        'اسرع':'fast','fast':'fast',
        'صح-خطأ':'tf','صح':'tf','tf':'tf',
        'ايموجي':'emoji','emoji':'emoji',
        'رتب':'scramble','scramble':'scramble',
        'فكك':'decode','decode':'decode',
        'شعارات':'logos','logos':'logos',
        'الفراغ':'missing','missing':'missing',
        'اعلام':'flag','flags':'flag','flag':'flag',
        'الذاكرة':'memory','memory':'memory',
        'رتب-الارقام':'sort','sort':'sort',
        'رياضيات':'math','math':'math',
        'عكس':'reverse','reverse':'reverse',
        'عواصم':'capital','capital':'capital',
        'متتالية':'sequence','sequence':'sequence',
        'من-هو':'who','who':'who',
        'روليت':'roulette','roulette':'roulette',
        'mafia':'mafia','مافيا':'mafia',
        'auction':'auction','مزاد':'auction',
        'bomb':'bomb','قنبلة':'bomb',
        'chairs':'chairs','كراسي':'chairs',
        'guess-number':'gnum','خمن-الرقم':'gnum',
        'hide':'hide','اخفاء':'hide',
        'imposter':'imposter','محتال':'imposter',
        'rps':'rps',
        'spy':'spy','جاسوس':'spy',
        'woodle':'woodle','ووردل':'woodle',
        'xo':'ttt','ttt':'ttt',
        'فعالية':'event','event':'event',
        'games':'menu','قائمة':'menu'
      };
      const cmd = alias[name];
      if (!cmd) return;
            if (cmd === 'help') {
        const pfx = prefix;
        return message.reply({ content: `????? ???????:\n?????: ${pfx}???? ${pfx}??-??? ${pfx}?????? ${pfx}??? ${pfx}??? ${pfx}?????? ${pfx}?????? ${pfx}????? ${pfx}??????? ${pfx}???-??????? ${pfx}??????? ${pfx}??? ${pfx}????? ${pfx}??????? ${pfx}??-??\n??????: ${pfx}????? ${pfx}mafia ${pfx}auction ${pfx}bomb ${pfx}chairs ${pfx}guess-number ${pfx}hide ${pfx}imposter ${pfx}rps ${pfx}spy ${pfx}woodle ${pfx}xo\n???: ${pfx}?????? ${pfx}????? ${pfx}leaderboard ${pfx}resetpoints ${pfx}help`, allowedMentions:{parse:[]} });
      }
if (cmd === 'points') {
        const stats = app.store.getPath(`games.stats.${message.guildId}.${message.author.id}`, {}) || {};
        return message.reply({ content: `نقاطك: ألعاب ${stats.gamesPlayed||0} | فوز ${stats.wins||0} | خسارة ${stats.losses||0} | تعادل ${stats.draws||0} | كوينز ${stats.coinsEarned||0}`, allowedMentions:{parse:[]} });
      }
      if (cmd === 'leaderboard') {
        const guildStats = app.store.getPath(`games.stats.${message.guildId}`, {}) || {};
        const top = Object.entries(guildStats).map(([userId,s])=>({userId,wins:Number(s?.wins)||0,coins:Number(s?.coinsEarned)||0})).sort((a,b)=>b.wins-a.wins||b.coins-a.coins).slice(0,10);
        return message.reply({ content: top.length ? top.map((x,i)=>`${i+1}. <@${x.userId}> — ${x.wins} فوز (${x.coins} coins)`).join('\n') : 'لا يوجد بيانات.', allowedMentions:{parse:[]} });
      }
      if (cmd === 'resetpoints') {
        if (!message.member?.permissions?.has('Administrator')) return message.reply({ content:'Admins only.', allowedMentions:{parse:[]} });
        const target = message.mentions.users.first();
        if (target) { app.store.deletePath(`games.stats.${message.guildId}.${target.id}`); return message.reply({ content:`تم تصفير نقاط ${target}.`, allowedMentions:{parse:[]} }); }
        app.store.deletePath(`games.stats.${message.guildId}`);
        return message.reply({ content:'تم تصفير نقاط السيرفر.', allowedMentions:{parse:[]} });
      }
      if (app.games?.handlePrefixCommand) return await app.games.handlePrefixCommand(message, cmd, rest);
    } catch (err) {
      console.error(err);
    }
  });

  const shutdown = async (signal) => {
    console.log(`[shutdown] ${signal}`);
    try { app.store.close(); } catch (_) {}
    try { client.destroy(); } catch (_) {}
    process.exit(0);
  };
  process.on('SIGINT', () => { shutdown('SIGINT'); });
  process.on('SIGTERM', () => { shutdown('SIGTERM'); });

  await client.login(token);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
