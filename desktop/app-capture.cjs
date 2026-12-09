'use strict';

const { execFile, spawn } = require('node:child_process');
const { existsSync } = require('node:fs');
const { join } = require('node:path');
const { promisify } = require('node:util');

const extension = process.platform === 'win32' ? '.exe' : '';
const helperName = 'airy-capture' + extension;
const packagedHelper = join(process.resourcesPath, helperName);
const developmentHelper = join(__dirname, 'bin', helperName);
const helper = existsSync(packagedHelper) ? packagedHelper : developmentHelper;

function registerAppCapture(ipc, getContents, studioURL, supported) {
  let active;
  let listed = new Set();
  const available = supported && existsSync(helper);
  const trusted = event => available && event.sender === getContents() &&
    event.senderFrame === event.sender.mainFrame && event.senderFrame.url === studioURL;
  const stop = () => {
    const capture = active;
    active = undefined;
    if (capture) {
      capture.child.stdin.end();
      capture.child.kill();
    }
  };

  ipc.handle('app-audio:list', async event => {
    if (!trusted(event)) return [];
    const { stdout } = await promisify(execFile)(helper, ['list'], { windowsHide: true, timeout: 6000 });
    const apps = stdout.split(/\r?\n/).map(line => {
      const [id, ...name] = line.split('\t');
      return { pid: Number(id), name: name.join(' ').trim().replace(/\.exe$/i, '') };
    }).filter(app => Number.isSafeInteger(app.pid) && app.pid > 0 && app.name && app.pid !== process.pid);
    const distinct = [...new Map(apps.map(app => [app.pid, app])).values()];
    listed = new Set(distinct.map(app => app.pid));
    return distinct.sort((a, b) => a.name.localeCompare(b.name));
  });

  ipc.handle('app-audio:start', (event, pid, token) => {
    if (!trusted(event) || !listed.has(pid) || !Number.isSafeInteger(token)) return 0;
    stop();
    const child = spawn(helper, ['capture', String(pid)], { windowsHide: true });
    const capture = { child, token };
    active = capture;
    child.stdin.on('error', () => {});
    const send = (channel, data) => {
      if (active === capture && !event.sender.isDestroyed()) event.sender.send(channel, token, data);
    };
    let pending = Buffer.alloc(0);
    child.stdout.on('data', data => {
      const bytes = Buffer.concat([pending, data]);
      const length = bytes.length - bytes.length % 4;
      pending = bytes.subarray(length);
      if (length) send('app-audio:pcm', bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + length));
    });
    return new Promise(resolve => {
      let response = '';
      const ready = rate => {
        clearTimeout(timeout);
        resolve(rate);
      };
      const timeout = setTimeout(() => {
        if (active === capture) stop();
        ready(0);
      }, 12000);
      child.stderr.on('data', data => {
        response = (response + data.toString()).slice(-2048);
        const match = response.match(/READY (44100|48000)\r?\n/);
        if (match) ready(Number(match[1]));
      });
      const ended = () => {
        ready(0);
        send('app-audio:ended');
        if (active === capture) active = undefined;
      };
      child.once('error', ended);
      child.once('exit', ended);
    });
  });

  ipc.handle('app-audio:stop', (event, token) => {
    if (trusted(event) && active?.token === token) stop();
  });
  return { available, stop };
}

module.exports = { registerAppCapture };
