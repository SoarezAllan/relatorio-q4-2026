// Main Controller for Stealth Minesweeper BI Dashboard (Auditoria_Fiscal_Q4_2026.xlsx)

import {
  getTodaySeed,
  loadStore,
  saveStore,
  getInitials,
  buildChallengeCode,
  parseChallengeCode,
  escapeHtml
} from './utils.js';
import { MODES, MinesweeperSheet, renderResumoExecutivo, formatTime } from './minesweeper.js';

const store = loadStore();
const dailySeed = getTodaySeed();
let activeSheet = 'padrao';
let previousGameSheet = 'padrao';
let flagMode = false;
let stealthIcons = true;

const tablist = document.getElementById('sheet-tablist');
const tabs = Array.from(tablist.querySelectorAll('[role="tab"]'));
const panels = {
  padrao: document.getElementById('panel-padrao'),
  rapida: document.getElementById('panel-rapida'),
  completa: document.getElementById('panel-completa'),
  diario: document.getElementById('panel-diario'),
  resumo: document.getElementById('panel-resumo')
};

const activeCellRef = document.getElementById('active-cell-ref');
const formulaDisplay = document.getElementById('formula-display');
const statusState = document.getElementById('status-state');
const statusMines = document.getElementById('status-mines');
const statusTime = document.getElementById('status-time');
const statusSeed = document.getElementById('status-seed');
const profileInitials = document.getElementById('profile-initials');

const tbRecalc = document.getElementById('tb-recalc');
const tbFlagMode = document.getElementById('tb-flag-mode');
const tbStealthIcons = document.getElementById('tb-stealth-icons');
const btnBossKey = document.getElementById('btn-boss-key');
const btnShare = document.getElementById('btn-share');
const btnProfile = document.getElementById('btn-profile');

const shareDialog = document.getElementById('share-dialog');
const helpDialog = document.getElementById('help-dialog');
const inputUserName = document.getElementById('input-user-name');
const sharePreview = document.getElementById('share-preview');
const btnCopyReport = document.getElementById('btn-copy-report');
const copyFeedback = document.getElementById('copy-feedback');
const inputImportCode = document.getElementById('input-import-code');
const btnImportCode = document.getElementById('btn-import-code');
const importFeedback = document.getElementById('import-feedback');
const rankingContainer = document.getElementById('sector-ranking-table');

// Light-dismiss fallback for browsers without native <dialog closedby="any">
function attachDialogFallback(dialog) {
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    dialog.addEventListener('click', (event) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const inside =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (!inside) dialog.close();
    });
  }
  dialog.querySelectorAll('[data-close-dialog]').forEach((btn) => {
    btn.addEventListener('click', () => dialog.close());
  });
}

attachDialogFallback(shareDialog);
attachDialogFallback(helpDialog);

function renderRankingHTML(targetAba) {
  const relevant = store.ranking
    .filter((r) => r.aba === targetAba)
    .slice()
    .sort((a, b) => a.score - b.score)
    .slice(0, 6);

  if (!relevant.length) {
    return `<p style="margin:0;font-size:11.5px;color:#64748b;line-height:1.4;">Conclua um lote ou importe o código de um colega em <strong>Compartilhar</strong> para abrir o ranking.</p>`;
  }

  return `
    <table class="rank-table">
      <thead><tr><th>#</th><th>Colaborador</th><th>Tempo</th></tr></thead>
      <tbody>
        ${relevant
          .map(
            (r, i) =>
              `<tr><td>${i + 1}º</td><td>${escapeHtml(r.user)}</td><td><strong>${formatTime(r.score)}</strong></td></tr>`
          )
          .join('')}
      </tbody>
    </table>`;
}

const callbacks = {
  onFormula(ref, formula) {
    activeCellRef.textContent = ref;
    formulaDisplay.textContent = formula;
  },
  onStatus({ state, mines, time }) {
    statusState.textContent = state;
    statusMines.textContent = mines;
    statusTime.textContent = time;
  },
  onTick(key, elapsed) {
    if (key === activeSheet) {
      statusTime.textContent = `Tempo: ${formatTime(elapsed)}`;
    }
  },
  onWin(key, elapsed) {
    const prev = store.best[key];
    if (prev === null || prev === undefined || elapsed < prev) {
      store.best[key] = elapsed;
    }
    recordRanking(key, boards[key].seed, elapsed, store.userName);
    saveStore(store);
  },
  getBest(key) {
    return store.best[key] ?? null;
  },
  renderRankingHTML,
  onRestart() {
    restartCurrentBoard();
  },
  onToggleFlagMode() {
    toggleFlagMode();
  },
  onOpenShare() {
    openShareModal();
  },
  onSwitchSheet(sheetKey) {
    selectSheet(sheetKey);
  }
};

const boards = {
  padrao: new MinesweeperSheet(document.getElementById('board-padrao'), MODES.padrao, callbacks),
  rapida: new MinesweeperSheet(document.getElementById('board-rapida'), MODES.rapida, callbacks),
  completa: new MinesweeperSheet(document.getElementById('board-completa'), MODES.completa, callbacks),
  diario: new MinesweeperSheet(document.getElementById('board-diario'), MODES.diario, callbacks)
};

renderResumoExecutivo(document.getElementById('board-resumo'));

// --- Ranking ---
function recordRanking(aba, seed, score, user) {
  const cleanUser = (user || 'Equipe').trim().slice(0, 14) || 'Equipe';
  const existing = store.ranking.find((r) => r.aba === aba && r.seed === seed && r.user === cleanUser);
  if (existing) {
    if (score < existing.score) existing.score = score;
  } else {
    store.ranking.push({ aba, seed, score, user: cleanUser });
  }
  if (store.ranking.length > 40) store.ranking = store.ranking.slice(-40);
  saveStore(store);
}

function renderModalRankingTable() {
  const targetAba = activeSheet === 'resumo' ? previousGameSheet : activeSheet;
  rankingContainer.innerHTML = renderRankingHTML(targetAba);
}

// --- Tabs & Boss Key ---
function selectSheet(sheetKey, focusTab = false) {
  if (!panels[sheetKey]) return;

  for (const [k, b] of Object.entries(boards)) {
    b.setPaused(k !== sheetKey);
  }

  if (sheetKey !== 'resumo') {
    previousGameSheet = sheetKey;
  }
  activeSheet = sheetKey;

  for (const tab of tabs) {
    const isSel = tab.dataset.sheet === sheetKey;
    tab.setAttribute('aria-selected', String(isSel));
    tab.tabIndex = isSel ? 0 : -1;
    if (isSel) {
      tab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      if (focusTab) tab.focus();
    }
  }

  for (const [key, panel] of Object.entries(panels)) {
    panel.hidden = key !== sheetKey;
  }

  if (sheetKey === 'resumo') {
    activeCellRef.textContent = 'C10';
    formulaDisplay.textContent = '=SOMA(C2:C9)';
    statusState.textContent = 'Aprovado';
    statusMines.textContent = 'Realizado: R$ 575.000';
    statusTime.textContent = 'Execução: 97,9%';
    document.title = 'Orcamento_Q4_2026_FINAL.xlsx — SheetPro 365';
  } else {
    const b = boards[sheetKey];
    statusSeed.textContent = String(b.seed);
    b._updateDashboard();
    b._syncFormula(b.lastRef);
    b.refreshRanking();
    document.title = `${sheetKey.toUpperCase()} — Auditoria_Fiscal_Q4_2026.xlsx`;
  }
}

function toggleBossMode() {
  if (shareDialog.open) shareDialog.close();
  if (helpDialog.open) helpDialog.close();
  if (activeSheet === 'resumo') selectSheet(previousGameSheet);
  else selectSheet('resumo');
}

function toggleFlagMode() {
  flagMode = !flagMode;
  tbFlagMode.setAttribute('aria-pressed', String(flagMode));
  for (const b of Object.values(boards)) b.setFlagMode(flagMode);
}

function toggleStealthIcons() {
  stealthIcons = !stealthIcons;
  tbStealthIcons.setAttribute('aria-pressed', String(stealthIcons));
  tbStealthIcons.textContent = stealthIcons ? '🕶 Visual Discreto' : '⚑ Visual Clássico';
  for (const b of Object.values(boards)) b.setStealthIcons(stealthIcons);
}

function restartCurrentBoard() {
  if (activeSheet === 'resumo') return;
  const newSeed = activeSheet === 'diario' ? dailySeed : Math.floor(100000 + Math.random() * 899999);
  boards[activeSheet].init(newSeed, null, stealthIcons, flagMode);
  statusSeed.textContent = String(newSeed);
}

tabs.forEach((tab, idx) => {
  tab.addEventListener('click', () => selectSheet(tab.dataset.sheet));
  tab.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      selectSheet(tabs[(idx + 1) % tabs.length].dataset.sheet, true);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      selectSheet(tabs[(idx - 1 + tabs.length) % tabs.length].dataset.sheet, true);
    } else if (e.key === 'Home') {
      e.preventDefault();
      selectSheet(tabs[0].dataset.sheet, true);
    } else if (e.key === 'End') {
      e.preventDefault();
      selectSheet(tabs[tabs.length - 1].dataset.sheet, true);
    }
  });
});

tbRecalc.addEventListener('click', restartCurrentBoard);
tbFlagMode.addEventListener('click', toggleFlagMode);
tbStealthIcons.addEventListener('click', toggleStealthIcons);
btnBossKey.addEventListener('click', toggleBossMode);

// --- Share & Coworker Race Dialog ---
function updateSharePreview() {
  const targetAba = activeSheet === 'resumo' ? previousGameSheet : activeSheet;
  const b = boards[targetAba];
  const score = b.getShareScore();
  const user = inputUserName.value.trim() || store.userName || 'Equipe';
  const code = buildChallengeCode(targetAba, b.seed, score, user);
  const baseUrl = window.location.origin + window.location.pathname;
  const url = `${baseUrl}?aba=${targetAba}&seed=${b.seed}&ref=${score}&por=${encodeURIComponent(user)}`;

  const statusMsg = b.won
    ? `auditoria (${targetAba}) concluída em ${formatTime(score)}`
    : `lote de auditoria (${targetAba}) em andamento`;

  sharePreview.value =
    `Atualização Auditoria_Fiscal_Q4 (${user}): ${statusMsg} — Lote #${b.seed}.\n` +
    `Código de conciliação: ${code}\n` +
    `Abrir mesmo lote: ${url}`;
}

function openShareModal() {
  if (boards[activeSheet]) boards[activeSheet].setPaused(true);
  inputUserName.value = store.userName;
  copyFeedback.textContent = '';
  importFeedback.textContent = '';
  updateSharePreview();
  renderModalRankingTable();
  shareDialog.showModal();
}

btnShare.addEventListener('click', openShareModal);
btnProfile.addEventListener('click', openShareModal);

inputUserName.addEventListener('input', () => {
  store.userName = inputUserName.value.trim() || 'Equipe';
  profileInitials.textContent = getInitials(store.userName);
  saveStore(store);
  updateSharePreview();
});

btnCopyReport.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(sharePreview.value);
    copyFeedback.textContent = 'Relatório copiado! Cole no Teams ou WhatsApp.';
  } catch {
    sharePreview.select();
    document.execCommand('copy');
    copyFeedback.textContent = 'Relatório copiado!';
  }
});

btnImportCode.addEventListener('click', () => {
  const parsed = parseChallengeCode(inputImportCode.value);
  if (!parsed || !boards[parsed.aba]) {
    importFeedback.style.color = '#b91c1c';
    importFeedback.textContent = 'Código inválido. Use o formato REF-DIARIO-20261209-48-ANA.';
    return;
  }
  recordRanking(parsed.aba, parsed.seed, parsed.score, parsed.user);
  importFeedback.style.color = '#107c41';
  importFeedback.textContent = `Tempo de ${parsed.user} (${formatTime(parsed.score)}) importado! Abrindo lote #${parsed.seed}...`;
  inputImportCode.value = '';
  renderModalRankingTable();
  boards[parsed.aba].init(parsed.seed, { user: parsed.user, score: parsed.score }, stealthIcons, flagMode);
  selectSheet(parsed.aba);
});

shareDialog.addEventListener('close', () => {
  if (boards[activeSheet]) boards[activeSheet].setPaused(false);
});

document.getElementById('menu-help').addEventListener('click', () => helpDialog.showModal());
document.getElementById('menu-file').addEventListener('click', openShareModal);
document.getElementById('menu-data').addEventListener('click', restartCurrentBoard);
document.getElementById('menu-view').addEventListener('click', toggleBossMode);

// Global hotkeys
window.addEventListener('keydown', (e) => {
  if (e.key === 'F1') {
    e.preventDefault();
    helpDialog.showModal();
    return;
  }
  if (e.key === 'Escape') {
    if (shareDialog.open || helpDialog.open) return;
    e.preventDefault();
    toggleBossMode();
    return;
  }
  if (shareDialog.open || helpDialog.open) return;
  if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;

  if (e.code === 'KeyF') {
    e.preventDefault();
    toggleFlagMode();
  } else if (e.code === 'KeyR' && !e.ctrlKey && !e.metaKey) {
    e.preventDefault();
    restartCurrentBoard();
  }
});

// Boot & parse incoming coworker challenge URL
profileInitials.textContent = getInitials(store.userName);

const params = new URLSearchParams(window.location.search);
const paramAba = params.get('aba');
const paramSeed = Number(params.get('seed'));
const paramRef = Number(params.get('ref'));
const paramPor = params.get('por');

boards.padrao.init(Math.floor(100000 + Math.random() * 899999), null, stealthIcons, flagMode);
boards.rapida.init(Math.floor(100000 + Math.random() * 899999), null, stealthIcons, flagMode);
boards.completa.init(Math.floor(100000 + Math.random() * 899999), null, stealthIcons, flagMode);
boards.diario.init(dailySeed, null, stealthIcons, flagMode);

if (paramAba && boards[paramAba] && Number.isFinite(paramSeed) && paramSeed > 0) {
  const bench = Number.isFinite(paramRef) && paramPor ? { user: paramPor.slice(0, 14), score: paramRef } : null;
  if (bench) recordRanking(paramAba, paramSeed, paramRef, paramPor);
  boards[paramAba].init(paramSeed, bench, stealthIcons, flagMode);
  selectSheet(paramAba);
} else {
  selectSheet('padrao');
}
