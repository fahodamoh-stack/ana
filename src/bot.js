'use strict';

const { Events, SlashCommandBuilder, EmbedBuilder, MessageFlags, PermissionFlagsBits, InteractionContextType } = require('discord.js');
const { isIgnorableDiscordError, warn } = require('./utils/errors');

const EPH = MessageFlags.Ephemeral;
const DAY_MS = 24 * 60 * 60 * 1000;
const DAILY_AMOUNT = 100;
const COOLDOWN_MS = 2000;
const NO_PING = { parse: [] };

// Prefix command names (English and Arabic) -> internal command.
const ALIASES = {
  help: 'help', 'مساعدة': 'help',
  'نقاطي': 'points', points: 'points',
  leaderboard: 'leaderboard', 'المتصدرين': 'leaderboard',
  resetpoints: 'resetpoints',
  'اسرع': 'fast', fast: 'fast',
  'صح-خطأ': 'tf', 'صح': 'tf', tf: 'tf',
  'ايموجي': 'emoji', emoji: 'emoji',
  'رتب': 'scramble', scramble: 'scramble',
  'فكك': 'decode', decode: 'decode',
  'شعارات': 'logos', logos: 'logos',
  'الفراغ': 'missing', missing: 'missing',
  'اعلام': 'flag', flags: 'flag', flag: 'flag',
  'الذاكرة': 'memory', memory: 'memory',
  'رتب-الارقام': 'sort', sort: 'sort',
  'رياضيات': 'math', math: 'math',
  'عكس': 'reverse', reverse: 'reverse',
  'عواصم': 'capital', capital: 'capital',
  'متتالية': 'sequence', sequence: 'sequence',
  'من-هو': 'who', who: 'who',
  'روليت': 'roulette', roulette: 'roulette',
  mafia: 'mafia', 'مافيا': 'mafia',
  auction: 'auction', 'مزاد': 'auction',
  bomb: 'bomb', 'قنبلة': 'bomb',
  chairs: 'chairs', 'كراسي': 'chairs',
  'guess-number': 'gnum', 'خمن-الرقم': 'gnum',
  hide: 'hide', 'اخفاء': 'hide',
  imposter: 'imposter', 'محتال': 'imposter',
  rps: 'rps',
  spy: 'spy', 'جاسوس': 'spy',
  woodle: 'woodle', 'ووردل': 'woodle',
  xo: 'ttt', ttt: 'ttt',
  'فعالية': 'event', event: 'event',
  games: 'menu', 'قائمة': 'menu',
};

// Accept spelling variants such as أسرع / اسرع.
function fold(s) {
  return String(s || '').toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[\u064B-\u065F]/g, '');
}
const LOOKUP = new Map(Object.entries(ALIASES).map(([k, v]) => [fold(k), v]));

function helpText(p) {
  const list = (names) => names.map((n) => `\`${p}${n}\``).join(' ');
  return [
    '**أوامر Glory**',
    `فردية: ${list(['اسرع', 'صح-خطأ', 'ايموجي', 'رتب', 'فكك', 'شعارات', 'الفراغ', 'اعلام', 'الذاكرة', 'رتب-الارقام', 'رياضيات', 'عكس', 'عواصم', 'متتالية', 'من-هو'])}`,
    `جماعية: ${list(['روليت', 'mafia', 'auction', 'bomb', 'chairs', 'guess-number', 'hide', 'imposter', 'rps', 'spy', 'woodle', 'xo', 'فعالية'])}`,
    `عامة: ${list(['games', 'نقاطي', 'leaderboard', 'resetpoints', 'help'])}`,
    'الكوينز: `/coins` `/daily` `/give` `/addcoins` `/removecoins`',
  ].join('\n');
}

function coinDefs() {
  const guildOnly = (b) => b.setContexts(InteractionContextType.Guild);
  const userAndAmount = (b) => b
    .addUserOption((o) => o.setName('user').setDescription('User').setRequired(true))
    .addIntegerOption((o) => o.setName('amount').setDescription('Amount').setRequired(true).setMinValue(1).setMaxValue(1_000_000_000));
  const admin = (b) => userAndAmount(b).setDefaultMemberPermissions(PermissionFlagsBits.Administrator);
  return [
    guildOnly(new SlashCommandBuilder().setName('coins').setDescription('Show your coins').addUserOption((o) => o.setName('user').setDescription('User'))),
    guildOnly(new SlashCommandBuilder().setName('daily').setDescription('Claim daily coins')),
    guildOnly(userAndAmount(new SlashCommandBuilder().setName('give').setDescription('Give coins to a user'))),
    guildOnly(admin(new SlashCommandBuilder().setName('addcoins').setDescription('Admin: add coins'))),
    guildOnly(admin(new SlashCommandBuilder().setName('removecoins').setDescription('Admin: remove coins'))),
  ].map((b) => b.toJSON());
}

// Creates or updates only this bot's commands, one by one. Never bulk-overwrites,
// so commands registered by anything else are left alone.
async function register(app, guild) {
  const defs = [...coinDefs(), ...app.games.definitions().map((b) => b.toJSON())];
  let existing = [];
  try {
    existing = [...(await guild.commands.fetch()).values()];
  } catch (err) {
    warn('slash', 'could not list commands, upserting', err);
  }
  for (const def of defs) {
    try {
      const current = existing.find((c) => c.name === def.name);
      if (!current) await guild.commands.create(def);
      else if (!current.equals?.(def)) await guild.commands.edit(current.id, def);
    } catch (err) {
      warn('slash', `failed to register /${def.name} in ${guild.id}`, err);
    }
  }
}

async function handleSlash(app, interaction) {
  const name = interaction.commandName;
  const gid = interaction.guildId;
  const reply = (content, extra = {}) => interaction.reply({ content, allowedMentions: NO_PING, ...extra });
  const secret = (content) => reply(content, { flags: EPH });
  if (!gid) return secret('هذا الأمر يعمل داخل السيرفر فقط.');
  if (name === 'games') return app.games.handleSlash(interaction);

  if (name === 'coins') {
    const user = interaction.options.getUser('user') || interaction.user;
    const embed = new EmbedBuilder().setColor(0x2b2d31).setTitle('Coins').setDescription(`${user} has **${app.coins.balance(gid, user.id)}** coins.`);
    return interaction.reply({ embeds: [embed], flags: EPH });
  }
  if (name === 'daily') {
    // No await between the check and the write, so parallel claims cannot both pass.
    const key = `daily.${gid}.${interaction.user.id}`;
    const last = Number(app.store.getPath(key, 0)) || 0;
    const now = Date.now();
    if (now - last < DAY_MS) {
      return secret(`استلمت مكافأتك اليومية. حاول بعد حوالي ${Math.ceil((DAY_MS - (now - last)) / 3_600_000)} ساعة.`);
    }
    app.coins.add(gid, interaction.user.id, DAILY_AMOUNT);
    app.store.setPath(key, now);
    app.store.flush();
    return secret(`✅ استلمت **${DAILY_AMOUNT}** coins. رصيدك: **${app.coins.balance(gid, interaction.user.id)}**`);
  }
  if (name === 'give') {
    const user = interaction.options.getUser('user', true);
    const amount = interaction.options.getInteger('amount', true);
    if (user.bot) return secret('لا يمكن التحويل إلى بوت.');
    const res = app.coins.transfer(gid, interaction.user.id, user.id, amount);
    if (!res.ok) {
      if (res.reason === 'self_transfer') return secret('لا يمكنك التحويل لنفسك.');
      if (res.reason === 'insufficient') return secret(`رصيدك لا يكفي. رصيدك: ${res.balance || 0}`);
      return secret('المبلغ غير صالح.');
    }
    app.store.flush();
    return reply(`✅ تم تحويل **${res.amount}** coins إلى ${user}.`);
  }
  if (name === 'addcoins' || name === 'removecoins') {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) return secret('هذا الأمر للإدارة فقط.');
    const user = interaction.options.getUser('user', true);
    const amount = interaction.options.getInteger('amount', true);
    const adding = name === 'addcoins';
    if (adding) app.coins.add(gid, user.id, amount);
    else app.coins.remove(gid, user.id, amount);
    app.store.flush();
    const done = adding ? `أضيف **${amount}** coins إلى` : `خُصم حتى **${amount}** coins من`;
    return reply(`${done} ${user}. الرصيد: **${app.coins.balance(gid, user.id)}**`);
  }
  return secret('أمر غير معروف.');
}

async function handleInteraction(app, interaction) {
  try {
    if (interaction.isChatInputCommand()) return await handleSlash(app, interaction);
    if (String(interaction.customId || '').startsWith('g:')) return await app.games.handleComponent(interaction);
  } catch (err) {
    if (isIgnorableDiscordError(err)) return warn('interaction', 'ignored', err);
    console.error(err);
    try {
      const body = { content: 'حدث خطأ أثناء تنفيذ الأمر. حاول مرة أخرى.', flags: EPH };
      if (interaction.deferred || interaction.replied) await interaction.followUp(body);
      else await interaction.reply(body);
    } catch (replyErr) {
      warn('interaction', 'could not report error', replyErr);
    }
  }
}

function createMessageHandler(app) {
  const lastUse = new Map();
  const onCooldown = (key) => {
    const now = Date.now();
    if (now - (lastUse.get(key) || 0) < COOLDOWN_MS) return true;
    if (lastUse.size > 1000) for (const [k, at] of lastUse) if (now - at >= COOLDOWN_MS) lastUse.delete(k);
    lastUse.set(key, now);
    return false;
  };

  return async function handleMessage(message) {
    try {
      if (!message.guild || message.author.bot) return;
      const prefix = app.config.prefix || '!';
      const raw = String(message.content || '').trim();
      if (!raw.startsWith(prefix)) {
        await app.games.handleMessage(message);
        return;
      }
      const body = raw.slice(prefix.length).trim();
      const name = body.split(/\s+/)[0] || '';
      const rest = body.slice(name.length).trim();
      const cmd = LOOKUP.get(fold(name));
      if (!cmd) return;
      if (onCooldown(`${message.guildId}:${message.author.id}`)) return;
      const reply = (content) => message.reply({ content, allowedMentions: NO_PING });

      if (cmd === 'help') return await reply(helpText(prefix));
      if (cmd === 'points') {
        const s = app.store.getPath(`games.stats.${message.guildId}.${message.author.id}`, {}) || {};
        return await reply(`نقاطك: ألعاب ${s.gamesPlayed || 0} | فوز ${s.wins || 0} | خسارة ${s.losses || 0} | تعادل ${s.draws || 0} | كوينز ${s.coinsEarned || 0}`);
      }
      if (cmd === 'leaderboard') {
        const stats = app.store.getPath(`games.stats.${message.guildId}`, {}) || {};
        const top = Object.entries(stats)
          .map(([userId, s]) => ({ userId, wins: Number(s?.wins) || 0, coins: Number(s?.coinsEarned) || 0 }))
          .sort((a, b) => b.wins - a.wins || b.coins - a.coins)
          .slice(0, 10);
        return await reply(top.length ? top.map((x, i) => `${i + 1}. <@${x.userId}> — ${x.wins} فوز (${x.coins} coins)`).join('\n') : 'لا يوجد بيانات.');
      }
      if (cmd === 'resetpoints') {
        if (!message.member?.permissions?.has(PermissionFlagsBits.Administrator)) return await reply('هذا الأمر للإدارة فقط.');
        const target = rest.match(/^(?:<@!?)?(\d{5,})>?$/)?.[1];
        if (target) {
          app.store.deletePath(`games.stats.${message.guildId}.${target}`);
          return await reply(`تم تصفير نقاط <@${target}>.`);
        }
        // A typo must not wipe the whole server.
        if (rest && !['all', 'الكل'].includes(rest)) return await reply(`الاستخدام: \`${prefix}resetpoints @عضو\` أو \`${prefix}resetpoints الكل\``);
        app.store.deletePath(`games.stats.${message.guildId}`);
        return await reply('تم تصفير نقاط السيرفر.');
      }
      await app.games.handlePrefixCommand(message, cmd, rest);
    } catch (err) {
      if (isIgnorableDiscordError(err)) warn('message', 'ignored', err);
      else console.error(err);
    }
  };
}

function attach(app, client) {
  const registerSafe = (guild) => register(app, guild).catch((err) => warn('slash', `registration failed in ${guild.id}`, err));
  client.once(Events.ClientReady, async () => {
    console.log(`[ready] ${client.user.tag}`);
    const guilds = app.guildId
      ? [await client.guilds.fetch(app.guildId).catch((err) => warn('slash', 'configured guild not reachable', err))]
      : [...client.guilds.cache.values()];
    for (const guild of guilds) if (guild) await registerSafe(guild);
  });
  client.on(Events.GuildCreate, (guild) => { if (!app.guildId) registerSafe(guild); });
  client.on(Events.InteractionCreate, (interaction) => handleInteraction(app, interaction));
  client.on(Events.MessageCreate, createMessageHandler(app));
  client.on(Events.Error, (err) => warn('client', 'error', err));
}

module.exports = { attach, register, coinDefs, handleSlash, handleInteraction, createMessageHandler, helpText, ALIASES };
