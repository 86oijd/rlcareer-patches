'use strict';
// RL Career Hub co-op: UI side. Adds a small "Co-op" button; window.rlcCoop comes from the preload hook.
(function () {
  if (!window.rlcCoop) return;

  const button = document.createElement('button');
  button.className = 'coop-fab';
  button.textContent = 'Co-op';
  document.body.appendChild(button);

  const panel = document.createElement('div');
  panel.className = 'coop-panel hidden';
  document.body.appendChild(panel);

  async function render() {
    let status;
    try { status = await window.rlcCoop.call('status'); } catch (e) { status = { error: String(e) }; }
    panel.innerHTML = '';
    const title = document.createElement('h3');
    title.textContent = 'Online co-op';
    const body = document.createElement('p');
    if (status.error) body.textContent = 'Co-op could not start: ' + status.error;
    else if (!status.careerLoaded) body.textContent = 'Load a career to use co-op.';
    else body.textContent = 'Co-op v' + status.version + ' is installed. Career player: ' +
      (status.player ? status.player.name : 'none (manager career)') + '. Sign-in is coming next.';
    panel.append(title, body);
  }

  button.addEventListener('click', () => {
    panel.classList.toggle('hidden');
    if (!panel.classList.contains('hidden')) render();
  });
})();
