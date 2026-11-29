const { contextBridge, ipcRenderer } = require('electron');

function renderBadgeDataUrl(count) {
  if (typeof document === 'undefined' || !count || count <= 0) return null;
  const label = count > 99 ? '99+' : String(count);
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 32;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.beginPath();
  ctx.arc(16, 16, 15, 0, Math.PI * 2);
  ctx.fillStyle = '#ef4444';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.font = label.length > 2 ? 'bold 12px Segoe UI, sans-serif' : 'bold 16px Segoe UI, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 16, 17);

  return canvas.toDataURL('image/png');
}

contextBridge.exposeInMainWorld('farmiaDesktop', {
  isDesktop: true,
  getVersion: () => ipcRenderer.invoke('desktop:get-version'),
  getPresence: () => ipcRenderer.invoke('desktop:get-presence'),
  setBadgeCount: (count) => {
    const safeCount = Math.max(0, Number(count) || 0);
    const dataUrl = safeCount > 0 ? renderBadgeDataUrl(safeCount) : null;
    ipcRenderer.send('desktop:set-badge', { count: safeCount, dataUrl });
  },
  onPresenceChange: (callback) => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('desktop:presence', listener);
    return () => ipcRenderer.removeListener('desktop:presence', listener);
  },
  onUpdateStatus: (callback) => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('desktop:update-status', listener);
    return () => ipcRenderer.removeListener('desktop:update-status', listener);
  },
  installUpdateNow: () => ipcRenderer.send('desktop:install-update'),
  checkForUpdates: () => ipcRenderer.send('desktop:check-updates')
});
