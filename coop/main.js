'use strict';
// RL Career Hub co-op: main-process side.
//
// One PC hosts the career (the save stays on that PC). Friends connect to it over Hamachi
// (a WebSocket on PORT, no port forwarding) and log in with a username and password.
// The host's app runs everything: a friend's app sends each of its app requests to the host,
// which swaps that friend's personal data (wallet, inbox, drills, contract, ...) into the
// career, runs the app's own handler, and swaps back. The league, team and social feed are shared.
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');

const VERSION = '0.7.0';
const PORT = Number(process.env.RLC_COOP_PORT) || 47823; // the env var is for tests
const MAX_PLAYERS = 3;

// Career fields that belong to one player. Everything else in the career is shared.
const PER_USER = [
  'userPlayerId', 'userTeamId', 'careerRole', 'benchLock', 'inbox', 'trust', 'wallet', 'drillsOwned', 'salaryMonth', 'objectives',
  'duels', 'profile', 'careerMove', 'careerChat', 'careerContract', 'standing', 'profileBoost', 'agent',
  'drillMaps', 'drills', 'drillWeek', 'drillLog', 'wagesCovered', 'coach', 'ledger', 'notes', 'dms',
  'creators', 'mediaOffers', 'seasonReview', 'bets', 'requestMoves', 'carSwitch', 'boardPressure', 'managerPast',
  'freeAgency',
];
// Inside state.social only these are shared; the rest (follows, likes, payouts...) are per player.
const SOCIAL_SHARED = new Set(['posts', 'archive', 'seeded']);

// Requests that only read. Anything else is treated as a change: saved and pushed to everyone.
const READ_ONLY = new Set([
  'get-state', 'post-lines', 'get-season-history', 'contract-info', 'view-profile', 'locker-items',
  'list-saves', 'list-clubs', 'worlds-list', 'beta-info', 'discord-status', 'rl-platforms', 'drill-map',
]);
// Handled on the friend's own PC, never sent to the host.
const FRIEND_LOCAL = new Set([
  'set-language', 'set-career-dark', 'pick-profile-image', 'quit-hub', 'list-saves', 'edit-save', 'delete-save',
  'list-clubs', 'worlds-list', 'world-create', 'world-open', 'world-save', 'world-add-art', 'world-delete',
  'world-export', 'world-import', 'copy-diagnostics', 'nexto-credit', 'rl-platforms', 'set-rl-platform',
  'pick-rl-exe', 'clear-rl-exe', 'discord-status', 'set-discord-presence', 'run-doctor', 'repair-bakkesmod',
  'open-steam-rl', 'install-bots', 'beta-info', 'beta-update-check', 'beta-update-install', 'open-replays',
  'set-replays', 'replay-to-game',
]);
// Leaving the shared career on the friend's side.
const FRIEND_LEAVES = new Set(['load-save', 'new-career', 'close-career']);
// Things that launch Rocket League or change the save file: the host does them, friends can't (yet).
const NOT_FOR_FRIENDS = new Set([
  'play-match', 'cancel-play', 'start-drill', 'stop-drill', 'reset-career', 'start-next-season',
  'new-career', 'load-save', 'close-career', 'delete-save', 'edit-save', 'quit-hub',
  ...FRIEND_LOCAL,
]);
const NOT_YET = 'Playing matches in Rocket League is host-only in co-op for now. You can simulate them.';

const raw = new Map();     // channel -> the app's own handler
let hub = null;            // accessors into main.js (see startCoop)
let log = () => {};

// --------------------------------------------------------------------------- early hook
// Runs at the very top of main.js, before the app registers its handlers, so every request
// goes through dispatch() and we keep the app's own handler functions.
function early(ipcMain) {
  const handle = ipcMain.handle.bind(ipcMain);
  ipcMain.handle = (channel, fn) => {
    if (typeof channel === 'string' && channel.startsWith('coop:')) return handle(channel, fn);
    raw.set(channel, fn);
    return handle(channel, (event, ...args) => dispatch(channel, event, args));
  };
}

// --------------------------------------------------------------------------- helpers
const pack = obj => zlib.gzipSync(Buffer.from(JSON.stringify(obj)), { level: 3 });
const unpack = buf => JSON.parse(zlib.gunzipSync(buf).toString('utf8'));
const keyOf = name => String(name || '').trim().toLowerCase();

function hashPass(pass, salt) {
  salt = salt || crypto.randomBytes(16).toString('hex');
  return { salt, hash: crypto.scryptSync(String(pass), salt, 32).toString('hex') };
}
function passOk(auth, pass) {
  if (!auth) return false;
  const a = Buffer.from(hashPass(pass, auth.salt).hash, 'hex');
  const b = Buffer.from(auth.hash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function lanAddresses() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' && a.family !== 4) continue;
      if (a.internal) continue;
      out.push({ address: a.address, hamachi: /hamachi/i.test(name) || a.address.startsWith('25.'), name });
    }
  }
  return out.sort((x, y) => y.hamachi - x.hamachi);
}

function notifyUi(data) {
  const win = hub && hub.getWin();
  if (win && !win.isDestroyed()) win.webContents.send('coop:event', data || { type: 'status' });
}
function refreshUi() {
  const win = hub && hub.getWin();
  if (win && !win.isDestroyed()) sendRaw(win.webContents, 'career-updated', {});
}
// webContents.send without our own broadcast wrapper (see host.start)
function sendRaw(wc, ch, data) { (wc.__coopSend || wc.send).call(wc, ch, data); }

function fakeEvent() {
  return { sender: { id: -1, send() {}, isDestroyed: () => false }, senderFrame: null, returnValue: null };
}

// --------------------------------------------------------------------------- per-player data swap
const swap = {
  capture(state) {
    const f = {};
    for (const k of PER_USER) if (k in state) f[k] = state[k];
    const social = {};
    if (state.social) for (const k of Object.keys(state.social)) if (!SOCIAL_SHARED.has(k)) social[k] = state.social[k];
    f.__social = social;
    return f;
  },
  apply(state, f) {
    for (const k of PER_USER) { if (k in f) state[k] = f[k]; else delete state[k]; }
    if (state.social) {
      for (const k of Object.keys(state.social)) if (!SOCIAL_SHARED.has(k)) delete state.social[k];
      Object.assign(state.social, f.__social || {});
    }
  },
  // Put member `key`'s personal data at the top level of the career (where the app reads "you").
  to(state, key) {
    const c = state && state.coop;
    if (!c || !c.members[key] || c.active === key) return;
    c.members[c.active].fields = swap.capture(state);
    swap.apply(state, c.members[key].fields);
    c.members[key].fields = null;
    c.active = key;
    swap.mentions(state);
  },
  // Shared posts @-ing a player are notifications for that player only, whoever was active when
  // the post was made.
  mentions(state) {
    const me = state.userPlayerId;
    const soc = state.social;
    if (!soc) return;
    for (const list of [soc.posts, soc.archive]) {
      if (!Array.isArray(list)) continue;
      for (const p of list) {
        if (!p || p.targetId == null || !('mention' in p)) continue;
        const mine = p.targetId === me;
        if (mine && !p.mention && p.seen === undefined) p.seen = false;
        p.mention = mine;
      }
    }
  },
  // Personal data of any member, wherever it currently lives.
  fieldsOf(state, key) {
    const c = state.coop;
    return c.active === key ? swap.capture(state) : c.members[key].fields;
  },
};

// Blank social data for a new player, shaped like the host's.
function blankSocial(social) {
  const out = {};
  for (const [k, v] of Object.entries(social || {})) {
    if (SOCIAL_SHARED.has(k)) continue;
    out[k] = Array.isArray(v) ? [] : v && typeof v === 'object' ? {} : typeof v === 'number' ? 0 : null;
  }
  return out;
}

// --------------------------------------------------------------------------- serialising requests
// Every request (the host's own and friends') runs one at a time, so a swap is never interleaved.
let queue = Promise.resolve();
function exclusive(fn) {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
}

// Every co-op player's own picture (their social avatar) on their player's face, for everyone.
function withFaces(value, state) {
  if (!value || typeof value !== 'object' || !value.photoById || !state || !state.coop) return value;
  const c = state.coop;
  const extra = {};
  for (const [k, m] of Object.entries(c.members)) {
    const prof = k === c.active ? state.profile : m.fields && m.fields.profile;
    if (prof && prof.avatar) extra[m.playerId] = { src: prof.avatar, x: 50, y: 50 };
  }
  return Object.keys(extra).length ? { ...value, photoById: { ...value.photoById, ...extra } } : value;
}

async function runAs(key, channel, event, args) {
  const fn = raw.get(channel);
  if (!fn) throw new Error('unknown request ' + channel);
  return exclusive(async () => {
    const state = hub.getState();
    const c = state && state.coop;
    const hostKey = c && c.host;
    if (c) { swap.to(state, key || hostKey); swap.mentions(state); }
    try {
      const value = withFaces(await fn(event, ...args), hub.getState());
      // a friend's reply shares objects with the live career, which is about to switch back to the host
      return key && key !== hostKey && value && typeof value === 'object' ? JSON.parse(JSON.stringify(value)) : value;
    } finally {
      const now = hub.getState();
      if (now && now.coop && now.coop.active !== now.coop.host) {
        swap.to(now, now.coop.host);
        if (key && key !== hostKey && !READ_ONLY.has(channel)) hub.saveState(); // keep the file in the host's shape
      }
    }
  });
}

// --------------------------------------------------------------------------- dispatch
async function dispatch(channel, event, args) {
  if (client.ws && !client.ready && client.profileForm) {
    if (channel === 'list-clubs') return client.clubs(event, args);
    if (channel === 'new-career') return client.startCareer(args[0] || {});
  }
  if (client.ws && client.ready) {
    if (FRIEND_LEAVES.has(channel)) { client.leave('You left the co-op career.'); return raw.get(channel)(event, ...args); }
    if (FRIEND_LOCAL.has(channel)) return raw.get(channel)(event, ...args);
    if (channel === 'start-drill') return client.startDrill(event, args);
    if (channel === 'stop-drill') {
      try { await raw.get('stop-drill')(event, ...args); } catch (_) {}
      return client.call('get-state', []);
    }
    if (NOT_FOR_FRIENDS.has(channel)) return { ...(await client.call('get-state', [])), ok: false, error: NOT_YET };
    return client.call(channel, args);
  }
  const state = hub && hub.getState();
  if (host.server && state !== host.state) host.stop('The career was closed.');
  if (state && state.coop) {
    const result = await runAs(null, channel, event, args);
    if (host.server && !READ_ONLY.has(channel)) host.broadcastChanged(null);
    return result;
  }
  return raw.get(channel)(event, ...args);
}

// --------------------------------------------------------------------------- host
const host = {
  server: null,
  state: null,
  sockets: new Map(), // ws -> member key (null until logged in)

  start(username, password) {
    const state = hub.getState();
    if (!state) return { ok: false, error: 'Load your career first.' };
    if (!hub.engine.isPlayerCareer(state)) return { ok: false, error: 'Co-op needs a player career.' };
    const key = keyOf(username);
    if (!key || !password) return { ok: false, error: 'Enter a username and password.' };
    let copied = null;
    if (!state.coop) {
      // Co-op careers are their own save: keep the solo save as it is and continue in a copy.
      hub.saveState();
      const me = hub.engine.playerById(state, state.userPlayerId);
      state.coop = {
        v: 1, host: key, active: key,
        members: { [key]: { name: String(username).trim(), playerId: state.userPlayerId, auth: hashPass(password), fields: null, joined: state.currentDate } },
      };
      if (me) me.isUser = true;
      const solo = hub.getSave();
      copied = String(solo.name || solo.id || 'Career').replace(/\s*\(co-op\)$/i, '') + ' (co-op)';
      hub.copySave(copied);
      log('made co-op save', copied, 'from', solo.id);
    } else if (state.coop.host !== key || !passOk(state.coop.members[key].auth, password)) {
      return { ok: false, error: 'This career is already set up for co-op by another username, or the password is wrong.' };
    }
    if (this.server) return { ok: true, copied };

    const { WebSocketServer } = require('ws');
    try {
      this.server = new WebSocketServer({ port: PORT, maxPayload: 64 * 1024 * 1024 });
    } catch (e) {
      return { ok: false, error: 'Could not start hosting: ' + e.message };
    }
    this.state = state;
    this.server.on('error', e => { log('server error', e.message); this.stop('Hosting stopped: ' + e.message); });
    this.server.on('connection', ws => this.accept(ws));

    // Tell friends when the career changes outside a request (e.g. a match result comes in).
    const wc = hub.getWin() && hub.getWin().webContents;
    if (wc && !wc.__coopSend) {
      wc.__coopSend = wc.send;
      wc.send = (ch, ...a) => {
        wc.__coopSend.call(wc, ch, ...a);
        if (ch === 'career-updated' || ch === 'match-recorded') host.broadcastChanged(null);
      };
    }
    log('hosting on', PORT);
    notifyUi();
    refreshUi();
    return { ok: true, copied };
  },

  stop(reason) {
    if (!this.server) return;
    for (const ws of this.sockets.keys()) { try { ws.send(pack({ t: 'bye', reason })); ws.close(); } catch (_) {} }
    this.sockets.clear();
    this.server.close();
    this.server = null;
    this.state = null;
    log('hosting stopped', reason || '');
    notifyUi();
  },

  send(ws, msg) { try { ws.send(pack(msg)); } catch (_) {} },

  broadcastChanged(exceptKey) {
    for (const [ws, key] of this.sockets) if (key && key !== exceptKey) this.send(ws, { t: 'changed' });
  },

  online() { return [...new Set([...this.sockets.values()].filter(Boolean))]; },

  accept(ws) {
    this.sockets.set(ws, null);
    const sent = new Map(); // career part -> JSON last sent to this friend (only changes are sent again)
    let pending = null; // new member who still has to make their player
    const alive = setInterval(() => { try { ws.ping(); } catch (_) {} }, 20000);
    ws.on('close', () => { clearInterval(alive); this.sockets.delete(ws); notifyUi(); this.broadcastChanged(null); });
    ws.on('error', () => {});
    ws.on('message', async data => {
      let msg;
      try { msg = unpack(data); } catch (_) { return; }
      const state = this.state;
      const c = state && state.coop;
      if (!c) return this.send(ws, { t: 'bye', reason: 'The host closed the career.' });
      const me = this.sockets.get(ws);

      if (msg.t === 'login') {
        const key = keyOf(msg.user);
        if (!key || !msg.pass) return this.send(ws, { t: 'login-fail', error: 'Enter a username and password.' });
        if (msg.version && msg.version !== VERSION) {
          return this.send(ws, { t: 'login-fail', error: 'Co-op versions differ (host ' + VERSION + ', you ' + msg.version + '). Everyone should run the latest patch.bat.' });
        }
        const m = c.members[key];
        if (m) {
          if (!passOk(m.auth, msg.pass)) return this.send(ws, { t: 'login-fail', error: 'Wrong password for ' + m.name + '.' });
          if (key === c.host) return this.send(ws, { t: 'login-fail', error: 'That is the host\'s username.' });
          if (this.online().includes(key)) return this.send(ws, { t: 'login-fail', error: m.name + ' is already connected.' });
          this.sockets.set(ws, key);
          this.send(ws, { t: 'login-ok', name: m.name });
          notifyUi(); this.broadcastChanged(key);
          return;
        }
        if (Object.keys(c.members).length >= MAX_PLAYERS) return this.send(ws, { t: 'login-fail', error: 'This career already has ' + MAX_PLAYERS + ' players.' });
        pending = { key, name: String(msg.user).trim(), auth: hashPass(msg.pass) };
        return this.send(ws, { t: 'profile', form: await exclusive(() => this.profileForm()) });
      }

      if (msg.t === 'create' && pending) {
        const error = await exclusive(() => this.addMember(pending, msg.profile || {}));
        if (error) return this.send(ws, { t: 'profile', form: await exclusive(() => this.profileForm()), error });
        this.sockets.set(ws, pending.key);
        this.send(ws, { t: 'login-ok', name: pending.name });
        pending = null;
        notifyUi(); refreshUi(); this.broadcastChanged(this.sockets.get(ws));
        return;
      }

      if (!me) return;
      if (msg.t === 'call' && (msg.ch === 'coop:drill-state' || msg.ch === 'coop:drill-session')) {
        let reply;
        try {
          const value = msg.ch === 'coop:drill-state' ? await this.drillState(me) : await this.drillSession(me, (msg.args || [])[0]);
          reply = { t: 'res', id: msg.id, ok: true, value };
        } catch (e) {
          reply = { t: 'res', id: msg.id, ok: false, error: e.message || String(e) };
        }
        this.send(ws, reply);
        if (msg.ch === 'coop:drill-session') { this.broadcastChanged(me); refreshUi(); }
        return;
      }
      if (msg.t === 'call') {
        let reply;
        try {
          if (NOT_FOR_FRIENDS.has(msg.ch)) throw new Error(NOT_YET);
          let value = await this.friendCall(me, msg.ch, Array.isArray(msg.args) ? msg.args : []);
          if (value && value.career && typeof value.career === 'object') value = { ...value, career: delta(value.career, sent) };
          reply = { t: 'res', id: msg.id, ok: true, value };
        } catch (e) {
          reply = { t: 'res', id: msg.id, ok: false, error: e.message || String(e) };
        }
        this.send(ws, reply);
        if (!READ_ONLY.has(msg.ch)) { this.broadcastChanged(me); refreshUi(); }
        return;
      }
      if (msg.t === 'status') return this.send(ws, { t: 'res', id: msg.id, ok: true, value: view(state, me) });
    });
  },

  // A friend's request. Whatever moves the calendar or plays a match must never take the host's
  // matches away from them.
  async friendCall(key, channel, args) {
    const status = () => runAs(key, 'get-state', fakeEvent(), []);
    if (channel === 'advance') {
      // days pass as the host's: the calendar stops at the host's matches, never skips them
      const r = await runAs(null, 'advance', fakeEvent(), args);
      let advance = r && r.advance;
      if (advance && advance.stopped === 'matchday') advance = { stopped: 'host-match' };
      const out = { ...(await status()), advance };
      return r && r.ok === false ? { ...out, ok: false, error: r.error } : out;
    }
    if (channel === 'sim-my-match' || channel === 'sim-next-game') {
      const a = args[0];
      const why = this.simBlocked(key, a && typeof a === 'object' ? a.fixtureId : a);
      if (why) return { ...(await status()), ok: false, error: why, game: null };
    }
    return runAs(key, channel, fakeEvent(), args);
  },

  // Why a friend may not simulate this match, or null when it is theirs alone.
  simBlocked(key, fixtureId) {
    const state = hub.getState();
    const e = hub.engine;
    const c = state.coop;
    const f = e.fixtureById(state, fixtureId);
    if (!f || f.duelId != null || f.wcId != null) return 'That match is not yours to simulate.';
    const teamOf = k => { const p = e.playerById(state, c.members[k].playerId); return p ? p.teamId : null; };
    const plays = id => f.homeId === id || f.awayId === id;
    if (plays(teamOf(c.host))) return "The host's team is in this match: the host plays or simulates it.";
    return plays(teamOf(key)) ? null : 'That match is not yours to simulate.';
  },

  // A copy of a friend's career as they see it, for a drill on their own PC.
  drillState(key) {
    return exclusive(() => {
      const state = hub.getState();
      swap.to(state, key);
      try {
        const copy = { ...state };
        delete copy.coop;
        copy.pendingMatch = null; // the host's match doesn't stop a friend training
        return JSON.parse(JSON.stringify(copy));
      } finally {
        swap.to(state, state.coop.host);
      }
    });
  },

  // A drill a friend finished on their PC: put it in their career here.
  drillSession(key, session) {
    if (!session || typeof session !== 'object') throw new Error('No drill result.');
    return exclusive(() => {
      const state = hub.getState();
      swap.to(state, key);
      let result;
      try {
        result = hub.engine.applyDrillSession(state, session);
      } finally {
        swap.to(state, state.coop.host);
      }
      hub.saveState();
      log('drill from', key, JSON.stringify(result && result.grade || null));
      return { ok: true };
    });
  },

  // What a friend's new-career screen needs: this league's roster year, region and its clubs as they are now.
  profileForm() {
    const state = this.state;
    return { rosterYear: state.rosterYear || null, region: state.userRegion || null, team: state.userTeamId, teams: this.teamChoices() };
  },

  // Clubs a friend can join: the host's region (other regions only run as summaries).
  teamChoices() {
    const state = this.state;
    const e = hub.engine;
    return state.teams.filter(t => !state.userRegion || t.region === state.userRegion).map(t => {
      const ids = e.lineupFor(state, t).slice(0, 3); // who starts there now
      const players = ids.map(id => e.playerById(state, id)).filter(Boolean)
        .map(p => ({ name: p.name, age: p.age || null, nation: p.nation || null }));
      return { id: t.id, name: t.name, origName: t.origName || null, logo: t.logo || null, colors: t.colors || null, abbrev: t.abbrev || null, players };
    });
  },

  // Returns an error message, or null when the friend's new player is on the team.
  addMember(pending, profile) {
    const state = this.state;
    const c = state.coop;
    if (c.members[pending.key]) return 'That username is taken.';
    if (Object.keys(c.members).length >= MAX_PLAYERS) return 'This career already has ' + MAX_PLAYERS + ' players.';
    const name = String(profile.name || '').trim().slice(0, 24);
    if (!name) return 'Give your player a name.';
    if (state.players.some(p => !p.retired && String(p.name).toLowerCase() === name.toLowerCase())) return 'There is already a player called ' + name + '.';
    const hostFields = swap.capture(state);
    const wanted = Number(profile.teamId);
    const teamId = this.teamChoices().some(t => t.id === wanted) ? wanted : state.userTeamId;
    let playerId;
    try {
      // a fresh player career for the friend: a new player on the team they picked
      swap.apply(state, { __social: blankSocial(state.social) });
      state.userTeamId = teamId;
      playerId = hub.engine.rlcCreatePlayer(state, { name, nation: profile.nation || null, rating: profile.rating });
      state.userPlayerId = playerId;
      hub.engine.rlcInitMember(state, { rating: profile.rating });
      c.members[pending.key] = { name: pending.name, playerId, auth: pending.auth, fields: swap.capture(state), joined: state.currentDate };
    } catch (e) {
      log('could not create player', e.message);
      return 'Could not create your player: ' + e.message;
    } finally {
      swap.apply(state, hostFields);
    }
    hub.saveState();
    log('member joined', pending.name, 'as new player', name, playerId, 'team', teamId);
    return null;
  },
};

// Only the top-level parts of the career that changed since the last reply to this friend.
function delta(career, sent) {
  const changed = {};
  const keys = [];
  for (const [k, v] of Object.entries(career)) {
    if (k === 'coop' || v === undefined) continue;
    keys.push(k);
    const json = JSON.stringify(v);
    if (sent.get(k) !== json) { sent.set(k, json); changed[k] = v; }
  }
  return { __delta: { keys, changed } };
}

// --------------------------------------------------------------------------- what the CO-OP tab shows
function view(state, viewerKey) {
  const c = state && state.coop;
  if (!c) return { members: [] };
  const e = hub.engine;
  const online = new Set(host.server ? host.online() : []);
  if (host.server) online.add(c.host);
  const members = Object.entries(c.members).map(([key, m]) => {
    const f = swap.fieldsOf(state, key) || {};
    const p = e.playerById(state, f.userPlayerId != null ? f.userPlayerId : m.playerId) || {};
    const team = e.teamById(state, p.teamId);
    const week = f.drillWeek && f.drillWeek.key ? f.drillWeek : null;
    return {
      key, name: m.name, host: key === c.host, you: key === viewerKey, online: online.has(key),
      player: { id: p.id, name: p.name, rating: p.rating, age: p.age, form: p.form, wage: p.wage, followers: p.followers,
        team: team ? team.name : null, season: p.season || null },
      balance: f.wallet ? f.wallet.balance : null,
      trust: f.trust,
      contract: f.careerContract || null,
      agent: f.agent ? f.agent.tier : null,
      coach: f.coach ? f.coach.tier : null,
      verdict: f.standing ? f.standing.verdict : null,
      drills: { owned: f.drillsOwned || [], week: week ? { kind: week.kind, done: !!week.done, grade: week.result ? week.result.grade : null } : null,
        recent: (f.drillLog || []).slice(-5).reverse() },
      unread: (f.inbox || []).filter(i => i && i.unread).length,
    };
  });
  return { host: c.host, members };
}

// --------------------------------------------------------------------------- friend
const client = {
  ws: null, ready: false, address: null, name: null, nextId: 1, waiting: new Map(),

  connect(address, user, pass) {
    return new Promise(resolve => {
      if (this.ws) this.leave();
      const WebSocket = require('ws');
      const url = 'ws://' + String(address).trim() + ':' + PORT;
      let ws;
      try { ws = new WebSocket(url, { handshakeTimeout: 8000, maxPayload: 64 * 1024 * 1024 }); } catch (e) {
        return resolve({ ok: false, error: 'Bad address: ' + e.message });
      }
      this.ws = ws; this.address = String(address).trim();
      let settled = false;
      const done = r => { if (!settled) { settled = true; resolve(r); } };
      ws.on('open', () => this.send({ t: 'login', user, pass, version: VERSION }));
      ws.on('error', e => {
        done({ ok: false, error: 'Could not reach ' + address + '. Check Hamachi is on, the host is hosting, and the address is right. (' + e.message + ')' });
      });
      ws.on('close', () => {
        done({ ok: false, error: 'The host closed the connection.' });
        if (this.ws !== ws) return; // an old connection
        const was = this.ready;
        this.reset();
        if (was) { refreshUi(); notifyUi({ type: 'left', reason: 'Disconnected from the host.' }); }
      });
      ws.on('message', data => {
        let msg;
        try { msg = unpack(data); } catch (_) { return; }
        if (this.ws !== ws) return;
        if (msg.t === 'login-fail') { done({ ok: false, error: msg.error }); this.leave(); }
        else if (msg.t === 'profile') { this.profileForm = msg.form; done({ ok: true, profile: msg.form, error: msg.error || null }); }
        else if (msg.t === 'login-ok') {
          this.ready = true; this.name = msg.name; this.profileForm = null;
          done({ ok: true, name: msg.name });
          refreshUi(); notifyUi();
        } else if (msg.t === 'res') {
          const w = this.waiting.get(msg.id);
          if (w) { this.waiting.delete(msg.id); clearTimeout(w.timer); msg.ok ? w.resolve(this.undelta(msg.value)) : w.reject(new Error(msg.error)); }
        } else if (msg.t === 'changed') refreshUi();
        else if (msg.t === 'bye') this.leave(msg.reason);
      });
    });
  },

  create(profile) {
    return new Promise(resolve => {
      const ws = this.ws;
      if (!ws) return resolve({ ok: false, error: 'Not connected.' });
      const handler = data => {
        let msg;
        try { msg = unpack(data); } catch (_) { return; }
        if (msg.t === 'login-ok') { ws.off('message', handler); resolve({ ok: true, name: msg.name }); }
        else if (msg.t === 'profile') { ws.off('message', handler); this.profileForm = msg.form; resolve({ ok: true, profile: msg.form, error: msg.error }); }
      };
      ws.on('message', handler);
      this.send({ t: 'create', profile });
    });
  },

  send(msg) { try { this.ws.send(pack(msg)); } catch (_) {} },

  // Training on the friend's own PC: the app's drill runs against a copy of their career, and the
  // finished drill is sent to the host, where it goes into the shared career.
  async startDrill(event, args) {
    let copy;
    try { copy = await this.request('call', 'coop:drill-state', []); } catch (e) {
      return { ...(await this.call('get-state', [])), ok: false, error: 'Could not get your career from the host: ' + e.message };
    }
    global.rlcCoopNoSave = true;
    hub.setState(copy);
    global.rlcCoopSession = session => {
      let result = null;
      try { result = hub.engine.applyDrillSession(hub.getState(), session); } catch (e) { log('local drill result failed', e.message); }
      this.request('call', 'coop:drill-session', [session]).then(() => refreshUi(), e => log('drill result not sent', e.message));
      return result;
    };
    let r;
    try { r = await raw.get('start-drill')(event, ...args); } catch (e) { r = { ok: false, error: e.message }; }
    const g = await this.call('get-state', []);
    return { ...r, ...g, ok: !!r && r.ok !== false, error: r && r.error };
  },

  // While a drill copy is loaded here, replies from the host carry this PC's drill status.
  localDrills(value) {
    if (!value || typeof value !== 'object' || !('career' in value)) return value;
    // the host's match is the host's: it doesn't put this PC on the match screen
    if (value.career && value.career.pendingMatch != null) {
      value = { ...value, career: { ...value.career, pendingMatch: null }, matchStatus: null, hostInMatch: true };
    }
    if (!global.rlcCoopNoSave) return value;
    try { return { ...value, drills: hub.snapshot().drills }; } catch (_) { return value; }
  },

  // The game's club picker, showing the host's league: its region and its clubs as they are now.
  async clubs(event, args) {
    const f = this.profileForm;
    const a = { ...(args[0] || {}), worldId: null, rosterYear: f.rosterYear || null };
    let res = null;
    try { res = await raw.get('list-clubs')(event, a); } catch (_) { res = null; }
    const regions = (res && res.regions) || [];
    const region = regions.find(r => r.id === f.region) || null;
    const preview = new Map();
    for (const r of regions) for (const c of r.clubs || []) preview.set(c.name, c);
    const clubs = f.teams.map(t => {
      const base = preview.get(t.name) || preview.get(t.origName) || {};
      const photos = new Map((base.players || []).map(p => [p.name, p]));
      return {
        ...base, name: t.name, logo: t.logo || base.logo || null, colors: t.colors || base.colors || null,
        abbrev: t.abbrev || base.abbrev || null, expectations: base.expectations || [], coopTeamId: t.id,
        players: t.players.map(p => ({ ...(photos.get(p.name) || {}), ...p })),
      };
    });
    const host = clubs.findIndex(c => c.coopTeamId === f.team);
    if (host > 0) clubs.unshift(...clubs.splice(host, 1));
    const one = { ...(region || { id: f.region, name: f.region || 'League' }), clubs };
    return { ...(res || {}), regions: [one], rosterYears: f.rosterYear ? [f.rosterYear] : (res && res.rosterYears) || [], rosterYear: f.rosterYear || (res && res.rosterYear) || null, worldNote: null };
  },

  // "Start the career" on a friend's new-career screen: make their player in the host's league.
  async startCareer(o) {
    const f = this.profileForm;
    const name = String(o.teamName || '').trim();
    const team = f.teams.find(t => t.name === name) || f.teams.find(t => t.origName === name);
    if (!team) return { ok: false, error: "Pick one of the clubs in the host's league." };
    const r = await this.create({ name: o.playerName || '', teamId: team.id, nation: o.playerNation || null, rating: o.playerRating == null ? null : o.playerRating });
    if (!r.ok || r.profile) return { ok: false, error: (r && r.error) || 'Could not create your player.' };
    return this.call('get-state', []);
  },

  request(t, ch, args) {
    return new Promise((resolve, reject) => {
      if (!this.ws || !this.ready) return reject(new Error('Not connected to the host.'));
      const id = this.nextId++;
      const timer = setTimeout(() => { this.waiting.delete(id); reject(new Error('The host did not answer.')); }, 60000);
      this.waiting.set(id, { resolve, reject, timer });
      this.send({ t, id, ch, args });
    });
  },
  async call(ch, args) {
    const value = await this.request('call', ch, args);
    if (ch === 'advance' && value && value.advance && value.advance.stopped === 'host-match') {
      notifyUi({ type: 'toast', text: 'The host has a match today. The days move on once they have played or simulated it.' });
    }
    return this.localDrills(value);
  },

  // Rebuild the full career from the parts that changed plus the ones kept from earlier replies.
  parts: {},
  undelta(value) {
    const d = value && value.career && value.career.__delta;
    if (!d) return value;
    for (const [k, v] of Object.entries(d.changed)) this.parts[k] = v;
    const career = {};
    for (const k of d.keys) career[k] = this.parts[k];
    return { ...value, career };
  },

  reset() {
    for (const w of this.waiting.values()) { clearTimeout(w.timer); w.reject(new Error('Disconnected from the host.')); }
    this.waiting.clear();
    this.ws = null; this.ready = false; this.name = null; this.parts = {}; this.profileForm = null;
    if (global.rlcCoopNoSave && hub) { hub.setState(null); global.rlcCoopNoSave = false; global.rlcCoopSession = null; }
  },

  leave(reason) {
    const ws = this.ws;
    const was = this.ready;
    this.reset();
    if (ws) { try { ws.close(); } catch (_) {} }
    if (was) { refreshUi(); notifyUi({ type: 'left', reason: reason || null }); }
  },
};

// --------------------------------------------------------------------------- start
function startCoop(h) {
  hub = h;
  const { app, ipcMain } = h;
  const logFile = path.join(app.getPath('userData'), 'coop.log');
  log = (...parts) => {
    const line = new Date().toISOString() + ' ' + parts.map(p => (typeof p === 'string' ? p : JSON.stringify(p))).join(' ');
    try { fs.appendFileSync(logFile, line + '\n'); } catch (_) {}
  };
  log('co-op module', VERSION, 'loaded,', raw.size, 'app requests hooked');

  // Each day also runs the personal daily steps (payday, drills, trust, ...) for the other co-op players.
  let inHook = false;
  if (h.engine.rlcSetDailyHook) {
    h.engine.rlcSetDailyHook((state, rand) => {
      const c = state.coop;
      if (!c || inHook) return;
      inHook = true;
      const active = c.active;
      try {
        for (const key of Object.keys(c.members)) {
          if (key === active) continue;
          swap.to(state, key);
          try { h.engine.rlcMemberDaily(state, rand); } catch (e) { log('daily for', key, 'failed', e.message); }
        }
      } finally {
        swap.to(state, active);
        inHook = false;
      }
    });
  }

  // Run `fn` with member `key`'s personal data in place, then switch back.
  const asMember = (state, key, fn) => {
    const active = state.coop.active;
    const was = inHook;
    inHook = true;
    try {
      swap.to(state, key);
      return fn();
    } catch (e) {
      log('co-op step for', key, 'failed', e.message);
      return null;
    } finally {
      swap.to(state, active);
      inHook = was;
    }
  };
  const others = state => Object.keys(state.coop.members).filter(k => k !== state.coop.active);
  const playerOf = (state, key) => h.engine.playerById(state, state.coop.members[key].playerId);

  // Other co-op players on `teamId` whose contract promises them a start get one.
  const addPromised = (state, teamId, lineup) => {
    const c = state.coop;
    const members = new Set(Object.values(c.members).map(m => m.playerId));
    const out = lineup.slice();
    for (const key of others(state)) {
      const id = c.members[key].playerId;
      const p = playerOf(state, key);
      const f = c.members[key].fields || {};
      const role = f.careerRole;
      if (!p || p.teamId !== teamId || out.includes(id)) continue;
      if (!role || role.role !== 'starter' || role.clubId !== teamId || state.season > role.season) continue;
      const lock = f.benchLock && f.benchLock.fixtureId != null ? h.engine.fixtureById(state, f.benchLock.fixtureId) : null;
      if ((lock && !lock.played) || !h.engine.rlcAvailable(state, id)) continue;
      for (let i = out.length - 1; i >= 0; i--) if (!members.has(out[i])) { out[i] = id; break; }
    }
    return out;
  };
  // Your own team's lineup (the active player's), with teammates' promises honoured.
  if (h.engine.rlcSetPromisedHook) {
    h.engine.rlcSetPromisedHook((state, lineup) => (state.coop && !inHook ? addPromised(state, state.userTeamId, lineup) : null));
  }

  // A co-op player on a rival team: that team's lineup is picked the way the game picks it for
  // your own career (honours their promised starting spot, bench locks...), not just by rating.
  if (h.engine.rlcSetLineupHook) {
    h.engine.rlcSetLineupHook((state, team) => {
      if (!state.coop || inHook) return null;
      const key = others(state).find(k => { const p = playerOf(state, k); return p && p.teamId === team.id; });
      if (!key) return null;
      const picked = asMember(state, key, () => addPromised(state, team.id, h.engine.rlcManagerPick(state)));
      return picked || null;
    });
  }

  // Matches count for every co-op player who is in them, not just the one who played or simulated.
  if (h.engine.rlcSetSeriesHook) {
    h.engine.rlcSetSeriesHook((state, fixture, rand, homeLine, awayLine) => {
      if (!state.coop || inHook) return;
      for (const key of others(state)) {
        const p = playerOf(state, key);
        if (!p || (p.teamId !== fixture.homeId && p.teamId !== fixture.awayId)) continue;
        asMember(state, key, () => h.engine.rlcMemberSeries(state, fixture, rand, homeLine, awayLine));
      }
    });
  }

  // Season end: everyone gets their review, contract decision, wage review and new objectives.
  if (h.engine.rlcSetSeasonHook) {
    let reviews = {};
    h.engine.rlcSetSeasonHook((state, step, player) => {
      if (!state.coop) return false;
      if (step === 'contract') {
        const key = others(state).find(k => state.coop.members[k].playerId === player.id);
        if (!key) return false;
        asMember(state, key, () => h.engine.rlcMemberContract(state, player));
        return true;
      }
      if (step === 'before') reviews = {};
      for (const key of others(state)) {
        asMember(state, key, () => {
          if (step === 'before') reviews[key] = h.engine.rlcMemberSeasonEnd(state);
          else if (step === 'wages') h.engine.rlcMemberWages(state);
          else if (step === 'after') h.engine.rlcMemberNewSeason(state, reviews[key]);
        });
      }
      return true;
    });
  }

  ipcMain.handle('coop:status', async () => {
    const state = h.getState();
    const base = { version: VERSION, port: PORT, addresses: lanAddresses() };
    if (client.ws && !client.ready && client.profileForm) return { ...base, role: 'creating', hostAddress: client.address, careerLoaded: !!state, members: [] };
    if (client.ready) {
      let v = { members: [] };
      try { v = await client.request('status'); } catch (_) {}
      return { ...base, role: 'friend', hostAddress: client.address, name: client.name, ...v };
    }
    const me = state && state.players ? h.engine.playerById(state, state.userPlayerId) : null;
    return {
      ...base,
      role: host.server ? 'host' : 'off',
      careerLoaded: !!state,
      playerCareer: !!state && h.engine.isPlayerCareer(state),
      coopCareer: !!(state && state.coop),
      hostName: state && state.coop ? state.coop.members[state.coop.host].name : null,
      player: me ? { id: me.id, name: me.name } : null,
      ...(state && state.coop ? view(state, state.coop.host) : { members: [] }),
    };
  });
  ipcMain.handle('coop:host', (e, a) => exclusive(() => host.start(a && a.user, a && a.pass)));
  ipcMain.handle('coop:stop', () => { host.stop('The host stopped hosting.'); return { ok: true }; });
  ipcMain.handle('coop:join', (e, a) => {
    if (host.server) return { ok: false, error: 'You are hosting. Stop hosting first.' };
    return client.connect(a && a.address, a && a.user, a && a.pass);
  });
  ipcMain.handle('coop:create', (e, a) => client.create(a || {}));
  ipcMain.handle('coop:leave', () => { client.leave(); return { ok: true }; });

  app.on('before-quit', () => { host.stop('The host closed RL Career Hub.'); client.leave(); });
}

module.exports = startCoop;
module.exports.early = early;
// for tests
module.exports._internals = { swap, host, client, view, raw, dispatch, PER_USER };
