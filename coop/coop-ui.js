'use strict';
// RL Career Hub co-op: UI side. window.rlcCoop comes from the preload hook.
//  - Setup screen (main menu and the SETUP tab): an "Online co-op" section to host, join or leave.
//  - In a career: a CO-OP tab after SETUP showing every co-op player.
// The app redraws its screens often, so both are re-added whenever they go missing.
(function () {
  if (!window.rlcCoop) return;

  let message = null;     // { kind: 'error'|'ok', text }
  let busy = false;
  let status = null;      // last coop:status

  const store = {
    get(k) { try { return localStorage.getItem('rlcCoop.' + k) || ''; } catch (_) { return ''; } },
    set(k, v) { try { localStorage.setItem('rlcCoop.' + k, v); } catch (_) {} },
  };

  // ------------------------------------------------------------------ small DOM helpers
  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function field(label, name, type, value) {
    const wrap = el('label', 'field coop-field');
    const input = el('input');
    input.name = name; input.type = type || 'text'; input.value = value || '';
    input.autocomplete = 'off'; input.spellcheck = false;
    wrap.append(el('span', null, label), input);
    return wrap;
  }
  function button(text, onClick, kind) {
    const b = el('button', 'btn ' + (kind || 'primary'), text);
    b.type = 'button';
    b.disabled = busy;
    b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); onClick(); });
    return b;
  }
  function form(onSubmit, submitText, ...fields) {
    const f = el('form', 'coop-form');
    const go = el('button', 'btn primary', submitText);
    go.type = 'submit'; go.disabled = busy;
    const row = el('div', 'coop-fields');
    row.append(...fields);
    f.append(row, go);
    f.addEventListener('submit', e => { e.preventDefault(); e.stopPropagation(); onSubmit(Object.fromEntries(new FormData(f))); });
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
    busy = true; message = null; renderAll();
    try {
      const r = await fn();
      if (r && r.profile) { if (r.error) message = { kind: 'error', text: r.error }; else openCreator(r.profile); }
      else if (r && r.ok === false) message = { kind: 'error', text: r.error || 'That did not work.' };
      else {
        if (r && r.copied) message = { kind: 'ok', text: 'Co-op now runs in its own save, "' + r.copied + '". Your solo save is untouched; load it any time to play alone.' };
      }
    } catch (e) {
      message = { kind: 'error', text: String(e && e.message || e) };
    }
    busy = false;
    await refresh();
  }

  // Open the game's own new-career screens in player mode (they show the host's league while
  // a friend is making a player; "Start the career" makes the player on the host's PC).
  let creatorYear = null;
  async function openCreator(form) {
    if (form) creatorYear = form.rosterYear || null;
    const now = await window.rlcCoop.call('status');
    document.body.classList.add('rlc-coop-create');
    const press = async data => {
      const b = document.createElement('button');
      b.hidden = true;
      for (const [k, v] of Object.entries(data)) b.dataset[k] = v;
      document.body.append(b);
      b.click();
      b.remove();
      await new Promise(r => setTimeout(r, 60));
    };
    // joining from inside your own career: leave it first (it is saved), or the screens stay hidden
    if (now && now.careerLoaded) {
      await press({ action: 'close-career', to: 'main' });
      for (let i = 0; i < 50; i++) {
        await new Promise(r => setTimeout(r, 100));
        const s = await window.rlcCoop.call('status');
        if (!s.careerLoaded) break;
      }
      await new Promise(r => setTimeout(r, 400));
    }
    await press({ action: 'tab', tab: 'home' });
    await press({ action: 'pre-door' });
    await press({ action: 'pre-new' });
    // a roster-year pick always reloads the club list, so it comes from the host's league
    await press({ action: 'w-year', year: String(creatorYear || '') });
    await press({ action: 'pre-mode', mode: 'player' });
  }

  async function refresh() {
    try { status = await window.rlcCoop.call('status'); } catch (e) { status = { error: String(e) }; }
    document.body.classList.toggle('rlc-coop-create', !!status && status.role === 'creating');
    renderAll();
  }

  // ------------------------------------------------------------------ Setup screen section
  const section = el('section', 'doc-section coop-setup');
  // keep the app's keyboard shortcuts out of our text boxes
  section.addEventListener('keydown', e => e.stopPropagation());

  function ensureSetupSection() {
    const body = document.querySelector('.doc-card > .card-b');
    if (!body) return false;
    if (section.parentNode !== body) {
      body.insertBefore(section, body.querySelector('.doc-section') || body.firstChild);
      refresh();
    }
    return true;
  }

  function renderSetup() {
    section.innerHTML = '';
    section.append(el('h2', 'doc-section-title', 'Online co-op'));
    const s = status;
    if (!s) { section.append(el('p', 'doc-intro', 'Loading…')); return; }
    if (s.error) { section.append(el('p', 'doc-intro', 'Co-op could not start: ' + s.error)); return; }
    if (message) section.append(el('div', 'coop-msg ' + message.kind, message.text));

    if (s.role === 'creating') {
      section.append(el('h3', 'coop-sub', 'Make your player'));
      section.append(el('p', 'doc-intro', "Connected to " + s.hostAddress + ". Make your player on the new-career screen, just like starting a player career: pick a club in the host's league, your name, country and starting rating, then Start the career."));
      const r = el('div', 'btnrow coop-actions');
      r.append(button('Make my player', () => openCreator()));
      r.append(button('Cancel', () => act(() => window.rlcCoop.call('leave')), 'ghost'));
      section.append(r);
      return;
    }

    if (s.role === 'friend') {
      section.append(
        el('p', 'doc-intro', 'Connected to ' + s.hostAddress + ' as ' + s.name + '. Everything you do is saved on the host\'s PC. Drills run in Rocket League on your own PC. Playing matches in Rocket League is host-only for now; simulate them instead.'));
      const r = el('div', 'btnrow coop-actions');
      r.append(button('Leave co-op', () => act(() => window.rlcCoop.call('leave')), 'ghost'));
      section.append(r);
      return;
    }

    if (s.role === 'host') {
      const ham = (s.addresses || []).filter(a => a.hamachi);
      section.append(el('p', 'doc-intro', 'Hosting. Friends join with this address in their Setup screen:'));
      for (const a of (ham.length ? ham : s.addresses || [])) section.append(el('div', 'coop-address', a.address + (a.hamachi ? '' : '  (' + a.name + ')')));
      if (!ham.length) section.append(el('div', 'coop-msg error', 'No Hamachi address found. Turn Hamachi on and join your network.'));
      section.append(el('p', 'doc-intro', 'Keep RL Career Hub open while your friends play. The first time, Windows may ask to allow RL Career Hub through the firewall: allow it.'));
      const r = el('div', 'btnrow coop-actions');
      r.append(button('Stop hosting', () => act(() => window.rlcCoop.call('stop')), 'ghost'));
      section.append(r);
      return;
    }

    // not connected: host (when a player career is loaded) and join
    section.append(el('p', 'doc-intro', 'Play one career with up to 2 friends over Hamachi. Each of you is your own player, on the same team or rival teams, with your own wallet, wages, contract, drills and inbox.'));
    if (s.careerLoaded && s.playerCareer) {
      section.append(el('h3', 'coop-sub', 'Host this career'));
      section.append(el('p', 'doc-intro', s.coopCareer
        ? 'This career is set up for co-op. Sign in as ' + s.hostName + ' to host it.'
        : 'Choose a username and password for yourself. Hosting makes a separate co-op copy of this career; your solo save stays as it is. The co-op save lives on this PC.'));
      section.append(form(v => act(() => window.rlcCoop.call('host', { user: v.user, pass: v.pass })), 'Host',
        field('Username', 'user', 'text', s.hostName || store.get('user') || (s.player && s.player.name)),
        field('Password', 'pass', 'password')));
    } else if (s.careerLoaded) {
      section.append(el('p', 'doc-intro', 'To host, load a player career.'));
    }
    section.append(el('h3', 'coop-sub', 'Join a friend'));
    section.append(el('p', 'doc-intro', 'Use the host\'s Hamachi address. First time? Pick any username and password: they become yours for that career, and you make your own player.'));
    section.append(form(v => {
      store.set('address', v.address); store.set('user', v.user);
      return act(() => window.rlcCoop.call('join', { address: v.address, user: v.user, pass: v.pass }));
    }, 'Join',
      field('Host address', 'address', 'text', store.get('address')),
      field('Username', 'user', 'text', store.get('user')),
      field('Password', 'pass', 'password')));
  }

  // ------------------------------------------------------------------ CO-OP tab (in a career)
  let tabOpen = false;
  const page = el('div', 'coop-page hidden');
  document.body.appendChild(page);

  function ensureTab() {
    // the career's tab bar only (the main menu has a lone "Setup" button built the same way)
    const setup = [...document.querySelectorAll('[data-action="tab"][data-tab="setup"]')]
      .find(b => b.parentNode && b.parentNode.querySelectorAll('[data-action="tab"]').length >= 4);
    if (!setup) { if (tabOpen) closeTab(); return; }
    let tab = setup.parentNode.querySelector('.coop-tab');
    if (!tab) {
      tab = setup.cloneNode(false);           // same look as the app's own tabs
      tab.removeAttribute('data-action');     // the app must not handle it
      tab.removeAttribute('data-tab');
      tab.classList.remove('active');
      tab.classList.add('coop-tab');
      tab.textContent = 'Co-op';
      tab.addEventListener('click', e => { e.stopPropagation(); tabOpen ? closeTab() : openTab(); });
      setup.after(tab);
    }
    if (tabOpen) {
      tab.parentNode.querySelectorAll('[data-action="tab"].active').forEach(b => b.classList.remove('active'));
      tab.classList.add('active');
      place();
    } else {
      tab.classList.remove('active');
    }
  }
  function place() {
    const tab = document.querySelector('.coop-tab');
    if (!tab) return;
    const bar = tab.parentNode.getBoundingClientRect();
    page.style.top = (bar.bottom + 14) + 'px';
    page.style.left = bar.left + 'px';
    page.style.right = Math.max(16, bar.left) + 'px';
    page.style.bottom = '16px';
  }
  function openTab() { tabOpen = true; page.classList.remove('hidden'); ensureTab(); refresh(); }
  function closeTab() {
    tabOpen = false; page.classList.add('hidden');
    const tab = document.querySelector('.coop-tab');
    if (tab) tab.classList.remove('active');
  }

  function renderTab() {
    if (!tabOpen) return;
    page.innerHTML = '';
    const s = status;
    if (!s) return;
    const members = s.members || [];
    const head = el('div', 'coop-head');
    head.append(el('p', null, s.role === 'host' ? 'You are hosting this career.'
      : s.role === 'friend' ? 'Connected to ' + s.hostAddress + ' as ' + s.name + '.'
      : members.length ? 'Co-op career. Host it from the Setup tab so your friends can join.'
      : 'This is a solo career. To play it with friends, host it from the Setup tab.'));
    page.append(head);
    if (members.length) page.append(...members.map(memberCard));
  }

  function memberCard(m) {
    const p = m.player || {};
    const season = p.season || {};
    const c = el('section', 'coop-card');
    c.append(el('h2', null, m.name),
      el('div', 'coop-tags' + (m.online ? ' on' : ''), [m.host ? 'Host' : null, m.you ? 'You' : null, m.online ? 'Online' : 'Offline'].filter(Boolean).join(' · ')),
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
      row('Unread inbox', m.unread));
    return c;
  }

  // ------------------------------------------------------------------ wiring
  function renderAll() { renderSetup(); renderTab(); }

  document.addEventListener('click', e => {
    if (tabOpen && e.target.closest && e.target.closest('[data-action="tab"]')) closeTab();
  }, true);
  document.addEventListener('keydown', e => { if (tabOpen && e.key === 'Escape') closeTab(); });
  window.addEventListener('resize', () => { if (tabOpen) place(); });
  new MutationObserver(() => { ensureSetupSection(); ensureTab(); })
    .observe(document.getElementById('app') || document.body, { childList: true, subtree: true });
  ensureSetupSection(); ensureTab();

  // A short note over whatever screen is open.
  let toastTimer = null;
  function toast(text) {
    let t = document.querySelector('.coop-toast');
    if (!t) { t = el('div', 'coop-toast'); t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.textContent = text;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.remove(), 6000);
  }

  window.rlcCoop.on(d => {
    if (d && d.type === 'toast') return toast(d.text);
    if (d && d.type === 'left' && d.reason) message = { kind: 'error', text: d.reason };
    refresh();
  });
})();
