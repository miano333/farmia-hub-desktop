const { app, BrowserWindow, Tray, Menu, shell, session, nativeImage, ipcMain, powerMonitor } = require('electron');
const { autoUpdater } = require('electron-updater');
const path = require('path');

const APP_URL = 'https://komunikator-farmia.vercel.app';
const APP_ORIGIN = new URL(APP_URL).origin;

const IDLE_AWAY_SECONDS = 300;         // 5 min bez ruchu -> Zaraz wracam
const IDLE_AUTO_UPDATE_SECONDS = 3600; // 60 min bez ruchu -> cicha aktualizacja

app.setAppUserModelId('pl.farmia.hub');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

let mainWindow = null;
let tray = null;
let isQuitting = false;

let isScreenLocked = false;
let currentPresence = { state: 'online', reason: 'active', idleSeconds: 0 };
let lastBadgeCount = 0;

let updateDownloaded = false;
let updateStatusPayload = { status: 'idle', version: app.getVersion() };

const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

function sendToRenderer(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents) {
    mainWindow.webContents.send(channel, payload);
  }
}

function updateTrayMenu() {
  if (!tray) return;

  const menuItems = [];

  if (updateDownloaded) {
    menuItems.push(
      {
        label: `Zainstaluj aktualizację (v${updateStatusPayload.version})`,
        click: () => {
          isQuitting = true;
          autoUpdater.quitAndInstall(true, true);
        }
      },
      { type: 'separator' }
    );
  }

  menuItems.push(
    {
      label: 'Otwórz Farmia Hub',
      click: () => {
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        }
      }
    },
    {
      label: 'Odśwież (pobierz nową wersję strony)',
      click: () => {
        if (mainWindow) {
          mainWindow.webContents.reloadIgnoringCache();
          mainWindow.show();
        }
      }
    },
    {
      label: `Sprawdź aktualizacje aplikacji (v${app.getVersion()})`,
      click: () => {
        if (app.isPackaged) {
          autoUpdater.checkForUpdates().catch(() => {});
        }
      }
    },
    { type: 'separator' },
    {
      label: 'Zakończ całkowicie',
      click: () => {
        isQuitting = true;
        app.quit();
      }
    }
  );

  tray.setContextMenu(Menu.buildFromTemplate(menuItems));
}

function createWindow() {
  const iconPath = path.join(__dirname, 'icon.png');

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 600,
    title: 'Farmia Hub',
    icon: iconPath,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: true
    }
  });

  mainWindow.setMenuBarVisibility(false);

  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
    const allowed = ['notifications', 'media', 'clipboard-read', 'clipboard-sanitized-write', 'fullscreen'];
    callback(allowed.includes(permission));
  });

  mainWindow.loadURL(APP_URL);

  mainWindow.webContents.on('did-finish-load', () => {
    sendToRenderer('desktop:presence', currentPresence);
    sendToRenderer('desktop:update-status', updateStatusPayload);
  });

  mainWindow.webContents.on('did-fail-load', (event, errorCode, errorDesc, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3) return;
    setTimeout(() => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.loadURL(APP_URL);
      }
    }, 5000);
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(APP_ORIGIN) || url.includes('firebaseapp.com') || url.includes('accounts.google.com')) {
      return { action: 'allow' };
    }
    shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F5' || (input.control && input.key.toLowerCase() === 'r')) {
      event.preventDefault();
      if (input.shift) {
        mainWindow.webContents.reloadIgnoringCache();
      } else {
        mainWindow.webContents.reload();
      }
    }
  });

  mainWindow.webContents.on('context-menu', (event, params) => {
    const template = [];
    if (params.isEditable) {
      template.push(
        { label: 'Wytnij', role: 'cut', enabled: params.editFlags.canCut },
        { label: 'Kopiuj', role: 'copy', enabled: params.editFlags.canCopy },
        { label: 'Wklej', role: 'paste', enabled: params.editFlags.canPaste },
        { type: 'separator' },
        { label: 'Zaznacz wszystko', role: 'selectAll' }
      );
    } else if (params.selectionText) {
      template.push({ label: 'Kopiuj', role: 'copy' });
    }
    if (template.length > 0) template.push({ type: 'separator' });
    template.push({
      label: 'Odśwież komunikator',
      click: () => mainWindow.webContents.reloadIgnoringCache()
    });
    Menu.buildFromTemplate(template).popup({ window: mainWindow });
  });

  mainWindow.on('page-title-updated', () => {
    if (mainWindow && !mainWindow.isFocused()) {
      mainWindow.flashFrame(true);
    }
  });

  mainWindow.on('focus', () => {
    if (mainWindow) mainWindow.flashFrame(false);
  });

  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });
}

function createTray() {
  const iconPath = path.join(__dirname, 'icon.png');
  const trayIcon = nativeImage.createFromPath(iconPath);
  tray = new Tray(trayIcon);
  tray.setToolTip('Farmia Hub');
  updateTrayMenu();

  tray.on('click', () => {
    if (!mainWindow) return;
    if (mainWindow.isVisible() && mainWindow.isFocused()) {
      mainWindow.hide();
    } else {
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

function setupPresenceMonitor() {
  const evaluatePresence = () => {
    const idleSeconds = powerMonitor.getSystemIdleTime();
    let state = 'online';
    let reason = 'active';

    if (isScreenLocked) {
      state = 'away';
      reason = 'locked';
    } else if (idleSeconds >= IDLE_AWAY_SECONDS) {
      state = 'away';
      reason = 'idle';
    }

    const changed = state !== currentPresence.state || reason !== currentPresence.reason;
    currentPresence = { state, reason, idleSeconds };

    if (changed) {
      sendToRenderer('desktop:presence', currentPresence);
    }

    // Cichy restart i aktualizacja po godzinie bezczynności (dla PC, które nie są wyłączane)
    if (updateDownloaded && idleSeconds >= IDLE_AUTO_UPDATE_SECONDS) {
      isQuitting = true;
      autoUpdater.quitAndInstall(true, true);
    }
  };

  powerMonitor.on('lock-screen', () => {
    isScreenLocked = true;
    evaluatePresence();
  });

  powerMonitor.on('unlock-screen', () => {
    isScreenLocked = false;
    evaluatePresence();
  });

  powerMonitor.on('suspend', () => {
    isScreenLocked = true;
    evaluatePresence();
  });

  powerMonitor.on('resume', () => {
    isScreenLocked = false;
    evaluatePresence();
  });

  setInterval(evaluatePresence, 15000);
}

function setupAutoUpdater() {
  if (!app.isPackaged) return;

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('update-available', (info) => {
    updateStatusPayload = { status: 'downloading', version: info.version };
    sendToRenderer('desktop:update-status', updateStatusPayload);
  });

  autoUpdater.on('update-downloaded', (info) => {
    updateDownloaded = true;
    updateStatusPayload = { status: 'ready', version: info.version };
    updateTrayMenu();
    sendToRenderer('desktop:update-status', updateStatusPayload);
  });

  autoUpdater.on('error', () => {
    // Ignoruj cicho błędy sieciowe, spróbuje ponownie przy kolejnym cyklu
  });

  setTimeout(() => {
    autoUpdater.checkForUpdates().catch(() => {});
  }, 15000);

  setInterval(() => {
    autoUpdater.checkForUpdates().catch(() => {});
  }, 4 * 60 * 60 * 1000);
}

ipcMain.handle('desktop:get-version', () => app.getVersion());
ipcMain.handle('desktop:get-presence', () => currentPresence);

ipcMain.on('desktop:set-badge', (_event, { count, dataUrl }) => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const safeCount = Math.max(0, Number(count) || 0);

  if (safeCount > 0) {
    if (dataUrl) {
      const overlay = nativeImage.createFromDataURL(dataUrl);
      mainWindow.setOverlayIcon(overlay, `${safeCount} nieprzeczytanych`);
    }
    if (safeCount > lastBadgeCount && !mainWindow.isFocused()) {
      mainWindow.flashFrame(true);
    }
    if (tray) tray.setToolTip(`Farmia Hub (${safeCount} nieprzeczytanych)`);
  } else {
    mainWindow.setOverlayIcon(null, '');
    if (tray) tray.setToolTip('Farmia Hub');
  }

  lastBadgeCount = safeCount;
});

ipcMain.on('desktop:install-update', () => {
  if (updateDownloaded) {
    isQuitting = true;
    autoUpdater.quitAndInstall(true, true);
  }
});

ipcMain.on('desktop:check-updates', () => {
  if (app.isPackaged) {
    autoUpdater.checkForUpdates().catch(() => {});
  }
});

app.whenReady().then(() => {
  if (app.isPackaged) {
    app.setLoginItemSettings({ openAtLogin: true });
  }

  createWindow();
  createTray();
  setupPresenceMonitor();
  setupAutoUpdater();
});

app.on('before-quit', () => {
  isQuitting = true;
});
