'use strict';

const { app, BrowserWindow, desktopCapturer, ipcMain } = require('electron');
const { release } = require('node:os');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');

const { registerAppCapture } = require('./app-capture.cjs');

const studioPath = join(__dirname, '..', 'index.html');
const studioURL = pathToFileURL(studioPath).href;
const [kernelMajor, kernelMinor] = release().split('.').map(Number);
const supportsLoopback = process.platform === 'win32' ||
  (process.platform === 'darwin' && (kernelMajor > 23 || (kernelMajor === 23 && kernelMinor >= 2)));

const supportsAppCapture = supportsLoopback &&
  (process.platform !== 'win32' || Number(release().split('.')[2]) >= 20348);
let studioContents;
const appCapture = registerAppCapture(ipcMain, () => studioContents, studioURL, supportsAppCapture);

function openStudio() {
  const window = new BrowserWindow({
    width: 1280,
    height: 900,
    minWidth: 360,
    minHeight: 590,
    backgroundColor: '#0a0b10',
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      additionalArguments: [
        ...(supportsLoopback ? ['--airy-system-audio'] : []),
        ...(appCapture.available ? ['--airy-app-audio'] : [])
      ],
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  const contents = window.webContents;
  studioContents = contents;
  contents.once('destroyed', () => {
    if (studioContents !== contents) return;
    appCapture.stop();
    studioContents = undefined;
  });
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', (event, url) => {
    if (url !== studioURL) event.preventDefault();
  });
  const access = (requester, permission) => requester === contents && contents.getURL() === studioURL &&
    (permission === 'media' || (permission === 'display-capture' && supportsLoopback));
  contents.session.setPermissionRequestHandler((requester, permission, done, details) => {
    const microphoneOnly = permission !== 'media' || details.mediaTypes?.every(type => type === 'audio');
    done(Boolean(microphoneOnly && details.isMainFrame && access(requester, permission)));
  });
  contents.session.setDisplayMediaRequestHandler(async (request, done) => {
    const approved = supportsLoopback && request.frame === contents.mainFrame &&
      request.frame?.url === studioURL && request.userGesture && request.audioRequested && request.videoRequested;
    if (!approved) {
      done(null);
      return;
    }
    let source;
    try {
      [source] = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: 0, height: 0 }
      });
    } catch {
      // Missing permissions or a disconnected display can prevent enumeration.
    }
    if (!source || contents.isDestroyed() || request.frame?.url !== studioURL) {
      done(null);
      return;
    }
    done({ video: source, audio: 'loopback' });
  });

  window.loadFile(studioPath);
}

app.whenReady().then(() => {
  openStudio();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) openStudio();
  });
});
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
