# Airy

Airy turns music into interactive visuals. The browser version supports microphone, shared tab audio, local files, and a built-in demo.

## Desktop playback capture

The desktop build offers two capture modes. For isolated music, launch the music app, select it under **Music app**, then choose **Capture selected app**. Airy receives that app’s playback, so other applications and room noise do not enter that stream. If a player has multiple processes and you do not see a signal, try a different entry for that player. The selected app's own sounds can still appear in the stream.

Selected-app capture uses ScreenCaptureKit on macOS 14.2+ and WASAPI process loopback on Windows build 20348 or later. On Windows 11 this includes child processes of the selected app.

As a fallback, the desktop build adds **Capture desktop audio** on Windows and macOS 14.2 or later. Start playback in a native app, leave your headphones or speakers connected, then select **Capture desktop audio** in Airy. Select **Stop desktop capture** to disconnect it. The capture does not replay the signal or change your output device.

Desktop capture follows the system playback mix, so other apps on the same output may affect the visuals. Some protected streams may be silent. Airy processes audio locally, discards the screen track required to initialize capture, and does not record or upload the audio.

On macOS, run the packaged app so the system can use Airy's audio-capture permission description. If prompted, grant Airy access in **System Settings → Privacy & Security → Screen & System Audio Recording** and reopen it.

## Build the desktop app

Build on the target OS using Node.js 22.12 or later. Install Xcode Command Line Tools on macOS. On Windows, install Visual Studio Build Tools with the C++ workload and a Windows 11 SDK, and run the commands from a Developer Command Prompt targeting the same architecture as Node.js.

From a checkout:

```sh
npm ci
```

On Windows, run `npm run package:win`, then open `Airy.exe` in the matching `dist/Airy-win32-*` folder. On macOS, run `npm run package:mac`, then open `Airy.app` in the matching `dist/Airy-darwin-*` folder. The output is a local development app bundle. Distribution signing, notarization, and installers are separate release steps.

Use `npm run build:capture` followed by `npm run desktop` to develop with the native helper, or `npm run desktop` alone for general UI development. macOS loopback permissions are attributed to the responsible terminal or IDE in this unpackaged mode, so use the packaged app to test capture.

## Microphone mode

**Filter room noise from microphone** uses sustained tonal evidence to screen out short room sounds. Once Airy has a confident beat, off-beat attacks are ignored while that beat remains established. This is a real-time filter for a mixed signal, so sounds that overlap the music can still get through. Turn it off for tracks with little tonal content.
