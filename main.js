const { app, BrowserWindow, Tray, Menu, shell, session, nativeImage } = require('electron');
const path = require('path');

// TUTAJ WKLEJ ADRES SWOJEGO KOMUNIKATORA NA VERCELU:
const APP_URL = 'https://komunikator-farmia.vercel.app';
const APP_ORIGIN = new URL(APP_URL).origin;

// Nazwa aplikacji w powiadomieniach Windows
app.setAppUserModelId('pl.farmia.hub');

// Odblokowanie dźwięków powiadomień bez konieczności klikania w okno
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

let mainWindow = null;
let tray = null;
let isQuitting = false;

// Blokada otwierania drugiej kopii programu (zamiast tego wyciąga okno z traya)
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
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: true
    }
  });

  mainWindow.setMenuBarVisibility(false);

  // Zgody na powiadomienia, schowek i multimedia bez wyskakujących pytań
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
    const allowed = ['notifications', 'media', 'clipboard-read', 'clipboard-sanitized-write', 'fullscreen'];
    callback(allowed.includes(permission));
  });

  mainWindow.loadURL(APP_URL);

  // Jeśli PC dopiero wstał i internet jeszcze nie złapał — ponawia próbę co 5 s
  mainWindow.webContents.on('did-fail-load', (event, errorCode, errorDesc, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3) return;
    setTimeout(() => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.loadURL(APP_URL);
      }
    }, 5000);
  });

  // Linki wysyłane na czacie otwierają się w zwykłej przeglądarce
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(APP_ORIGIN) || url.includes('firebaseapp.com') || url.includes('accounts.google.com')) {
      return { action: 'allow' };
    }
    shell.openExternal(url);
    return { action: 'deny' };
  });

  // Skróty F5 / Ctrl+R / Ctrl+Shift+R do odświeżania strony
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

  // Polskie menu pod prawym przyciskiem myszy (Kopiuj / Wklej / Odśwież)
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

  // Miganie ikoną na pasku zadań, gdy zmieni się tytuł okna (np. nowa wiadomość) w tle
  mainWindow.on('page-title-updated', () => {
    if (mainWindow && !mainWindow.isFocused()) {
      mainWindow.flashFrame(true);
    }
  });

  mainWindow.on('focus', () => {
    if (mainWindow) mainWindow.flashFrame(false);
  });

  // Kliknięcie "X" chowa okno do traya obok zegara zamiast zamykać program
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

  const contextMenu = Menu.buildFromTemplate([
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
      label: 'Odśwież (pobierz nową wersję)',
      click: () => {
        if (mainWindow) {
          mainWindow.webContents.reloadIgnoringCache();
          mainWindow.show();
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
  ]);

  tray.setContextMenu(contextMenu);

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

app.whenReady().then(() => {
  // Autostart z Windowsem (działa w zainstalowanej wersji .exe)
  if (app.isPackaged) {
    app.setLoginItemSettings({
      openAtLogin: true
    });
  }

  createWindow();
  createTray();
});

app.on('before-quit', () => {
  isQuitting = true;
});
