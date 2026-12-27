'use strict';

const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  MessageFlags,
  SlashCommandBuilder,
} = require('discord.js');
const { warn } = require('../utils/errors');

const EPH = MessageFlags.Ephemeral;
const DAILY_CAP = 500;
const SESSION_TTL_MS = 15 * 60 * 1000;

function now() { return Date.now(); }
function sid() { return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`; }
function dayKey(ts = Date.now()) { return new Date(ts).toISOString().slice(0, 10); }
function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
function shuffle(arr) { const a = arr.slice(); for (let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1)); [a[i],a[j]]=[a[j],a[i]];} return a; }
function norm(s){
  const str = String(s ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\u0622\u0623\u0625\u0671]/g, '\u0627')
    .replace(/\u0629/g, '\u0647')
    .replace(/\u0649/g, '\u064A')
    .replace(/[\u0624\u0626]/g, '\u0621')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/\s+/g, ' ');
  return str.replace(/[\u0660-\u0669\u06F0-\u06F9]/g, (d) => {
    const cp = d.charCodeAt(0);
    if (cp >= 0x0660 && cp <= 0x0669) return String(cp - 0x0660);
    if (cp >= 0x06F0 && cp <= 0x06F9) return String(cp - 0x06F0);
    return d;
  });
}

function mkId(game, sessionId, action, extra = '') {
  return ['g', game, sessionId, action, extra].filter((x) => x !== undefined && x !== null).join(':');
}
function parseId(customId) {
  const parts = String(customId || '').split(':');
  if (parts[0] !== 'g' || parts.length < 4) return null;
  return { game: parts[1], sessionId: parts[2], action: parts[3], extra: parts.slice(4) };
}
function userLabel(id) { return `<@${id}>`; }

const BANK = {
  scramble: {
    easy:[{w:'apple',hint:'Fruit'},{w:'cat',hint:'Animal'},{w:'book',hint:'You read it'},{w:'game',hint:'Fun'}],
    medium:[{w:'planet',hint:'Space'},{w:'winter',hint:'Season'},{w:'school',hint:'Place'},{w:'friend',hint:'Person'}],
    hard:[{w:'javascript',hint:'Programming'},{w:'discord',hint:'Platform'},{w:'challenge',hint:'Hard task'},{w:'algorithm',hint:'CS'}],
  },
  reverse: { easy:['cat','dog','sun','map','red'], medium:['apple','house','music','green','river'], hard:['computer','keyboard','elephant','mountain','language'] },
  tf: {
    easy:[{q:'الشمس تشرق من الشرق.',a:true},{q:'القطة لها خمسة أرجل.',a:false},{q:'الماء يتجمد عند 0 درجة.',a:true},{q:'2 + 2 = 5.',a:false}],
    medium:[{q:'عاصمة فرنسا هي باريس.',a:true},{q:'عدد أيام الأسبوع 8.',a:false},{q:'البرق قد يكون أسخن من سطح الشمس.',a:true},{q:'القرش من الثدييات.',a:false}],
    hard:[{q:'الصوت أسرع من الضوء.',a:false},{q:'عدد عظام جسم الإنسان البالغ 206.',a:true},{q:'الرمز الكيميائي للذهب Ag.',a:false},{q:'الزهرة هو أسخن كوكب في المجموعة الشمسية.',a:true}],
  },
  capital: {
    easy:[{country:'مصر',capital:'القاهرة'},{country:'France',capital:'Paris'},{country:'Japan',capital:'Tokyo'},{country:'Saudi Arabia',capital:'Riyadh'}],
    medium:[{country:'Canada',capital:'Ottawa'},{country:'Brazil',capital:'Brasilia'},{country:'Turkey',capital:'Ankara'},{country:'Morocco',capital:'Rabat'}],
    hard:[{country:'Australia',capital:'Canberra'},{country:'Switzerland',capital:'Bern'},{country:'Kazakhstan',capital:'Astana'},{country:'Myanmar',capital:'Naypyidaw'}],
  },
  emoji: {
    easy:[{e:'🦁👑',a:'الاسد الملك'},{e:'🌧️☔',a:'مطر'},{e:'⚽🥅',a:'كرة قدم'},{e:'🍎📱',a:'ابل'}],
    medium:[{e:'🕷️🧑',a:'سبايدرمان'},{e:'🚢🧊',a:'تايتنك'},{e:'🧙‍♂️⚡',a:'هاري بوتر'},{e:'🐼🥋',a:'كونغ فو باندا'}],
    hard:[{e:'🧠🏃‍♂️🔥',a:'عقل مشتعل'},{e:'👻🚫',a:'صائدو الاشباح'},{e:'⏰💣',a:'قنبلة موقوتة'},{e:'🌍🔥',a:'احتباس حراري'}],
  },
  missing: {
    easy:[{q:'السماء لونها ___',a:'ازرق',choices:['ازرق','اخضر','احمر','اسود']},{q:'أنا أشرب ___ كل يوم',a:'ماء',choices:['ماء','رمل','حجر','نار']}],
    medium:[{q:'ذهبت ___ المدرسة أمس.',a:'الى',choices:['الى','على','منذ','لكن']},{q:'عكس كلمة ساخن هو ___.',a:'بارد',choices:['بارد','دافئ','ناعم','سريع']}],
    hard:[{q:'تسمى مجموعة الأسود ___.',a:'زمرة',choices:['زمرة','سرب','قطيع','خلية']},{q:'الكلمة التي بمعنى سريع جدا: ___.',a:'خاطف',choices:['خاطف','بطيء','هادئ','ثقيل']}],
  },
  sequence: {
    easy:[()=>{const s=pick([[2,4,6,8],[1,3,5,7],[5,10,15,20]]); return {q:s.slice(0,3).join(', ')+' , ?',a:String(s[3]),choices:shuffle([String(s[3]),String(s[3]+1),String(s[3]-2),String(s[3]+5)])};}],
    medium:[()=>{const a=pick([2,3]); const s=[a,a*2,a*4,a*8]; return {q:s.slice(0,3).join(', ')+' , ?',a:String(s[3]),choices:shuffle([String(s[3]),String(s[3]+a),String(s[3]-1),String(s[3]+a+1)])};}],
    hard:[()=>{const b=pick([1,2,3]); const s=[1+b,4+b,9+b,16+b]; return {q:s.slice(0,3).join(', ')+' , ?',a:String(s[3]),choices:shuffle([String(s[3]),String(s[3]+1),String(s[3]-3),String(s[3]+4)])};}],
  },
  who: {
    easy:[{q:'أنا أصفر وأحب الموز. من أنا؟',a:'قرد',choices:['قرد','كلب','قطة','اسد']},{q:'ألبس تاجا وأعيش في قصر. من أنا؟',a:'ملك',choices:['ملك','طباخ','طبيب','طيار']}],
    medium:[{q:'أعالج الأسنان. من أنا؟',a:'طبيب اسنان',choices:['طبيب اسنان','معلم','سائق','مزارع']},{q:'أقود الطائرة. من أنا؟',a:'طيار',choices:['طيار','بحار','طباخ','ممرض']}],
    hard:[{q:'اكتشفت الجاذبية (بحسب القصة الشهيرة). من أنا؟',a:'نيوتن',choices:['نيوتن','اينشتاين','تسلا','داروين']},{q:'رسمت الموناليزا. من أنا؟',a:'دافنشي',choices:['دافنشي','بيكاسو','فان غوخ','مايكل انجلو']}],
  },
  flag: {
    easy:[{q:'🇪🇬',a:'مصر',choices:['مصر','البرازيل','اليابان','فرنسا']},{q:'🇫🇷',a:'فرنسا',choices:['فرنسا','ايطاليا','المانيا','اسبانيا']},{q:'🇯🇵',a:'اليابان',choices:['اليابان','الصين','كوريا','تايلاند']}],
    medium:[{q:'🇨🇦',a:'كندا',choices:['كندا','امريكا','بريطانيا','استراليا']},{q:'🇹🇷',a:'تركيا',choices:['تركيا','تونس','المغرب','باكستان']},{q:'🇧🇷',a:'البرازيل',choices:['البرازيل','الارجنتين','المكسيك','البرتغال']}],
    hard:[{q:'🇨🇭',a:'سويسرا',choices:['سويسرا','السويد','الدنمارك','النمسا']},{q:'🇰🇿',a:'كازاخستان',choices:['كازاخستان','اوزبكستان','منغوليا','باكستان']},{q:'🇲🇲',a:'ميانمار',choices:['ميانمار','ماليزيا','لاوس','كمبوديا']}],
  },
  fast: {
    easy:['سلام','قمر','بيت','نجم','ورد'], medium:['كمبيوتر','مدرسة','انترنت','مستحيل','برمجة'], hard:['البرمجة ممتعة','لا تؤجل عمل اليوم','القهوة صباح الخير','افعلها الان باتقان']
  },
  decode: {
    easy:[{q:'ق م ر',a:'قمر'},{q:'ب ي ت',a:'بيت'},{q:'و ر د',a:'ورد'}], medium:[{q:'م د ر س ة',a:'مدرسة'},{q:'ك ت ا ب',a:'كتاب'}], hard:[{q:'ب ر م ج ة',a:'برمجة'},{q:'م س ت ق ب ل',a:'مستقبل'}]
  },
  logos: {
    easy:[{q:'تفاحة مقضومة (شركة تقنية)',a:'ابل',choices:['ابل','سامسونج','نوكيا','سوني']},{q:'حرف M اصفر (مطاعم)',a:'ماكدونالدز',choices:['ماكدونالدز','برجر كنج','كنتاكي','بيتزا هت']}],
    medium:[{q:'طائر ازرق (تواصل اجتماعي)',a:'تويتر',choices:['تويتر','فيسبوك','تيك توك','انستجرام']},{q:'علامة صح (رياضة)',a:'نايك',choices:['نايك','اديداس','بوما','ريبوك']}],
    hard:[{q:'اربع حلقات متداخلة (سيارات)',a:'اودي',choices:['اودي','بي ام دبليو','مرسيدس','تويوتا']},{q:'تمساح اخضر (ملابس)',a:'لاكوست',choices:['لاكوست','بوما','زارا','جوتشي']}],
  }
};

class GameEngine {
  constructor(app) { this.app = app; this.sessions = new Map(); this.timers = new Map(); }
  key(guildId, sessionId) { return `${guildId}:${sessionId}`; }
  get(guildId, sessionId) { return this.sessions.get(this.key(guildId, sessionId)) || null; }
  put(session) { this.sessions.set(this.key(session.guildId, session.sessionId), session); this.persist(session); return session; }
  delete(session) { this.clearTimer(session.guildId, session.sessionId); this.sessions.delete(this.key(session.guildId, session.sessionId)); this.app.store.deletePath(`games.sessions.${session.guildId}.${session.sessionId}`); }
  persist(session) { this.app.store.setPath(`games.sessions.${session.guildId}.${session.sessionId}`, { sessionId: session.sessionId, game: session.game, guildId: session.guildId, channelId: session.channelId, messageId: session.messageId || null, ownerId: session.ownerId, players: session.players, status: session.status, state: session.state, createdAt: session.createdAt, updatedAt: now() }); }
  schedule(session, ms, fn) { this.clearTimer(session.guildId, session.sessionId); const key=this.key(session.guildId, session.sessionId); const t=setTimeout(()=>{this.timers.delete(key); Promise.resolve(fn()).catch((e)=>warn('games',`timer failed ${session.game}:${session.sessionId}`,e));}, ms); if(typeof t.unref==='function') t.unref(); this.timers.set(key,t); }
  clearTimer(guildId, sessionId){ const key=this.key(guildId,sessionId); const t=this.timers.get(key); if(t){clearTimeout(t); this.timers.delete(key);} }
  clearAllTimers(){ for(const t of this.timers.values()) clearTimeout(t); this.timers.clear(); }
  canJoin(session, userId) { if(!session||session.status!=='lobby') return 'This game is not open.'; if(session.players.includes(userId)) return 'You already joined.'; if(session.players.length>=session.maxPlayers) return 'This game is full.'; return null; }
  bumpStats(guildId, userId, delta={}) { const p=`games.stats.${guildId}.${userId}`; const cur=this.app.store.getPath(p,{})||{}; const next={ gamesPlayed:(Number(cur.gamesPlayed)||0)+(Number(delta.gamesPlayed)||0), wins:(Number(cur.wins)||0)+(Number(delta.wins)||0), losses:(Number(cur.losses)||0)+(Number(delta.losses)||0), draws:(Number(cur.draws)||0)+(Number(delta.draws)||0), coinsEarned:(Number(cur.coinsEarned)||0)+(Number(delta.coinsEarned)||0), lastPlayedAt: now() }; this.app.store.setPath(p,next); return next; }
  markPlayed(session,userId,result){ const d={gamesPlayed:1,wins:0,losses:0,draws:0}; if(result==='win')d.wins=1; else if(result==='loss')d.losses=1; else if(result==='draw')d.draws=1; this.bumpStats(session.guildId,userId,d); }
  grantCapped(guildId, userId, amount) {
    const dayPath = `games.daily.${guildId}.${userId}.${dayKey()}`;
    const used = Number(this.app.store.getPath(dayPath, 0)) || 0;
    const grant = Math.max(0, Math.min(Math.floor(Number(amount) || 0), DAILY_CAP - used));
    if (!grant) return 0;
    this.app.coins.add(guildId, userId, grant);
    this.app.store.setPath(dayPath, used + grant);
    this.bumpStats(guildId, userId, { coinsEarned: grant });
    return grant;
  }
  async rewardOnce(session, userId, amount, reason) {
    if (!session || !userId || !Number.isFinite(amount) || amount <= 0) return { granted: 0, reason: 'invalid' };
    if (session.players.length < 2 && !SINGLE.has(session.game)) return { granted: 0, reason: 'solo' };
    const recPath = `games.rewards.${session.guildId}.${session.sessionId}.${userId}`;
    if (this.app.store.getPath(recPath)) return { granted: 0, reason: 'duplicate' };
    const grant = this.grantCapped(session.guildId, userId, amount);
    if (!grant) return { granted: 0, reason: 'cap' };
    this.app.store.setPath(recPath, { amount: grant, reason, at: now() });
    return { granted: grant, reason: 'ok' };
  }
}

const SINGLE = new Set(['math','scramble','reverse','tf','capital','emoji','missing','sequence','who','flag','fast','decode','logos','memory','sort']);
const GROUP = new Set(['ttt','rps','gnum','roulette','bomb','guessnumber','hide','imposter','spy','chairs','auction','mafia','woodle']);

const GAMES = {
  ttt:{ code:'ttt', name:'XO', minPlayers:2,maxPlayers:2, rewards:{win:40,draw:10,lose:0}, makeState:(players)=>({board:Array(9).fill(null),turn:0,marks:{[players[0]]:'X',[players[1]]:'O'}}) },
  rps:{ code:'rps', name:'Rock Paper Scissors', minPlayers:2,maxPlayers:2, rewards:{win:30,draw:10,lose:0}, makeState:(players)=>({round:1,picks:{},score:{[players[0]]:0,[players[1]]:0},bestOf:3}) },
  gnum:{ code:'gnum', name:'خمن الرقم', minPlayers:2,maxPlayers:8, rewards:{win:30,draw:0,lose:0} },
  roulette:{ code:'roulette', name:'روليت', minPlayers:2,maxPlayers:12, rewards:{win:50,draw:0,lose:0} },
  bomb:{ code:'bomb', name:'القنبلة', minPlayers:2,maxPlayers:10, rewards:{win:40,draw:0,lose:0} },
  guessnumber:{ code:'guessnumber', name:'خمن الرقم (جماعي)', minPlayers:2,maxPlayers:10, rewards:{win:35,draw:0,lose:0} },
  hide:{ code:'hide', name:'اخفاء الارقام', minPlayers:2,maxPlayers:10, rewards:{win:40,draw:0,lose:0} },
  chairs:{ code:'chairs', name:'الكراسي الموسيقية', minPlayers:2,maxPlayers:10, rewards:{win:35,draw:0,lose:0} },
  imposter:{ code:'imposter', name:'المحتال', minPlayers:3,maxPlayers:10, rewards:{win:45,draw:0,lose:0} },
  spy:{ code:'spy', name:'الجاسوس', minPlayers:3,maxPlayers:10, rewards:{win:45,draw:0,lose:0} },
  auction:{ code:'auction', name:'المزاد', minPlayers:2,maxPlayers:10, rewards:{win:35,draw:0,lose:0} },
  mafia:{ code:'mafia', name:'مافيا', minPlayers:4,maxPlayers:12, rewards:{win:60,draw:0,lose:0} },
  woodle:{ code:'woodle', name:'ووردل', minPlayers:2,maxPlayers:8, rewards:{win:35,draw:0,lose:0} },
  math:{ code:'math', name:'رياضيات', minPlayers:1,maxPlayers:1, rewards:{win:20,draw:0,lose:0} },
  scramble:{ code:'scramble', name:'رتب', minPlayers:1,maxPlayers:1, rewards:{win:20,draw:0,lose:0} },
  reverse:{ code:'reverse', name:'عكس', minPlayers:1,maxPlayers:1, rewards:{win:20,draw:0,lose:0} },
  tf:{ code:'tf', name:'صح-خطأ', minPlayers:1,maxPlayers:1, rewards:{win:15,draw:0,lose:0} },
  capital:{ code:'capital', name:'عواصم', minPlayers:1,maxPlayers:1, rewards:{win:20,draw:0,lose:0} },
  emoji:{ code:'emoji', name:'ايموجي', minPlayers:1,maxPlayers:1, rewards:{win:20,draw:0,lose:0} },
  missing:{ code:'missing', name:'الفراغ', minPlayers:1,maxPlayers:1, rewards:{win:20,draw:0,lose:0} },
  sequence:{ code:'sequence', name:'متتالية', minPlayers:1,maxPlayers:1, rewards:{win:25,draw:0,lose:0} },
  who:{ code:'who', name:'من هو', minPlayers:1,maxPlayers:1, rewards:{win:20,draw:0,lose:0} },
  flag:{ code:'flag', name:'اعلام', minPlayers:1,maxPlayers:1, rewards:{win:20,draw:0,lose:0} },
  fast:{ code:'fast', name:'اسرع', minPlayers:1,maxPlayers:1, rewards:{win:20,draw:0,lose:0} },
  decode:{ code:'decode', name:'فكك', minPlayers:1,maxPlayers:1, rewards:{win:20,draw:0,lose:0} },
  logos:{ code:'logos', name:'شعارات', minPlayers:1,maxPlayers:1, rewards:{win:20,draw:0,lose:0} },
  memory:{ code:'memory', name:'الذاكرة', minPlayers:1,maxPlayers:1, rewards:{win:25,draw:0,lose:0} },
  sort:{ code:'sort', name:'رتب الارقام', minPlayers:1,maxPlayers:1, rewards:{win:25,draw:0,lose:0} },
};

function rewardFor(gameCode, difficulty) {
  const base = GAMES[gameCode]?.rewards?.win || 20;
  if (difficulty === 'hard') return base + 15;
  if (difficulty === 'medium') return base + 5;
  return base;
}

function makeMathQuestion(difficulty) {
  const d = ['easy','medium','hard'].includes(difficulty) ? difficulty : 'easy';
  const max = d==='hard'?99:d==='medium'?50:20;
  const ops = d==='hard'?['+','-','*']:['+','-'];
  const a = 1 + Math.floor(Math.random()*max); const b = 1 + Math.floor(Math.random()*max);
  const op = pick(ops); let answer = op==='+'?a+b:op==='-'?a-b:a*b;
  const choices = new Set([answer]); while(choices.size<4){ const delta=Math.floor(Math.random()*11)-5; choices.add(answer + (delta===0?3:delta)); }
  return { kind:'choice', difficulty:d, prompt:`${a} ${op} ${b} = ?`, answer, choices:shuffle([...choices]), deadline: now()+20000 };
}

function makeSingleState(code, difficulty='easy') {
  const d = ['easy','medium','hard'].includes(difficulty)?difficulty:'easy';
  if (code==='math') return makeMathQuestion(d);
  if (code==='scramble') { const item=pick(BANK.scramble[d]); const scrambled=shuffle(item.w.split('')).join(''); return { kind:'choice', difficulty:d, prompt:`رتب الحروف: **${scrambled}**\nتلميح: ${item.hint}`, answer:item.w, choices:shuffle([item.w, ...shuffle(BANK.scramble[d].map(x=>x.w).filter(x=>x!==item.w)).slice(0,3)]) }; }
  if (code==='reverse') { const word=pick(BANK.reverse[d]); return { kind:'choice', difficulty:d, prompt:`اكتب الكلمة بالعكس: **${word}**`, answer:word.split('').reverse().join(''), choices:shuffle([word.split('').reverse().join(''), word, word.slice(1)+word[0], (word.split('').reverse().slice(1).join('')+word[0])||word]).slice(0,4) }; }
  if (code==='tf') { const item=pick(BANK.tf[d]); return { kind:'tf', difficulty:d, prompt:item.q, answer:item.a, choices:[true,false], deadline: now()+15000 }; }
  if (code==='capital') { const item=pick(BANK.capital[d]); const opts=shuffle([item.capital,...shuffle(BANK.capital[d].map(x=>x.capital).filter(x=>x!==item.capital)).slice(0,3)]); return { kind:'choice', difficulty:d, prompt:`عاصمة **${item.country}**؟`, answer:item.capital, choices:opts }; }
  if (code==='emoji') { const item=pick(BANK.emoji[d]); const opts=shuffle([item.a,...shuffle(BANK.emoji[d].map(x=>x.a).filter(x=>x!==item.a)).slice(0,3)]); return { kind:'choice', difficulty:d, prompt:`خمن من الإيموجي: ${item.e}`, answer:item.a, choices:opts }; }
  if (code==='missing') { const item=pick(BANK.missing[d]); return { kind:'choice', difficulty:d, prompt:item.q, answer:item.a, choices:shuffle(item.choices) }; }
  if (code==='sequence') { const item=pick(BANK.sequence[d])(); return { kind:'choice', difficulty:d, prompt:`ما الرقم التالي؟ ${item.q}`, answer:item.a, choices:item.choices }; }
  if (code==='who') { const item=pick(BANK.who[d]); return { kind:'choice', difficulty:d, prompt:item.q, answer:item.a, choices:shuffle(item.choices) }; }
  if (code==='flag') { const item=pick(BANK.flag[d]); return { kind:'choice', difficulty:d, prompt:`علم أي دولة؟ ${item.q}`, answer:item.a, choices:shuffle(item.choices) }; }
  if (code==='decode') { const item=pick(BANK.decode[d]); const wrongs = shuffle(BANK.decode[d].map(x=>x.a).filter(x=>x!==item.a)).slice(0,3); while(wrongs.length<3) wrongs.push(item.a+'ة'); return { kind:'choice', difficulty:d, prompt:`فكك: **${item.q}**`, answer:item.a, choices:shuffle([item.a,...wrongs.slice(0,3)]) }; }
  if (code==='logos') { const item=pick(BANK.logos[d]); return { kind:'choice', difficulty:d, prompt:`شعار/تلميح: **${item.q}**`, answer:item.a, choices:shuffle(item.choices) }; }
  if (code==='fast') { const word=pick(BANK.fast[d]); return { kind:'text', difficulty:d, prompt:`⚡ اكتب الكلمة بأسرع وقت:\n\n**${word}**`, answer:word, deadline: now()+15000 }; }
  if (code==='memory') {
    const pairs = d==='hard'? ['🍎','🍌','🍇','🍓','🍒','🥝'] : d==='medium'? ['🍎','🍌','🍇','🍓'] : ['🍎','🍌','🍇','🍓'];
    const cards = shuffle([...pairs, ...pairs]).map((v,i)=>({id:i,v,open:false,done:false}));
    return { kind:'memory', difficulty:d, prompt:'اقلب البطاقات وطابق الأزواج', cards, first:null, moves:0, matched:0, total:pairs.length, deadline: now()+90000 };
  }
  if (code==='sort') {
    const count = d==='hard'?5:d==='medium'?4:3;
    const nums = shuffle(Array.from({length:count},()=>1+Math.floor(Math.random()*50))).slice(0,count);
    const answer = [...nums].sort((a,b)=>a-b);
    return { kind:'sort', difficulty:d, prompt:`رتب الأرقام من الأصغر للأكبر:`, nums, answer, picked:[], deadline: now()+30000 };
  }
  return makeMathQuestion(d);
}


const AUCTION_ITEMS = [
  {name:'صندوق ذهب', value:120, good:true},
  {name:'صندوق فضة', value:60, good:true},
  {name:'صندوق فخ', value:-40, good:false},
  {name:'صندوق غامض', value:90, good:true},
  {name:'صندوق فارغ', value:0, good:false},
];
const SPY_WORDS = ['بيتزا','مدرسة','مستشفى','مطار','سيرك','متحف','شاطئ','ملعب'];
const IMPOSTER_PAIRS = [
  {normal:'ما هي فاكهتك المفضلة؟', imposter:'ما هي خضارك المفضلة؟'},
  {normal:'اذكر مكان تحب السفر إليه.', imposter:'اذكر مكان تحب زيارته في مدينتك.'},
  {normal:'ما هو حيوانك المفضل؟', imposter:'ما هو حيوانك المخيف؟'},
  {normal:'ما هو أفضل طعام حلو؟', imposter:'ما هو أفضل طعام مالح؟'},
];

function makeImposterState(players){
  const pair = pick(IMPOSTER_PAIRS);
  const imp = pick(players);
  return { pair, imposter: imp, votes:{}, alive:[...players], phase:'answer' };
}
function makeSpyState(players){
  const word = pick(SPY_WORDS);
  const spy = pick(players);
  return { word, spy, votes:{}, alive:[...players], phase:'reveal' };
}
function makeMafiaState(players){
  const shuffled=[...players].sort(()=>Math.random()-0.5);
  const mafia = shuffled[0];
  const doctor = shuffled[1] || null;
  const roles = {};
  for (const p of players) roles[p] = p===mafia ? 'mafia' : (p===doctor ? 'doctor' : 'citizen');
  return { roles, alive:[...players], phase:'night', votes:{}, night:{mafia:null,doctor:null}, round:1 };
}
function makeWoodleState(players){
  const answer = pick(WOODLE_WORDS);
  return { answer, turn:0, tries:Object.fromEntries(players.map(p=>[p,0])), maxTries:6, winner:null, lastHint:'Start guessing!' };
}

function buildState(code, players, difficulty='easy') {
  if (code === 'gnum' || code === 'guessnumber') return gnumMakeState(players, difficulty);
  if (code === 'roulette') return { round:1, alive:[...players], eliminated:[] };
  if (code === 'bomb') return { holder:players[0], passes:0, maxPasses:3 + Math.floor(Math.random()*5) };
  if (code === 'hide') return { round:1, alive:[...players], picks:{}, danger:null };
  if (code === 'chairs') return { round:1, alive:[...players], seats:Math.max(1, players.length-1), taken:[] };
  if (code === 'imposter') return makeImposterState(players);
  if (code === 'spy') return makeSpyState(players);
  if (code === 'auction') return { round:1, item:pick(AUCTION_ITEMS), bids:{}, highest:null, highestBy:null };
  if (code === 'mafia') return makeMafiaState(players);
  if (code === 'woodle') return makeWoodleState(players);
  return GAMES[code]?.makeState ? GAMES[code].makeState(players) : {};
}
function topVote(votes) {
  const counts = {};
  for (const v of Object.values(votes)) counts[v] = (counts[v] || 0) + 1;
  const sorted = Object.entries(counts).sort((a,b)=>b[1]-a[1]);
  if (!sorted.length || (sorted[1] && sorted[1][1] === sorted[0][1])) return null;
  return sorted[0][0];
}
function woodleHint(guess, answer) {
  const out = Array(5).fill('?'); const left = {};
  for (let i=0;i<5;i++) { if (guess[i] === answer[i]) out[i] = '??'; else left[answer[i]] = (left[answer[i]] || 0) + 1; }
  for (let i=0;i<5;i++) { if (out[i] === '?' && left[guess[i]] > 0) { out[i] = '??'; left[guess[i]] -= 1; } }
  return out.join('');
}

function tttWinner(board){ const lines=[[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]]; for(const [a,b,c] of lines) if(board[a]&&board[a]===board[b]&&board[a]===board[c]) return board[a]; if(board.every(Boolean)) return 'draw'; return null; }
function endPayload(session, text){ const embed=new EmbedBuilder().setColor(0x2b2d31).setTitle(`${GAMES[session.game]?.name||'Game'} — انتهت`).setDescription(String(text).slice(0,3900)); return { embeds:[embed], components:[] }; }
function lobbyRender(session){ const game=GAMES[session.game]; const embed=new EmbedBuilder().setColor(0x2b2d31).setTitle(`🎮 ${game.name}`).setDescription(`المضيف: ${userLabel(session.ownerId)}\nاللاعبون: ${session.players.map(userLabel).join(', ')||'—'}\nالمطلوب: ${game.minPlayers}-${game.maxPlayers}\nاضغط Join ثم Start.`).setFooter({text:`Session ${session.sessionId}`}); const row=new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(mkId(session.game,session.sessionId,'join')).setLabel('Join').setStyle(ButtonStyle.Success), new ButtonBuilder().setCustomId(mkId(session.game,session.sessionId,'start')).setLabel('Start').setStyle(ButtonStyle.Primary), new ButtonBuilder().setCustomId(mkId(session.game,session.sessionId,'cancel')).setLabel('Cancel').setStyle(ButtonStyle.Danger)); return {embeds:[embed],components:[row]}; }
function tttRender(session){ const {board,turn,marks}=session.state; const players=session.players; const rows=[]; for(let r=0;r<3;r++){ const row=new ActionRowBuilder(); for(let c=0;c<3;c++){ const i=r*3+c; const v=board[i]; row.addComponents(new ButtonBuilder().setCustomId(mkId('ttt',session.sessionId,'cell',String(i))).setLabel(v? v:'·').setStyle(v==='X'?ButtonStyle.Primary:v==='O'?ButtonStyle.Danger:ButtonStyle.Secondary).setDisabled(session.status!=='active'||Boolean(v))); } rows.push(row);} const turnUser=players[turn]; const embed=new EmbedBuilder().setColor(0x2b2d31).setTitle(session.status==='active'?`XO — دور ${turnUser?userLabel(turnUser):'...'}`:'XO').setDescription(`X: ${userLabel(players[0])}\nO: ${userLabel(players[1]||'0')}`); return {embeds:[embed],components:rows}; }
function rpsWinner(a,b){ if(a===b) return 'draw'; if((a==='rock'&&b==='scissors')||(a==='paper'&&b==='rock')||(a==='scissors'&&b==='paper')) return 'a'; return 'b'; }
function rpsRender(session){ const {round,score,picks,bestOf}=session.state; const [p1,p2]=session.players; const embed=new EmbedBuilder().setColor(0x2b2d31).setTitle('حجر ورقة مقص').setDescription(`الجولة ${round}/${bestOf}\n${userLabel(p1)}: **${score[p1]||0}**\n${userLabel(p2)}: **${score[p2]||0}**\n\nالاختيارات: ${picks[p1]?'✅':'⏳'} / ${picks[p2]?'✅':'⏳'}`); const row=new ActionRowBuilder().addComponents(['rock','paper','scissors'].map(v=>new ButtonBuilder().setCustomId(mkId('rps',session.sessionId,'pick',v)).setLabel(v).setStyle(ButtonStyle.Secondary).setDisabled(session.status!=='active'))); return {embeds:[embed],components:[row]}; }
function gnumMakeState(players,difficulty='easy'){ const max=difficulty==='hard'?100:difficulty==='medium'?50:20; return { difficulty, secret: 1 + Math.floor(Math.random()*max), max, turn:0, attempts:Object.fromEntries(players.map(p=>[p,0])), lastتلميح:'لا أحد? لا أحد.', mode:'turns' }; }
function gnumRender(session){ const s=session.state; const turnUser=session.players[s.turn % session.players.length]||session.players[0]; const lines=session.players.map(p=>`${userLabel(p)}: ${s.attempts[p]||0} محاولة`).join('\n'); const embed=new EmbedBuilder().setColor(0x2b2d31).setTitle('خمن الرقم').setDescription(`النطاق: **1-${s.max}**\nالدور: ${userLabel(turnUser)}\n${lines}\n\nتلميح: **${s.lastHint}**\n\nاكتب الرقم في الشات أو استخدم الأزرار.`); const row=new ActionRowBuilder(); const picks=[1, Math.ceil(s.max/4), Math.ceil(s.max/2), Math.ceil((s.max*3)/4), s.max].filter((v,i,a)=>a.indexOf(v)===i).slice(0,5); for(const v of picks) row.addComponents(new ButtonBuilder().setCustomId(mkId('gnum',session.sessionId,'guess',String(v))).setLabel(String(v)).setStyle(ButtonStyle.Secondary).setDisabled(session.status!=='active')); return { embeds:[embed], components:[row] }; }
function singleRender(session){ const s=session.state; if(s.kind==='memory') return memoryRender(session); if(s.kind==='sort') return sortRender(session); const embed=new EmbedBuilder().setColor(0x2b2d31).setTitle(GAMES[session.game].name).setDescription(`${s.prompt}\n\nالصعوبة: **${s.difficulty}**\nالوقت: 20 ثانية`); if(s.kind==='text'){ return {embeds:[embed], components:[]}; } if(s.kind==='tf'){ const row=new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(mkId(session.game,session.sessionId,'ans','true')).setLabel('صح').setStyle(ButtonStyle.Success), new ButtonBuilder().setCustomId(mkId(session.game,session.sessionId,'ans','false')).setLabel('خطأ').setStyle(ButtonStyle.Danger)); return {embeds:[embed],components:[row]}; }
  const row=new ActionRowBuilder(); s.choices.forEach((v,i)=> row.addComponents(new ButtonBuilder().setCustomId(mkId(session.game,session.sessionId,'ans',String(i))).setLabel(String(v).slice(0,80)).setStyle(ButtonStyle.Primary).setDisabled(session.status!=='active'))); return {embeds:[embed],components:[row]}; }
function memoryRender(session){ const s=session.state; const rows=[]; const cols=4; const total=s.cards.length; const rowCount=Math.ceil(total/cols); for(let r=0;r<rowCount;r++){ const row=new ActionRowBuilder(); for(let c=0;c<cols;c++){ const i=r*cols+c; if(i>=total) break; const card=s.cards[i]; const label = (card.open||card.done)? card.v : '?'; row.addComponents(new ButtonBuilder().setCustomId(mkId('memory',session.sessionId,'flip',String(i))).setLabel(label).setStyle(card.done?ButtonStyle.Success:card.open?ButtonStyle.Primary:ButtonStyle.Secondary).setDisabled(session.status!=='active'||card.done||card.open)); } rows.push(row);} const embed=new EmbedBuilder().setColor(0x2b2d31).setTitle('الذاكرة').setDescription(`طابق الأزواج.
المحاولات: **${s.moves}** | المطابقة: **${s.matched}/${s.total}**`); return {embeds:[embed],components:rows.slice(0,5)}; }
function sortRender(session){ const s=session.state; const embed=new EmbedBuilder().setColor(0x2b2d31).setTitle('رتب الأرقام').setDescription(`رتب الأرقام من الأصغر للأكبر.\nاختيارك: ${s.picked.length? s.picked.join(' , ') : '—'}\nالمتبقي: ${s.nums.filter(n=>!s.picked.includes(n)).join(' , ')}`); const row=new ActionRowBuilder(); for(const n of s.nums){ row.addComponents(new ButtonBuilder().setCustomId(mkId('sort',session.sessionId,'pick',String(n))).setLabel(String(n)).setStyle(ButtonStyle.Secondary).setDisabled(session.status!=='active' || s.picked.includes(n))); } return {embeds:[embed],components:[row]}; }
class Games {
  constructor(app){ this.app=app; this.engine=new GameEngine(app); }

  // Sessions live in memory, so records left by an earlier run can never be resumed.
  cleanupStale(){
    this.app.store.deletePath('games.sessions');
    this.app.store.deletePath('games.rewards');
    const today = dayKey();
    for (const users of Object.values(this.app.store.getPath('games.daily', {}) || {})) {
      for (const days of Object.values(users || {})) {
        for (const d of Object.keys(days || {})) if (d < today) delete days[d];
      }
    }
  }
  clearTimers(){ this.engine.clearAllTimers(); }

  definitions(){
    const gameChoices = [
      {name:'XO (2 players)',value:'ttt'},{name:'RPS (2 players)',value:'rps'},{name:'Guess Number (group)',value:'gnum'},
      {name:'Roulette (group)',value:'roulette'},{name:'Bomb (group)',value:'bomb'},
      {name:'Math',value:'math'},{name:'Scramble/رتب',value:'scramble'},{name:'Reverse/عكس',value:'reverse'},
      {name:'True/False',value:'tf'},{name:'Capital/عواصم',value:'capital'},{name:'Emoji',value:'emoji'},
      {name:'Missing Word',value:'missing'},{name:'Sequence',value:'sequence'},{name:'Who Is It',value:'who'},
      {name:'Flags/اعلام',value:'flag'},{name:'Fast/اسرع',value:'fast'},{name:'Decode/فكك',value:'decode'},
      {name:'Logos/شعارات',value:'logos'},{name:'Memory/الذاكرة',value:'memory'},{name:'Sort Numbers/رتب-الارقام',value:'sort'},
      {name:'Hide/اخفاء',value:'hide'},{name:'Chairs/كراسي',value:'chairs'},{name:'Imposter/المحتال',value:'imposter'},{name:'Spy/الجاسوس',value:'spy'},{name:'Auction/مزاد',value:'auction'},
    ];
    return [new SlashCommandBuilder().setName('games').setDescription('Play games')
      .addSubcommand((s)=>s.setName('menu').setDescription('Open games menu'))
      .addSubcommand((s)=>s.setName('play').setDescription('Start a game')
        .addStringOption((o)=>o.setName('game').setDescription('Game').setRequired(true).addChoices(...gameChoices.slice(0,25)))
        .addStringOption((o)=>o.setName('difficulty').setDescription('Difficulty').addChoices({name:'Easy',value:'easy'},{name:'Medium',value:'medium'},{name:'Hard',value:'hard'})))
      .addSubcommand((s)=>s.setName('profile').setDescription('Show your game stats').addUserOption((o)=>o.setName('user').setDescription('User')))
      .addSubcommand((s)=>s.setName('leaderboard').setDescription('Show top game winners'))];
  }

  async handleSlash(interaction){
    const sub=interaction.options.getSubcommand();
    if(sub==='menu') return this.showMenu(interaction, true);
    if(sub==='profile'){
      const user=interaction.options.getUser('user')||interaction.user;
      const stats=this.app.store.getPath(`games.stats.${interaction.guildId}.${user.id}`,{})||{};
      const embed=new EmbedBuilder().setColor(0x2b2d31).setTitle(`نقاط اللاعب — ${user.username}`).setDescription(`الألعاب: **${stats.gamesPlayed||0}**\nفوز: **${stats.wins||0}**\nخسارة: **${stats.losses||0}**\nتعادل: **${stats.draws||0}**\nكوينز مكتسبة: **${stats.coinsEarned||0}**`);
      return interaction.reply({embeds:[embed], flags: EPH});
    }
    if(sub==='leaderboard'){
      const guildStats=this.app.store.getPath(`games.stats.${interaction.guildId}`,{})||{};
      const top=Object.entries(guildStats).map(([userId,s])=>({userId,wins:Number(s?.wins)||0,coins:Number(s?.coinsEarned)||0})).sort((a,b)=>b.wins-a.wins||b.coins-a.coins).slice(0,10);
      const lines=top.length?top.map((x,i)=>`**${i+1}.** <@${x.userId}> — ${x.wins} فوز (${x.coins} coins)`):'لا يوجد بيانات بعد.';
      return interaction.reply({embeds:[new EmbedBuilder().setColor(0x2b2d31).setTitle('🏆 المتصدرين').setDescription(lines.join('\n'))], flags: EPH});
    }
    if(sub==='play'){
      const game=interaction.options.getString('game', true);
      const difficulty=interaction.options.getString('difficulty') || 'easy';
      return this.startGame(interaction, game, { difficulty });
    }
    return interaction.reply({content:'أمر غير معروف.', flags:EPH});
  }

  async showMenu(target, ephemeral=false){
    const rows=[
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('g:menu:0:play:fast').setLabel('اسرع').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('g:menu:0:play:tf').setLabel('صح-خطأ').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('g:menu:0:play:emoji').setLabel('ايموجي').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('g:menu:0:play:scramble').setLabel('رتب').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('g:menu:0:play:decode').setLabel('فكك').setStyle(ButtonStyle.Secondary),
      ),
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('g:menu:0:play:logos').setLabel('شعارات').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('g:menu:0:play:missing').setLabel('الفراغ').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('g:menu:0:play:flag').setLabel('اعلام').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('g:menu:0:play:memory').setLabel('الذاكرة').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('g:menu:0:play:sort').setLabel('رتب-الارقام').setStyle(ButtonStyle.Secondary),
      ),
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('g:menu:0:play:math').setLabel('رياضيات').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('g:menu:0:play:reverse').setLabel('عكس').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('g:menu:0:play:capital').setLabel('عواصم').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('g:menu:0:play:sequence').setLabel('متتالية').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('g:menu:0:play:who').setLabel('من-هو').setStyle(ButtonStyle.Secondary),
      ),
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('g:menu:0:play:roulette').setLabel('روليت').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId('g:menu:0:play:bomb').setLabel('القنبلة').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId('g:menu:0:play:gnum').setLabel('خمن-الرقم').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId('g:menu:0:play:ttt').setLabel('XO').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId('g:menu:0:play:rps').setLabel('RPS').setStyle(ButtonStyle.Primary),
      ),
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('g:menu:0:play:hide').setLabel('اخفاء').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId('g:menu:0:play:chairs').setLabel('كراسي').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId('g:menu:0:play:imposter').setLabel('المحتال').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId('g:menu:0:play:spy').setLabel('الجاسوس').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId('g:menu:0:play:auction').setLabel('مزاد').setStyle(ButtonStyle.Primary),
      ),
    ];
    const embed=new EmbedBuilder().setColor(0x2b2d31).setTitle('🎮 ألعاب Glory').setDescription('اختر لعبة من الأزرار. للألعاب الجماعية: اضغط Join ثم Start.');
    const payload={embeds:[embed],components:rows};
    if (ephemeral) return target.reply({ ...payload, flags: EPH });
    return target.reply(payload);
  }

  async handlePrefixCommand(message, cmd, rest){
    const map = {
      fast:'fast', tf:'tf', emoji:'emoji', scramble:'scramble', decode:'decode', logos:'logos', missing:'missing', flag:'flag',
      memory:'memory', sort:'sort', math:'math', reverse:'reverse', capital:'capital', sequence:'sequence', who:'who',
      roulette:'roulette', bomb:'bomb', gnum:'gnum', ttt:'ttt', rps:'rps', menu:'menu',
      guessnumber:'gnum', xo:'ttt',
      mafia:'mafia', auction:'auction', chairs:'chairs', hide:'hide', imposter:'imposter', spy:'spy', woodle:'woodle', event:'event'
    };
    const game = map[cmd];
    if (!game) return;
    if (game === 'menu') return this.showMenu(message, false);
    if (game === 'event') return this.startEvent(message);
    return this.startGameFromMessage(message, game, { difficulty:'easy' });
  }

  async startGameFromMessage(message, gameCode, opts={}){
    const game=GAMES[gameCode];
    if(!game) return message.reply({ content:'لعبة غير معروفة.', allowedMentions:{parse:[]} });
    const pseudoInteraction = {
      guildId: message.guildId,
      channelId: message.channelId,
      user: message.author,
      reply: async (payload) => message.reply(payload),
      fetchReply: async () => null,
    };
    return this._start(pseudoInteraction, gameCode, opts, { message });
  }

  async startGame(interaction, gameCode, opts={}){
    return this._start(interaction, gameCode, opts, { interaction });
  }

  findActiveByChannel(guildId, channelId){
    for (const s of this.engine.sessions.values()) {
      if (s.guildId===guildId && s.channelId===channelId && (s.status==='active' || s.status==='lobby')) return s;
    }
    return null;
  }

  async _start(ctx, gameCode, opts={}, source={}){
    const game=GAMES[gameCode];
    if(!game) return ctx.reply({content:'لعبة غير معروفة.', ...(source.interaction?{flags:EPH}:{allowedMentions:{parse:[]}})});
    const existing = this.findActiveByChannel(ctx.guildId, ctx.channelId);
    if (existing) return ctx.reply({content:`يوجد لعبة نشطة بالفعل (${GAMES[existing.game]?.name || existing.game}). أنهها أولاً.`, ...(source.interaction?{flags:EPH}:{allowedMentions:{parse:[]}})});
    const session={ sessionId:sid(), game:game.code, guildId:ctx.guildId, channelId:ctx.channelId, messageId:null, ownerId:ctx.user.id, players:[ctx.user.id], maxPlayers:game.maxPlayers, minPlayers:game.minPlayers, status: game.minPlayers===1?'active':'lobby', state:null, createdAt:now(), updatedAt:now() };

    if (SINGLE.has(game.code)) {
      session.state = makeSingleState(game.code, opts.difficulty||'easy');
      const payload = singleRender(session);
      const sent = await ctx.reply({ ...payload, allowedMentions:{parse:[]} });
      const msg = source.interaction ? await ctx.fetchReply().catch(()=>null) : sent;
      session.messageId = msg?.id || sent?.id || null;
      this.engine.put(session);
      const timeout = session.state.kind === 'memory' ? 90000 : session.state.kind === 'sort' ? 30000 : 20000;
      this.engine.schedule(session, timeout, async ()=>this.timeoutSingle(session.guildId, session.sessionId));
      return;
    }

    // group/lobby
    if (game.code === 'gnum' || game.code === 'guessnumber') session.state = gnumMakeState(session.players, opts.difficulty||'easy');
    else if (game.code === 'roulette') session.state = { round:1, alive:[...session.players], eliminated:[] };
    else if (game.code === 'bomb') session.state = { holder: session.players[0], passes:0, maxPasses: 3 + Math.floor(Math.random()*5) };
    else session.state = game.makeState ? game.makeState(session.players) : { };

    const payload = lobbyRender(session);
    const sent = await ctx.reply({ ...payload, allowedMentions:{parse:[]} });
    const msg = source.interaction ? await ctx.fetchReply().catch(()=>null) : sent;
    session.messageId = msg?.id || sent?.id || null;
    this.engine.put(session);
    this.engine.schedule(session, SESSION_TTL_MS, async ()=>this.timeoutLobby(session.guildId, session.sessionId));
  }

  async handleComponent(interaction){
    const parsed=parseId(interaction.customId); if(!parsed) return false;
    const {game,sessionId,action,extra}=parsed;
    if(game==='menu'){
      if(action==='play'){ await this.startGame(interaction, extra[0], {difficulty:'easy'}); return true; }
      return false;
    }
    const session=this.engine.get(interaction.guildId, sessionId);
    if(!session){ await interaction.reply({content:'هذه الجلسة انتهت.', flags:EPH}).catch(()=>{}); return true; }
    if(action==='join') return this.join(interaction,session);
    if(action==='start') return this.startFromLobby(interaction,session);
    if(action==='cancel') return this.cancel(interaction,session);
    if(session.status!=='active'){ await interaction.reply({content:'اللعبة غير نشطة.', flags:EPH}).catch(()=>{}); return true; }
    if(!session.players.includes(interaction.user.id)){
      return interaction.reply({content:'أنت لست ضمن هذه اللعبة.', flags:EPH}).catch(()=>{});
    }
    if(game==='ttt') return this.handleTtt(interaction,session,extra);
    if(game==='rps') return this.handleRps(interaction,session,extra);
    if(game==='gnum') return this.handleGnum(interaction,session,extra);
    if(game==='roulette') return this.handleRoulette(interaction,session,extra);
    if(game==='bomb') return this.handleBomb(interaction,session,extra);
    if(game==='memory') return this.handleMemory(interaction,session,extra);
    if(game==='sort') return this.handleSort(interaction,session,extra);
    if(game==='hide') return this.handleHide(interaction,session,extra);
    if(game==='chairs') return this.handleChairs(interaction,session,extra);
    if(game==='imposter') return this.handleImposter(interaction,session,extra);
    if(game==='spy') return this.handleSpy(interaction,session,extra);
    if(game==='auction') return this.handleAuction(interaction,session,extra);
    if(game==='mafia') return this.handleMafia(interaction,session,extra);
    if(game==='woodle') return this.handleWoodle(interaction,session,extra);
    if(SINGLE.has(game)) return this.handleSingle(interaction,session,extra);
    return false;
  }

  async join(interaction, session){
    const err=this.engine.canJoin(session, interaction.user.id);
    if(err) return interaction.reply({content:err, flags:EPH});
    session.players.push(interaction.user.id);
    session.state = buildState(session.game, session.players, session.state?.difficulty || 'easy');
    session.updatedAt=now();
    this.engine.put(session);
    await interaction.update({...lobbyRender(session), allowedMentions:{parse:[]}});
  }

  async startFromLobby(interaction, session){
    if(interaction.user.id!==session.ownerId) return interaction.reply({content:'فقط المضيف يمكنه البدء.', flags:EPH});
    if(session.players.length<session.minPlayers) return interaction.reply({content:`تحتاج ${session.minPlayers} لاعبين على الأقل.`, flags:EPH});
    session.status='active'; session.updatedAt=now(); this.engine.put(session);
    this.engine.schedule(session, SESSION_TTL_MS, async ()=>this.timeoutGame(session.guildId, session.sessionId));
    let payload;
    if (session.game==='ttt') payload = tttRender(session);
    else if (session.game==='rps') payload = rpsRender(session);
    else if (session.game==='gnum' || session.game==='guessnumber') payload = gnumRender(session);
    else if (session.game==='roulette') payload = this.rouletteRender(session);
    else if (session.game==='bomb') payload = this.bombRender(session);
    else if (session.game==='hide') payload = this.hideRender(session);
    else if (session.game==='chairs') payload = this.chairsRender(session);
    else if (session.game==='imposter') payload = this.imposterRender(session);
    else if (session.game==='spy') payload = this.spyRender(session);
    else if (session.game==='auction') payload = this.auctionRender(session);
    else if (session.game==='mafia') payload = this.mafiaRender(session);
    else if (session.game==='woodle') payload = this.woodleRender(session);
    else payload = lobbyRender(session);
    await interaction.update({...payload, allowedMentions:{parse:[]}});
  }

  async cancel(interaction, session){
    if(interaction.user.id!==session.ownerId && !interaction.memberPermissions?.has?.('Administrator')) return interaction.reply({content:'فقط المضيف/أدمن يمكنه الإلغاء.', flags:EPH});
    this.engine.delete(session);
    await interaction.update(endPayload(session,'تم إلغاء اللعبة.'));
  }

  async timeoutLobby(guildId,sessionId){ const session=this.engine.get(guildId,sessionId); if(!session||session.status!=='lobby') return; this.engine.delete(session); await this.editSessionMessage(session,endPayload(session,'انتهى وقت الانتظار في اللوبي.')).catch(()=>{}); }
  async timeoutGame(guildId,sessionId){ const session=this.engine.get(guildId,sessionId); if(!session||session.status!=='active') return; session.status='ended'; this.engine.delete(session); await this.editSessionMessage(session,endPayload(session,'انتهى وقت اللعبة.')).catch(()=>{}); }
  async timeoutSingle(guildId,sessionId){ const session=this.engine.get(guildId,sessionId); if(!session||session.status!=='active'||!SINGLE.has(session.game)) return; session.status='ended'; this.engine.markPlayed(session,session.players[0],'loss'); this.engine.delete(session); const ans = session.state?.answer ?? '—'; await this.editSessionMessage(session,endPayload(session,`انتهى الوقت. الإجابة الصحيحة: **${ans}**`)).catch(()=>{}); }

  async editSessionMessage(session,payload){ try{ const channel=await this.app.client.channels.fetch(session.channelId).catch(()=>null); if(!channel||!session.messageId) return null; const msg=await channel.messages.fetch(session.messageId).catch(()=>null); if(!msg) return null; return await msg.edit(payload);}catch(err){ warn('games','failed to edit game message',err); return null; } }

  async handleTtt(interaction,session,extra){ const idx=Number(extra[0]); if(!Number.isInteger(idx)||idx<0||idx>8) return interaction.reply({content:'حركة غير صحيحة.', flags:EPH}); const turnUser=session.players[session.state.turn]; if(interaction.user.id!==turnUser) return interaction.reply({content:'ليس دورك.', flags:EPH}); if(session.state.board[idx]) return interaction.reply({content:'الخانة مأخوذة.', flags:EPH}); session.state.board[idx]=session.state.marks[turnUser]; session.state.turn=session.state.turn===0?1:0; const winnerMark=tttWinner(session.state.board); if(winnerMark){ session.status='ended'; const [p1,p2]=session.players; let text; if(winnerMark==='draw'){ this.engine.markPlayed(session,p1,'draw'); this.engine.markPlayed(session,p2,'draw'); await this.engine.rewardOnce(session,p1,GAMES.ttt.rewards.draw,'ttt-draw'); await this.engine.rewardOnce(session,p2,GAMES.ttt.rewards.draw,'ttt-draw'); text=`تعادل!`; } else { const winnerId=winnerMark==='X'?p1:p2; const loserId=winnerId===p1?p2:p1; this.engine.markPlayed(session,winnerId,'win'); this.engine.markPlayed(session,loserId,'loss'); const r=await this.engine.rewardOnce(session,winnerId,GAMES.ttt.rewards.win,'ttt-win'); text=`${userLabel(winnerId)} فاز!${r.granted?` +${r.granted} coins.`:''}`; } this.engine.delete(session); return interaction.update(endPayload(session,text)); } this.engine.put(session); return interaction.update({...tttRender(session), allowedMentions:{parse:[]}}); }

  async handleRps(interaction,session,extra){ const pickv=String(extra[0]||''); if(!['rock','paper','scissors'].includes(pickv)) return interaction.reply({content:'اختيار غير صحيح.', flags:EPH}); session.state.picks[interaction.user.id]=pickv; this.engine.put(session); const [p1,p2]=session.players; if(!(session.state.picks[p1]&&session.state.picks[p2])){ await interaction.update({...rpsRender(session), allowedMentions:{parse:[]}}); return interaction.followUp({content:`تم تسجيل اختيارك: **${pickv}**`, flags:EPH}).catch(()=>{}); } const a=session.state.picks[p1], b=session.state.picks[p2]; const out=rpsWinner(a,b); let roundText=`${userLabel(p1)}: **${a}** | ${userLabel(p2)}: **${b}**\n`; if(out==='draw') roundText+='تعادل الجولة.'; else { const winner=out==='a'?p1:p2; session.state.score[winner]=(session.state.score[winner]||0)+1; roundText+=`${userLabel(winner)} فاز بالجولة.`; } session.state.picks={}; const need=Math.ceil(session.state.bestOf/2); const s1=session.state.score[p1]||0; const s2=session.state.score[p2]||0; if(s1>=need||s2>=need||session.state.round>=session.state.bestOf){ session.status='ended'; let text; if(s1===s2){ this.engine.markPlayed(session,p1,'draw'); this.engine.markPlayed(session,p2,'draw'); await this.engine.rewardOnce(session,p1,GAMES.rps.rewards.draw,'rps-draw'); await this.engine.rewardOnce(session,p2,GAMES.rps.rewards.draw,'rps-draw'); text=`${roundText}\n\nتعادل.`; } else { const winnerId=s1>s2?p1:p2; const loserId=winnerId===p1?p2:p1; this.engine.markPlayed(session,winnerId,'win'); this.engine.markPlayed(session,loserId,'loss'); const r=await this.engine.rewardOnce(session,winnerId,GAMES.rps.rewards.win,'rps-win'); text=`${roundText}\n\n${userLabel(winnerId)} فاز بالمباراة!${r.granted?` +${r.granted} coins.`:''}`; } this.engine.delete(session); return interaction.update(endPayload(session,text)); } session.state.round+=1; this.engine.put(session); return interaction.update({...rpsRender(session), allowedMentions:{parse:[]}}); }

  async handleGnum(interaction, session, extra){
    const guess = Number(extra[0]);
    if(!Number.isFinite(guess)) return interaction.reply({content:'رقم غير صالح.', flags:EPH});
    const turnUser = session.players[session.state.turn % session.players.length];
    if(interaction.user.id !== turnUser) return interaction.reply({content:'ليس دورك.', flags:EPH});
    session.state.attempts[turnUser] = (session.state.attempts[turnUser] || 0) + 1;
    if (guess === session.state.secret) {
      session.status='ended';
      const winnerId = turnUser;
      for (const p of session.players) this.engine.markPlayed(session, p, p===winnerId?'win':'loss');
      const r = await this.engine.rewardOnce(session, winnerId, GAMES.gnum.rewards.win, 'gnum-win');
      this.engine.delete(session);
      return interaction.update(endPayload(session, `${userLabel(winnerId)} خمّن الرقم الصحيح! الرقم كان **${session.state.secret}**.${r.granted?` +${r.granted} coins.`:''}`));
    }
    session.state.lastHint = guess < session.state.secret ? `أكبر من ${guess}` : `أصغر من ${guess}`;
    session.state.turn = (session.state.turn + 1) % session.players.length;
    session.updatedAt = now();
    this.engine.put(session);
    return interaction.update({ ...gnumRender(session), allowedMentions:{parse:[]} });
  }

  rouletteRender(session){
    const s=session.state;
    const alive = (s.alive||[]).map(userLabel).join(', ') || '—';
    const out = (s.eliminated||[]).map(userLabel).join(', ') || '—';
    const embed=new EmbedBuilder().setColor(0x2b2d31).setTitle('🔫 روليت').setDescription(`الجولة: **${s.round||1}**\nالباقون: ${alive}\nالخارجون: ${out}\n\nالمضيف يضغط Spin لإقصاء لاعب عشوائي.`);
    const row=new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(mkId('roulette',session.sessionId,'spin')).setLabel('Spin').setStyle(ButtonStyle.Danger).setDisabled(session.status!=='active' || (s.alive||[]).length<=1),
      new ButtonBuilder().setCustomId(mkId('roulette',session.sessionId,'cancel')).setLabel('Cancel').setStyle(ButtonStyle.Secondary)
    );
    return {embeds:[embed], components:[row]};
  }

  async handleRoulette(interaction, session){
    const action = String(interaction.customId.split(':')[3]);
    if (action === 'cancel') return this.cancel(interaction, session);
    if(interaction.user.id !== session.ownerId) return interaction.reply({content:'فقط المضيف يمكنه الضغط.', flags:EPH});
    const alive = session.state.alive || [];
    if (alive.length <= 1) return interaction.reply({content:'اللعبة انتهت.', flags:EPH});
    const idx = Math.floor(Math.random()*alive.length);
    const [lost] = alive.splice(idx,1);
    session.state.eliminated = session.state.eliminated || [];
    session.state.eliminated.push(lost);
    session.state.round = (session.state.round||1) + 1;
    if (alive.length === 1){
      session.status='ended';
      const winnerId = alive[0];
      for (const p of session.players) this.engine.markPlayed(session, p, p===winnerId?'win':'loss');
      const r = await this.engine.rewardOnce(session, winnerId, GAMES.roulette.rewards.win, 'roulette-win');
      this.engine.delete(session);
      return interaction.update(endPayload(session, `💥 ${userLabel(lost)} خرج!\n\n🏆 الفائز: ${userLabel(winnerId)}${r.granted?` (+${r.granted} coins)`:''}`));
    }
    this.engine.put(session);
    return interaction.update({ ...this.rouletteRender(session), content: `💥 ${userLabel(lost)} خرج!`, allowedMentions:{parse:[]} });
  }

  bombRender(session){
    const s=session.state;
    const embed=new EmbedBuilder().setColor(0x2b2d31).setTitle('💣 القنبلة').setDescription(`القنبلة مع: ${userLabel(s.holder)}\nمررها بسرعة قبل أن تنفجر!`);
    const row=new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(mkId('bomb',session.sessionId,'pass')).setLabel('Pass 💣').setStyle(ButtonStyle.Danger).setDisabled(session.status!=='active')
    );
    return {embeds:[embed], components:[row]};
  }

  async handleBomb(interaction, session){
    if(interaction.user.id !== session.state.holder) return interaction.reply({content:'القنبلة ليست معك.', flags:EPH});
    session.state.passes = (session.state.passes||0) + 1;
    const chance = Math.min(0.15 + session.state.passes * 0.12, 0.85);
    const boom = Math.random() < chance || session.state.passes >= session.state.maxPasses;
    if (boom) {
      session.status='ended';
      const loserId = session.state.holder;
      const survivors = session.players.filter(p=>p!==loserId);
      const winnerId = pick(survivors.length?survivors:session.players);
      for (const p of session.players) this.engine.markPlayed(session, p, p===winnerId?'win':'loss');
      const r = await this.engine.rewardOnce(session, winnerId, GAMES.bomb.rewards.win, 'bomb-win');
      this.engine.delete(session);
      return interaction.update(endPayload(session, `💥 انفجرت القنبلة مع ${userLabel(loserId)}!\n🏆 الفائز: ${userLabel(winnerId)}${r.granted?` (+${r.granted} coins)`:''}`));
    }
    const others = session.players.filter(p=>p!==session.state.holder);
    session.state.holder = pick(others.length?others:session.players);
    this.engine.put(session);
    return interaction.update({ ...this.bombRender(session), allowedMentions:{parse:[]} });
  }

  async handleMemory(interaction, session, extra){
    const idx = Number(extra[0]);
    const s = session.state;
    if(!Number.isInteger(idx) || !s.cards[idx]) return interaction.reply({content:'خيار غير صالح.', flags:EPH});
    const card = s.cards[idx];
    if(card.open || card.done) return interaction.reply({content:'هذه البطاقة مكشوفة.', flags:EPH});
    const pending = s.cards.filter(c=>c.open && !c.done);
    if (pending.length >= 2) for (const c of pending) c.open = false;
    card.open = true;
    const openCards = s.cards.filter(c=>c.open && !c.done);
    if (openCards.length === 2) {
      s.moves += 1;
      const [a,b] = openCards;
      if (a.v === b.v) {
        a.done = b.done = true; a.open=false; b.open=false; s.matched += 1;
        if (s.matched >= s.total) {
          session.status='ended';
          this.engine.markPlayed(session, session.players[0], 'win');
          const r = await this.engine.rewardOnce(session, session.players[0], rewardFor('memory', s.difficulty), 'memory-win');
          this.engine.delete(session);
          return interaction.update(endPayload(session, `🎉 ممتاز! أكملت الذاكرة في ${s.moves} حركة.${r.granted?` +${r.granted} coins.`:''}`));
        }
        this.engine.put(session);
        return interaction.update({ ...memoryRender(session), allowedMentions:{parse:[]} });
      }
      this.engine.put(session);
      await interaction.update({ ...memoryRender(session), allowedMentions:{parse:[]} });
      const moveNo = s.moves;
      const t = setTimeout(async ()=>{
        const fresh=this.engine.get(session.guildId, session.sessionId);
        if(!fresh || fresh.status!=='active' || fresh.state.moves!==moveNo) return;
        for(const c of fresh.state.cards){ if(c.open && !c.done) c.open=false; }
        this.engine.put(fresh);
        await this.editSessionMessage(fresh, { ...memoryRender(fresh), allowedMentions:{parse:[]} }).catch(()=>{});
      }, 900);
      t.unref?.();
      return;
    }
    this.engine.put(session);
    return interaction.update({ ...memoryRender(session), allowedMentions:{parse:[]} });
  }

  async handleSort(interaction, session, extra){
    const n = Number(extra[0]);
    const s = session.state;
    if(!s.nums.includes(n) || s.picked.includes(n)) return interaction.reply({content:'اختيار غير صالح.', flags:EPH});
    s.picked.push(n);
    if (s.picked.length === s.nums.length) {
      session.status='ended';
      const correct = s.picked.every((v,i)=>v===s.answer[i]);
      this.engine.markPlayed(session, session.players[0], correct?'win':'loss');
      let text;
      if(correct){ const r=await this.engine.rewardOnce(session, session.players[0], rewardFor('sort', s.difficulty), 'sort-win'); text=`✅ ترتيب صحيح! ${s.answer.join(' , ')}${r.granted?` (+${r.granted} coins)`:''}`; }
      else text=`❌ ترتيب خاطئ. الصحيح: ${s.answer.join(' , ')}`;
      this.engine.delete(session);
      return interaction.update(endPayload(session, text));
    }
    this.engine.put(session);
    return interaction.update({ ...sortRender(session), allowedMentions:{parse:[]} });
  }

  hideRender(session){
    const s=session.state;
    const alive=(s.alive||[]).map(userLabel).join(', ') || '?';
    const picksCount = Object.keys(s.picks||{}).length;
    const embed=new EmbedBuilder().setColor(0x2b2d31).setTitle('🙈 اخفاء الأرقام').setDescription(`الجولة: **${s.round}**\nالباقون: ${alive}\nكل لاعب يختار رقما (1-5). عند الكشف من اختار الرقم الخطر يخرج.\nالاختيارات: **${picksCount}/${(s.alive||[]).length}**`);
    const row=new ActionRowBuilder();
    for(let n=1;n<=5;n++) row.addComponents(new ButtonBuilder().setCustomId(mkId('hide',session.sessionId,'pick',String(n))).setLabel(String(n)).setStyle(ButtonStyle.Secondary).setDisabled(session.status!=='active'));
    const row2=new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(mkId('hide',session.sessionId,'reveal','x')).setLabel('Reveal').setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId(mkId('hide',session.sessionId,'cancel','x')).setLabel('Cancel').setStyle(ButtonStyle.Secondary),
    );
    return {embeds:[embed], components:[row,row2]};
  }
  async handleHide(interaction, session, extra){
    const action = String(interaction.customId.split(':')[3]);
    const st=session.state;
    if(action==='cancel') return this.cancel(interaction, session);
    if(action==='pick'){
      if(!st.alive.includes(interaction.user.id)) return interaction.reply({content:'لست في اللعبة.', flags:EPH});
      st.picks[interaction.user.id]=Number(extra[0]);
      this.engine.put(session);
      await interaction.reply({content:`تم تسجيل رقمك: **${extra[0]}**`, flags:EPH}).catch(()=>{});
      if (Object.keys(st.picks).length >= st.alive.length) {
        await this._resolveHide(session);
      } else {
        await this.editSessionMessage(session, this.hideRender(session)).catch(()=>{});
      }
      return;
    }
    if(action==='reveal'){
      if(interaction.user.id!==session.ownerId) return interaction.reply({content:'فقط المضيف يمكنه الكشف.', flags:EPH});
      await interaction.deferUpdate().catch(()=>{});
      await this._resolveHide(session);
      return;
    }
  }
  async _resolveHide(session){
    const sst=session.state;
    const danger = 1 + Math.floor(Math.random()*5);
    const eliminated=[];
    for(const uid of [...sst.alive]){
      if (Number(sst.picks[uid]) === danger) { eliminated.push(uid); sst.alive = sst.alive.filter(x=>x!==uid); }
    }
    sst.picks={}; sst.round += 1; sst.danger=danger;
    if (sst.alive.length <= 1){
      session.status='ended';
      const winnerId = sst.alive[0] || null;
      for(const p of session.players) this.engine.markPlayed(session,p,p===winnerId?'win':'loss');
      if (winnerId) await this.engine.rewardOnce(session,winnerId,GAMES.hide.rewards.win,'hide-win');
      this.engine.delete(session);
      const text = `الرقم الخطر كان **${danger}**.\nخرج: ${eliminated.map(userLabel).join(', ')||'لا أحد'}\n\n🏆 الفائز: ${winnerId?userLabel(winnerId):'لا أحد'}`;
      await this.editSessionMessage(session, endPayload(session,text)).catch(()=>{});
      return;
    }
    this.engine.put(session);
    const text = `الرقم الخطر كان **${danger}**.\nخرج: ${eliminated.map(userLabel).join(', ')||'لا أحد'}\nالباقون: ${sst.alive.map(userLabel).join(', ')}`;
    await this.editSessionMessage(session, { ...this.hideRender(session), content:text, allowedMentions:{parse:[]} }).catch(()=>{});
  }

  chairsRender(session){
    const st=session.state;
    const alive=(st.alive||[]).map(userLabel).join(', ')||'?';
    const embed=new EmbedBuilder().setColor(0x2b2d31).setTitle('🪑 الكراسي الموسيقية').setDescription(`الجولة: **${st.round}**\nالباقون: ${alive}\n? الكراسي المتاحة: **${Math.max(0,st.seats - (st.taken||[]).length)}**\nاضغط Sit بسرعة!`);
    const row=new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(mkId('chairs',session.sessionId,'sit','x')).setLabel('Sit ??').setStyle(ButtonStyle.Success).setDisabled(session.status!=='active'),
      new ButtonBuilder().setCustomId(mkId('chairs',session.sessionId,'cancel','x')).setLabel('Cancel').setStyle(ButtonStyle.Secondary)
    );
    return {embeds:[embed],components:[row]};
  }
  async handleChairs(interaction, session, extra){
    const action = String(interaction.customId.split(':')[3]);
    const st=session.state;
    if(action==='cancel') return this.cancel(interaction, session);
    if(action!=='sit') return;
    if(!st.alive.includes(interaction.user.id)) return interaction.reply({content:'لست في اللعبة.', flags:EPH});
    if(st.taken.includes(interaction.user.id)) return interaction.reply({content:'لست في اللعبة.', flags:EPH});
    if(st.taken.length >= st.seats) return interaction.reply({content:'لا يوجد كرسي متاح!', flags:EPH});
    st.taken.push(interaction.user.id);
    this.engine.put(session);
    if (st.taken.length >= st.seats) {
      const losers = st.alive.filter(id=>!st.taken.includes(id));
      st.alive = st.alive.filter(id=>st.taken.includes(id));
      st.taken = [];
      st.round += 1;
      st.seats = Math.max(1, st.alive.length - 1);
      if (st.alive.length <= 1) {
        session.status='ended';
        const winnerId=st.alive[0]||null;
        for(const p of session.players) this.engine.markPlayed(session,p,p===winnerId?'win':'loss');
        if(winnerId) await this.engine.rewardOnce(session,winnerId,GAMES.chairs.rewards.win,'chairs-win');
        this.engine.delete(session);
        return interaction.update(endPayload(session, `: ${losers.map(userLabel).join(', ')||'?'}\n\nلا أحد: ${winnerId?userLabel(winnerId):'لا أحد'}`));
      }
      this.engine.put(session);
      return interaction.update({ ...this.chairsRender(session), content:`: ${losers.map(userLabel).join(', ')||'?'}`, allowedMentions:{parse:[]} });
    }
    return interaction.update({ ...this.chairsRender(session), allowedMentions:{parse:[]} });
  }

  imposterRender(session){
    const s=session.state;
    const embed=new EmbedBuilder().setColor(0x2b2d31).setTitle('🕵️ المحتال').setDescription(`اللاعبون: ${s.alive.map(userLabel).join(', ')}\n\nكل لاعب يضغط "سؤالي" ليشوف سؤاله سراً.\nبعدها ناقشوا وصوتوا على المحتال.`);
    const row=new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(mkId('imposter',session.sessionId,'myq','x')).setLabel('سؤالي').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId(mkId('imposter',session.sessionId,'revealvote','x')).setLabel('بدء التصويت').setStyle(ButtonStyle.Danger),
    );
    return {embeds:[embed], components:[row]};
  }
  imposterVoteRender(session){
    const s=session.state;
    const embed=new EmbedBuilder().setColor(0x2b2d31).setTitle('🕵️ التصويت - المحتال').setDescription(`صوتوا على من تعتقدون أنه المحتال.\nالأحياء: ${s.alive.map(userLabel).join(', ')}`);
    const rows=[]; let row=new ActionRowBuilder();
    for(const uid of s.alive){
      if(row.components.length>=5){ rows.push(row); row=new ActionRowBuilder(); }
      row.addComponents(new ButtonBuilder().setCustomId(mkId('imposter',session.sessionId,'vote',uid)).setLabel('صوت').setStyle(ButtonStyle.Secondary));
    }
    // labels need to be unique-ish; easier show user IDs via mention in description and generic vote buttons? We'll encode index
    rows.length=0; row=new ActionRowBuilder();
    s.alive.forEach((uid, idx)=>{
      if(row.components.length>=5){ rows.push(row); row=new ActionRowBuilder(); }
      row.addComponents(new ButtonBuilder().setCustomId(mkId('imposter',session.sessionId,'vote',String(idx))).setLabel(`صوت ${idx+1}`).setStyle(ButtonStyle.Secondary));
    });
    if(row.components.length) rows.push(row);
    const list = s.alive.map((u,i)=>`${i+1}. ${userLabel(u)}`).join('\n');
    embed.setDescription(`صوتوا على المحتال:\n${list}`);
    return {embeds:[embed], components:rows.slice(0,5)};
  }
  async handleImposter(interaction, session, extra){
    const action = String(interaction.customId.split(':')[3]);
    const s=session.state;
    if(action==='myq'){
      if(!s.alive.includes(interaction.user.id)) return interaction.reply({content:'لست في اللعبة.', flags:EPH});
      const q = interaction.user.id===s.imposter ? s.pair.imposter : s.pair.normal;
      return interaction.reply({content:`سؤالك: **${q}**`, flags:EPH});
    }
    if(action==='revealvote'){
      if(interaction.user.id!==session.ownerId) return interaction.reply({content:'فقط المضيف.', flags:EPH});
      s.phase='vote'; s.votes={}; this.engine.put(session);
      return interaction.update({...this.imposterVoteRender(session), allowedMentions:{parse:[]}});
    }
    if(action==='vote'){
      if(!s.alive.includes(interaction.user.id)) return interaction.reply({content:'لست في اللعبة.', flags:EPH});
      const idx = Number(extra[0]);
      const target = s.alive[idx];
      if(!target) return interaction.reply({content:'اختيار غير صالح.', flags:EPH});
      s.votes[interaction.user.id]=target;
      this.engine.put(session);
      await interaction.reply({content:`صوتك سجّل.`, flags:EPH}).catch(()=>{});
      if(Object.keys(s.votes).length >= s.alive.length){
        await this._resolveImposterVote(session);
      }
      return;
    }
  }
  async _resolveImposterVote(session){
    const s=session.state;
    const counts={};
    for(const v of Object.values(s.votes)) counts[v]=(counts[v]||0)+1;
    let eliminated=null, max=-1;
    for(const [uid,c] of Object.entries(counts)){ if(c>max){max=c; eliminated=uid;} }
    if (eliminated) s.alive = s.alive.filter(id=>id!==eliminated);
    s.votes={}; s.phase='answer';
    const impAlive = s.alive.includes(s.imposter);
    const crewAlive = s.alive.filter(id=>id!==s.imposter);
    const impCaught = !impAlive;
    const impWon = impAlive && s.alive.length <= 2;
    if (impCaught || impWon) {
      session.status='ended';
      const winnerTeam = impCaught ? crewAlive : [s.imposter];
      for(const p of session.players) this.engine.markPlayed(session,p,winnerTeam.includes(p)?'win':'loss');
      for(const p of winnerTeam) await this.engine.rewardOnce(session,p,GAMES.imposter.rewards.win,'imposter-win');
      this.engine.delete(session);
      const text = `تم إقصاء: ${eliminated?userLabel(eliminated):'لا أحد'}\nالإمبوستر كان: ${userLabel(s.imposter)}\n\n${impCaught?'🎉 الطاقم فاز!':'😈 الإمبوستر فاز!'}`;
      await this.editSessionMessage(session, endPayload(session,text)).catch(()=>{});
      return;
    }
    this.engine.put(session);
    const text = `تم إقصاء: ${eliminated?userLabel(eliminated):'لا أحد'} — لم يتم كشف الإمبوستر بعد.\nاللاعبون الباقون: ${s.alive.map(userLabel).join(', ')}`;
    await this.editSessionMessage(session, { content:text, ...this.imposterRender(session), allowedMentions:{parse:[]} }).catch(()=>{});
  }

  spyRender(session){
    const s=session.state;
    const embed=new EmbedBuilder().setColor(0x2b2d31).setTitle('🕵️ لعبة الجاسوس').setDescription(`اللاعبون: ${s.alive.map(userLabel).join(', ')}\n\nاضغط "سؤالي" لترى موقعك سراً (الجاسوس يرى أنه جاسوس).\nعندما تكونون جاهزين ابدأوا التصويت.`);
    const row=new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(mkId('spy',session.sessionId,'myq','x')).setLabel('سؤالي').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId(mkId('spy',session.sessionId,'revealvote','x')).setLabel('بدء التصويت').setStyle(ButtonStyle.Danger),
    );
    return {embeds:[embed], components:[row]};
  }
  spyVoteRender(session){
    const s=session.state;
    const embed=new EmbedBuilder().setColor(0x2b2d31).setTitle('🕵️ التصويت - لعبة الجاسوس');
    const rows=[]; let row=new ActionRowBuilder();
    const list = s.alive.map((u,i)=>`${i+1}. ${userLabel(u)}`).join('\n');
    embed.setDescription(`صوّتوا على الجاسوس:\n${list}`);
    s.alive.forEach((uid, idx)=>{
      if(row.components.length>=5){ rows.push(row); row=new ActionRowBuilder(); }
      row.addComponents(new ButtonBuilder().setCustomId(mkId('spy',session.sessionId,'vote',String(idx))).setLabel(`صوت ${idx+1}`).setStyle(ButtonStyle.Secondary));
    });
    if(row.components.length) rows.push(row);
    return {embeds:[embed], components:rows.slice(0,5)};
  }
  async handleSpy(interaction, session, extra){
    const action = String(interaction.customId.split(':')[3]);
    const s=session.state;
    if(action==='myq'){
      if(!s.alive.includes(interaction.user.id)) return interaction.reply({content:'لست في اللعبة.', flags:EPH});
      if(interaction.user.id===s.spy) return interaction.reply({content:'أنت الجاسوس! حاول تعرف الكلمة من النقاش.', flags:EPH});
      return interaction.reply({content:`الكلمة: **${s.word}**`, flags:EPH});
    }
    if(action==='revealvote'){
      if(interaction.user.id!==session.ownerId) return interaction.reply({content:'فقط المضيف.', flags:EPH});
      s.phase='vote'; s.votes={}; this.engine.put(session);
      return interaction.update({...this.spyVoteRender(session), allowedMentions:{parse:[]}});
    }
    if(action==='vote'){
      if(!s.alive.includes(interaction.user.id)) return interaction.reply({content:'لست في اللعبة.', flags:EPH});
      const idx = Number(extra[0]); const target=s.alive[idx];
      if(!target) return interaction.reply({content:'اختيار غير صالح.', flags:EPH});
      s.votes[interaction.user.id]=target; this.engine.put(session);
      await interaction.reply({content:'صوتك سجّل.', flags:EPH}).catch(()=>{});
      if(Object.keys(s.votes).length >= s.alive.length){ await this._resolveSpyVote(session); }
      return;
    }
  }
  async _resolveSpyVote(session){
    const s=session.state; const counts={};
    for(const v of Object.values(s.votes)) counts[v]=(counts[v]||0)+1;
    let eliminated=null,max=-1; for(const [uid,c] of Object.entries(counts)){ if(c>max){max=c; eliminated=uid;} }
    if (eliminated) s.alive = s.alive.filter(id=>id!==eliminated);
    s.votes={}; s.phase='reveal';
    const spyAlive = s.alive.includes(s.spy);
    const crewAlive = s.alive.filter(id=>id!==s.spy);
    const spyCaught = !spyAlive;
    const spyWon = spyAlive && s.alive.length <= 2;
    if (spyCaught || spyWon) {
      session.status='ended';
      const winners = spyCaught ? crewAlive : [s.spy];
      for(const p of session.players) this.engine.markPlayed(session,p,winners.includes(p)?'win':'loss');
      for(const p of winners) await this.engine.rewardOnce(session,p,GAMES.spy.rewards.win,'spy-win');
      this.engine.delete(session);
      const text=`لا أحد??: ${eliminated?userLabel(eliminated):'لا أحد'}\nالجاسوس كان: ${userLabel(s.spy)}\nالكلمة: **${s.word}**\n\n${spyCaught?'🎉 اللاعبون فازوا!':'😈 المحتال فاز!'}`;
      await this.editSessionMessage(session,endPayload(session,text)).catch(()=>{});
      return;
    }
    this.engine.put(session);
    const text=`لا أحد??: ${eliminated?userLabel(eliminated):'لا أحد'} — اللعبة مستمرة.\nالباقون: ${s.alive.map(userLabel).join(', ')}`;
    await this.editSessionMessage(session,{ content:text, ...this.spyRender(session), allowedMentions:{parse:[]} }).catch(()=>{});
  }

  auctionRender(session){
    const s=session.state;
    const embed=new EmbedBuilder().setColor(0x2b2d31).setTitle('📦 المزاد').setDescription(`الصندوق: **${s.item.name}**\nأعلى مزايدة: **${s.highest ?? 0}** ${s.highestBy?`بواسطة ${userLabel(s.highestBy)}`:''}\n\nزايد أو انسحب.`);
    const row=new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(mkId('auction',session.sessionId,'bid','10')).setLabel('+10').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId(mkId('auction',session.sessionId,'bid','50')).setLabel('+50').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId(mkId('auction',session.sessionId,'pass','x')).setLabel('انسحاب').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId(mkId('auction',session.sessionId,'end','x')).setLabel('إنهاء المزاد').setStyle(ButtonStyle.Danger),
    );
    return {embeds:[embed],components:[row]};
  }
  async handleAuction(interaction, session, extra){
    const action=String(interaction.customId.split(':')[3]);
    const s=session.state;
    if(action==='bid'){
      const inc=Number(extra[0]);
      if(!session.players.includes(interaction.user.id)) return interaction.reply({content:'فقط لاعبو اللعبة يمكنهم المزايدة.', flags:EPH});
      if(s.highestBy===interaction.user.id) return interaction.reply({content:'أنت بالفعل أعلى مزايد. انتظر مزايد آخر.', flags:EPH});
      const next=(Number(s.highest)||0)+inc;
      const MAX_BID = 500;
      if (next > MAX_BID) return interaction.reply({content:`الحد الأقصى للمزايدة ${MAX_BID} coins.`, flags:EPH});
      const bal=this.app.coins.balance(session.guildId, interaction.user.id);
      if(bal < next) return interaction.reply({content:`رصيدك لا يكفي. رصيدك: ${bal}`, flags:EPH});
      s.highest=next; s.highestBy=interaction.user.id; this.engine.put(session);
      return interaction.update({...this.auctionRender(session), allowedMentions:{parse:[]}});
    }
    if(action==='pass'){
      return interaction.reply({content:'انسحبت من هذه الجولة.', flags:EPH});
    }
    if(action==='end'){
      if(interaction.user.id!==session.ownerId) return interaction.reply({content:'فقط المضيف يمكنه إنهاء المزاد.', flags:EPH});
      if(session.players.length < 2) return interaction.reply({content:'لا يمكن إنهاء المزاد بلاعب واحد.', flags:EPH});
      session.status='ended';
      let text=`الصندوق كان: **${s.item.name}**\n`;
      if(s.highestBy && s.highest>0){
        const bal=this.app.coins.balance(session.guildId, s.highestBy);
        const pay=Math.min(Number(s.highest)||0, bal);
        if (pay > 0) this.app.coins.remove(session.guildId, s.highestBy, pay);
        const payout = s.item.good ? (s.item.value) : 0;
        if(payout>0) this.app.coins.add(session.guildId, s.highestBy, payout);
        const net = payout - pay;
        this.engine.markPlayed(session, s.highestBy, net>=0?'win':'loss');
        text += `الفائز بالمزاد: ${userLabel(s.highestBy)} دفع **${pay}** coins\nنتيجة الصندوق: ${s.item.good?`كنز +${payout}`:`فخ (${s.item.value})`} coins\nالصافي: **${net}**`;
      } else {
        text += 'لا يوجد مزايدات.';
      }
      this.engine.delete(session);
      return interaction.update(endPayload(session,text));
    }
  }

  mafiaRender(session){
    const s=session.state;
    const alive=s.alive.map(userLabel).join(', ');
    const embed=new EmbedBuilder().setColor(0x2b2d31).setTitle('🔪 مافيا').setDescription(`الجولة: **${s.round}**\nالأحياء: ${alive}\nالمرحلة: **${s.phase}**\n\nكل لاعب يضغط "دوري" للحصول على إجراء سري (مافيا/طبيب/تصويت).`);
    const row=new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(mkId('mafia',session.sessionId,'role','x')).setLabel('دوري').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId(mkId('mafia',session.sessionId,'resolve','x')).setLabel('تنفيذ الجولة').setStyle(ButtonStyle.Danger),
    );
    return {embeds:[embed],components:[row]};
  }
  async handleMafia(interaction, session, extra){
    const action=String(interaction.customId.split(':')[3]);
    const s=session.state;
    if(action==='role'){
      if(!s.alive.includes(interaction.user.id)) return interaction.reply({content:'أنت خارج اللعبة.', flags:EPH});
      const role=s.roles[interaction.user.id] || 'citizen';
      const rows=[]; let row=new ActionRowBuilder();
      s.alive.filter(id=>id!==interaction.user.id).forEach((uid,idx)=>{
        if(row.components.length>=5){rows.push(row); row=new ActionRowBuilder();}
        const label = role==='mafia'?`قتل ${idx+1}`: role==='doctor'?`حماية ${idx+1}`:`تصويت ${idx+1}`;
        row.addComponents(new ButtonBuilder().setCustomId(mkId('mafia',session.sessionId,'act',`${role}:${uid}`)).setLabel(label).setStyle(ButtonStyle.Secondary));
      });
      if(row.components.length) rows.push(row);
      const list=s.alive.filter(id=>id!==interaction.user.id).map((u,i)=>`${i+1}. ${userLabel(u)}`).join('\n');
      const roleName = role==='mafia'?'مافيا 🔪':role==='doctor'?'طبيب 🩺':'مواطن 👤';
      return interaction.reply({content:`دورك: **${roleName}**\nاختر هدفك:\n${list}`, components:rows.slice(0,5), flags:EPH});
    }
    if(action==='act'){
      const [role,target]=String(extra[0]||'').split(':');
      if(!target || !s.alive.includes(target)) return interaction.reply({content:'هدف غير صالح.', flags:EPH});
      if(role==='mafia' && s.roles[interaction.user.id]==='mafia') s.night.mafia=target;
      else if(role==='doctor' && s.roles[interaction.user.id]==='doctor') s.night.doctor=target;
      else s.votes[interaction.user.id]=target;
      this.engine.put(session);
      return interaction.reply({content:'تم تسجيل اختيارك.', flags:EPH});
    }
    if(action==='resolve'){
      if(interaction.user.id!==session.ownerId) return interaction.reply({content:'فقط المضيف.', flags:EPH});
      const killed = s.night.mafia && s.night.mafia !== s.night.doctor ? s.night.mafia : null;
      if(killed) s.alive = s.alive.filter(id=>id!==killed);
      // vote elimination
      const counts={}; for(const v of Object.values(s.votes)) counts[v]=(counts[v]||0)+1;
      let voted=null,max=-1; for(const [uid,c] of Object.entries(counts)){ if(c>max){max=c; voted=uid;} }
      if(voted && s.alive.includes(voted)) s.alive=s.alive.filter(id=>id!==voted);
      s.votes={}; s.night={mafia:null,doctor:null}; s.round+=1;
      const mafiaAlive = s.alive.filter(id=>s.roles[id]==='mafia');
      const townAlive = s.alive.filter(id=>s.roles[id]!=='mafia');
      let endText=null;
      if(mafiaAlive.length===0){ endText=`🎉 المواطنين فازوا!`; }
      else if(mafiaAlive.length>=townAlive.length){ endText=`😈 المافيا فازت!`; }
      if(endText){
        session.status='ended';
        const winners = mafiaAlive.length===0 ? townAlive : mafiaAlive;
        for(const p of session.players) this.engine.markPlayed(session,p,winners.includes(p)?'win':'loss');
        for(const p of winners) await this.engine.rewardOnce(session,p,GAMES.mafia.rewards.win,'mafia-win');
        this.engine.delete(session);
        return interaction.update(endPayload(session, `${killed?`تم قتل: ${userLabel(killed)}\n`:''}${voted?`تم إقصاء بالتصويت: ${userLabel(voted)}\n`:''}\n${endText}`));
      }
      this.engine.put(session);
      return interaction.update({ ...this.mafiaRender(session), content:`${killed?`تم قتل: ${userLabel(killed)}.`:'لم يمت أحد.'} ${voted?`تم إقصاء بالتصويت: ${userLabel(voted)}.`:''}`, allowedMentions:{parse:[]} });
    }
  }

  woodleRender(session){
    const s=session.state;
    const turnUser=session.players[s.turn % session.players.length];
    const embed=new EmbedBuilder().setColor(0x2b2d31).setTitle('🔤 ووردل').setDescription(`خمن كلمة من 5 حروف (بالإنجليزية).\nالدور: ${userLabel(turnUser)}\nآخر تلميح: **${s.lastHint}**\nاكتب الكلمة في الشات (بدون بادئة).`);
    const row=new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(mkId('woodle',session.sessionId,'giveup','x')).setLabel('استسلام').setStyle(ButtonStyle.Danger)
    );
    return {embeds:[embed],components:[row]};
  }
  async handleWoodle(interaction, session, extra){
    const action=String(interaction.customId.split(':')[3]);
    if(action==='giveup'){
      session.status='ended'; this.engine.delete(session);
      return interaction.update(endPayload(session, `انتهت اللعبة. الكلمة كانت: **${session.state.answer}**`));
    }
  }

  async startEvent(message, rest){
    // run 3 quick solo rounds (math) and tally
    const rounds = 3;
    const score = {};
    await message.reply({content:`🎉 فعالية بدأت! ${rounds} جولات رياضيات سريعة. اكتب الإجابة في الشات.`, allowedMentions:{parse:[]}});
    for(let i=1;i<=rounds;i++){
      const q = makeMathQuestion('easy');
      await message.channel.send({content:`جولة ${i}/${rounds}: **${q.prompt}** (20s)`});
      const answer = String(q.answer);
      const collected = await message.channel.awaitMessages({ filter:(m)=>!m.author.bot && norm(m.content)===norm(answer), max:1, time:20000 }).catch(()=>null);
      const winner = collected?.first?.() || (collected && collected.first ? collected.first() : null);
      const msg = winner;
      if (msg && msg.author) {
        score[msg.author.id] = (score[msg.author.id]||0) + 1;
        this.app.coins.add(message.guildId, msg.author.id, 15);
        await message.channel.send({content:`✅ ${msg.author} أجاب صح! (+15 coins)`});
      } else {
        await message.channel.send({content:`⏰ الوقت انتهى. الإجابة: **${answer}**`});
      }
    }
    const entries = Object.entries(score).sort((a,b)=>b[1]-a[1]);
    if(!entries.length) return message.channel.send({content:'فعالية انتهت بدون فائزين.'});
    const lines = entries.map(([id,pts],i)=>`**${i+1}.** <@${id}> — ${pts} نقاط`).join('\n');
    await message.channel.send({content:`🏁 نتائج الفعالية:\n${lines}`});
  }
  async handleSingle(interaction, session, extra){
    if(interaction.user.id!==session.players[0]) return interaction.reply({content:'هذه اللعبة ليست لك.', flags:EPH});
    let correct=false;
    if(session.state.kind==='tf'){ if(!['true','false'].includes(extra[0])) return interaction.reply({content:'اختيار غير صالح.', flags:EPH}); correct = (String(extra[0])==='true') === Boolean(session.state.answer); }
    else { const idx=Number(extra[0]); const choice=session.state.choices?.[idx]; if(choice===undefined) return interaction.reply({content:'اختيار غير صالح.', flags:EPH}); correct = norm(choice) === norm(session.state.answer); }
    session.status='ended';
    this.engine.markPlayed(session, session.players[0], correct?'win':'loss');
    let text;
    if(correct){ const r=await this.engine.rewardOnce(session, session.players[0], rewardFor(session.game, session.state.difficulty), `${session.game}-win`); text=`✅ صحيح! الإجابة: **${session.state.answer}**${r.granted?` (+${r.granted} coins)`:''}`; }
    else { text=`❌ خطأ. الإجابة الصحيحة: **${session.state.answer}**.`; }
    this.engine.delete(session);
    return interaction.update(endPayload(session,text));
  }

  async handleMessage(message){
    const all = this.engine.sessions;
    for (const session of all.values()) {
      if (session.guildId !== message.guildId) continue;
      if (session.channelId !== message.channelId) continue;
      if (session.status !== 'active') continue;
      // fast/text solo
      if (session.state?.kind === 'text') {
        if (session.players[0] !== message.author.id) continue;
        const answer = String(session.state.answer || '');
        if (norm(message.content) !== norm(answer)) continue;
        session.status='ended';
        this.engine.markPlayed(session, session.players[0], 'win');
        const r = await this.engine.rewardOnce(session, session.players[0], rewardFor(session.game, session.state.difficulty), `${session.game}-win`);
        this.engine.delete(session);
        await message.reply({ content:`? لا أحد??! **${answer}**${r.granted?` (+${r.granted} coins)`:''}`, allowedMentions:{parse:[]} }).catch(()=>{});
        await this.editSessionMessage(session, endPayload(session, `${userLabel(session.players[0])} ? ??: **${answer}**${r.granted?` (+${r.granted} coins)`:''}`)).catch(()=>{});
        return true;
      }
      // gnum group - allow typing number
      if (session.game === 'gnum') {
        if (!session.players.includes(message.author.id)) continue;
        const turnUser = session.players[session.state.turn % session.players.length];
        if (message.author.id !== turnUser) continue;
        const typed = norm(message.content);
        const guess = /^\d+$/.test(typed) ? Number(typed) : NaN;
        if (!Number.isInteger(guess) || guess < 1 || guess > session.state.max) continue;
        session.state.attempts[turnUser] = (session.state.attempts[turnUser] || 0) + 1;
        if (guess === session.state.secret) {
          session.status='ended';
          for (const pl of session.players) this.engine.markPlayed(session, pl, pl===turnUser?'win':'loss');
          const r = await this.engine.rewardOnce(session, turnUser, GAMES.gnum.rewards.win, 'gnum-win');
          this.engine.delete(session);
          await message.reply({content:`? ${userLabel(turnUser)} ??لا أحدلا أحد! لا أحد **${session.state.secret}**.${r.granted?` +${r.granted} coins.`:''}`, allowedMentions:{parse:[]} }).catch(()=>{});
          await this.editSessionMessage(session, endPayload(session, `${userLabel(turnUser)} ! ??: **${session.state.secret}**`)).catch(()=>{});
          return true;
        }
        session.state.lastHint = guess < session.state.secret ? `? ?? ${guess}` : `? ?? ${guess}`;
        session.state.turn = (session.state.turn + 1) % session.players.length;
        this.engine.put(session);
        await message.reply({content:`${session.state.lastHint}`, allowedMentions:{parse:[]} }).catch(()=>{});
        await this.editSessionMessage(session, gnumRender(session)).catch(()=>{});
        return true;
      }
      // woodle group
      if (session.game === 'woodle') {
        if (!session.players.includes(message.author.id)) continue;
        const turnUser = session.players[session.state.turn % session.players.length];
        if (message.author.id !== turnUser) continue;
        const guess = String(message.content||'').trim().toLowerCase();
        if (!/^[a-z]{5}$/.test(guess)) continue;
        session.state.tries[turnUser] = (session.state.tries[turnUser]||0)+1;
        const ans = String(session.state.answer).toLowerCase();
        const hint = woodleHint(guess, ans);
        if (guess === ans) {
          session.status='ended';
          for(const p of session.players) this.engine.markPlayed(session,p,p===turnUser?'win':'loss');
          const r = await this.engine.rewardOnce(session, turnUser, GAMES.woodle.rewards.win, 'woodle-win');
          this.engine.delete(session);
          await message.reply({content:`${hint}\n? ${userLabel(turnUser)} ??لا أحد! **${ans}**${r.granted?` (+${r.granted} coins)`:''}`, allowedMentions:{parse:[]} }).catch(()=>{});
          await this.editSessionMessage(session, endPayload(session, `${userLabel(turnUser)} ! : **${ans}**`)).catch(()=>{});
          return true;
        }
        if (session.players.every(p=>(session.state.tries[p]||0) >= session.state.maxTries)) {
          session.status='ended';
          for(const p of session.players) this.engine.markPlayed(session,p,'loss');
          this.engine.delete(session);
          const over = `انتهت المحاولات. الكلمة كانت: **${ans}**`;
          await message.reply({content:`${hint}\n${over}`, allowedMentions:{parse:[]} }).catch(()=>{});
          await this.editSessionMessage(session, endPayload(session, over)).catch(()=>{});
          return true;
        }
        session.state.lastHint = `${guess.toUpperCase()}  ${hint}`;
        session.state.turn = (session.state.turn + 1) % session.players.length;
        this.engine.put(session);
        await message.reply({content:`${hint} (${guess.toUpperCase()})`, allowedMentions:{parse:[]} }).catch(()=>{});
        await this.editSessionMessage(session, this.woodleRender(session)).catch(()=>{});
        return true;
      }
    }
    return false;
  }
};


module.exports = Games;
module.exports.Games = Games;
module.exports._norm = norm;
module.exports._rewardFor = rewardFor;
module.exports._makeSingleState = makeSingleState;
