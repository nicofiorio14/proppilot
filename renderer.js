// ===================== TIER / LICENSE SYSTEM =====================
const TIER_FREE = 'free';
const TIER_PRO = 'pro';
const FREE_LIMITS = {
    maxAccounts: 1,
    maxTradesPerMonth: 50,
    allowMT5Import: false,
    allowJournal: false
};

const DataService = {
    async load(key, defaultVal) {
        try {
            const val = await window.electronAPI.getData(key);
            if (val !== null) return val;
            
            // Migration from localStorage
            const local = localStorage.getItem(key);
            if (local !== null) {
                let parsed;
                try {
                    parsed = JSON.parse(local);
                } catch(e) {
                    parsed = local;
                }
                await window.electronAPI.storeData(key, parsed);
                return parsed;
            }
        } catch (e) {
            console.error("Error in DataService.load:", e);
        }
        return defaultVal;
    },
    async save(key, data) {
        return await window.electronAPI.storeData(key, data);
    }
};

async function loadLicense() {
    const stored = await DataService.load('traderManagerLicense', null);
    if (stored) {
        if (stored.key && validateLicenseKey(stored.key)) {
            return { tier: TIER_PRO, key: stored.key, activatedAt: stored.activatedAt };
        }
    }
    return { tier: TIER_FREE, key: null, activatedAt: null };
}

function saveLicense(license) {
    DataService.save('traderManagerLicense', license);
}

// Offline license key validation
// Keys follow format: TM-XXXX-XXXX-XXXX where X is alphanumeric
// Validation: checksum of first 3 groups must match a pattern
function validateLicenseKey(key) {
    if (!key || typeof key !== 'string') return false;
    const clean = key.trim().toUpperCase();
    const pattern = /^TM-([A-Z0-9]{4})-([A-Z0-9]{4})-([A-Z0-9]{4})$/;
    const match = clean.match(pattern);
    if (!match) return false;
    // Checksum: sum of char codes in group1 + group2 must end in same digit as sum of group3
    const g1sum = [...match[1]].reduce((s, c) => s + c.charCodeAt(0), 0);
    const g2sum = [...match[2]].reduce((s, c) => s + c.charCodeAt(0), 0);
    const g3sum = [...match[3]].reduce((s, c) => s + c.charCodeAt(0), 0);
    return (g1sum + g2sum) % 10 === g3sum % 10;
}

// Generate valid license keys (for your own use to create keys)
function generateLicenseKey() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const randGroup = () => Array.from({length: 4}, () => chars[Math.floor(Math.random() * chars.length)]).join('');
    let g1, g2, g3;
    do {
        g1 = randGroup();
        g2 = randGroup();
        g3 = randGroup();
        const s12 = [...g1].reduce((s,c) => s + c.charCodeAt(0), 0) + [...g2].reduce((s,c) => s + c.charCodeAt(0), 0);
        const s3 = [...g3].reduce((s,c) => s + c.charCodeAt(0), 0);
        if (s12 % 10 === s3 % 10) break;
    } while (true);
    return `TM-${g1}-${g2}-${g3}`;
}

let currentLicense = { tier: TIER_FREE, key: null, activatedAt: null };

function getCurrentTier() { return currentLicense.tier; }
function isPro() { return currentLicense.tier === TIER_PRO; }

function activateLicense(key) {
    if (validateLicenseKey(key)) {
        currentLicense = { tier: TIER_PRO, key: key.trim().toUpperCase(), activatedAt: new Date().toISOString() };
        saveLicense(currentLicense);
        updateTierUI();
        closeUpgradeModal();
        return true;
    }
    return false;
}

function deactivateLicense() {
    currentLicense = { tier: TIER_FREE, key: null, activatedAt: null };
    saveLicense(currentLicense);
    updateTierUI();
}

// Check tier restrictions
function canAddAccount() {
    if (isPro()) return true;
    return propData.accounts.filter(a => a.status !== 'lost').length < FREE_LIMITS.maxAccounts;
}

function canAddTrade() {
    if (isPro()) return true;
    const now = new Date();
    const currentMonth = now.getMonth();
    const currentYear = now.getFullYear();
    const monthTrades = propData.trades.filter(t => {
        const parts = t.date.split('-');
        return parseInt(parts[0]) === currentYear && parseInt(parts[1]) - 1 === currentMonth;
    });
    return monthTrades.length < FREE_LIMITS.maxTradesPerMonth;
}

function canImportMT5() {
    return isPro() || FREE_LIMITS.allowMT5Import;
}

function canUseJournal() {
    return isPro() || FREE_LIMITS.allowJournal;
}

function getTradesThisMonth() {
    const now = new Date();
    const currentMonth = now.getMonth();
    const currentYear = now.getFullYear();
    return propData.trades.filter(t => {
        const parts = t.date.split('-');
        return parseInt(parts[0]) === currentYear && parseInt(parts[1]) - 1 === currentMonth;
    }).length;
}

function getRemainingTrades() {
    if (isPro()) return Infinity;
    return Math.max(0, FREE_LIMITS.maxTradesPerMonth - getTradesThisMonth());
}

// Show upgrade prompt
function showUpgradePrompt(feature) {
    const messages = {
        accounts: '🔒 Free plan allows only 1 active account.\n\nUpgrade to Pro for unlimited accounts.',
        trades: '🔒 You reached the 50 trades/month limit of the Free plan.\n\nUpgrade to Pro for unlimited trades.',
        mt5: '🔒 Automatic MT5 import is a Pro feature.\n\nUpgrade to Pro to import automatically.',
        journal: '🔒 Advanced Journal is a Pro feature.\n\nUpgrade to Pro to access advanced analytics.'
    };
    showUpgradeModal(messages[feature] || 'This feature requires the Pro plan.');
}

function showUpgradeModal(message) {
    document.getElementById('upgrade-message').textContent = message || '';
    document.getElementById('upgradeModal').style.display = 'flex';
    document.getElementById('license-key-input').value = '';
    document.getElementById('license-status').textContent = '';
}

function closeUpgradeModal() {
    document.getElementById('upgradeModal').style.display = 'none';
}

// GUMROAD INTEGRATION (Phase 3)
const GUMROAD_PRODUCT_ID = 'prop-pilot'; // Replace with real product permalink

window.tryActivateKey = async function() {
    const keyInput = document.getElementById('license-key-input');
    const btn = document.getElementById('btn-activate-license');
    const statusEl = document.getElementById('license-status');
    const lang = userConfig.lang || 'en';
    const key = keyInput.value.trim();

    if (!key) return;

    // UI State: Loading
    btn.disabled = true;
    statusEl.style.color = '#aaa';
    statusEl.textContent = translations[lang]['upg_verifying'];

    try {
        // 1. First check offline format (optional, keeping it for compatibility)
        // If your Gumroad keys follow a specific format, you can validate here.
        // For now, we allow any non-empty key for the API call.

        // 2. Online verification with Gumroad
        const response = await fetch('https://api.gumroad.com/v2/licenses/verify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
                product_id: GUMROAD_PRODUCT_ID,
                license_key: key
            })
        });

        const result = await response.json();

        if (result.success && !result.uses_limit_reached) {
            // SUCCESS
            currentLicense = { 
                tier: TIER_PRO, 
                key: key.toUpperCase(), 
                activatedAt: new Date().toISOString(),
                gumroadId: result.purchase?.id || 'manual'
            };
            saveLicense(currentLicense);
            updateTierUI();
            statusEl.style.color = 'var(--success-color)';
            statusEl.textContent = translations[lang]['upg_success'];
            setTimeout(closeUpgradeModal, 2000);
        } else {
            // FAIL
            statusEl.style.color = 'var(--error-color)';
            statusEl.textContent = translations[lang]['upg_invalid'];
        }
    } catch (error) {
        console.error('Activation error:', error);
        statusEl.style.color = 'var(--error-color)';
        statusEl.textContent = translations[lang]['upg_error'];
    } finally {
        btn.disabled = false;
    }
};

function updateLicenseSection() {
    const container = document.getElementById('license-info-display');
    if (!container) return;
    const lang = userConfig.lang || 'en';
    const t = (key) => translations[lang][key] || key;

    if (isPro()) {
        container.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:center;">
                <div style="text-align:left;">
                    <div style="font-size:0.85rem; color:#aaa; margin-bottom:5px;">${t('sec_lic_status')}</div>
                    <div style="font-size:1.2rem; font-weight:bold; color:var(--success-color);">💎 ${t('sec_lic_active')}</div>
                    <div style="margin-top:10px; font-size:0.85rem; color:#888;">
                        ${t('sec_lic_key')} <code>${currentLicense.key}</code><br>
                        ${t('sec_lic_date')} ${new Date(currentLicense.activatedAt).toLocaleDateString()}
                    </div>
                </div>
                <button class="btn-small btn-danger" onclick="if(confirm('${t('sec_confirm_deactivate')}'))deactivateLicense()">${t('sec_btn_deactivate')}</button>
            </div>
        `;
    } else {
        container.innerHTML = `
            <div style="text-align:center; padding:10px;">
                <div style="font-size:0.85rem; color:#aaa; margin-bottom:10px;">${t('sec_lic_status')}</div>
                <div style="font-size:1.2rem; font-weight:bold; color:#777;">🔓 ${t('sec_lic_free')}</div>
                <button class="btn" style="margin-top:15px; background:linear-gradient(135deg, #bb86fc, #6200ee); border:none; padding:10px 20px; color:#fff; border-radius:6px; cursor:pointer;" onclick="showUpgradeModal()">${t('upg_btn_buy')}</button>
            </div>
        `;
    }
}

// Update UI based on tier
function updateTierUI() {
    const tierBadge = document.getElementById('tier-badge');
    const tierInfo = document.getElementById('tier-info');
    
    if (tierBadge) {
        if (isPro()) {
            tierBadge.innerHTML = '💎 PRO';
            tierBadge.style.background = 'linear-gradient(135deg, #bb86fc, #6200ee)';
            tierBadge.style.color = '#fff';
            tierBadge.style.cursor = 'default';
            tierBadge.onclick = null;
        } else {
            tierBadge.innerHTML = '🆓 FREE';
            tierBadge.style.background = '#333';
            tierBadge.style.color = '#aaa';
            tierBadge.style.cursor = 'pointer';
            tierBadge.onclick = () => showUpgradeModal();
        }
    }
    updateLicenseSection();
    
    if (tierInfo) {
        if (isPro()) {
            tierInfo.innerHTML = '<span style="color:var(--success-color); font-size:0.75rem;">✓ All unlocked</span>';
        } else {
            const remaining = getRemainingTrades();
            tierInfo.innerHTML = `<span style="color:#aaa; font-size:0.7rem;">${remaining} <span data-i18n="tier_remaining">trades left</span></span><br><a href="#" onclick="showUpgradeModal(); return false;" style="color:var(--accent-color); font-size:0.7rem; text-decoration:none;" data-i18n="tier_upgrade">⚡ Activate Pro</a>`;
        }
    }

    // Pro badges on sidebar
    const journalBtn = document.querySelector('.nav-btn[onclick="showSection(\'estadistica\')"]');
    if (journalBtn) {
        const existingBadge = journalBtn.querySelector('.pro-badge');
        if (!isPro() && !existingBadge) {
            journalBtn.innerHTML += ' <span class="pro-badge" style="background:linear-gradient(135deg, #bb86fc, #6200ee); color:#fff; font-size:0.55rem; padding:1px 5px; border-radius:8px; margin-left:4px; font-weight:bold;">PRO</span>';
        } else if (isPro() && existingBadge) {
            existingBadge.remove();
        }
    }
}

// ===================== USER CONFIG SYSTEM =====================
const DEFAULT_CONFIG = {
    assets: [
        { id: 'XAUUSD', label: 'Gold (XAU/USD)' },
        { id: 'GBPUSD', label: 'Pound (GBP/USD)' },
        { id: 'EURUSD', label: 'Euro (EUR/USD)' }
    ],
    resultTypes: [
        { id: 'SL', label: 'Stop Loss', category: 'loss', color: 'var(--error-color)' },
        { id: 'TP 1', label: 'Take Profit 1', category: 'win', color: 'var(--success-color)' },
        { id: 'TP 2', label: 'Take Profit 2', category: 'win', color: 'var(--success-color)' },
        { id: 'EXIT', label: 'Early Exit', category: 'neutral', color: 'var(--warning-color)' }
    ],
    entryCriteria: [
        { id: 'Intermediate Zone', label: 'Intermediate Zone' },
        { id: 'Extreme Zone', label: 'Extreme Zone' },
        { id: 'Out of Zone', label: 'Out of Zone' }
    ],
    criteriaLabel: 'Entry Criteria',
    setupDone: false,
    lang: 'en'
};

const translations = {
    es: {
        "nav_dashboard": "📊 Dashboard",
        "nav_diary": "📅 Diario de Sesión",
        "nav_funding": "Gestión Fondeo",
        "nav_accounts": "📁 Cuentas",
        "nav_load": "📝 Cargar Trade",
        "nav_real": "💰 Dinero Real",
        "nav_strategy": "Mi Estrategia",
        "nav_journal": "📉 Journal",
        "nav_system": "Sistema",
        "nav_config": "⚙️ Configuración",
        "nav_security": "🔒 Seguridad",
        "btn_menu": "☰ Menú",
        "privacy_mode": "Modo Privado",
        "dash_title": "Resumen General",
        "dash_net": "Balance Neto Real",
        "dash_inv": "Total Invertido",
        "dash_ret": "Total Retirado",
        "dash_funded": "Capital Gestionado (Funded)",
        "dash_chal": "Capital en Challenges",
        "tier_remaining": "trades restantes",
        "tier_upgrade": "⚡ Activar Pro",
        "dash_pnl_mes": "Performance Mes (Funded)",
        "rep_title": "Reportes de Rendimiento",
        "rep_status": "Estado",
        "rep_funded": "Fondeo",
        "rep_challenge": "Challenge",
        "rep_from": "Desde",
        "rep_to": "Hasta",
        "rep_clear": "Limpiar",
        "rep_net_pnl": "Total P&L Neto",
        "rep_manual_pnl": "P&L Manual",
        "rep_algo_pnl": "P&L Algo",
        "rep_stats": "Estadísticas",
        "rep_total_trades": "Total Trades:",
        "rep_wins": "Ganadores:",
        "rep_losses": "Perdedores:",
        "rep_avg_win": "Ganancia Prom:",
        "rep_avg_loss": "Pérdida Prom:",
        "diary_title": "Diario de Sesión (Funded)",
        "diary_prev": "< Previous Month",
        "diary_next": "Next Month >",
        "accounts_title": "Mis Cuentas",
        "accounts_new": "+ Nueva Cuenta",
        "accounts_funded": "Funded",
        "accounts_challenge": "Challenge",
        "accounts_lost": "Perdidas",
        "load_title": "Registro Rápido",
        "load_mt5_title": "Importar desde MT5",
        "load_mt5_label": "¿A qué cuenta querés cargar los trades?",
        "load_select_acc": "Seleccionar cuenta...",
        "load_mt5_desc": "Exporta tu historial de MT5 como <strong>Excel (XLSX)</strong> e impórtalo aquí.",
        "load_btn_import": "📂 Importar Excel MT5",
        "load_new_trade": "Nueva Operación",
        "load_acc": "Cuenta",
        "load_date": "Fecha",
        "load_type": "Tipo",
        "load_manual": "Manual",
        "load_algo": "Algo",
        "load_instrument": "Instrumento",
        "load_dir": "Dirección",
        "load_gross": "Profit Bruto ($)",
        "load_comms": "Comisión ($)",
        "load_swap": "Swap ($)",
        "load_save_manual": "Guardar Manual",
        "load_algo_net": "Resultado Neto Día ($)",
        "load_algo_tps": "TPs",
        "load_algo_sls": "SLs",
        "load_save_algo": "Guardar Algo",
        "load_history": "Historial Reciente",
        "real_title": "Flujo de Capital (Real)",
        "real_log": "Registrar Movimiento",
        "real_type": "Tipo",
        "real_type_expense": "Gasto (Cuenta comprada)",
        "real_type_withdrawal": "Retiro (Payout)",
        "real_date": "Fecha",
        "real_exp_acc": "¿Qué cuenta compraste?",
        "real_exp_amount": "Monto ($)",
        "real_btn_exp": "Registrar Gasto",
        "real_with_acc": "Cuenta Origen",
        "real_with_amount": "Monto Total Retirado ($)",
        "real_with_split": "Split % (Tu %)",
        "real_with_net": "Tu ganancia neta ($)",
        "real_btn_with": "Registrar Retiro",
        "real_exp_history": "Historial de Gastos",
        "real_with_history": "Historial de Payouts",
        "journal_title": "Journal de Trading",
        "journal_filter": "Filtrar por fecha:",
        "journal_from": "Desde:",
        "journal_to": "Hasta:",
        "journal_btn_filter": "Filtrar",
        "journal_btn_clear": "Limpiar",
        "journal_load": "Cargar operación",
        "journal_f_date": "Fecha",
        "journal_f_time": "Hora",
        "journal_f_asset": "Activo",
        "journal_f_dir": "Operación",
        "journal_dir_buy": "Compra",
        "journal_dir_sell": "Venta",
        "journal_f_criteria": "Criterio de Entrada",
        "journal_f_result": "Resultado",
        "journal_f_pnl": "P&L ($)",
        "journal_f_img": "Link Imagen",
        "journal_btn_submit": "Cargar Operación",
        "config_title": "⚙️ Configuración",
        "config_desc": "Personalizá tus activos, tipos de resultado y criterios de entrada. Estos se usarán en el Journal y en Cargar Trade.",
        "sec_title": "Seguridad y Respaldo",
        "sec_desc": "Aquí puedes guardar una copia de seguridad de todos tus datos (Cuentas, Trades, Diario, Journal) en un archivo JSON.<br>Recomendamos guardar este archivo en Google Drive o Dropbox.",
        "sec_backup_title": "💾 Crear Respaldo",
        "sec_backup_desc": "Descarga un archivo con todos tus datos actuales.",
        "sec_btn_backup": "Descargar Archivo de Respaldo",
        "sec_restore_title": "📂 Restaurar Respaldo",
        "sec_restore_desc": "Carga un archivo de respaldo para recuperar tus datos.",
        "sec_btn_restore": "Cargar Archivo de Respaldo",
        "modal_acc_title": "Datos de la Cuenta",
        "modal_acc_firm": "Prop Firm",
        "modal_acc_size": "Tamaño ($)",
        "modal_acc_cost": "Costo ($)",
        "modal_acc_login": "Login / Nro. Cuenta",
        "modal_acc_login_ph": "Opcional",
        "modal_acc_status": "Estado",
        "modal_acc_st_chal": "Challenge",
        "modal_acc_st_fun": "Funded",
        "modal_acc_st_lost": "Perdida",
        "modal_acc_phase": "Fase Actual",
        "modal_acc_ph1": "Fase 1",
        "modal_acc_ph2": "Fase 2",
        "modal_acc_target": "Objetivo Ganancia (%)",
        "modal_acc_rules": "Reglas",
        "modal_acc_minwd": "Retiro Mínimo ($)",
        "modal_btn_save": "Guardar",
        "modal_btn_del": "Eliminar Cuenta",
        "wiz_title": "🚀 Bienvenido a PropPilot",
        "wiz_desc": "Para empezar, elegí una plantilla que se ajuste a tu tipo de trading. Podés cambiarla después en ⚙️ Configuración.",
        "wiz_fut": "Futuros",
        "wiz_cust": "Personalizado",
        "wiz_cust_desc": "Empezar de cero<br>Configurá todo manualmente",
        "wiz_skip": "Omitir por ahora (usar valores por defecto)",
        "upg_title": "💎 Actualizá a Pro",
        "upg_incl": "¿Qué incluye la versión Pro?",
        "upg_li1": "✓ Cuentas de fondeo ilimitadas",
        "upg_li2": "✓ Trades manuales y automáticos ilimitados",
        "upg_li3": "✓ Importación automática desde MT5",
        "cfg_assets": "📈 Mis Activos",
        "cfg_no_assets": "Sin activos configurados",
        "cfg_add_asset": "+ Agregar Activo",
        "cfg_results": "🎯 Tipos de Resultado",
        "cfg_no_results": "Sin tipos configurados",
        "cfg_add_result": "+ Agregar Resultado",
        "cfg_no_criteria": "Sin criterios configurados",
        "cfg_add_criteria": "+ Agregar Criterio",
        "cfg_quick_actions": "⚡ Acciones Rápidas",
        "cfg_quick_desc": "Cargar una plantilla predefinida. Esto reemplazará tu configuración actual.",
        "cfg_template_forex": "📊 Plantilla Forex",
        "cfg_template_crypto": "🪙 Plantilla Crypto",
        "cfg_template_futures": "📉 Plantilla Futuros",
        "cfg_field_name": "Nombre de este campo:",
        "cfg_lang_label": "Idioma / Language:",
        "cfg_no_data": "Sin datos.",
        "cfg_placeholder_asset_id": "Ej: XAUUSD",
        "cfg_placeholder_asset_label": "Ej: Oro (XAUUSD)",
        "cfg_placeholder_result_id": "Ej: TP 1",
        "cfg_placeholder_criteria": "Ej: Soporte/Resistencia",
        "cfg_confirm_template": "¿Reemplazar configuración con la plantilla seleccionada?",
        "upg_li4": "✓ Diario Avanzado y Estadísticas",
        "upg_li5": "✓ Soporte Prioritario y Actualizaciones",
        "upg_btn_buy": "Obtener Licencia Pro ($49)",
        "upg_one_time": "Pago único. Acceso de por vida.",
        "upg_already_have": "¿Ya tenés una clave de licencia?",
        "upg_btn_activate": "Activar",
        "upg_verifying": "Verificando...",
        "upg_success": "¡Licencia activada! Ahora tenés acceso Pro.",
        "upg_invalid": "Clave inválida o ya utilizada.",
        "upg_error": "Error de conexión. Intentá de nuevo.",
        "sec_license_title": "Gestión de Licencia",
        "sec_lic_status": "Estado de la Licencia:",
        "sec_lic_active": "ACTIVA (PRO)",
        "sec_lic_free": "BÁSICA (FREE)",
        "sec_lic_key": "Clave:",
        "sec_lic_date": "Activada el:",
        "sec_btn_deactivate": "Desactivar Licencia en esta PC",
        "sec_confirm_deactivate": "¿Estás seguro de que querés desactivar la licencia en esta PC?",
    },
    en: {
        "nav_dashboard": "📊 Dashboard",
        "nav_diary": "📅 Session Diary",
        "nav_funding": "Funding Management",
        "nav_accounts": "📁 Accounts",
        "nav_load": "📝 Load Trade",
        "nav_real": "💰 Real Money",
        "nav_strategy": "My Strategy",
        "nav_journal": "📉 Journal",
        "nav_system": "System",
        "nav_config": "⚙️ Settings",
        "nav_security": "🔒 Security",
        "btn_menu": "☰ Menu",
        "privacy_mode": "Privacy Mode",
        "dash_title": "General Summary",
        "dash_net": "Real Net Balance",
        "dash_inv": "Total Invested",
        "dash_ret": "Total Withdrawn",
        "dash_funded": "Managed Capital (Funded)",
        "dash_chal": "Capital in Challenges",
        "tier_remaining": "trades left",
        "tier_upgrade": "⚡ Activate Pro",
        "dash_pnl_mes": "Monthly Performance (Funded)",
        "rep_title": "Performance Reports",
        "rep_status": "Status",
        "rep_funded": "Funded",
        "rep_challenge": "Challenge",
        "rep_from": "From",
        "rep_to": "To",
        "rep_clear": "Clear",
        "rep_net_pnl": "Net Total P&L",
        "rep_manual_pnl": "Manual P&L",
        "rep_algo_pnl": "Algo P&L",
        "rep_stats": "Statistics",
        "rep_total_trades": "Total Trades:",
        "rep_wins": "Winners:",
        "rep_losses": "Losers:",
        "rep_avg_win": "Avg Win:",
        "rep_avg_loss": "Avg Loss:",
        "diary_title": "Session Diary (Funded)",
        "diary_prev": "< Previous Month",
        "diary_next": "Next Month >",
        "accounts_title": "My Accounts",
        "accounts_new": "+ New Account",
        "accounts_funded": "Funded",
        "accounts_challenge": "Challenge",
        "accounts_lost": "Lost",
        "load_title": "Quick Log",
        "load_mt5_title": "Import from MT5",
        "load_mt5_label": "Which account do you want to load trades to?",
        "load_select_acc": "Select account...",
        "load_mt5_desc": "Export your MT5 history as <strong>Excel (XLSX)</strong> and import it here.",
        "load_btn_import": "📂 Import MT5 Excel",
        "load_new_trade": "New Trade",
        "load_acc": "Account",
        "load_date": "Date",
        "load_type": "Type",
        "load_manual": "Manual",
        "load_algo": "Algo",
        "load_instrument": "Instrument",
        "load_dir": "Direction",
        "load_gross": "Gross Profit ($)",
        "load_comms": "Commission ($)",
        "load_swap": "Swap ($)",
        "load_save_manual": "Save Manual",
        "load_algo_net": "Daily Net Result ($)",
        "load_algo_tps": "TPs",
        "load_algo_sls": "SLs",
        "load_save_algo": "Save Algo",
        "load_history": "Recent History",
        "real_title": "Capital Flow (Real)",
        "real_log": "Log Movement",
        "real_type": "Type",
        "real_type_expense": "Expense (Challenge Buy)",
        "real_type_withdrawal": "Withdrawal (Payout)",
        "real_date": "Date",
        "real_exp_acc": "Which account did you buy?",
        "real_exp_amount": "Amount ($)",
        "real_btn_exp": "Log Expense",
        "real_with_acc": "Source Account",
        "real_with_amount": "Total Amount Withdrawn ($)",
        "real_with_split": "Split % (Your %)",
        "real_with_net": "Your Net Profit ($)",
        "real_btn_with": "Log Withdrawal",
        "real_exp_history": "Expense History",
        "real_with_history": "Payout History",
        "journal_title": "Trading Journal",
        "journal_filter": "Filter by date:",
        "journal_from": "From:",
        "journal_to": "To:",
        "journal_btn_filter": "Filter",
        "journal_btn_clear": "Clear",
        "journal_load": "Log Trade",
        "journal_f_date": "Date",
        "journal_f_time": "Time",
        "journal_f_asset": "Asset",
        "journal_f_dir": "Direction",
        "journal_dir_buy": "Buy",
        "journal_dir_sell": "Sell",
        "journal_f_criteria": "Entry Criteria",
        "journal_f_result": "Result",
        "journal_f_pnl": "P&L ($)",
        "journal_f_img": "Image Link",
        "journal_btn_submit": "Log Trade",
        "config_title": "⚙️ Settings",
        "config_desc": "Customize your assets, result types, and entry criteria. These will be used in the Journal and Load Trade.",
        "sec_title": "Security & Backup",
        "sec_desc": "Here you can save a backup of all your data (Accounts, Trades, Diary, Journal) in a JSON file.<br>We recommend saving this file in Google Drive or Dropbox.",
        "sec_backup_title": "💾 Create Backup",
        "sec_backup_desc": "Download a file with all your current data.",
        "sec_btn_backup": "Download Backup File",
        "sec_restore_title": "📂 Restore Backup",
        "sec_restore_desc": "Load a backup file to recover your data.",
        "sec_btn_restore": "Load Backup File",
        "modal_acc_title": "Account Details",
        "modal_acc_firm": "Prop Firm",
        "modal_acc_size": "Size ($)",
        "modal_acc_cost": "Cost ($)",
        "modal_acc_login": "Login / Account No.",
        "modal_acc_login_ph": "Optional",
        "modal_acc_status": "Status",
        "modal_acc_st_chal": "Challenge",
        "modal_acc_st_fun": "Funded",
        "modal_acc_st_lost": "Lost",
        "modal_acc_phase": "Current Phase",
        "modal_acc_ph1": "Phase 1",
        "modal_acc_ph2": "Phase 2",
        "modal_acc_target": "Profit Target (%)",
        "modal_acc_rules": "Rules",
        "modal_acc_minwd": "Minimum Withdrawal ($)",
        "modal_btn_save": "Save",
        "modal_btn_del": "Delete Account",
        "wiz_title": "🚀 Welcome to PropPilot",
        "wiz_desc": "To get started, choose a template that fits your trading style. You can change it later in ⚙️ Settings.",
        "wiz_fut": "Futures",
        "wiz_cust": "Custom",
        "wiz_cust_desc": "Start from scratch<br>Configure everything manually",
        "wiz_skip": "Skip for now (use default values)",
        "upg_title": "💎 Upgrade to Pro",
        "upg_incl": "What does Pro include?",
        "upg_li1": "✓ Unlimited funding accounts",
        "upg_li2": "✓ Unlimited manual & algo trades",
        "upg_li3": "✓ Automatic MT5 import",
        "cfg_assets": "📈 My Assets",
        "cfg_no_assets": "No assets configured",
        "cfg_add_asset": "+ Add Asset",
        "cfg_results": "🎯 Result Types",
        "cfg_no_results": "No types configured",
        "cfg_add_result": "+ Add Result",
        "cfg_no_criteria": "No criteria configured",
        "cfg_add_criteria": "+ Add Criterion",
        "cfg_quick_actions": "⚡ Quick Actions",
        "cfg_quick_desc": "Load a predefined template. This will replace your current configuration.",
        "cfg_template_forex": "📊 Forex Template",
        "cfg_template_crypto": "🪙 Crypto Template",
        "cfg_template_futures": "📉 Futures Template",
        "cfg_field_name": "Field name:",
        "cfg_lang_label": "Language / Idioma:",
        "cfg_no_data": "No data found.",
        "cfg_placeholder_asset_id": "Ex: XAUUSD",
        "cfg_placeholder_asset_label": "Ex: Gold (XAUUSD)",
        "cfg_placeholder_result_id": "Ex: TP 1",
        "cfg_placeholder_criteria": "Ex: Support/Resistance",
        "cfg_confirm_template": "Replace configuration with the selected template?",
        "upg_li4": "✓ Advanced Journal & Stats",
        "upg_li5": "✓ Priority Support & Updates",
        "upg_btn_buy": "Get Pro License ($49)",
        "upg_one_time": "One-time payment. Lifetime access.",
        "upg_already_have": "Already have a license key?",
        "upg_btn_activate": "Activate",
        "upg_verifying": "Verifying...",
        "upg_success": "License activated! You now have Pro access.",
        "upg_invalid": "Invalid or already used key.",
        "upg_error": "Connection error. Please try again.",
        "sec_license_title": "License Management",
        "sec_lic_status": "License Status:",
        "sec_lic_active": "ACTIVE (PRO)",
        "sec_lic_free": "BASIC (FREE)",
        "sec_lic_key": "Key:",
        "sec_lic_date": "Activated on:",
        "sec_btn_deactivate": "Deactivate License on this PC",
        "sec_confirm_deactivate": "Are you sure you want to deactivate the license on this PC?",
    }
};

async function loadUserConfig() {
    let config = await DataService.load('traderManagerConfig', DEFAULT_CONFIG);
    
    // Migration: If user was on Spanish but we want English as default for PropPilot
    const hasMigrated = await DataService.load('traderManagerMigratedEn', 'false');
    if (hasMigrated === 'false') {
        config.lang = 'en';
        await DataService.save('traderManagerMigratedEn', 'true');
        await DataService.save('traderManagerConfig', config);
    }
    
    return config;
}

async function saveUserConfig(config) {
    await DataService.save('traderManagerConfig', config);
    applyLanguage();
}

let userConfig = DEFAULT_CONFIG;

function applyLanguage() {
    const lang = userConfig.lang || 'en';
    document.documentElement.lang = lang; // Set document language for native date pickers
    document.querySelectorAll('[data-i18n]').forEach(el => {
        const key = el.getAttribute('data-i18n');
        if (translations[lang] && translations[lang][key]) {
            // Handle placeholders inside elements, or direct text
            if (el.childNodes.length === 1 && el.childNodes[0].nodeType === 3) {
                 el.textContent = translations[lang][key];
            } else {
                 el.innerHTML = translations[lang][key];
            }
        }
    });
}

function getAssets() { return userConfig.assets || DEFAULT_CONFIG.assets; }
function getResultTypes() { return userConfig.resultTypes || DEFAULT_CONFIG.resultTypes; }
function getEntryCriteria() { return userConfig.entryCriteria || DEFAULT_CONFIG.entryCriteria; }
function getWinTypes() { return getResultTypes().filter(r => r.category === 'win'); }
function getLossTypes() { return getResultTypes().filter(r => r.category === 'loss'); }
function getNeutralTypes() { return getResultTypes().filter(r => r.category === 'neutral'); }

function populateDynamicSelects() {
    // Journal asset select
    const assetSel = document.getElementById('asset');
    if (assetSel) {
        assetSel.innerHTML = getAssets().map(a => `<option value="${a.id}">${a.label}</option>`).join('');
    }
    // Journal result type select
    const resSel = document.getElementById('resultType');
    if (resSel) {
        resSel.innerHTML = getResultTypes().map(r => `<option value="${r.id}">${r.label}</option>`).join('');
    }
    // Journal zone/criteria select
    const zoneSel = document.getElementById('zone');
    if (zoneSel) {
        zoneSel.innerHTML = getEntryCriteria().map(z => `<option value="${z.id}">${z.label}</option>`).join('');
    }
    // Fondeo instrument select
    const opInst = document.getElementById('op-instrument');
    if (opInst) {
        opInst.innerHTML = getAssets().map(a => `<option value="${a.id}">${a.label}</option>`).join('');
    }
    // Update criteria label
    const criteriaLabel = document.querySelector('label[for="zone"], #zone-label');
    if (criteriaLabel) criteriaLabel.textContent = userConfig.criteriaLabel || 'Criterio de Entrada';
}

// ===================== SETUP WIZARD =====================
function checkSetupWizard() {
    if (!userConfig.setupDone) {
        document.getElementById('setupWizardModal').style.display = 'flex';
    }
}

function closeSetupWizard() {
    document.getElementById('setupWizardModal').style.display = 'none';
}

function applyWizardTemplate(template) {
    const templates = {
        forex: {
            assets: [
                { id: 'XAUUSD', label: 'Gold (XAUUSD)' },
                { id: 'EURUSD', label: 'Euro (EURUSD)' },
                { id: 'GBPUSD', label: 'Pound (GBPUSD)' },
                { id: 'USDJPY', label: 'Yen (USDJPY)' },
                { id: 'GBPJPY', label: 'GBPJPY' }
            ],
            resultTypes: [
                { id: 'SL', label: 'Stop Loss', category: 'loss', color: 'var(--error-color)' },
                { id: 'TP', label: 'Take Profit', category: 'win', color: 'var(--success-color)' },
                { id: 'BE', label: 'Break Even', category: 'neutral', color: 'var(--warning-color)' },
                { id: 'PARTIAL', label: 'Partial', category: 'win', color: 'var(--success-color)' }
            ],
            entryCriteria: [
                { id: 'Support/Resistance', label: 'Support/Resistance' },
                { id: 'Trend', label: 'Trend' },
                { id: 'Range', label: 'Range' },
                { id: 'Breakout', label: 'Breakout' }
            ],
            criteriaLabel: 'Setup Type'
        },
        crypto: {
            assets: [
                { id: 'BTCUSDT', label: 'Bitcoin (BTC)' },
                { id: 'ETHUSDT', label: 'Ethereum (ETH)' },
                { id: 'SOLUSDT', label: 'Solana (SOL)' },
                { id: 'XRPUSDT', label: 'Ripple (XRP)' }
            ],
            resultTypes: [
                { id: 'SL', label: 'Stop Loss', category: 'loss', color: 'var(--error-color)' },
                { id: 'TP', label: 'Take Profit', category: 'win', color: 'var(--success-color)' },
                { id: 'LIQUIDATED', label: 'Liquidated', category: 'loss', color: 'var(--error-color)' },
                { id: 'BE', label: 'Break Even', category: 'neutral', color: 'var(--warning-color)' }
            ],
            entryCriteria: [
                { id: 'Spot', label: 'Spot' },
                { id: 'Long', label: 'Long Leverage' },
                { id: 'Short', label: 'Short Leverage' }
            ],
            criteriaLabel: 'Trade Type'
        },
        futures: {
            assets: [
                { id: 'ES', label: 'S&P 500 (ES)' },
                { id: 'NQ', label: 'Nasdaq (NQ)' },
                { id: 'YM', label: 'Dow Jones (YM)' },
                { id: 'CL', label: 'Crude Oil (CL)' },
                { id: 'GC', label: 'Gold (GC)' }
            ],
            resultTypes: [
                { id: 'SL', label: 'Stop Loss', category: 'loss', color: 'var(--error-color)' },
                { id: 'TP', label: 'Take Profit', category: 'win', color: 'var(--success-color)' },
                { id: 'BE', label: 'Break Even', category: 'neutral', color: 'var(--warning-color)' },
                { id: 'TRAIL', label: 'Trailing Stop', category: 'win', color: 'var(--success-color)' }
            ],
            entryCriteria: [
                { id: 'Order Flow', label: 'Order Flow' },
                { id: 'Price Action', label: 'Price Action' },
                { id: 'Indicators', label: 'Indicators' }
            ],
            criteriaLabel: 'Entry Method'
        },
        custom: {
            assets: [],
            resultTypes: [
                { id: 'SL', label: 'Stop Loss', category: 'loss', color: 'var(--error-color)' },
                { id: 'TP', label: 'Take Profit', category: 'win', color: 'var(--success-color)' }
            ],
            entryCriteria: [],
            criteriaLabel: 'Entry Criteria'
        }
    };
    const tpl = templates[template];
    if (tpl) {
        userConfig = { ...userConfig, ...tpl, setupDone: true };
        saveUserConfig(userConfig);
        populateDynamicSelects();
        closeSetupWizard();
        renderConfigPanel();
    }
}

// ===================== CONFIG PANEL =====================
function renderConfigPanel() {
    const container = document.getElementById('config-content');
    if (!container) return;
    const lang = userConfig.lang || 'en';
    const t = (key) => translations[lang][key] || key;

    // Assets section
    const assetsHtml = getAssets().map((a, i) => `
        <div style="display:flex; justify-content:space-between; align-items:center; padding:6px 10px; background:#252525; border-radius:4px; margin-bottom:4px;">
            <span><strong>${a.id}</strong> — ${a.label}</span>
            <button class="btn-small btn-danger" onclick="removeConfigItem('assets', ${i})">✕</button>
        </div>
    `).join('');

    // Result types section
    const resultHtml = getResultTypes().map((r, i) => `
        <div style="display:flex; justify-content:space-between; align-items:center; padding:6px 10px; background:#252525; border-radius:4px; margin-bottom:4px;">
            <span>
                <span style="display:inline-block; width:10px; height:10px; border-radius:50%; background:${r.color}; margin-right:6px;"></span>
                <strong>${r.id}</strong> (${r.category === 'win' ? '✅ Win' : r.category === 'loss' ? '❌ Loss' : '⚪ Neutral'})
            </span>
            <button class="btn-small btn-danger" onclick="removeConfigItem('resultTypes', ${i})">✕</button>
        </div>
    `).join('');

    // Entry criteria section
    const criteriaHtml = getEntryCriteria().map((c, i) => `
        <div style="display:flex; justify-content:space-between; align-items:center; padding:6px 10px; background:#252525; border-radius:4px; margin-bottom:4px;">
            <span>${c.label}</span>
            <button class="btn-small btn-danger" onclick="removeConfigItem('entryCriteria', ${i})">✕</button>
        </div>
    `).join('');

    container.innerHTML = `
        <div class="grid" style="grid-template-columns: 1fr 1fr; gap:20px;">
            <!-- Assets -->
            <div class="card">
                <h3 style="margin-bottom:10px;">${t('cfg_assets')}</h3>
                <div style="margin-bottom:10px; max-height:200px; overflow-y:auto;">${assetsHtml || `<p style="color:#555">${t('cfg_no_assets')}</p>`}</div>
                <div class="form-row">
                    <div><input type="text" id="cfg-asset-id" placeholder="${t('cfg_placeholder_asset_id')}"></div>
                    <div><input type="text" id="cfg-asset-label" placeholder="${t('cfg_placeholder_asset_label')}"></div>
                </div>
                <button class="btn btn-secondary" onclick="addConfigAsset()">${t('cfg_add_asset')}</button>
            </div>
            <!-- Result Types -->
            <div class="card">
                <h3 style="margin-bottom:10px;">${t('cfg_results')}</h3>
                <div style="margin-bottom:10px; max-height:200px; overflow-y:auto;">${resultHtml || `<p style="color:#555">${t('cfg_no_results')}</p>`}</div>
                <div class="form-row">
                    <div><input type="text" id="cfg-result-id" placeholder="${t('cfg_placeholder_result_id')}"></div>
                    <div>
                        <select id="cfg-result-cat">
                            <option value="win">✅ Win</option>
                            <option value="loss">❌ Loss</option>
                            <option value="neutral">⚪ Neutral</option>
                        </select>
                    </div>
                </div>
                <button class="btn btn-secondary" onclick="addConfigResult()">${t('cfg_add_result')}</button>
            </div>
        </div>
        <div class="grid" style="grid-template-columns: 1fr 1fr; gap:20px; margin-top:20px;">
            <!-- Entry Criteria -->
            <div class="card">
                <h3 style="margin-bottom:10px;">📋 ${userConfig.criteriaLabel || t('journal_f_criteria')}</h3>
                <div style="margin-bottom:10px;">
                    <label>${t('cfg_field_name')}</label>
                    <input type="text" id="cfg-criteria-label" value="${userConfig.criteriaLabel || t('journal_f_criteria')}" onchange="updateCriteriaLabel(this.value)">
                </div>
                <div style="margin-bottom:10px; max-height:200px; overflow-y:auto;">${criteriaHtml || `<p style="color:#555">${t('cfg_no_criteria')}</p>`}</div>
                <div><input type="text" id="cfg-criteria-value" placeholder="${t('cfg_placeholder_criteria')}" style="margin-bottom:8px;"></div>
                <button class="btn btn-secondary" onclick="addConfigCriteria()">${t('cfg_add_criteria')}</button>
            </div>
            <!-- Quick Actions & System -->
            <div class="card">
                <h3 style="margin-bottom:10px;" data-i18n="nav_system">${t('nav_system')}</h3>
                <div style="margin-bottom:20px;">
                    <label style="display:block; margin-bottom:5px;">${t('cfg_lang_label')}</label>
                    <select id="cfg-language" onchange="userConfig.lang=this.value; saveUserConfig(userConfig);" style="width:100%; padding:8px; border-radius:4px; background:#1e1e1e; border:1px solid #333; color:#fff;">
                        <option value="es" ${lang === 'es' ? 'selected' : ''}>Español</option>
                        <option value="en" ${lang === 'en' ? 'selected' : ''}>English</option>
                    </select>
                </div>
                <h3 style="margin-bottom:10px; font-size:1rem; margin-top:15px;">${t('cfg_quick_actions')}</h3>
                <p style="font-size:0.85rem; color:#aaa; margin-bottom:15px;">${t('cfg_quick_desc')}</p>
                <button class="btn" style="margin-bottom:8px; width:100%;" onclick="if(confirm('${t('cfg_confirm_template')}'))applyWizardTemplate('forex')">${t('cfg_template_forex')}</button>
                <button class="btn" style="margin-bottom:8px; width:100%;" onclick="if(confirm('${t('cfg_confirm_template')}'))applyWizardTemplate('crypto')">${t('cfg_template_crypto')}</button>
                <button class="btn" style="margin-bottom:8px; width:100%;" onclick="if(confirm('${t('cfg_confirm_template')}'))applyWizardTemplate('futures')">${t('cfg_template_futures')}</button>
            </div>
        </div>
    `;
}

window.addConfigAsset = function() {
    const id = document.getElementById('cfg-asset-id').value.trim();
    const label = document.getElementById('cfg-asset-label').value.trim() || id;
    if (!id) return;
    userConfig.assets.push({ id, label });
    saveUserConfig(userConfig);
    populateDynamicSelects();
    renderConfigPanel();
};

window.addConfigResult = function() {
    const id = document.getElementById('cfg-result-id').value.trim();
    const cat = document.getElementById('cfg-result-cat').value;
    if (!id) return;
    const colorMap = { win: 'var(--success-color)', loss: 'var(--error-color)', neutral: 'var(--warning-color)' };
    userConfig.resultTypes.push({ id, label: id, category: cat, color: colorMap[cat] });
    saveUserConfig(userConfig);
    populateDynamicSelects();
    renderConfigPanel();
};

window.addConfigCriteria = function() {
    const val = document.getElementById('cfg-criteria-value').value.trim();
    if (!val) return;
    userConfig.entryCriteria.push({ id: val, label: val });
    saveUserConfig(userConfig);
    populateDynamicSelects();
    renderConfigPanel();
};

window.removeConfigItem = function(key, index) {
    userConfig[key].splice(index, 1);
    saveUserConfig(userConfig);
    populateDynamicSelects();
    renderConfigPanel();
};

window.updateCriteriaLabel = function(val) {
    userConfig.criteriaLabel = val;
    saveUserConfig(userConfig);
    populateDynamicSelects();
};

// ===================== LOGICA GENERAL =====================
    function toggleSidebar() {
        const sidebar = document.getElementById('sidebar');
        const openBtn = document.getElementById('openSidebarBtn');
        sidebar.classList.toggle('collapsed');
        openBtn.style.display = sidebar.classList.contains('collapsed') ? 'block' : 'none';
    }

    function togglePrivacyMode() {
        const isChecked = document.getElementById('privacy-toggle').checked;
        if(isChecked) document.body.classList.add('privacy-mode');
        else document.body.classList.remove('privacy-mode');
    }

    function showSection(id) {
        document.querySelectorAll('.section').forEach(el => el.classList.remove('active'));
        document.getElementById(id).classList.add('active');
        document.querySelectorAll('.nav-btn').forEach(btn => btn.classList.remove('active'));
        const activeBtn = document.querySelector(`.nav-btn[onclick="showSection('${id}')"]`);
        if(activeBtn) activeBtn.classList.add('active');

        if(id === 'dashboard') { renderDashboard(); renderDashboardReports(); }
        if(id === 'diarioSesion') { renderSessionCalendar(); }
        if(id === 'cuentas') renderAccounts();
        if(id === 'operativa') { populateAccountSelect(); renderRecentFondeoTrades(); }
        if(id === 'dineroReal') { initDineroReal(); }
        if(id === 'estadistica') {
            const advancedContent = document.getElementById('journal-advanced-content');
            const overlay = document.getElementById('journal-pro-overlay');
            if (!canUseJournal()) {
                if (advancedContent) advancedContent.style.filter = 'blur(5px)';
                if (overlay) overlay.style.display = 'flex';
            } else {
                if (advancedContent) advancedContent.style.filter = 'none';
                if (overlay) overlay.style.display = 'none';
            }
            populateDynamicSelects(); if(window.journalApp) window.journalApp.updateView();
        }
        if(id === 'configuracion') { renderConfigPanel(); }
        if(id === 'seguridad') { updateLicenseSection(); }
    }

    // ===================== DATOS =====================
    let propData = { 
        accounts: [], trades: [], cashflow: [], sessionNotes: [], sessionDiary: {}
    };

    function savePropData() { DataService.save('propFirmManagerData', propData); }

    // ===================== DASHBOARD =====================
    let dashReportChart = null;

    function renderDashboard() {
        let totalInvested = 0; let totalWithdrawn = 0;
        propData.cashflow.forEach(f => {
            if(f.type === 'expense') totalInvested += f.amount;
            if(f.type === 'withdrawal') totalWithdrawn += f.netAmount || f.amount;
        });

        const neto = totalWithdrawn - totalInvested;
        document.getElementById('stat-invertido').innerText = `$${totalInvested.toLocaleString()}`;
        document.getElementById('stat-retirado').innerText = `$${totalWithdrawn.toLocaleString()}`;
        const netoEl = document.getElementById('stat-neto');
        netoEl.innerText = `$${neto.toLocaleString()}`;
        netoEl.style.color = neto >= 0 ? 'var(--success-color)' : 'var(--error-color)';

        let fundedCapital = 0; let challengeCapital = 0;
        propData.accounts.forEach(acc => {
            if(acc.status === 'funded') fundedCapital += acc.size;
            if(acc.status === 'challenge') challengeCapital += acc.size;
        });
        document.getElementById('stat-capital-funded').innerText = `$${fundedCapital.toLocaleString()}`;
        document.getElementById('stat-capital-challenge').innerText = `$${challengeCapital.toLocaleString()}`;

        const now = new Date(); 
        const currentMonth = now.getMonth(); const currentYear = now.getFullYear();
        const fundedIds = propData.accounts.filter(a => a.status === 'funded').map(a => a.id);
        let monthPnl = 0;
        propData.trades.forEach(t => {
            if(fundedIds.includes(t.accId)) {
                const parts = t.date.split('-');
                const tYear = parseInt(parts[0]);
                const tMonth = parseInt(parts[1]) - 1;
                if(tYear === currentYear && tMonth === currentMonth) monthPnl += t.netPnl || t.result || 0;
            }
        });

        const pnlEl = document.getElementById('stat-pnl-mes');
        pnlEl.innerText = `$${monthPnl.toLocaleString()}`;
        pnlEl.style.color = monthPnl >= 0 ? 'var(--success-color)' : 'var(--error-color)';
    }

    // --- Dashboard Reports Logic ---
    function clearDashFilters() {
        document.getElementById('rep-status').value = 'funded';
        document.getElementById('rep-from').value = '';
        document.getElementById('rep-to').value = '';
        renderDashboardReports();
    }

    function renderDashboardReports() {
        const status = document.getElementById('rep-status').value;
        const from = document.getElementById('rep-from').value;
        const to = document.getElementById('rep-to').value;

        const accIds = propData.accounts.filter(a => a.status === status).map(a => a.id);
        const startCapital = propData.accounts.filter(a => a.status === status).reduce((sum, a) => sum + a.size, 0);

        const trades = propData.trades.filter(t => {
            if(!accIds.includes(t.accId)) return false;
            if(from && t.date < from) return false;
            if(to && t.date > to) return false;
            return true;
        });

        const manualTrades = trades.filter(t => t.type === 'manual');
        const algoTrades = trades.filter(t => t.type === 'algo');

        const totalPnl = trades.reduce((s,t) => s + (t.netPnl || t.result||0), 0);
        const manualPnl = manualTrades.reduce((s,t) => s + (t.netPnl || t.result||0), 0);
        const algoPnl = algoTrades.reduce((s,t) => s + (t.netPnl || t.result||0), 0);
        
        const wins = manualTrades.filter(t => (t.netPnl || t.result) > 0);
        const losses = manualTrades.filter(t => (t.netPnl || t.result) < 0);
        
        const wr = manualTrades.length ? ((wins.length / manualTrades.length) * 100).toFixed(1) : 0;
        const avgWin = wins.length ? wins.reduce((s,t) => s + (t.netPnl || t.result), 0) / wins.length : 0;
        const avgLoss = losses.length ? Math.abs(losses.reduce((s,t) => s + (t.netPnl || t.result), 0) / losses.length) : 0;
        
        const grossWins = wins.reduce((s,t) => s + (t.netPnl || t.result), 0);
        const grossLoss = Math.abs(losses.reduce((s,t) => s + (t.netPnl || t.result), 0));
        const profitFactor = (grossLoss > 0) ? (grossWins / grossLoss) : (grossWins > 0 ? Infinity : 0);

        // --- ACTUALIZACIÓN DE UI ---
        document.getElementById('rep-total-pnl').innerText = `$${totalPnl.toFixed(2)}`;
        document.getElementById('rep-total-pnl').style.color = totalPnl >= 0 ? 'var(--success-color)' : 'var(--error-color)';
        
        document.getElementById('rep-manual-pnl').innerText = `$${manualPnl.toFixed(2)}`;
        document.getElementById('rep-manual-pnl').style.color = manualPnl >= 0 ? 'var(--success-color)' : 'var(--error-color)';

        document.getElementById('rep-algo-pnl').innerText = `$${algoPnl.toFixed(2)}`;
        document.getElementById('rep-algo-pnl').style.color = algoPnl >= 0 ? 'var(--success-color)' : 'var(--error-color)';

        document.getElementById('rep-wr').innerText = wr + '%';
        
        const pfEl = document.getElementById('rep-pf');
        pfEl.innerText = profitFactor === Infinity ? '∞' : profitFactor.toFixed(2);
        pfEl.style.color = profitFactor >= 1.5 ? 'var(--success-color)' : (profitFactor > 0 ? 'var(--warning-color)' : 'var(--error-color)');
        
        document.getElementById('rep-total-trades').innerText = manualTrades.length;
        document.getElementById('rep-wins').innerText = wins.length;
        document.getElementById('rep-losses').innerText = losses.length;
        document.getElementById('rep-avg-win').innerText = `$${avgWin.toFixed(2)}`;
        document.getElementById('rep-avg-loss').innerText = `$${avgLoss.toFixed(2)}`;
        
        // Chart
        const ctx = document.getElementById('repEquityChart').getContext('2d');
        
        // Global Chart Defaults
        Chart.defaults.color = '#94a3b8';
        Chart.defaults.font.family = "'Inter', sans-serif";
        Chart.defaults.borderColor = 'rgba(255,255,255,0.06)';

        if(dashReportChart) dashReportChart.destroy();
        
        const dataByDate = {};
        trades.sort((a,b) => a.date.localeCompare(b.date)).forEach(t => {
            if(!dataByDate[t.date]) dataByDate[t.date] = 0;
            dataByDate[t.date] += (t.netPnl || t.result || 0);
        });
        const sortedDates = Object.keys(dataByDate).sort();
        let cum = startCapital;
        const chartData = sortedDates.map(d => { cum += dataByDate[d]; return cum; });

        dashReportChart = new Chart(ctx, {
            type: 'line',
            data: {
                labels: ['Inicio', ...sortedDates],
                datasets: [{
                    label: 'Equity',
                    data: [startCapital, ...chartData],
                    borderColor: '#a855f7',
                    backgroundColor: 'rgba(168, 85, 247, 0.1)',
                    fill: true,
                    tension: 0.4,
                    borderWidth: 3,
                    pointRadius: 0
                }]
            },
            options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: { display: false }, y: { grid: { color: '#333' } } } }
        });
    }

    // ===================== CUENTAS =====================
    function openAccountModal(id = null) {
        document.getElementById('acc-id').value = '';
        document.getElementById('acc-firm').value = '';
        document.getElementById('acc-size').value = '';
        document.getElementById('acc-cost').value = '';
        document.getElementById('acc-login').value = '';
        document.getElementById('acc-status').value = 'challenge';
        document.getElementById('acc-maxdd').value = '';
        document.getElementById('acc-dailydd').value = '';
        document.getElementById('acc-minwd').value = '';
        document.getElementById('acc-objective').value = '';
        document.getElementById('acc-phase').value = '1';
        document.getElementById('btn-del-acc').style.display = 'none';
        togglePhaseSelector();

        if(id) {
            const acc = propData.accounts.find(a => a.id === id);
            if(acc) {
                document.getElementById('acc-id').value = acc.id;
                document.getElementById('acc-firm').value = acc.firm;
                document.getElementById('acc-size').value = acc.size;
                document.getElementById('acc-cost').value = acc.cost;
                document.getElementById('acc-login').value = acc.login || '';
                document.getElementById('acc-status').value = acc.status;
                document.getElementById('acc-maxdd').value = acc.rules?.maxDD || '';
                document.getElementById('acc-dailydd').value = acc.rules?.dailyDD || '';
                document.getElementById('acc-minwd').value = acc.rules?.minWD || '';
                document.getElementById('acc-objective').value = acc.objective || '';
                if(acc.phase) document.getElementById('acc-phase').value = acc.phase;
                togglePhaseSelector();
                document.getElementById('btn-del-acc').style.display = 'block';
            }
        }
        document.getElementById('accountModal').style.display = 'flex';
    }
    function closeAccModal() { document.getElementById('accountModal').style.display = 'none'; }
    
    function togglePhaseSelector() {
        const status = document.getElementById('acc-status').value;
        document.getElementById('phase-container').style.display = status === 'challenge' ? 'block' : 'none';
        document.getElementById('objective-container').style.display = status === 'challenge' ? 'block' : 'none';
    }

    function saveAccount() {
        const id = document.getElementById('acc-id').value;
        const phase = document.getElementById('acc-phase').value;
        let objective = parseFloat(document.getElementById('acc-objective').value);
        if (isNaN(objective)) objective = phase === '1' ? 10 : 5;

        const accData = {
            id: id || 'acc_' + Date.now(),
            firm: document.getElementById('acc-firm').value,
            size: parseFloat(document.getElementById('acc-size').value),
            cost: parseFloat(document.getElementById('acc-cost').value),
            login: document.getElementById('acc-login').value,
            status: document.getElementById('acc-status').value,
            phase: phase,
            objective: objective,
            rules: {
                maxDD: parseFloat(document.getElementById('acc-maxdd').value) || null,
                dailyDD: parseFloat(document.getElementById('acc-dailydd').value) || null,
                minWD: parseFloat(document.getElementById('acc-minwd').value) || null
            }
        };
        if(!accData.firm || !accData.size || !accData.cost) { console.log("Faltan datos"); return; }

        if (id) {
            const index = propData.accounts.findIndex(a => a.id === id);
            propData.accounts[index] = accData;
        } else {
            if (!canAddAccount()) { showUpgradePrompt('accounts'); return; }
            propData.accounts.push(accData);
        }

        savePropData();
        closeAccModal();
        renderAccounts();
        populateFundedAccountsSelect();
    }

    function deleteAccount() {
        const id = document.getElementById('acc-id').value;
        if(!id) return;
        propData.accounts = propData.accounts.filter(a => a.id !== id);
        propData.trades = propData.trades.filter(t => t.accId !== id);
        propData.cashflow = propData.cashflow.filter(f => f.accId !== id);
        savePropData();
        closeAccModal();
        renderAccounts();
    }

    function renderAccounts() {
        ['funded', 'challenge', 'lost'].forEach(s => document.getElementById(`grid-${s}`).innerHTML = '');
        let counts = { funded: 0, challenge: 0, lost: 0 };

        [...propData.accounts].sort((a, b) => ({funded:1,challenge:2,lost:3}[a.status] - {funded:1,challenge:2,lost:3}[b.status]))
        .forEach(acc => {
            const profit = propData.trades.filter(t => t.accId === acc.id).reduce((sum, t) => sum + (t.netPnl || t.result || 0), 0);
            const totalWithdrawn = propData.cashflow.filter(f => f.accId === acc.id && f.type === 'withdrawal').reduce((sum, f) => sum + (f.amount || 0), 0);
            const myWithdrawn = propData.cashflow.filter(f => f.accId === acc.id && f.type === 'withdrawal').reduce((sum, f) => sum + (f.netAmount || f.amount), 0);
            
            const balance = profit - totalWithdrawn;

            let progressHTML = '';
            if (acc.status === 'challenge') {
                const targetPercent = acc.objective || 10;
                const currentPercent = (profit / acc.size) * 100;
                progressHTML = `
                    <div style="margin-top:10px;">
                        <div style="display:flex; justify-content:space-between; font-size:0.7rem; color:#aaa;">
                            <span>Obj: ${targetPercent}%</span><span>${currentPercent.toFixed(1)}%</span>
                        </div>
                        <div style="background:#333; height:4px; border-radius:2px; overflow:hidden;">
                            <div style="width:${Math.min(100, (currentPercent/targetPercent)*100)}%; background:var(--warning-color); height:100%;"></div>
                        </div>
                    </div>`;
            }

            const card = document.createElement('div');
            card.className = 'card'; card.style.cursor = 'pointer';
            card.onclick = () => openDetailModal(acc.id);
            card.innerHTML = `
                <div style="display:flex; justify-content:space-between; margin-bottom:10px;">
                    <div style="font-size:1.1rem; font-weight:bold;">${acc.firm}</div>
                    <span class="status-badge status-${acc.status}">${acc.status}</span>
                </div>
                <div style="color:#aaa; font-size:0.9rem;">Size: $${acc.size.toLocaleString()}</div>
                <div style="color:#aaa; font-size:0.9rem;">Cost: $${acc.cost.toLocaleString()}</div>
                
                <div style="margin:15px 0; color:${balance >= 0 ? 'var(--success-color)' : 'var(--error-color)'}">
                    Account Balance: <strong>$${balance.toFixed(2)}</strong>
                    <div style="font-size:0.7rem; color:#777; margin-top:2px;">(Profit: $${profit.toFixed(2)} - Withdrawals: $${totalWithdrawn.toFixed(2)})</div>
                </div>
                ${progressHTML}
                <div style="margin-top:10px; padding-top:8px; border-top:1px dashed #333; font-size:0.8rem; color:#aaa;">
                    <div style="display:flex; justify-content:space-between; margin-bottom:2px;"><span>Max DD:</span> <span>${acc.rules?.maxDD || '-'}%</span></div>
                    <div style="display:flex; justify-content:space-between; margin-bottom:2px;"><span>Daily DD:</span> <span>${acc.rules?.dailyDD || '-'}%</span></div>
                    <div style="display:flex; justify-content:space-between;"><span>Min Withdrawal:</span> <span>$${acc.rules?.minWD || '-'}</span></div>
                </div>
                <button class="btn btn-outline" style="margin-top:15px;" onclick="event.stopPropagation(); openAccountModal('${acc.id}')">Edit</button>
            `;
            document.getElementById(`grid-${acc.status}`).appendChild(card);
            counts[acc.status]++;
        });

        ['funded', 'challenge', 'lost'].forEach(s => {
            document.getElementById(`count-${s}`).innerText = counts[s];
            document.getElementById(`section-${s}`).style.display = counts[s] > 0 ? 'block' : 'none';
        });
    }

    // ===================== DETALLE CUENTA =====================
    let detailChart = null;
    let currentDetailAccId = null;
    let currentViewDate = new Date();
    let currentTab = 'calendar';

    function openDetailModal(id) {
        currentDetailAccId = id;
        currentViewDate = new Date();
        currentTab = 'calendar';
        renderDetailContent();
        document.getElementById('detailModal').style.display = 'flex';
    }
    function closeDetailModal() { document.getElementById('detailModal').style.display = 'none'; }
    
    function setDetailTab(tab) {
        currentTab = tab;
        renderDetailContent();
    }

    function renderDetailContent() {
        const acc = propData.accounts.find(a => a.id === currentDetailAccId);
        const profit = propData.trades.filter(t => t.accId === acc.id).reduce((sum, t) => sum + (t.netPnl || t.result || 0), 0);
        const totalWithdrawn = propData.cashflow.filter(f => f.accId === acc.id && f.type === 'withdrawal').reduce((sum, f) => sum + f.amount, 0);
        const myWithdrawn = propData.cashflow.filter(f => f.accId === acc.id && f.type === 'withdrawal').reduce((sum, f) => sum + (f.netAmount || f.amount), 0);
        const balance = profit - totalWithdrawn;

        const tabs = [
            {id:'calendar', label:'📅 Calendar'},
            {id:'trades', label:'📊 Manual'},
            {id:'algo', label:'🤖 Algo'},
            {id:'finance', label:'💰 Finances'},
            {id:'info', label:'ℹ️ Info'}
        ];
        const tabsHtml = `<div style="display:flex; gap:2px; border-bottom:1px solid var(--border-color); margin-bottom:20px; flex-wrap:wrap;">
            ${tabs.map(t => `<button style="padding:8px 16px; background:transparent; border:1px solid transparent; border-bottom:none; color:${currentTab===t.id?'#fff':'#6b7280'}; cursor:pointer; font-size:0.85rem; border-radius:8px 8px 0 0; margin-bottom:-1px; font-weight:500; ${currentTab===t.id ? 'background:#1e1e1e; color:#e0e0e0; border-color:#333; border-bottom-color:#1e1e1e;' : ''}" onclick="setDetailTab('${t.id}')">${t.label}</button>`).join('')}
        </div>`;

        let content = '';
        if(currentTab === 'calendar') content = renderAccCalendar(acc);
        else if(currentTab === 'trades') content = renderAccTrades(acc);
        else if(currentTab === 'algo') content = renderAccAlgo(acc);
        else if(currentTab === 'finance') content = renderAccFinance(acc);
        else if(currentTab === 'info') content = renderAccInfo(acc);

        document.getElementById('detail-content').innerHTML = `
            <div style="display:flex; justify-content:space-between; margin-bottom:10px;">
                <h2 style="border:none; margin:0;">${acc.firm} - $${acc.size.toLocaleString()}</h2>
                <span class="status-badge status-${acc.status}">${acc.status}</span>
            </div>
            <div style="display:flex; gap:15px; margin-bottom:20px; font-size:0.85rem; color:#aaa;">
                <span>Balance: <strong style="color:${balance>=0?'var(--success-color)':'var(--error-color)'}">$${balance.toFixed(2)}</strong></span>
                <span>Withdrawn: <strong style="color:var(--success-color)">$${myWithdrawn.toFixed(2)}</strong></span>
            </div>
            ${tabsHtml}
            <div>${content}</div>
        `;
    }

    function renderAccTrades(acc) {
        const trades = propData.trades.filter(t => t.accId === acc.id && t.type === 'manual').sort((a,b) => b.date.localeCompare(a.date));
        const rows = trades.map(t => `
            <tr>
                <td>${t.date}</td>
                <td>${t.instrument}</td>
                <td>${t.direction}</td>
                <td style="color:${(t.netPnl || t.result)>=0?'var(--success-color)':'var(--error-color)'}">$${(t.netPnl || t.result).toFixed(2)}</td>
                <td><button class="btn-small btn-danger" onclick="deletePropTrade('${t.id}')">X</button></td>
            </tr>
        `).join('');
        return `
            <div style="overflow-x:auto;"><table class="stats-table" style="width:100%; border-collapse:collapse; font-size:0.85rem"><thead><tr style="border-bottom:1px solid #333"><th style="color:#aaa; font-size:0.75rem; text-align:left; padding:6px 4px">Fecha</th><th style="color:#aaa; font-size:0.75rem; text-align:left; padding:6px 4px">Inst.</th><th style="color:#aaa; font-size:0.75rem; text-align:left; padding:6px 4px">Dir</th><th style="color:#aaa; font-size:0.75rem; text-align:left; padding:6px 4px">P&L</th><th></th></tr></thead><tbody>${rows || '<tr><td colspan="5" style="text-align:center; color:#555">Sin trades</td></tr>'}</tbody></table></div>
        `;
    }

    function renderAccAlgo(acc) {
        const algos = propData.trades.filter(t => t.accId === acc.id && t.type === 'algo').sort((a,b) => b.date.localeCompare(a.date));
        const rows = algos.map(t => `
            <tr>
                <td>${t.date}</td>
                <td style="color:${t.result>=0?'var(--success-color)':'var(--error-color)'}">$${t.result.toFixed(2)}</td>
                <td>${t.tps || 0}/${t.sls || 0}</td>
                <td><button class="btn-small btn-danger" onclick="deletePropTrade('${t.id}')">X</button></td>
            </tr>
        `).join('');
        return `<table class="stats-table" style="width:100%; border-collapse:collapse; font-size:0.85rem"><thead><tr style="border-bottom:1px solid #333"><th style="color:#aaa; font-size:0.75rem; text-align:left; padding:6px 4px">Fecha</th><th style="color:#aaa; font-size:0.75rem; text-align:left; padding:6px 4px">Resultado</th><th style="color:#aaa; font-size:0.75rem; text-align:left; padding:6px 4px">TP/SL</th><th></th></tr></thead><tbody>${rows || '<tr><td colspan="4" style="text-align:center; color:#555">Sin registros</td></tr>'}</tbody></table>`;
    }

    function renderAccFinance(acc) {
        const txs = propData.cashflow.filter(f => f.accId === acc.id).sort((a,b) => b.date.localeCompare(a.date));
        const rows = txs.map(t => {
            const typeLabel = t.type === 'expense' ? 'Fee/Compra' : 'Retiro';
            const color = t.type === 'expense' ? 'var(--error-color)' : 'var(--success-color)';
            const amount = t.type === 'withdrawal' ? (t.netAmount || t.amount) : t.amount;
            return `
                <tr>
                    <td>${t.date}</td>
                    <td><span class="status-badge status-${t.type === 'withdrawal' ? 'funded' : 'lost'}">${typeLabel}</span></td>
                    <td style="color:${color}">$${amount.toFixed(2)}</td>
                    <td>${t.desc || ''}</td>
                </tr>
            `;
        }).join('');
        return `<table class="stats-table" style="width:100%; border-collapse:collapse; font-size:0.85rem"><thead><tr style="border-bottom:1px solid #333"><th style="color:#aaa; font-size:0.75rem; text-align:left; padding:6px 4px">Fecha</th><th style="color:#aaa; font-size:0.75rem; text-align:left; padding:6px 4px">Tipo</th><th style="color:#aaa; font-size:0.75rem; text-align:left; padding:6px 4px">Monto</th><th style="color:#aaa; font-size:0.75rem; text-align:left; padding:6px 4px">Nota</th></tr></thead><tbody>${rows || '<tr><td colspan="4" style="text-align:center; color:#555">Sin movimientos</td></tr>'}</tbody></table>`;
    }

    function renderAccInfo(acc) {
        return `
            <div style="margin-top:10px; padding-top:8px; border-top:1px dashed #333; font-size:0.8rem; color:#aaa;">
                <div style="display:flex; justify-content:space-between; margin-bottom:2px;"><span>Empresa:</span> <span>${acc.firm}</span></div>
                <div style="display:flex; justify-content:space-between; margin-bottom:2px;"><span>Login:</span> <span>${acc.login || '-'}</span></div>
                <div style="display:flex; justify-content:space-between; margin-bottom:2px;"><span>Inicio:</span> <span>${acc.startDate || '-'}</span></div>
                <div style="display:flex; justify-content:space-between; margin-bottom:2px;"><span>Max DD:</span> <span>${acc.rules?.maxDD || '-'}%</span></div>
                <div style="display:flex; justify-content:space-between;"><span>Daily DD:</span> <span>${acc.rules?.dailyDD || '-'}%</span></div>
            </div>
        `;
    }

    function renderAccCalendar(acc) {
        const y = currentViewDate.getFullYear(), m = currentViewDate.getMonth();
        const firstDay = new Date(y, m, 1).getDay(); const start = firstDay === 0 ? 6 : firstDay - 1;
        const totalDays = new Date(y, m+1, 0).getDate();
        
        let header = '';
        ['L','M','M','J','V','S','D'].forEach(d => header += `<div style="font-size:0.65rem; color:#555; text-align:center; padding:2px 0;">${d}</div>`);

        let cells = '';
        for(let i=0; i<start; i++) cells += `<div style="aspect-ratio:1; background:var(--bg-color); border-radius:4px; visibility:hidden"></div>`;
        
        for(let d=1; d<=totalDays; d++) {
            const ds = `${y}-${String(m+1).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
            const tday = propData.trades.filter(t => t.accId === acc.id && t.date === ds);
            const pnl = tday.reduce((s, t) => s + (t.netPnl || t.result||0), 0);
            const cl = `aspect-ratio:1; background:${pnl!==0 ? (pnl>0?'rgba(3, 218, 198, 0.15)':'rgba(207, 66, 121, 0.15)') : 'var(--bg-color)'}; border-radius:4px; display:flex; flex-direction:column; justify-content:center; align-items:center; font-size:0.75rem; cursor:pointer; border:1px solid transparent; color:${pnl!==0 ? (pnl>0?'var(--success-color)':'var(--error-color)'):'var(--text-color)'};`;
            cells += `<div style="${cl}" onclick="openDayModalAcc('${acc.id}', '${ds}')">${d} ${pnl!==0 ? '<br>$'+pnl.toFixed(2) : ''}</div>`;
        }

        return `
            <div style="display:flex; justify-content:space-between; margin-bottom:10px;">
                <button class="btn btn-outline" onclick="navAccCal(-1)">&lt;</button>
                <strong>${currentViewDate.toLocaleString(userConfig.lang || 'en', {month:'long', year:'numeric'})}</strong>
                <button class="btn btn-outline" onclick="navAccCal(1)">&gt;</button>
            </div>
            <div style="display:grid; grid-template-columns:repeat(7, 1fr); gap:4px; margin-top:10px;">${header}${cells}</div>
        `;
    }

    function navAccCal(diff) {
        currentViewDate.setMonth(currentViewDate.getMonth() + diff);
        renderDetailContent();
    }

    // --- Day Modal ---
    window.openDayModalAcc = function(accId, dateStr) {
        const dayTrades = propData.trades.filter(t => t.accId === accId && t.date === dateStr);
        const totalPnl = dayTrades.reduce((s, t) => s + (t.netPnl || t.result||0), 0);

        const manualRows = dayTrades.filter(t => t.type === 'manual').map(t => `
            <div style="display:flex; justify-content:space-between; padding:5px 0; border-bottom:1px solid #222; font-size:0.85rem;">
                <span>${t.instrument} ${t.direction}</span>
                <span style="color:${(t.netPnl || t.result)>=0?'var(--success-color)':'var(--error-color)'}">$${(t.netPnl || t.result).toFixed(2)}</span>
                <button onclick="deletePropTrade('${t.id}')" style="font-size:0.7rem; background:none; border:none; color:var(--error-color); cursor:pointer;">X</button>
            </div>
        `).join('');

        const algoHtml = dayTrades.filter(t => t.type === 'algo').map(t => `
             <div style="display:flex; justify-content:space-between; padding:5px 0; border-bottom:1px solid #222; font-size:0.85rem;">
                <span>Algo</span>
                <span style="color:${t.result>=0?'var(--success-color)':'var(--error-color)'}">$${t.result.toFixed(2)}</span>
                <button onclick="deletePropTrade('${t.id}')" style="font-size:0.7rem; background:none; border:none; color:var(--error-color); cursor:pointer;">X</button>
            </div>
        `).join('');

        const html = `
            <div id="dayModalAcc" class="modal-overlay" style="display:flex" onclick="if(event.target===this)closeModalProp('dayModalAcc')">
                <div class="modal-large" style="width:500px; background:#1e1e1e; border:1px solid #333;">
                    <div style="display:flex; justify-content:space-between; margin-bottom:10px;">
                        <h3 style="margin:0">📅 ${dateStr}</h3>
                        <button onclick="closeModalProp('dayModalAcc')" style="background:none; border:none; color:#fff; font-size:1.2rem; cursor:pointer;">&times;</button>
                    </div>
                    <div style="font-weight:bold; font-size:1.2rem; color:${totalPnl>=0?'var(--success-color)':'var(--error-color)'}; margin-bottom:10px;">Total: $${totalPnl.toFixed(2)}</div>
                    
                    <div style="margin-bottom:15px;">
                        <strong style="font-size:0.9rem;">📊 Manual</strong>
                        ${manualRows || '<div style="color:#555; font-size:0.8rem;">Sin trades</div>'}
                    </div>

                    <div style="margin-bottom:15px;">
                        <strong style="font-size:0.9rem;">🤖 Algo</strong>
                        ${algoHtml || '<div style="color:#555; font-size:0.8rem;">Sin registro</div>'}
                    </div>
                </div>
            </div>
        `;
        document.body.insertAdjacentHTML('beforeend', html);
    };

    window.deletePropTrade = function(id) {
        propData.trades = propData.trades.filter(t => t.id !== id);
        savePropData();
        closeModalProp('dayModalAcc');
        renderDetailContent();
    };

    window.closeModalProp = function(id) {
        const el = document.getElementById(id);
        if(el) el.remove();
    }

    // ===================== OPERATIVA FONDEO =====================
    function toggleOperativaView() {
        const type = document.getElementById('op-type').value;
        document.getElementById('manual-form').style.display = type === 'manual' ? 'block' : 'none';
        document.getElementById('algo-form').style.display = type === 'algo' ? 'block' : 'none';
    }

    function populateAccountSelect() {
        const s = document.getElementById('op-account-select');
        s.innerHTML = '<option value="" disabled selected>Seleccionar...</option>';
        
        const sImport = document.getElementById('import-acc-select');
        if (sImport) sImport.innerHTML = '<option value="" disabled selected>Seleccionar cuenta...</option>';

        propData.accounts.forEach(a => { 
            if(a.status !== 'lost') {
                const opt = `<option value="${a.id}">${a.firm} ($${a.size})</option>`;
                s.innerHTML += opt;
                if (sImport) sImport.innerHTML += opt; 
            } 
        });
    }

    function saveTradeFondeo() {
        if (!canAddTrade()) { showUpgradePrompt('trades'); return; }
        const profit = parseFloat(document.getElementById('op-result').value) || 0;
        const comm = parseFloat(document.getElementById('op-commission').value) || 0;
        const swap = parseFloat(document.getElementById('op-swap').value) || 0;
        const netPnl = profit + comm + swap; 

        const trade = {
            id: 'trd_' + Date.now(),
            accId: document.getElementById('op-account-select').value,
            date: document.getElementById('op-date').value,
            type: 'manual',
            instrument: document.getElementById('op-instrument').value,
            direction: document.getElementById('op-direction').value,
            result: profit,
            netPnl: netPnl
        };
        if(!trade.accId || !trade.date) { console.log("Faltan datos"); return; }
        propData.trades.push(trade);
        savePropData();
        renderRecentFondeoTrades();
    }

    function saveAlgoSession() {
        if (!canAddTrade()) { showUpgradePrompt('trades'); return; }
        const trade = {
            id: 'trd_' + Date.now(),
            accId: document.getElementById('op-account-select').value,
            date: document.getElementById('op-date').value,
            type: 'algo',
            result: parseFloat(document.getElementById('op-algo-result').value),
            tps: document.getElementById('op-tps').value,
            sls: document.getElementById('op-sls').value
        };
        if(!trade.accId || !trade.date || isNaN(trade.result)) { console.log("Faltan datos"); return; }
        propData.trades.push(trade);
        savePropData();
        renderRecentFondeoTrades();
    }

    function renderRecentFondeoTrades() {
        const container = document.getElementById('recent-fondeo-trades');
        if(!container) return;
        container.innerHTML = '';
        const sorted = [...propData.trades].sort((a,b) => new Date(b.date) - new Date(a.date)).slice(0, 20);
        if(sorted.length === 0) container.innerHTML = '<p style="color:#777">No trades</p>';
        
        sorted.forEach(t => {
            const acc = propData.accounts.find(a => a.id === t.accId);
            const pnl = t.netPnl !== undefined ? t.netPnl : t.result;
            container.innerHTML += `
                <div style="border-bottom:1px solid var(--border-color); padding:8px 0; display:flex; justify-content:space-between; align-items:center;">
                    <div>
                        <strong>${acc ? acc.firm : 'N/A'}</strong> <span style="color:#666; font-size:0.7rem">(${t.date})</span>
                        <div style="font-size:0.8rem; color:#aaa;">${t.type==='algo'?'Algo':t.instrument} ${t.type==='manual' ? t.direction : ''}</div>
                    </div>
                    <div style="text-align:right;">
                        <div class="money-value" style="color:${pnl>=0?'var(--success-color)':'var(--error-color)'}; font-weight:bold;">$${pnl.toFixed(2)}</div>
                        <button class="btn-small btn-danger" onclick="deletePropTrade('${t.id}')">X</button>
                    </div>
                </div>
            `;
        });
    }
    // ===================== DINERO REAL =====================
    function initDineroReal() {
        document.getElementById('flow-date').valueAsDate = new Date();
        populateFundedAccountsSelect();
        toggleFlowForms();
        renderExpenses();
        renderPayouts();
        document.getElementById('flow-amount').addEventListener('input', updateNetPreview);
        document.getElementById('flow-split').addEventListener('input', updateNetPreview);
    }

    function updateNetPreview() {
        const total = parseFloat(document.getElementById('flow-amount').value) || 0;
        const split = parseFloat(document.getElementById('flow-split').value) || 0;
        const net = (total * split) / 100;
        document.getElementById('flow-net-preview').value = `$${net.toFixed(2)}`;
    }

    function toggleFlowForms() {
        const type = document.getElementById('flow-type').value;
        document.getElementById('form-expense').style.display = type === 'expense' ? 'block' : 'none';
        document.getElementById('form-withdrawal').style.display = type === 'withdrawal' ? 'block' : 'none';
    }

    function saveExpense() {
        const exp = {
            id: 'flw_' + Date.now(),
            type: 'expense',
            date: document.getElementById('flow-date').value,
            desc: document.getElementById('flow-expense-desc').value,
            amount: parseFloat(document.getElementById('flow-expense-amount').value)
        };
        if(!exp.date || !exp.desc || !exp.amount) { console.log("Faltan datos"); return; }
        propData.cashflow.push(exp);
        savePropData();
        renderExpenses();
        renderDashboard();
    }

    function saveWithdrawal() {
        const total = parseFloat(document.getElementById('flow-amount').value);
        const split = parseFloat(document.getElementById('flow-split').value);
        const net = (total * split) / 100;
        
        const wd = {
            id: 'flw_' + Date.now(),
            type: 'withdrawal',
            date: document.getElementById('flow-date').value,
            accId: document.getElementById('flow-acc-id').value,
            amount: total, 
            split: split,
            netAmount: net,
            desc: "Payout"
        };
        if(!wd.date || !wd.accId || !total) { console.log("Faltan datos"); return; }
        
        propData.cashflow.push(wd);
        savePropData();
        renderPayouts();
        renderDashboard();
        renderAccounts(); 
    }

    function populateFundedAccountsSelect() {
        const s = document.getElementById('flow-acc-id');
        s.innerHTML = '';
        const funded = propData.accounts.filter(a => a.status === 'funded');
        if(funded.length === 0) s.innerHTML = '<option value="">No funded</option>';
        funded.forEach(a => s.innerHTML += `<option value="${a.id}">${a.firm}</option>`);
    }

    function renderExpenses() {
        const list = document.getElementById('expense-list');
        list.innerHTML = '';
        const data = propData.cashflow.filter(f => f.type === 'expense').sort((a,b) => new Date(b.date) - new Date(a.date));
        if(data.length === 0) list.innerHTML = '<p style="color:#777">No expenses</p>';
        data.forEach(f => {
            list.innerHTML += `
                <div style="border-bottom:1px solid #333; padding:8px 0; display:flex; justify-content:space-between; align-items:center;">
                    <div><span style="font-size:0.7rem; color:#666">${f.date}</span><br><strong>${f.desc}</strong></div>
                    <div style="display:flex; align-items:center; gap:10px;">
                        <span class="money-value" style="color:var(--error-color); font-weight:bold;">-$${f.amount}</span>
                        <button class="btn-small btn-danger" onclick="deleteFlow('${f.id}')">X</button>
                    </div>
                </div>
            `;
        });
    }

    function renderPayouts() {
        const list = document.getElementById('payout-list');
        list.innerHTML = '';
        const data = propData.cashflow.filter(f => f.type === 'withdrawal').sort((a,b) => new Date(b.date) - new Date(a.date));
        if(data.length === 0) list.innerHTML = '<p style="color:#777">No payouts</p>';
        data.forEach(f => {
            const acc = propData.accounts.find(a => a.id === f.accId);
            list.innerHTML += `
                <div style="border-bottom:1px solid #333; padding:8px 0; display:flex; justify-content:space-between; align-items:center;">
                    <div><span style="font-size:0.7rem; color:#666">${f.date}</span><br><strong>${acc ? acc.firm : 'N/A'}</strong></div>
                    <div style="display:flex; align-items:center; gap:10px;">
                        <span class="money-value" style="color:var(--success-color); font-weight:bold;">+$${f.netAmount.toFixed(2)}</span>
                        <button class="btn-small btn-danger" onclick="deleteFlow('${f.id}')">X</button>
                    </div>
                </div>
            `;
        });
    }

    function deleteFlow(id) {
        propData.cashflow = propData.cashflow.filter(f => f.id !== id);
        savePropData();
        renderDashboard();
        renderExpenses();
        renderPayouts();
        renderAccounts();
    }

    let journalTrades = [];
    let activeTrades = [];
    let currentBalance = 5000;
    let equityChart = null;
    let distributionChart = null;

    async function initJournal() {
        journalTrades = await DataService.load('trades', []);
        activeTrades = [...journalTrades];
        window.journalTrades = journalTrades; 
        currentBalance = await DataService.load('userBalance', 5000);
        
        const balanceInput = document.getElementById('accountBalanceInput');
        if (balanceInput) {
            balanceInput.value = currentBalance;
            balanceInput.addEventListener('input', async (e) => { 
                currentBalance = parseFloat(e.target.value) || 5000; 
                await DataService.save('userBalance', currentBalance); 
                renderStats(); 
            });
        }
        
        const form = document.getElementById('tradeForm');
        const submitBtn = document.getElementById('submitBtn');
        const dateInput = document.getElementById('date');
        if (dateInput) dateInput.valueAsDate = new Date();

        if (form) {
            form.addEventListener('submit', (e) => {
                e.preventDefault();
                const id = document.getElementById('tradeId').value;
                const trade = { id: id || Date.now(), date: document.getElementById('date').value, time: document.getElementById('time').value, asset: document.getElementById('asset').value, direction: document.getElementById('direction').value, zone: document.getElementById('zone').value, resultType: document.getElementById('resultType').value, pnl: parseFloat(document.getElementById('pnl').value), imageLink: document.getElementById('imageLink').value || 'No image' };
                if (id) { 
                    const index = journalTrades.findIndex(t => t.id == id); 
                    journalTrades[index] = trade; 
                    submitBtn.textContent = translations[userConfig.lang || 'en']['journal_btn_submit'] || "Log Trade"; 
                    document.getElementById('tradeId').value = ''; 
                } else { 
                    journalTrades.push(trade); 
                }
                saveData(); applyFilter(); form.reset(); if (dateInput) dateInput.valueAsDate = new Date();
            });
        }

        window.applyFilter = function() { 
            const start = document.getElementById('filterStart').value; 
            const end = document.getElementById('filterEnd').value; 
            if (!start && !end) { 
                activeTrades = [...journalTrades]; 
            } else { 
                activeTrades = journalTrades.filter(t => { 
                    const tDate = new Date(t.date); 
                    const sDate = start ? new Date(start) : new Date('1970-01-01'); 
                    const eDate = end ? new Date(end) : new Date(); 
                    eDate.setHours(23,59,59,999); 
                    return tDate >= sDate && tDate <= eDate; 
                }); 
            } 
            updateView(); 
        };

        window.clearFilter = function() { 
            document.getElementById('filterStart').value = ''; 
            document.getElementById('filterEnd').value = ''; 
            activeTrades = [...journalTrades]; 
            updateView(); 
        };

        populateDynamicSelects();
        updateView();
    }

        function renderStats() {
            const neutralIds = getNeutralTypes().map(r => r.id);
            const winIds = getWinTypes().map(r => r.id);
            const lossIds = getLossTypes().map(r => r.id);
            const neutralTrades = activeTrades.filter(t => neutralIds.includes(t.resultType));
            const realTrades = activeTrades.filter(t => !neutralIds.includes(t.resultType));
            const totalReal = realTrades.length;
            const wins = realTrades.filter(t => winIds.includes(t.resultType)).length;
            const losses = realTrades.filter(t => lossIds.includes(t.resultType)).length;
            const winRate = totalReal > 0 ? ((wins / totalReal) * 100).toFixed(2) : 0;
            const totalPnl = realTrades.reduce((sum, t) => sum + (t.pnl || 0), 0);
            const pnlPercent = (totalPnl / currentBalance) * 100;
            document.getElementById('totalTrades').textContent = totalReal;
            document.getElementById('totalTP').textContent = wins;
            document.getElementById('totalSL').textContent = losses;
            document.getElementById('totalFuga').textContent = neutralTrades.length;
            document.getElementById('winRate').textContent = winRate + '%';
            // Update card labels dynamically
            const tpLabel = document.getElementById('label-tp');
            const slLabel = document.getElementById('label-sl');
            const neutLabel = document.getElementById('label-neutral');
            if (tpLabel) tpLabel.textContent = winIds.join(' + ') || 'Wins';
            if (slLabel) slLabel.textContent = lossIds.join(' + ') || 'Losses';
            if (neutLabel) neutLabel.textContent = neutralIds.join(' + ') || 'Neutral';
            const pnlEl = document.getElementById('totalPnl');
            pnlEl.textContent = '$' + totalPnl.toFixed(2);
            pnlEl.style.color = totalPnl >= 0 ? 'var(--success-color)' : 'var(--error-color)';
            const percentEl = document.getElementById('pnlPercent');
            percentEl.textContent = (pnlPercent >= 0 ? '+' : '') + pnlPercent.toFixed(2) + '%';
            percentEl.style.color = pnlPercent >= 0 ? 'var(--success-color)' : 'var(--error-color)';
            renderResultByAsset(realTrades, neutralTrades);
            renderAssetTable(realTrades);
        }

        function renderResultByAsset(realTrades, neutralTrades) {
            const assets = getAssets().map(a => a.id);
            // Also include any assets found in trades but not in config
            activeTrades.forEach(t => { if (t.asset && !assets.includes(t.asset)) assets.push(t.asset); });
            const resultTypes = getResultTypes();
            const container = document.getElementById('resultByAssetTable');
            let headerCols = resultTypes.map(r => `<th style="color:#aaa; font-size:0.75rem; text-align:left; padding:6px 4px">${r.label}</th>`).join('');
            let html = `<table style="width:100%; border-collapse:collapse; font-size:0.85rem"><thead><tr style="border-bottom:1px solid #333"><th style="color:#aaa; font-size:0.75rem; text-align:left; padding:6px 4px">Activo</th>${headerCols}</tr></thead><tbody>`;
            assets.forEach(asset => {
                const allAssetTrades = activeTrades.filter(t => t.asset === asset);
                if (allAssetTrades.length === 0) return;
                const count = allAssetTrades.length;
                let cols = resultTypes.map(r => {
                    const c = allAssetTrades.filter(t => t.resultType === r.id).length;
                    const p = count > 0 ? ((c/count)*100).toFixed(1) : 0;
                    return `<td style="color:${r.color}">${c} (${p}%)</td>`;
                }).join('');
                html += `<tr><td>${asset}</td>${cols}</tr>`;
            });
            html += '</tbody></table>';
            const noDataMsg = translations[userConfig.lang || 'en']['cfg_no_data'] || 'No data found.';
            container.innerHTML = html || `<p style="color:#777; text-align:center; font-size:0.8rem; padding:5px;">${noDataMsg}</p>`;
        }

        function renderAssetTable(realTrades) {
            const assets = getAssets().map(a => a.id);
            realTrades.forEach(t => { if (t.asset && !assets.includes(t.asset)) assets.push(t.asset); });
            const winIds = getWinTypes().map(r => r.id);
            const tbody = document.getElementById('assetTableBody');
            tbody.innerHTML = '';
            assets.forEach(asset => {
                const assetTrades = realTrades.filter(t => t.asset === asset);
                if (assetTrades.length === 0) return;
                const count = assetTrades.length;
                const assetTP = assetTrades.filter(t => winIds.includes(t.resultType)).length;
                const assetWR = count > 0 ? ((assetTP / count) * 100).toFixed(2) : 0;
                const assetPnl = assetTrades.reduce((sum, t) => sum + (t.pnl || 0), 0);
                const tr = document.createElement('tr');
                tr.innerHTML = `<td>${asset}</td><td>${count}</td><td style="color: var(--success-color)">${assetTP}</td><td style="color: var(--error-color)">${count-assetTP}</td><td>${assetWR}%</td><td style="color: ${assetPnl >= 0 ? 'var(--success-color)' : 'var(--error-color)'}">$${assetPnl.toFixed(2)}</td>`;
                tbody.appendChild(tr);
            });
        }

        function renderHistory() {
            const tbody = document.getElementById('historyBody');
            tbody.innerHTML = '';
            const resultTypes = getResultTypes();
            const sortedTrades = [...activeTrades].sort((a, b) => new Date(`${b.date}T${b.time}`) - new Date(`${a.date}T${a.time}`));
            sortedTrades.forEach(trade => {
                const tr = document.createElement('tr');
                const rt = resultTypes.find(r => r.id === trade.resultType);
                const color = rt ? rt.color : '#fff';
                tr.innerHTML = `<td>${trade.date}</td><td>${trade.time}</td><td>${trade.asset}</td><td>${trade.direction}</td><td>${trade.zone}</td><td style="color: ${color}; font-weight:bold;">${trade.resultType}</td><td style="color: ${trade.pnl >= 0 ? 'var(--success-color)' : 'var(--error-color)'}">$${trade.pnl.toFixed(2)}</td><td><a href="${trade.imageLink}" target="_blank" style="color:var(--accent-color); text-decoration:none; font-size:0.8rem">Ver</a></td><td><button style="background:#3d5afe; color:#fff; border:none; cursor:pointer; padding:4px 8px; font-size:0.8rem; border-radius:4px; margin-right:5px" onclick="editTrade(${trade.id})">Edit</button><button style="background:var(--error-color); color:#fff; border:none; cursor:pointer; padding:4px 8px; font-size:0.8rem; border-radius:4px" onclick="deleteTrade(${trade.id})">X</button></td></tr>`;
                tbody.appendChild(tr);
            });
        }

        function renderCharts() {
            const ctx1 = document.getElementById('equityCurve').getContext('2d');
            const ctx2 = document.getElementById('resultDistribution').getContext('2d');
            const neutralIds = getNeutralTypes().map(r => r.id);
            const realTradesForChart = activeTrades.filter(t => !neutralIds.includes(t.resultType));
            const sortedByDate = [...realTradesForChart].sort((a,b) => new Date(`${a.date}T${a.time}`) - new Date(`${b.date}T${b.time}`));
            let cumulative = 0;
            const equityData = sortedByDate.map(t => { cumulative += (t.pnl || 0); return cumulative; });
            if (equityChart) equityChart.destroy();
            equityChart = new Chart(ctx1, { 
                type: 'line', 
                data: { 
                    labels: sortedByDate.map((t, i) => `#${i+1}`), 
                    datasets: [{ 
                        label: 'Capital', 
                        data: equityData, 
                        borderColor: '#a855f7', 
                        backgroundColor: 'rgba(168, 85, 247, 0.1)', 
                        fill: true, 
                        tension: 0.4,
                        borderWidth: 3,
                        pointRadius: 2
                    }] 
                }, 
                options: { 
                    responsive: true, 
                    maintainAspectRatio: false, 
                    plugins: { legend: { display: false } }, 
                    scales: { 
                        x: { grid: { display: false } }, 
                        y: { grid: { color: 'rgba(255,255,255,0.05)' } } 
                    } 
                } 
            });
            // Dynamic bar chart from config
            const allTypes = getResultTypes();
            const chartColors = ['#10b981', '#059669', '#ef4444', '#f59e0b', '#a855f7', '#3b82f6', '#f59e0b', '#ef4444'];
            const labels = allTypes.map(r => r.label);
            const data = allTypes.map(r => activeTrades.filter(t => t.resultType === r.id).length);
            const bgColors = allTypes.map((r, i) => chartColors[i % chartColors.length]);
            if (distributionChart) distributionChart.destroy();
            distributionChart = new Chart(ctx2, { 
                type: 'bar', 
                data: { labels, datasets: [{ label: 'Cantidad', data, backgroundColor: bgColors, borderRadius: 6 }] }, 
                options: { 
                    responsive: true, 
                    maintainAspectRatio: false, 
                    plugins: { legend: { display: false } }, 
                    scales: { 
                        x: { grid: { display: false } }, 
                        y: { grid: { color: 'rgba(255,255,255,0.05)' }, beginAtZero: true } 
                    } 
                } 
            });
        }

        function saveData() { DataService.save('trades', journalTrades); }
        function updateView() { renderStats(); renderHistory(); renderCharts(); }
        window.deleteTrade = function(id) { journalTrades = journalTrades.filter(t => t.id !== id); window.journalTrades = journalTrades; saveData(); applyFilter(); };
        window.editTrade = function(id) { const trade = journalTrades.find(t => t.id === id); if(!trade) return; document.getElementById('tradeId').value = trade.id; document.getElementById('date').value = trade.date; document.getElementById('time').value = trade.time; document.getElementById('asset').value = trade.asset; document.getElementById('direction').value = trade.direction; document.getElementById('zone').value = trade.zone; document.getElementById('resultType').value = trade.resultType; document.getElementById('pnl').value = trade.pnl; document.getElementById('imageLink').value = trade.imageLink === 'Sin imagen' ? '' : trade.imageLink; const submitBtn = document.getElementById('submitBtn'); if (submitBtn) submitBtn.textContent = "Guardar Cambios"; window.scrollTo(0, 0); };
        updateView();
        window.journalApp = { updateView: updateView };
        renderDashboard();
        renderDashboardReports();
        // Show setup wizard on first launch
        checkSetupWizard();
        // Initialize Tier UI
        updateTierUI();
        // Apply Language
        applyLanguage();
    });

// ===================== IMPORTACIÓN MT5 =====================
async function handleMT5Import() {
    if (!canImportMT5()) { showUpgradePrompt('mt5'); return; }
    const targetAccId = document.getElementById('import-acc-select').value;
    if (!targetAccId) {
        document.getElementById('import-status').innerText = "⚠️ Por favor, seleccioná una cuenta destino arriba.";
        document.getElementById('import-status').style.color = "var(--warning-color)";
        return;
    }

    const filePath = await window.electronAPI.openFile();
    if (!filePath) return;

    document.getElementById('import-status').innerText = "Procesando archivo...";
    document.getElementById('import-status').style.color = "var(--accent-color)";
    
    const result = await window.electronAPI.parseMT5(filePath);
    
    if (result.success) {
        let addedCount = 0;
        let skippedCount = 0;

        result.trades.forEach(t => {
            const exists = propData.trades.some(existing => existing.id === t.id);
            
            if (!exists) {
                t.accId = targetAccId; 
                propData.trades.push(t);
                addedCount++;
            } else {
                skippedCount++;
            }
        });

        savePropData();
        renderRecentFondeoTrades();
        renderDashboard();
        
        document.getElementById('import-status').innerText = `Done! ${addedCount} trades imported. ${skippedCount} duplicates skipped.`;
    } else {
        document.getElementById('import-status').innerText = "Error: " + result.error;
        document.getElementById('import-status').style.color = "var(--error-color)";
    }
}
// ===================== DIARIO DE SESIÓN (ACTUALIZADO) =====================
let sessionViewDate = new Date();

function renderSessionCalendar() {
    const container = document.getElementById('session-diary-container');
    const label = document.getElementById('session-month-label');
    
    const y = sessionViewDate.getFullYear();
    const m = sessionViewDate.getMonth();
    
    label.innerText = sessionViewDate.toLocaleString(userConfig.lang || 'en', { month: 'long', year: 'numeric' });

    const fundedIds = propData.accounts.filter(a => a.status === 'funded').map(a => a.id);
    const totalCapital = propData.accounts.filter(a => a.status === 'funded').reduce((sum, a) => sum + a.size, 0);

    const totalDays = new Date(y, m+1, 0).getDate();

    let html = '';
    
    for(let d=1; d<=totalDays; d++) {
        const ds = `${y}-${String(m+1).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
        const dayName = new Date(y, m, d).toLocaleString(userConfig.lang || 'en', { weekday: 'short' }).toUpperCase();
        
        // FILTRO: Solo Manual
        const dayTrades = propData.trades.filter(t => fundedIds.includes(t.accId) && t.date === ds && t.type === 'manual');
        
        const tps = dayTrades.filter(t => (t.netPnl || t.result) > 0).length;
        const sls = dayTrades.filter(t => (t.netPnl || t.result) < 0).length;
        const pnl = dayTrades.reduce((s, t) => s + (t.netPnl || t.result || 0), 0);
        const pnlPercent = totalCapital > 0 ? (pnl / totalCapital) * 100 : 0;
        
        const diary = (propData.sessionDiary && propData.sessionDiary[ds]) || { note: '', error: false, planFulfilled: false };
        
        // CAMBIOS VISUALES:
        const rowBg = '#252525'; 
        let borderStyle = '1px solid transparent';
        if (diary.planFulfilled) borderStyle = '2px solid var(--success-color)';
        else if (diary.error) borderStyle = '2px solid var(--error-color)';
        
        const pnlColor = pnl >= 0 ? 'var(--success-color)' : 'var(--error-color)';

        html += `
            <div onclick="openSessionDayModal('${ds}')" style="
                background: ${rowBg};
                border: ${borderStyle};
                border-radius: 6px;
                padding: 10px 15px;
                margin-bottom: 8px;
                display: grid;
                grid-template-columns: 60px 1fr auto;
                align-items: center;
                cursor: pointer;
                gap: 15px;
            ">
                <div style="text-align:center;">
                    <div style="font-size:0.7rem; color:#aaa;">${dayName}</div>
                    <div style="font-size:1.2rem; font-weight:bold;">${d}</div>
                </div>

                <div style="display:flex; flex-direction:column; gap:4px;">
                    <div style="font-size:0.85rem; display:flex; gap:15px;">
                        <span style="color:var(--success-color)">${tps} TP</span>
                        <span style="color:var(--error-color)">${sls} SL</span>
                    </div>
                    ${diary.note ? `<div style="font-size:0.75rem; color:#888; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:300px;">📝 ${diary.note}</div>` : ''}
                </div>

                <div style="text-align:right;">
                    <div style="font-weight:bold; color:${pnlColor};">${pnlPercent.toFixed(2)}%</div>
                    <div style="font-size:0.7rem; color:#888;">$${pnl.toFixed(2)}</div>
                </div>
            </div>
        `;
    }
    
    container.innerHTML = html;
}

function navSessionCal(diff) {
    sessionViewDate.setMonth(sessionViewDate.getMonth() + diff);
    renderSessionCalendar();
}

window.openSessionDayModal = function(dateStr) {
    const fundedIds = propData.accounts.filter(a => a.status === 'funded').map(a => a.id);
    const totalCapital = propData.accounts.filter(a => a.status === 'funded').reduce((sum, a) => sum + a.size, 0);

    // FILTRO: Solo Manual
    const dayTrades = propData.trades.filter(t => fundedIds.includes(t.accId) && t.date === dateStr && t.type === 'manual');

    const tps = dayTrades.filter(t => (t.netPnl || t.result) > 0).length;
    const sls = dayTrades.filter(t => (t.netPnl || t.result) < 0).length;
    const pnl = dayTrades.reduce((s, t) => s + (t.netPnl || t.result || 0), 0);
    const pnlPercent = totalCapital > 0 ? (pnl / totalCapital) * 100 : 0;

    const diary = (propData.sessionDiary && propData.sessionDiary[dateStr]) || { note: '', error: false, planFulfilled: false };

    const rows = dayTrades.map(t => `
        <div style="display:flex; justify-content:space-between; padding:5px 0; border-bottom:1px solid #222; font-size:0.85rem;">
            <span>${t.instrument} ${t.direction}</span>
            <span style="color:${(t.netPnl || t.result)>=0?'var(--success-color)':'var(--error-color)'}">$${(t.netPnl || t.result).toFixed(2)}</span>
        </div>
    `).join('');

    const html = `
        <div id="sessionDayModal" class="modal-overlay" style="display:flex" onclick="if(event.target===this)closeSessionDayModal()">
            <div class="modal-large" style="width:500px; background:#1e1e1e; border:1px solid #333;">
                <div style="display:flex; justify-content:space-between; margin-bottom:15px;">
                    <h3 style="margin:0">📅 Session ${dateStr} (Manual)</h3>
                    <button onclick="closeSessionDayModal()" style="background:none; border:none; color:#fff; font-size:1.2rem; cursor:pointer;">&times;</button>
                </div>
                
                <div style="display:grid; grid-template-columns:repeat(3, 1fr); gap:10px; margin-bottom:15px; text-align:center;">
                    <div class="card stat-card"><div class="stat-label">TPS</div><div class="stat-value" style="font-size:1.2rem; color:var(--success-color)">${tps}</div></div>
                    <div class="card stat-card"><div class="stat-label">SLS</div><div class="stat-value" style="font-size:1.2rem; color:var(--error-color)">${sls}</div></div>
                    <div class="card stat-card"><div class="stat-label">Result</div><div class="stat-value money-value" style="font-size:1.2rem">${pnlPercent.toFixed(2)}%</div></div>
                </div>

                <div style="margin-bottom:15px; font-size:0.85rem; color:#aaa; max-height:100px; overflow-y:auto;">
                    ${rows || '<div style="color:#555; font-size:0.8rem; text-align:center;">No manual trades</div>'}
                </div>

                <div class="card" style="background:#252525; padding:15px; border:1px solid #333;">
                    <h4 style="margin-bottom:10px;">📝 My Review</h4>
                    <textarea id="session-note-input" placeholder="How did you feel today? What happened?" style="width:100%; height:60px; background:#333; border:none; color:#fff; padding:10px; border-radius:4px; resize:none;">${diary.note}</textarea>
                    
                    <div style="margin-top:15px; display:flex; flex-direction:column; gap:8px;">
                        
                        <!-- Fila Plan Cumplido (TOGGLE STYLE) -->
                        <div style="display:flex; justify-content:space-between; align-items:center; background:#2a2a2a; padding:10px 12px; border-radius:6px;">
                            <label for="session-plan-check" style="margin:0; font-size:0.9rem; cursor:pointer; display:flex; align-items:center; gap:8px;">
                                <span>✅</span> Followed the plan
                            </label>
                            <label class="switch">
                                <input type="checkbox" id="session-plan-check" ${diary.planFulfilled ? 'checked' : ''}>
                                <span class="slider" style="background: ${diary.planFulfilled ? 'var(--success-color)' : '#555'}"></span>
                            </label>
                        </div>

                        <!-- Fila Errores (TOGGLE STYLE) -->
                        <div style="display:flex; justify-content:space-between; align-items:center; background:#2a2a2a; padding:10px 12px; border-radius:6px;">
                            <label for="session-error-check" style="margin:0; font-size:0.9rem; cursor:pointer; display:flex; align-items:center; gap:8px;">
                                <span>⚠️</span> Didn't follow / Errors
                            </label>
                            <label class="switch">
                                <input type="checkbox" id="session-error-check" ${diary.error ? 'checked' : ''}>
                                <span class="slider" style="background: ${diary.error ? 'var(--error-color)' : '#555'}"></span>
                            </label>
                        </div>

                    </div>
                    
                    <button class="btn" style="margin-top:15px;" onclick="saveSessionDay('${dateStr}')">Save Review</button>
                </div>
            </div>
        </div>
    `;
    document.body.insertAdjacentHTML('beforeend', html);
};

window.closeSessionDayModal = function() {
    const el = document.getElementById('sessionDayModal');
    if(el) el.remove();
};

window.saveSessionDay = function(dateStr) {
    if(!propData.sessionDiary) propData.sessionDiary = {};
    
    const note = document.getElementById('session-note-input').value;
    const error = document.getElementById('session-error-check').checked;
    const planFulfilled = document.getElementById('session-plan-check').checked;

    propData.sessionDiary[dateStr] = { note, error, planFulfilled };
    savePropData();
    closeSessionDayModal();
    renderSessionCalendar();
};

// ===================== SEGURIDAD (BACKUP) =====================
async function downloadBackup() {
    // Recolectar datos
    const backupObject = {
        version: "3.0_configurable",
        timestamp: new Date().toISOString(),
        propData: propData,
        journal: {
            trades: journalTrades,
            userBalance: currentBalance
        },
        userConfig: userConfig
    };

    const content = JSON.stringify(backupObject, null, 2);
    const result = await window.electronAPI.saveBackup(content);

    const statusEl = document.getElementById('backup-status');
    if(result.success) {
        statusEl.style.color = 'var(--success-color)';
        statusEl.innerText = `✅ Respaldo guardado exitosamente en: ${result.path}`;
    } else {
        statusEl.style.color = 'var(--error-color)';
        statusEl.innerText = "⚠️ No se guardó el respaldo (cancelado o error).";
    }
}

async function uploadBackup() {
    const statusEl = document.getElementById('backup-status');
    statusEl.style.color = 'var(--accent-color)';
    statusEl.innerText = "Leyendo archivo...";
    
    const result = await window.electronAPI.loadBackup();
    
    if(result.success) {
        try {
            const data = JSON.parse(result.content);
            // Backup safety confirmation
            if(!confirm("Are you sure? This will replace ALL current data with the selected file.")) {
                statusEl.innerText = "Import cancelled.";
                statusEl.style.color = 'var(--warning-color)';
                return;
            }

            // Restaurar PropData
            if(data.propData) {
                propData = data.propData;
                await savePropData();
            }
            // Restaurar Journal
            if(data.journal) {
                if(data.journal.trades) await DataService.save('trades', data.journal.trades);
                if(data.journal.userBalance) await DataService.save('userBalance', data.journal.userBalance);
            }
            // Restaurar Config de usuario
            if(data.userConfig) {
                userConfig = data.userConfig;
                await saveUserConfig(userConfig);
            }
            
            statusEl.style.color = 'var(--success-color)';
            statusEl.innerText = "✅ Datos restaurados. La aplicación se reiniciará en 2 segundos.";
            
            setTimeout(() => { location.reload(); }, 2000);

        } catch (e) {
            statusEl.style.color = 'var(--error-color)';
            statusEl.innerText = "❌ Error: El archivo parece corrupto o no es válido.";
        }
    } else {
        statusEl.style.color = 'var(--warning-color)';
        statusEl.innerText = "No se seleccionó ningún archivo.";
    }
}

// ===================== INITIALIZATION =====================
async function initializeApp() {
    // 1. Load Config & License
    userConfig = await loadUserConfig();
    currentLicense = await loadLicense();
    
    // 2. Load Main Data
    propData = await DataService.load('propFirmManagerData', { 
        accounts: [], trades: [], cashflow: [], sessionNotes: [], sessionDiary: {}
    });

    // 3. Init UI & Modules
    applyLanguage();
    updateTierUI();
    renderDashboard();
    renderDashboardReports();
    renderAccounts();
    populateDynamicSelects();
    checkSetupWizard();

    // 4. Init Journal (Async)
    await initJournal();

    // 5. Listen for Updates
    if (window.electronAPI.onUpdateAvailable) {
        window.electronAPI.onUpdateAvailable(() => {
            alert("🚀 A new version of PropPilot is available and downloading in the background!");
        });
    }
}

// Start everything
document.addEventListener('DOMContentLoaded', initializeApp);