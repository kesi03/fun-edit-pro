const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');

function pluginsHome() {
  return process.env.FUN_EDIT_PLUGINS_HOME || path.join(app.getPath('userData'), 'plugins');
}

function ensureDir(p) { fs.mkdirSync(p, { recursive: true }); return p; }

function listPluginPackages() {
  const dir = ensureDir(pluginsHome());
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const manifest = fs.readdirSync(full).find(f => f.toLowerCase().endsWith('.json') && !f.toLowerCase().includes('presets'));
      if (manifest) out.push({ dir: full, manifest: path.join(full, manifest) });
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.json') && !entry.name.toLowerCase().includes('presets')) {
      out.push({ dir, manifest: full });
    }
  }
  return out;
}

function readPluginPackage(manifestPath) {
  const dir = path.dirname(manifestPath);
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const readIf = (name) => {
    if (!name) return null;
    const p = path.join(dir, name);
    if (!fs.existsSync(p)) return null;
    const buf = fs.readFileSync(p);
    return { name, data: Array.from(buf) };
  };
  const presetsName = manifest.presets || fs.readdirSync(dir).find(f => f.toLowerCase().includes('presets') && f.toLowerCase().endsWith('.json'));
  const iconName = manifest.icon || fs.readdirSync(dir).find(f => f.toLowerCase().endsWith('.png'));
  const wasmName = manifest.wasm || fs.readdirSync(dir).find(f => f.toLowerCase().endsWith('.wasm'));
  const jsName = manifest.module || fs.readdirSync(dir).find(f => f.toLowerCase().endsWith('.js') || f.toLowerCase().endsWith('.mjs'));
  return {
    manifest,
    presets: readIf(presetsName),
    icon: readIf(iconName),
    wasm: readIf(wasmName),
    js: readIf(jsName),
    home: pluginsHome(),
  };
}

ipcMain.handle('plugins:home', () => ensureDir(pluginsHome()));
ipcMain.handle('plugins:list', () => listPluginPackages());
ipcMain.handle('plugins:read', (_e, manifestPath) => readPluginPackage(manifestPath));
ipcMain.handle('plugins:openHome', async () => { const dir = ensureDir(pluginsHome()); await require('electron').shell.openPath(dir); return dir; });

function createWindow() {
  const win = new BrowserWindow({
    width: 1400,
    height: 900,
    webPreferences: {
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js')
    }
  });
  const devUrl = process.env.FUN_EDIT_DEV_URL || 'http://localhost:5173';
  win.loadURL(devUrl);
}

app.whenReady().then(createWindow);
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
