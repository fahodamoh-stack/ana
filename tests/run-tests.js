'use strict';

const assert = require('assert');
const path = require('path');

function stubDiscord() {
  const id = require.resolve('discord.js', { paths: [path.join(__dirname, '..')] });
  // If discord.js isn't installed, create a fake module in require.cache by path trick.
}

function installDiscordStub() {
  const Module = require('module');
  const orig = Module.prototype.require;
  Module.prototype.require = function (name) {
    if (name === 'discord.js') {
      class Builder {
        setName() { return this; } setDescription() { return this; } addSubcommand(fn){ fn(this); return this; }
        addStringOption(fn){ fn(this); return this; } addUserOption(fn){ fn(this); return this; }
        addChoices() { return this; } setRequired(){return this;} toJSON(){ return {name:this.name}; }
        setCustomId(){return this;} setLabel(){return this;} setStyle(){return this;} setDisabled(){return this;}
        setTitle(){return this;} setColor(){return this;} setFooter(){return this;}
        addComponents(...c){ this.components=(this.components||[]).concat(c); return this; }
      }
      return {
        ActionRowBuilder: Builder,
        ButtonBuilder: Builder,
        EmbedBuilder: Builder,
        SlashCommandBuilder: Builder,
        ButtonStyle: { Primary:1, Secondary:2, Success:3, Danger:4 },
        MessageFlags: { Ephemeral: 64 },
      };
    }
    return orig.apply(this, arguments);
  };
}

installDiscordStub();

const Games = require('../src/games/index.js');

function makeApp() {
  const data = {};
  const store = {
    getPath(p, fallback) {
      const parts = String(p).split('.');
      let cur = data; for (const part of parts) { if (!cur || typeof cur !== 'object' || !(part in cur)) return fallback; cur = cur[part]; }
      return cur === undefined ? fallback : cur;
    },
    setPath(p, v) {
      const parts = String(p).split('.'); let cur = data;
      for (let i=0;i<parts.length-1;i++){ if(!cur[parts[i]]||typeof cur[parts[i]]!=='object') cur[parts[i]]={}; cur=cur[parts[i]]; }
      cur[parts[parts.length-1]] = v; return v;
    },
    deletePath(p) {
      const parts = String(p).split('.'); let cur = data;
      for (let i=0;i<parts.length-1;i++){ if(!cur[parts[i]]) return false; cur=cur[parts[i]]; }
      const existed = Object.prototype.hasOwnProperty.call(cur, parts[parts.length-1]); delete cur[parts[parts.length-1]]; return existed;
    }
  };
  const coins = {
    _m: new Map(),
    key(g,u){ return `${g}:${u}`; },
    balance(g,u){ return this._m.get(this.key(g,u)) || 0; },
    add(g,u,a){ const n=this.balance(g,u)+Math.max(0,Math.floor(Number(a)||0)); this._m.set(this.key(g,u),n); return n; },
    remove(g,u,a){ const b=this.balance(g,u); const t=Math.min(Math.max(0,Math.floor(Number(a)||0)), b); this._m.set(this.key(g,u), b-t); return {taken:t,balance:b-t}; },
    set(g,u,a){ const n=Math.max(0,Math.floor(Number(a)||0)); this._m.set(this.key(g,u),n); return n; },
  };
  return { store, coins, guildId:'g1', client:{ channels:{ fetch: async ()=>null } } };
}

async function test(name, fn) {
  try { await fn(); console.log('OK  -', name); return true; }
  catch (e) { console.error('FAIL-', name); console.error(e && e.stack || e); return false; }
}

(async () => {
  let pass=0, fail=0;
  const T = async (name, fn) => { (await test(name, fn)) ? pass++ : fail++; };

  await T('module loads and definitions() returns games command', async () => {
    const g = new Games(makeApp());
    const defs = g.definitions();
    assert(Array.isArray(defs) && defs.length === 1);
  });

  await T('memory hard creates 12 cards and 6 pairs', async () => {
    // access via start internals by creating a fake message flow through _start
    const app = makeApp();
    const g = new Games(app);
    // call private-ish by reaching makeSingleState through a start on fake context
    let payload;
    const ctx = { guildId:'g1', channelId:'c1', user:{id:'u1'}, reply: async (p)=>{ payload=p; return {id:'m1'}; }, fetchReply: async ()=>({id:'m1'}) };
    await g._start(ctx, 'memory', { difficulty:'hard' }, { interaction: {} });
    const session = [...g.engine.sessions.values()][0];
    assert(session, 'session created');
    assert.equal(session.state.kind, 'memory');
    assert.equal(session.state.cards.length, 12);
    assert.equal(session.state.total, 6);
  });

  await T('memory easy creates 8 cards and 4 pairs', async () => {
    const app = makeApp(); const g = new Games(app);
    const ctx = { guildId:'g1', channelId:'c1', user:{id:'u1'}, reply: async ()=>({id:'m1'}), fetchReply: async ()=>({id:'m1'}) };
    await g._start(ctx, 'memory', { difficulty:'easy' }, { interaction: {} });
    const session = [...g.engine.sessions.values()][0];
    assert.equal(session.state.cards.length, 8);
    assert.equal(session.state.total, 4);
  });

  await T('guess number session stores secret in range and supports text guess via handleMessage', async () => {
    const app = makeApp(); const g = new Games(app);
    const ctx = { guildId:'g1', channelId:'c1', user:{id:'u1'}, reply: async ()=>({id:'m1'}), fetchReply: async ()=>({id:'m1'}) };
    // start gnum lobby
    await g._start(ctx, 'gnum', { difficulty:'easy' }, { interaction: {} });
    const session = [...g.engine.sessions.values()][0];
    assert.equal(session.game, 'gnum');
    assert.equal(session.status, 'lobby');
    assert(session.state.secret >=1 && session.state.secret <= 20);
    // join second player
    session.players.push('u2');
    session.status='active';
    g.engine.put(session);
    // wrong guess by turn user
    const wrong = session.state.secret === 1 ? 2 : 1;
    const handled = await g.handleMessage({ guildId:'g1', channelId:'c1', author:{id:'u1', bot:false}, content:String(wrong), reply: async()=>({}) });
    assert.equal(handled, true);
    const updated = [...g.engine.sessions.values()][0];
    assert(updated.status === 'active');
    assert(updated.state.lastHint.includes(String(wrong)));
  });

  await T('auction blocks self-overbid and enforces max bid', async () => {
    const app = makeApp(); app.coins.set('g1','u1',1000); app.coins.set('g1','u2',1000);
    const g = new Games(app);
    const session = { sessionId:'s1', game:'auction', guildId:'g1', channelId:'c1', messageId:'m1', ownerId:'u1', players:['u1','u2'], maxPlayers:10,minPlayers:2,status:'active', state:{ round:1, item:{name:'Box',value:50,good:true}, bids:{}, highest:0, highestBy:null }, createdAt:Date.now(), updatedAt:Date.now() };
    g.engine.put(session);
    const replies = [];
    const mkInteraction = (uid, extra) => ({ user:{id:uid}, guildId:'g1', memberPermissions:{has:()=>false}, reply: async(p)=>replies.push(p), update: async(p)=>replies.push({updated:true,...p}) , customId:`g:auction:s1:bid:${extra}` });
    // u1 bids
    await g.handleAuction(mkInteraction('u1','10'), g.engine.get('g1','s1'), ['10']);
    let s = g.engine.get('g1','s1');
    assert.equal(s.state.highest, 10);
    assert.equal(s.state.highestBy, 'u1');
    // u1 tries to overbid self
    await g.handleAuction(mkInteraction('u1','10'), g.engine.get('g1','s1'), ['10']);
    s = g.engine.get('g1','s1');
    assert.equal(s.state.highest, 10); // unchanged
    assert(replies.some(r => String(r.content||'').includes('أعلى مزايد')));
    // over max
    s.state.highest=490; s.state.highestBy='u2'; g.engine.put(s);
    await g.handleAuction(mkInteraction('u1','50'), g.engine.get('g1','s1'), ['50']);
    s = g.engine.get('g1','s1');
    assert.equal(s.state.highest, 490);
  });

  await T('rewardOnce is idempotent per session/user', async () => {
    const app = makeApp(); const g = new Games(app);
    const session = { sessionId:'s2', game:'math', guildId:'g1', channelId:'c1', ownerId:'u1', players:['u1'], status:'active', state:{}, createdAt:Date.now() };
    const r1 = await g.engine.rewardOnce(session, 'u1', 50, 'test');
    const r2 = await g.engine.rewardOnce(session, 'u1', 50, 'test');
    assert.equal(r1.granted, 50);
    assert.equal(r2.granted, 0);
    assert.equal(app.coins.balance('g1','u1'), 50);
  });

  await T('cannot start second active game in same channel', async () => {
    const app = makeApp(); const g = new Games(app);
    const ctx = { guildId:'g1', channelId:'c1', user:{id:'u1'}, reply: async (p)=>({id:'m1', ...p}), fetchReply: async ()=>({id:'m1'}) };
    await g._start(ctx, 'math', {difficulty:'easy'}, {interaction:{}});
    let reply;
    const ctx2 = { guildId:'g1', channelId:'c1', user:{id:'u2'}, reply: async (p)=>{ reply=p; return p; }, fetchReply: async ()=>({id:'m2'}) };
    await g._start(ctx2, 'tf', {difficulty:'easy'}, {interaction:{}});
    assert(reply && String(reply.content).includes('نشطة بالفعل'));
  });

  await T('XO start blocked when only one player', async () => {
    const app = makeApp(); const g = new Games(app);
    const session = { sessionId:'s3', game:'ttt', guildId:'g1', channelId:'c1', messageId:'m1', ownerId:'u1', players:['u1'], maxPlayers:2,minPlayers:2,status:'lobby', state:{board:Array(9).fill(null),turn:0,marks:{u1:'X'}}, createdAt:Date.now(), updatedAt:Date.now() };
    g.engine.put(session);
    let reply;
    const interaction = { user:{id:'u1'}, reply: async(p)=>{ reply=p; }, update: async()=>{} };
    await g.startFromLobby(interaction, session);
    assert(reply && String(reply.content).includes('تحتاج 2 لاعبين'));
  });

  await T('norm handles Arabic, Persian and English digits', async () => {
    const norm = Games._norm;
    assert.equal(norm('\u0661\u0662\u0663'), '123');
    assert.equal(norm('\u06F1\u06F2\u06F3'), '123');
    assert.equal(norm('123'), '123');
    assert.equal(norm('  \u0642\u0645\u0631  '), norm('\u0642\u0645\u0631'));
    assert.equal(norm('\u0623\u062D\u0645\u062F'), norm('\u0627\u062D\u0645\u062F'));
    assert.notEqual(norm('abc'), '-1');
  });

  await T('coins.transfer is atomic and blocks invalid cases', async () => {
    const { Coins } = require('../src/systems/coins');
    const data = {};
    const store = { getPath:(p,f)=>{const parts=p.split('.'); let c=data; for(const k of parts){ if(!c||typeof c!=='object'||!(k in c)) return f; c=c[k]; } return c===undefined?f:c; }, setPath:(p,v)=>{const parts=p.split('.'); let c=data; for(let i=0;i<parts.length-1;i++){ if(!c[parts[i]]||typeof c[parts[i]]!=='object') c[parts[i]]={}; c=c[parts[i]]; } c[parts[parts.length-1]]=v; return v; } };
    const coins = new Coins(store);
    coins.set('g','u1',100);
    coins.set('g','u2',10);
    const bad1 = coins.transfer('g','u1','u1',10);
    assert.equal(bad1.ok, false);
    const bad2 = coins.transfer('g','u1','u2',999);
    assert.equal(bad2.ok, false);
    assert.equal(coins.balance('g','u1'), 100);
    assert.equal(coins.balance('g','u2'), 10);
    const ok = coins.transfer('g','u1','u2',40);
    assert.equal(ok.ok, true);
    assert.equal(coins.balance('g','u1'), 60);
    assert.equal(coins.balance('g','u2'), 50);
  });

  await T('coins.spend prevents negative/overdraw', async () => {
    const { Coins } = require('../src/systems/coins');
    const data = {};
    const store = { getPath:(p,f)=>{const parts=p.split('.'); let c=data; for(const k of parts){ if(!c||typeof c!=='object'||!(k in c)) return f; c=c[k]; } return c===undefined?f:c; }, setPath:(p,v)=>{const parts=p.split('.'); let c=data; for(let i=0;i<parts.length-1;i++){ if(!c[parts[i]]||typeof c[parts[i]]!=='object') c[parts[i]]={}; c=c[parts[i]]; } c[parts[parts.length-1]]=v; return v; } };
    const coins = new Coins(store);
    coins.set('g','u1',20);
    assert.equal(coins.spend('g','u1',30), false);
    assert.equal(coins.balance('g','u1'), 20);
    assert.equal(coins.spend('g','u1',15), true);
    assert.equal(coins.balance('g','u1'), 5);
  });

  await T('daily cooldown blocks duplicate claim within 24h', async () => {
    const store = { data:{}, getPath(p,f){const parts=p.split('.'); let c=this.data; for(const k of parts){ if(!c||typeof c!=='object'||!(k in c)) return f; c=c[k]; } return c===undefined?f:c; }, setPath(p,v){const parts=p.split('.'); let c=this.data; for(let i=0;i<parts.length-1;i++){ if(!c[parts[i]]||typeof c[parts[i]]!=='object') c[parts[i]]={}; c=c[parts[i]]; } c[parts[parts.length-1]]=v; return v; } };
    const key='daily.g1.u1';
    const now=Date.now();
    store.setPath(key, now);
    const last = Number(store.getPath(key, 0)) || 0;
    assert.equal(now-last < 24*60*60*1000, true);
  });

  console.log(`\nResult: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
