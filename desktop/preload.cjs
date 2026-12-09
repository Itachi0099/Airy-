'use strict';

const { contextBridge, ipcRenderer } = require('electron');

function listen(channel, callback) {
  const handler = (_event, token, data) => callback(token, data);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

contextBridge.exposeInMainWorld('airyDesktop', Object.freeze({
  capturePlayback: process.argv.includes('--airy-system-audio'),
  appCapture: process.argv.includes('--airy-app-audio') ? {
    list: () => ipcRenderer.invoke('app-audio:list'),
    start: (pid, token) => ipcRenderer.invoke('app-audio:start', pid, token),
    stop: token => ipcRenderer.invoke('app-audio:stop', token),
    onData: callback => listen('app-audio:pcm', callback),
    onEnd: callback => listen('app-audio:ended', callback)
  } : null
}));
