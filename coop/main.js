'use strict';
// RL Career Hub co-op: main-process side. Loaded from the end of the app's main.js with
// accessors to the live career, so it can read and change it like the app itself does.
const fs = require('fs');
const path = require('path');

const VERSION = '0.1.0';

module.exports = function startCoop(hub) {
  const { app, ipcMain } = hub;
  const logFile = path.join(app.getPath('userData'), 'coop.log');
  const log = (...parts) => {
    const line = new Date().toISOString() + ' ' + parts.map(p => (typeof p === 'string' ? p : JSON.stringify(p))).join(' ');
    try { fs.appendFileSync(logFile, line + '\n'); } catch (_) {}
  };

  log('co-op module', VERSION, 'loaded');

  // Basic health check used by the UI: proves main.js, preload and renderer hooks all work.
  ipcMain.handle('coop:status', () => {
    const state = hub.getState();
    const me = state && state.players ? state.players.find(p => p.id === state.userPlayerId) : null;
    return {
      version: VERSION,
      careerLoaded: !!state,
      mode: state ? state.mode || null : null,
      player: me ? { id: me.id, name: me.name, teamId: me.teamId } : null,
    };
  });
};
