const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const XLSX = require('xlsx');
const fs = require('fs');
const { autoUpdater } = require("electron-updater");

let win;

function createWindow () {
  win = new BrowserWindow({
    width: 1400,
    height: 900,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js')
    }
  });
  win.loadFile('index.html');
}

app.whenReady().then(() => { 
  createWindow(); 
  autoUpdater.checkForUpdatesAndNotify();
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });

// --- IMPORTACIÓN MT5 ---
ipcMain.handle('dialog:openFile', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog({
    title: 'Seleccionar Reporte MT5', filters: [{ name: 'Excel', extensions: ['xlsx', 'xls'] }], properties: ['openFile']
  });
  if (canceled) return null;
  return filePaths[0];
});

ipcMain.handle('file:parseMT5', async (event, filePath) => {
  try {
    const workbook = XLSX.readFile(filePath);
    const sheetName = workbook.SheetNames[0];
    const sheet = workbook.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false });
    let posStartRow = -1; let posEndRow = -1;
    for (let i = 0; i < rows.length; i++) {
      const cell0 = String(rows[i][0] || "").trim();
      if (cell0 === "Positions" || cell0 === "Posiciones") posStartRow = i;
      if (posStartRow !== -1 && posEndRow === -1) {
        if (cell0 === "Orders" || cell0 === "Órdenes" || cell0 === "Deals") posEndRow = i;
      }
    }
    if (posStartRow === -1) throw new Error("No se encontró la tabla");
    if (posEndRow === -1) posEndRow = rows.length;
    const headerRow = rows[posStartRow + 1];
    const getColIndex = (names) => { for (let name of names) { const idx = headerRow.findIndex(h => String(h).trim() === name); if (idx !== -1) return idx; } return -1; };
    const mapCols = {
      id: getColIndex(["Position", "Posición"]), symbol: getColIndex(["Symbol", "Símbolo"]), type: getColIndex(["Type", "Tipo"]),
      profit: getColIndex(["Profit", "Beneficio"]), comm: getColIndex(["Commission", "Comisión"]),
      swap: getColIndex(["Taxes", "Swap", "Impuestos"]), time: getColIndex(["Time", "Fecha/Hora"])
    };
    headerRow.forEach((h, idx) => { const header = String(h).trim(); if (header === "Time" || header === "Fecha/Hora") mapCols.time = idx; });
    const commentsMap = {}; let ordersStartRow = -1;
    for (let i = 0; i < rows.length; i++) { if (String(rows[i][0]).trim() === "Orders" || String(rows[i][0]).trim() === "Órdenes") { ordersStartRow = i; break; } }
    if (ordersStartRow !== -1) {
        const orderHeader = rows[ordersStartRow + 1];
        const idxOrder = orderHeader.findIndex(h => String(h).trim() === "Order" || String(h).trim() === "Orden");
        const idxComment = orderHeader.findIndex(h => String(h).trim() === "Comment" || String(h).trim() === "Comentario");
        if (idxOrder !== -1 && idxComment !== -1) {
            for (let i = ordersStartRow + 2; i < rows.length; i++) {
                const row = rows[i]; if (String(row[0]).trim() === "Deals") break; if (!row[idxOrder]) continue;
                const orderId = String(row[idxOrder]).trim(); const comment = String(row[idxComment] || "").trim();
                let isAlgo = false; if (comment.length > 0 && comment !== "*" && !comment.startsWith("[")) isAlgo = true;
                commentsMap[orderId] = isAlgo;
            }
        }
    }
    const trades = [];
    for (let i = posStartRow + 2; i < posEndRow; i++) {
      const row = rows[i]; if (!row || !row[mapCols.id]) continue;
      const orderId = String(row[mapCols.id]).trim(); const profit = parseNum(row[mapCols.profit]);
      if (isNaN(profit) || orderId === "") continue;
      const comm = parseNum(row[mapCols.comm]); const swap = parseNum(row[mapCols.swap]);
      const isAlgo = commentsMap[orderId] || false;
      trades.push({
        id: 'trd_mt5_' + orderId, accId: 'imported', date: parseDate(row[mapCols.time]), type: isAlgo ? 'algo' : 'manual',
        instrument: String(row[mapCols.symbol]).trim(),
        direction: String(row[mapCols.type]).toLowerCase().includes('buy') || String(row[mapCols.type]).toLowerCase().includes('compra') ? 'buy' : 'sell',
        result: profit, netPnl: profit + comm + swap
      });
    }
    return { success: true, trades };
  } catch (error) { console.error(error); return { success: false, error: error.message }; }
});

// --- BACKUP ---
ipcMain.handle('backup:save', async (event, content) => {
  const result = await dialog.showSaveDialog({
    title: 'Guardar Respaldo',
    defaultPath: 'PropPilot_Backup.json',
    filters: [{ name: 'JSON', extensions: ['json'] }]
  });
  if (result.canceled || !result.filePath) return { success: false, message: 'Cancelado' };
  try {
    fs.writeFileSync(result.filePath, content, 'utf-8');
    return { success: true, path: result.filePath };
  } catch (err) {
    return { success: false, message: err.message };
  }
});

ipcMain.handle('backup:load', async () => {
  const result = await dialog.showOpenDialog({
    title: 'Cargar Respaldo',
    filters: [{ name: 'JSON', extensions: ['json'] }],
    properties: ['openFile']
  });
  if (result.canceled || !result.filePaths[0]) return { success: false, message: 'Cancelado' };
  try {
    const data = fs.readFileSync(result.filePaths[0], 'utf-8');
    return { success: true, content: data };
  } catch (err) {
    return { success: false, message: err.message };
  }
});

// --- PERSISTENCIA LOCAL (JSON) ---
const dataPath = path.join(app.getPath('userData'), 'user-data.json');

ipcMain.handle('data:store', (event, key, data) => {
  try {
    let currentData = {};
    if (fs.existsSync(dataPath)) {
      const content = fs.readFileSync(dataPath, 'utf-8');
      currentData = JSON.parse(content || '{}');
    }
    currentData[key] = data;
    fs.writeFileSync(dataPath, JSON.stringify(currentData, null, 2), 'utf-8');
    return { success: true };
  } catch (err) {
    console.error('Error saving data:', err);
    return { success: false, error: err.message };
  }
});

ipcMain.handle('data:get', (event, key) => {
  try {
    if (!fs.existsSync(dataPath)) return null;
    const content = fs.readFileSync(dataPath, 'utf-8');
    const currentData = JSON.parse(content || '{}');
    return currentData[key] || null;
  } catch (err) {
    console.error('Error reading data:', err);
    return null;
  }
});

// --- AUTO UPDATER ---
autoUpdater.on('update-available', () => {
  if (win) win.webContents.send('update-available');
});

autoUpdater.on('update-downloaded', () => {
  autoUpdater.quitAndInstall();
});

function parseNum(val) {
  if (!val) return 0;
  return parseFloat(String(val).replace(/[^0-9.-]/g, '')) || 0;
}

function parseDate(val) {
  if (!val) return new Date().toISOString().slice(0, 10);
  try {
    const parts = String(val).split(' ');
    return parts[0].replace(/\./g, '-');
  } catch (e) {
    return new Date().toISOString().slice(0, 10);
  }
}