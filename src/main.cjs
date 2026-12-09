const {
  app,
  BrowserWindow,
  Menu,
  Tray,
  dialog,
  globalShortcut,
  nativeImage,
  shell,
} = require("electron");
const { readFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");

const home = "https://chatgpt.com/";
const trustedOrigins = new Set([
  new URL(home).origin,
  "https://chat.openai.com",
  "https://auth.openai.com",
  "https://auth0.openai.com",
  "https://setup.auth.openai.com",
  "https://accounts.google.com",
  "https://appleid.apple.com",
  "https://account.apple.com",
  "https://login.live.com",
  "https://login.microsoftonline.com",
]);
const shortcuts = [
  ["Option–Shift–Space", "Alt+Shift+Space"],
  ["Option–Space", "Alt+Space"],
  ["Control–Option–Space", "Ctrl+Alt+Space"],
  ["Command–Shift–Space", "Cmd+Shift+Space"],
];
const preferences = join(app.getPath("userData"), "shortcut.json");

let chat;
let tray;
let shortcut;
let quitting = false;
let shortcutDialogOpen = false;
let hiddenPopups = [];

function showChat() {
  if (app.isHidden()) app.show();
  if (chat.isMinimized()) chat.restore();
  chat.show();
  for (const popup of hiddenPopups) {
    if (!popup.isDestroyed()) popup.show();
  }
  hiddenPopups = [];
  const popup = chat.getChildWindows().find((window) => window.isVisible());
  (popup ?? chat).focus();
  if (popup) return;

  chat.webContents.executeJavaScript(`
    if (location.origin === ${JSON.stringify(new URL(home).origin)} &&
        !document.querySelector('[role="dialog"][aria-modal="true"], dialog[open]')) {
      const composer = document.querySelector("#prompt-textarea");
      if (composer?.matches('[contenteditable="true"], textarea:enabled') &&
          composer !== document.activeElement) {
        composer.focus({ preventScroll: true });
      }
    }
  `).catch((error) => console.warn("Could not focus the chat composer:", error.message));
}

function hideChat() {
  hiddenPopups = chat.getChildWindows().filter((popup) => popup.isVisible());
  for (const popup of hiddenPopups) popup.hide();
  chat.hide();
}

function toggleChat() {
  if (!app.isHidden() && chat.isVisible() && !chat.isMinimized()) hideChat();
  else showChat();
}

function updateTray() {
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Show or Hide Floating Chat", click: toggleChat },
      {
        label: "Global Shortcut",
        submenu: shortcuts.map(([label, accelerator]) => ({
          label,
          type: "checkbox",
          checked: accelerator === shortcut,
          click: () => changeShortcut(label, accelerator),
        })),
      },
      { type: "separator" },
      { label: "Reload Page", click: () => chat.webContents.reload() },
      { label: "Quit Floating Chat", click: () => app.quit() },
    ]),
  );
}

function registerShortcut(accelerator) {
  if (accelerator === shortcut) return true;
  const registered = globalShortcut.register(accelerator, () => {
    if (BrowserWindow.getFocusedWindow()) toggleChat();
    else showChat();
  });
  if (!registered) return false;
  if (shortcut) globalShortcut.unregister(shortcut);
  shortcut = accelerator;
  return true;
}

async function changeShortcut(label, accelerator) {
  const registered = registerShortcut(accelerator);
  updateTray();
  if (!registered) {
    await explainConflict(label);
    return;
  }
  try {
    writeFileSync(preferences, JSON.stringify(accelerator), { mode: 0o600 });
  } catch {
    await dialog.showMessageBox(chat, {
      type: "warning",
      message: "The shortcut works for this launch.",
      detail: "Floating Chat could not save your shortcut preference.",
    });
  }
}

async function explainConflict(label) {
  if (shortcutDialogOpen) return;
  shortcutDialogOpen = true;
  const choices = shortcuts.filter(
    ([name, accelerator]) => name !== label && accelerator !== shortcut,
  );
  try {
    const { response } = await dialog.showMessageBox(chat, {
      type: "warning",
      message: `${label} is unavailable`,
      detail:
        "Another app or macOS may already use it. ChatGPT can use Option–Space. Choose a different shortcut or use the Floating Chat menu bar item.",
      buttons: [...choices.map(([name]) => name), "Cancel"],
      cancelId: choices.length,
      defaultId: 0,
    });
    if (choices[response]) {
      shortcutDialogOpen = false;
      await changeShortcut(...choices[response]);
    }
  } finally {
    shortcutDialogOpen = false;
  }
}

function httpsAddress(address) {
  const url = URL.parse(address);
  return url?.protocol === "https:" && !url.username && !url.password
    ? url
    : null;
}

function openExternal(url) {
  if (url)
    shell
      .openExternal(url.href)
      .catch((error) => console.warn("Could not open link:", error.message));
}

function browserChrome(window) {
  const contents = window.webContents;
  window.on("page-title-updated", (event) => event.preventDefault());
  contents.on("did-navigate", (_event, address) => {
    const url = httpsAddress(address);
    if (url) window.setTitle(`Floating Chat — ${url.hostname}`);
  });
  contents.on("will-navigate", (event) => {
    const url = httpsAddress(event.url);
    if (url && trustedOrigins.has(url.origin)) return;
    event.preventDefault();
    openExternal(url);
  });
  contents.on("will-redirect", (event) => {
    if (!event.isMainFrame) return;
    const url = httpsAddress(event.url);
    if (!url || !trustedOrigins.has(url.origin)) event.preventDefault();
  });
  contents.setWindowOpenHandler(({ url: address }) => {
    const url = httpsAddress(address);
    if (
      address !== "about:blank" &&
      (!url || !trustedOrigins.has(url.origin))
    ) {
      openExternal(url);
      return { action: "deny" };
    }
    return {
      action: "allow",
      overrideBrowserWindowOptions: {
        parent: window,
        type: "panel",
        title: "Floating Chat",
        width: 560,
        height: 700,
        alwaysOnTop: true,
      },
    };
  });
  contents.on("did-create-window", browserChrome);
}

async function start() {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: "Floating Chat",
        submenu: [
          {
            label: "Hide Floating Chat",
            accelerator: "Cmd+H",
            click: hideChat,
          },
          { role: "quit" },
        ],
      },
      { role: "editMenu" },
      {
        label: "Window",
        submenu: [
          { label: "Hide Chat Window", accelerator: "Cmd+W", click: hideChat },
          {
            label: "Reload Page",
            accelerator: "Cmd+R",
            click: () => chat.webContents.reload(),
          },
        ],
      },
    ]),
  );

  chat = new BrowserWindow({
    // Panels can take keyboard focus in the current full-screen Space.
    type: "panel",
    title: "Floating Chat — chatgpt.com",
    titleBarStyle: "hidden",
    width: 560,
    height: 740,
    minWidth: 360,
    minHeight: 380,
    alwaysOnTop: true,
    show: false,
    minimizable: false,
    fullscreenable: false,
    webPreferences: {
      partition: "persist:floating-chat",
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
      navigateOnDragDrop: false,
    },
  });
  chat.setWindowButtonVisibility(false);
  browserChrome(chat);
  chat.webContents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown" || input.alt || input.control === input.meta) return;
    const contents = chat.webContents;
    switch (input.code) {
      case "Minus":
        contents.setZoomLevel(contents.getZoomLevel() - 1);
        break;
      case "Equal":
        contents.setZoomLevel(contents.getZoomLevel() + 1);
        break;
      case "Digit0":
        contents.setZoomLevel(0);
        break;
      default:
        return;
    }
    event.preventDefault();
  });
  chat.webContents.on("dom-ready", () => {
    chat.webContents
      .insertCSS(
        `
      html::after {
        content: '';
        position: fixed;
        inset: 0 auto auto 50%;
        transform: translateX(-50%);
        width: 56px;
        height: 12px;
        z-index: 2147483647;
        background: radial-gradient(ellipse, rgb(128 128 128 / 55%) 65%, transparent 72%)
          center / 28px 4px no-repeat;
        -webkit-app-region: drag;
        app-region: drag;
      }
    `,
      )
      .catch((error) =>
        console.warn("Could not add the window drag handle:", error.message),
      );
  });
  chat.webContents.session.setPermissionRequestHandler(
    (_contents, _permission, callback) => callback(false),
  );
  chat.webContents.session.setPermissionCheckHandler(() => false);
  chat.on("close", (event) => {
    if (quitting) return;
    event.preventDefault();
    hideChat();
  });

  tray = new Tray(nativeImage.createEmpty());
  tray.setTitle("Floating Chat");
  tray.setToolTip("Floating Chat");
  updateTray();

  let saved;
  try {
    saved = JSON.parse(readFileSync(preferences, "utf8"));
  } catch {
    saved = undefined;
  }
  const [label, accelerator] =
    shortcuts.find(([, key]) => key === saved) ?? shortcuts[0];
  const registered = registerShortcut(accelerator);
  updateTray();
  showChat();
  chat.loadURL(home).catch(async (error) => {
    if (error.code === "ERR_ABORTED" || quitting) return;
    await dialog.showMessageBox(chat, {
      type: "warning",
      message: "ChatGPT could not load.",
      detail: "Check your connection, then choose Reload Page from the Floating Chat menu bar item.",
    });
  });
  if (!registered) await explainConflict(label);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (chat) showChat();
  });
  app.on("activate", () => {
    if (chat) showChat();
  });
  app.on("before-quit", () => {
    quitting = true;
  });
  app.on("will-quit", () => globalShortcut.unregisterAll());
  app
    .whenReady()
    .then(start)
    .catch((error) => {
      dialog.showErrorBox("Floating Chat could not start", error.message);
      app.quit();
    });
}
