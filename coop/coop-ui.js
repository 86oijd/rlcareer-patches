'use strict';
// RL Career Hub co-op: UI side. A CO-OP tab after SETUP (and a small button on the main menu,
// where there are no tabs, so friends can join). window.rlcCoop comes from the preload hook.
(function () {
  if (!window.rlcCoop) return;

  let open = false;
  let pickChoices = null; // teammates offered after a first login
  let message = null;     // { kind: 'error'|'ok', text }
  let busy = false;

  const page = document.createElement('div');
  page.className = 'coop-page hidden';
  document.body.appendChild(page);

  const fab = document.createElement('button');
  fab.className = 'coop-fab hidden';
  fab.textContent = 'Co-op';
  fab.addEventListener('click', () => (open ? close() : show()));
  document.body.appendChild(fab);

  const store = {
    get(k) { try { return localStorage.getItem('rlcCoop.' + k) || ''; } catch (_) { return ''; } },
    set(k, v) { try { localStorage.setItem('rlcCoop.' + k, v); } catch (_) {} },
  };

  function setupTab() { return document.querySelector('[data-action="tab"][data-tab="setup"]'); }

  function ensureTab() {
    const setup = setupTab();
    fab.classList.toggle('hidden', !!setup);
    page.classList.toggle('coop-overlay', !setup);
    if (!setup) { if (open) place(); return; }
    let tab = setup.parentNode.querySelector('.coop-tab');
    if (!tab) {
      tab = setup.cloneNode(false);           // same look as the app's own tabs
      tab.removeAttribute('data-action');     // the app must not handle it
      tab.removeAttribute('data-tab');
      tab.classList.remove('active');
      tab.classList.add('coop-tab');
      tab.textContent = 'Co-op';
      tab.addEventListener('click', e => { e.stopPropagation(); open ? close() : show(); });
      setup.after(tab);
    }
    if (open) {
      tab.parentNode.querySelectorAll('[data-action="tab"].active').forEach(b => b.classList.remove('active'));
      tab.classList.add('active');
      place();
    } else {
      tab.classList.remove('active');
    }
  }

  // With tabs: the page covers the content area under the tab bar. Without: a centred panel.
  function place() {
    const tab = document.querySelector('.coop-tab');
    if (!tab) { page.style.top = page.style.left = page.style.right = page.style.bottom = ''; return; }
    const bar = tab.parentNode.getBoundingClientRect();
    page.style.top = (bar.bottom + 14) + 'px';
    page.style.left = bar.left + 'px';
    page.style.right = Math.max(16, bar.left) + 'px';
    page.style.bottom = '16px';
  }

  function show() { open = true; page.classList.remove('hidden'); ensureTab(); render(); }
  function close() {
    open = false; page.classList.add('hidden');
    const tab = document.querySelector('.coop-tab');
    if (tab) tab.classList.remove('active');
  }

  document.addEventListener('click', e => {
    if (open && e.target.closest && e.target.closest('[data-action="tab"]')) close();
  }, true);
  document.addEventListener('keydown', e => { if (open && e.key === 'Escape') close(); });
  window.addEventListener('resize', () => { if (open) place(); });
  new MutationObserver(ensureTab).observe(document.getElementById('app') || document.body, { childList: true, subtree: true });
  ensureTab();

  window.rlcCoop.on(d => {
    if (d && d.type === 'left' && d.reason) message = { kind: 'error', text: d.reason };
    if (open) render();
  });

  // ------------------------------------------------------------------ small DOM helpers
  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function card(title, ...children) {
    const c = el('section', 'coop-card');
    c.append(el('h2', null, title), ...children.filter(Boolean));
    return c;
  }
  function field(label, name, type, value) {
    const wrap = el('label', 'coop-field');
    const input = el('input');
    input.name = name; input.type = type || 'text'; input.value = value || '';
    input.autocomplete = 'off'; input.spellcheck = false;
    wrap.append(el('span', null, label), input);
    return wrap;
  }
  function button(text, onClick, secondary) {
    const b = el('button', 'coop-btn' + (secondary ? ' secondary' : ''), text);
    b.disabled = busy;
    b.addEventListener('click', onClick);
    return b;
  }
  function form(onSubmit, ...children) {
    const f = el('form', 'coop-form');
    f.append(...children);
    f.addEventListener('submit', e => { e.preventDefault(); onSubmit(Object.fromEntries(new FormData(f))); });
    return f;
  }
  function row(label, value) {
    const r = el('div', 'coop-row');
    r.append(el('span', null, label), el('b', null, value == null || value === '' ? '-' : String(value)));
    return r;
  }
  const money = n => (n == null ? null : '$' + Math.round(n).toLocaleString());
  const title = s => String(s || '').replace(/(^|[-_ ])(\w)/g, (m, a, b) => (a ? ' ' : '') + b.toUpperCase());

  async function act(fn) {
    busy = true; message = null; render(true);
    try {
      const r = await fn();
      if (r && r.pick) { pickChoices = r.pick; if (r.error) message = { kind: 'error', text: r.error }; }
      else if (r && r.ok === false) message = { kind: 'error', text: r.error || 'That did not work.' };
      else pickChoices = null;
    } catch (e) {
      message = { kind: 'error', text: String(e && e.message || e) };
    }
    busy = false;
    render();
  }

  // ------------------------------------------------------------------ page
  let renderSeq = 0;
  async function render(quick) {
    const seq = ++renderSeq;
    let s;
    try { s = await window.rlcCoop.call('status'); } catch (e) { s = { error: String(e) }; }
    if (seq !== renderSeq) return;
    page.innerHTML = '';
    if (s.error) { page.append(card('Online co-op', el('p', null, 'Co-op could not start: ' + s.error))); return; }

    if (message) page.append(el('div', 'coop-msg ' + message.kind, message.text));
    page.append(connectionCard(s));
    if (s.members && s.members.length) page.append(...s.members.map(memberCard));
    else page.append(card('Teammates', el('p', 'coop-muted', 'Up to 3 players share one career, each playing their own player on the same team. Wages, transfers, drills, social media and contracts are separate for each player.')));
    page.append(el('div', 'coop-version', 'Co-op v' + s.version));
  }

  function connectionCard(s) {
    if (pickChoices) {
      return card('Pick your player',
        el('p', null, 'You take over one of these teammates. Your own career starts now: your wallet, contract, drills and inbox are yours.'),
        ...pickChoices.map(p => button(p.name + '  ·  ' + p.rating + ' rated, age ' + p.age,
          () => act(() => window.rlcCoop.call('pick', { playerId: p.id })))),
        button('Cancel', () => { pickChoices = null; act(() => window.rlcCoop.call('leave')); }, true));
    }

    if (s.role === 'friend') {
      return card('Connected',
        el('p', null, 'You are in the shared career as ' + s.name + ', hosted at ' + s.hostAddress + '.'),
        el('p', 'coop-muted', 'Everything you do is saved on the host\'s PC. Playing matches and drills in Rocket League is host-only for now; simulate them instead.'),
        button('Leave co-op', () => act(() => window.rlcCoop.call('leave')), true));
    }

    if (s.role === 'host') {
      const ham = (s.addresses || []).filter(a => a.hamachi);
      const list = ham.length ? ham : s.addresses || [];
      return card('Hosting',
        el('p', null, 'Friends join with this address in their CO-OP tab:'),
        ...list.map(a => el('div', 'coop-address', a.address + (a.hamachi ? '' : '  (' + a.name + ')'))),
        ham.length ? null : el('p', 'coop-msg error', 'No Hamachi address found. Turn Hamachi on and join your network.'),
        el('p', 'coop-muted', 'Keep RL Career Hub open while your friends play. The first time, Windows may ask to allow RL Career Hub through the firewall: allow it.'),
        button('Stop hosting', () => act(() => window.rlcCoop.call('stop')), true));
    }

    // not connected
    const parts = [];
    if (s.careerLoaded && s.playerCareer) {
      parts.push(el('h3', null, 'Host this career'));
      parts.push(form(v => act(() => window.rlcCoop.call('host', { user: v.user, pass: v.pass })),
        el('p', 'coop-muted', s.coopCareer
          ? 'This career is set up for co-op. Sign in as ' + s.hostName + ' to host it.'
          : 'Pick a username and password for yourself. Your career and save stay on this PC.'),
        field('Username', 'user', 'text', s.hostName || store.get('user') || (s.player && s.player.name)),
        field('Password', 'pass', 'password'),
        el('button', 'coop-btn', 'Host')));
    } else if (s.careerLoaded) {
      parts.push(el('p', 'coop-muted', 'Co-op needs a player career. Load one to host it.'));
    } else {
      parts.push(el('p', 'coop-muted', 'To host, load your player career first. To join a friend, sign in below.'));
    }
    parts.push(el('h3', null, 'Join a friend'));
    parts.push(form(v => {
      store.set('address', v.address); store.set('user', v.user);
      return act(() => window.rlcCoop.call('join', { address: v.address, user: v.user, pass: v.pass }));
    },
      el('p', 'coop-muted', 'Use the host\'s Hamachi address. New here? Pick any username and password: they become yours for this career.'),
      field('Host address', 'address', 'text', store.get('address')),
      field('Username', 'user', 'text', store.get('user')),
      field('Password', 'pass', 'password'),
      el('button', 'coop-btn', 'Join')));
    return card('Online co-op', ...parts);
  }

  function memberCard(m) {
    const p = m.player || {};
    const season = p.season || {};
    const tags = [m.host ? 'Host' : null, m.you ? 'You' : null, m.online ? 'Online' : 'Offline'].filter(Boolean).join(' · ');
    const c = card(m.name,
      el('div', 'coop-tags' + (m.online ? ' on' : ''), tags),
      row('Player', p.name + (p.team ? ' (' + p.team + ')' : '')),
      row('Rating', p.rating),
      row('Age', p.age),
      row('Form', p.form),
      row('Wage', money(p.wage) && money(p.wage) + ' / month'),
      row('Money', money(m.balance)),
      row('Manager\'s trust', m.trust != null ? Math.round(m.trust) + ' / 100' : null),
      row('Standing', m.verdict && title(m.verdict)),
      row('Agent', m.agent && title(m.agent)),
      row('Coach', m.coach && title(m.coach)),
      row('Followers', p.followers != null ? Number(p.followers).toLocaleString() : null),
      row('Season', season.played != null
        ? (season.played || 0) + ' played · ' + (season.goals || 0) + ' goals · ' + (season.assists || 0) + ' assists · ' + (season.mvps || 0) + ' MVPs'
        : null),
      row('This week', m.drills.week ? title(m.drills.week.kind) + (m.drills.week.done ? ' · done' + (m.drills.week.grade ? ' (' + m.drills.week.grade + ')' : '') : ' · not done') : 'No drill yet'),
      row('Drills owned', m.drills.owned.map(title).join(', ')),
      row('Recent grades', m.drills.recent.map(d => d.grade + (d.simulated ? '*' : '')).join(' ') || null),
      row('Unread inbox', m.unread),
    );
    return c;
  }
})();
