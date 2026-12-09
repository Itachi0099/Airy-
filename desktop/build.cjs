'use strict';

const { execFileSync } = require('node:child_process');
const { mkdirSync } = require('node:fs');
const { join } = require('node:path');

const platform = process.platform;
if (platform !== 'darwin' && platform !== 'win32') {
  console.error('Build app capture on macOS with Xcode Command Line Tools or on Windows from a Visual Studio Developer Command Prompt.');
  process.exit(1);
}
if (process.argv[2] && process.argv[2] !== platform) {
  console.error('Build the selected desktop package on its target operating system.');
  process.exit(1);
}

const root = join(__dirname, '..');
const bin = join(__dirname, 'bin');
mkdirSync(bin, { recursive: true });
const helper = join(bin, platform === 'win32' ? 'airy-capture.exe' : 'airy-capture');
const run = (command, args) => execFileSync(command, args, { cwd: root, stdio: 'inherit' });

if (platform === 'darwin') {
  const arch = process.arch === 'arm64' ? 'arm64' : 'x86_64';
  run('xcrun', ['swiftc', '-parse-as-library', '-O', '-target', arch + '-apple-macos14.2',
    'desktop/native/capture.swift', '-o', helper]);
} else {
  run('cl.exe', ['/nologo', '/std:c++17', '/EHsc', '/O2', '/MT', '/Fe:' + helper,
    '/Fo:' + join(bin, 'capture.obj'), 'desktop/native/capture.cpp',
    '/link', 'Ole32.lib', 'Mmdevapi.lib', 'User32.lib']);
}
if (process.argv[2]) {
  import('@electron/packager').then(({ packager }) => packager({
    dir: root,
    name: 'Airy',
    platform,
    arch: process.arch,
    out: join(root, 'dist'),
    overwrite: true,
    extraResource: helper,
    ignore: /^\/desktop\/bin($|\/)/,
    ...(platform === 'darwin' ? {
      appBundleId: 'com.airy.visualstudio',
      extendInfo: join(__dirname, 'Info.plist')
    } : {})
  })).then(paths => console.log(paths.join('\n'))).catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}
