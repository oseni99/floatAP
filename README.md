# floatAP

Floating Chat is a macOS utility that keeps [ChatGPT](https://chatgpt.com/) in a movable, resizable window above other apps, including full-screen apps. Sign in with your ChatGPT account to use the website's chat history and image attachments.

## Build and run

On macOS, run these commands from the project folder. The first build downloads Electron.

```sh
./build-mac.sh
open "work/Floating Chat.app"
```

Press **Option–Shift–Space** to show Floating Chat and focus the message box. If the window is already visible while you work in another app, the shortcut brings focus back to the message box. Press the shortcut while Floating Chat has focus to hide it. Hiding it keeps the current conversation and draft open. If the shortcut is taken, pick another under **Floating Chat → Global Shortcut** in the menu bar.

Use the **Floating Chat** menu bar item to reload the page or quit the app.

The build also writes a ZIP to `outputs/`. After rebuilding, quit the running copy and reopen the app to load your changes.

## Source files

- [src/main.cjs](src/main.cjs) creates the window and handles shortcuts and navigation.
- [src/package.json](src/package.json) defines the Electron entry point.
- [build-mac.sh](build-mac.sh) builds and signs the local app bundle.