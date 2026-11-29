'use strict';
// RL Career Hub co-op: UI side. Adds a CO-OP tab after SETUP; window.rlcCoop comes from the preload hook.
// The app redraws its tab bar often, so the tab is re-added whenever it goes missing.
(function () {
  if (!window.rlcCoop) return;

  let open = false;
  const page = document.createElement('div');
  page.className = 'coop-page hidden';
  document.body.appendChild(page);

  function setupTab() { return document.querySelector('[data-action="tab"][data-tab="setup"]'); }

  function ensureTab() {
    const setup = setupTab();
    if (!setup) { if (open) close(); return; }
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

  // The page covers the content area under the tab bar.
  function place() {
    const tab = document.querySelector('.coop-tab');
    if (!tab) return;
    const bar = tab.parentNode.getBoundingClientRect();
    const top = bar.bottom + 14;
    page.style.top = top + 'px';
    page.style.left = bar.left + 'px';
    page.style.right = Math.max(16, window.innerWidth - document.documentElement.clientWidth + bar.left) + 'px';
    page.style.bottom = '16px';
  }

  function show() { open = true; page.classList.remove('hidden'); ensureTab(); render(); }
  function close() {
    open = false; page.classList.add('hidden');
    const tab = document.querySelector('.coop-tab');
    if (tab) tab.classList.remove('active');
  }

  // Any real tab closes the co-op page (the app then redraws with its own tab active).
  document.addEventListener('click', e => {
    if (open && e.target.closest && e.target.closest('[data-action="tab"]')) close();
  }, true);
  document.addEventListener('keydown', e => { if (open && e.key === 'Escape') close(); });
  window.addEventListener('resize', () => { if (open) place(); });
  new MutationObserver(ensureTab).observe(document.getElementById('app') || document.body,
    { childList: true, subtree: true });
  ensureTab();

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function card(title, ...children) {
    const c = el('section', 'coop-card');
    c.append(el('h2', null, title), ...children);
    return c;
  }

  async function render() {
    let status;
    try { status = await window.rlcCoop.call('status'); } catch (e) { status = { error: String(e) }; }
    page.innerHTML = '';
    if (status.error) {
      page.append(card('Online co-op', el('p', null, 'Co-op could not start: ' + status.error)));
      return;
    }
    const me = status.player;
    page.append(
      card('Account',
        el('p', null, 'Sign in with a username and password to host or join a shared career. No port forwarding needed.'),
        el('p', 'coop-muted', 'Coming next: sign-in is being built.')),
      card('Shared career',
        el('p', null, status.careerLoaded
          ? 'Loaded career: ' + (me ? me.name + ' (player career)' : 'manager career') + '.'
          : 'Load a career to share it.'),
        el('p', 'coop-muted', 'Up to 3 players on one team. Wages, transfers, drills and socials stay separate for each player.')),
      card('Teammates',
        el('p', 'coop-muted', 'Your co-op teammates and their full stats will show here once they join.')),
    );
    page.append(el('div', 'coop-version', 'Co-op v' + status.version));
  }
})();
