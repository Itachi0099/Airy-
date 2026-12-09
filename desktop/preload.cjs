'use strict';

const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('airyDesktop', Object.freeze({
  capturePlayback: process.argv.includes('--airy-system-audio')
}));
