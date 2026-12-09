# Airy

Airy turns music into interactive visuals. The browser version supports microphone, shared tab audio, local files, and a built-in demo.

## Desktop playback capture

The desktop build adds **Capture desktop audio** on Windows and macOS 14.2 or later. Start playback in a native app, leave your headphones or speakers connected, then select **Capture desktop audio** in Airy. Select **Stop desktop capture** to disconnect it. The capture does not replay the signal or change your output device.

Desktop capture follows the system playback mix, so other apps on the same output may affect the visuals. Some protected streams may be silent. Airy processes audio locally, discards the screen track required to initialize capture, and does not record or upload the audio.

On macOS, run the packaged app so the system can use Airy's audio-capture permission description. If prompted, grant Airy access in **System Settings → Privacy & Security → Screen & System Audio Recording** and reopen it.

## Build the desktop app

With Node.js 22.12 or later installed, run these commands from a checkout:

```sh
npm ci
```

On Windows, run `npm run package:win`, then open `Airy.exe` in the matching `dist/Airy-win32-*` folder. On macOS, run `npm run package:mac`, then open `Airy.app` in the matching `dist/Airy-darwin-*` folder. The output is a local development app bundle. Distribution signing, notarization, and installers are separate release steps.

Use `npm run desktop` for general UI development. macOS loopback permissions are attributed to the responsible terminal or IDE in this unpackaged mode, so use the packaged app to test capture.
