// Main Controller: Corporate Bomberman (Campaign + 4P/2P Arena) + Minesweeper + Boss Key (ESC)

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
import { BombermanSheet } from './bomberman.js';

const store = loadStore();
const dailySeed = getTodaySeed();
let activeSheet = 'arena';
let previousGameSheet = 'arena';
let flagMode = false;
let stealthIcons = false; // Show classic Bomberman characters by default; toggleable to stealth!

const tablist = document.getElementById('sheet-tablist');
const tabs = Array.from(tablist.querySelectorAll('[role="tab"]'));
const panels = {
  campanha: document.getElementById('panel-campanha'),
  arena: document.getElementById('panel-arena'),
  padrao: document.getElementById('panel-padrao'),
  diario: document.getElementById('panel-diario'),
  resumo: document.getElementById('panel-resumo')
};

const activeCellRef = document.getElementById('active-cell-ref');
const formulaDisplay = document.getElementById('formula-display');
const statusState = document.getElementById('status-state');
const statusMines = document.getElementById('status-mines');
const statusTime = document.getElementById('status-time');
const statusSeed = document.getElementById('status-seed');
const contextHint = document.getElementById('context-hint');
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

function isTimeMode(aba) {
  return aba === 'padrao' || aba === 'diario';
}

function renderRankingHTML(targetAba) {
  const timeBased = isTimeMode(targetAba);
  const relevant = store.ranking
    .filter((r) => r.aba === targetAba)
    .slice()
    .sort((a, b) => (timeBased ? a.score - b.score : b.score - a.score))
    .slice(0, 6);

  if (!relevant.length) {
    return `<p style="margin:0;font-size:11.5px;color:#64748b;line-height:1.4;">Conclua uma rodada ou importe o código de um colega em <strong>Compartilhar</strong> para abrir o ranking.</p>`;
  }

  return `
    <table class="rank-table">
      <thead><tr><th>#</th><th>Colaborador</th><th>${timeBased ? 'Tempo' : 'Pontos'}</th></tr></thead>
      <tbody>
        ${relevant
          .map(
            (r, i) =>
              `<tr><td>${i + 1}º</td><td>${escapeHtml(r.user)}</td><td><strong>${timeBased ? formatTime(r.score) : r.score}</strong></td></tr>`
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
    recordRanking(key, minesBoards[key].seed, elapsed, store.userName);
    saveStore(store);
  },
  onScore(key, score) {
    if (score > (store.best[key] || 0)) {
      store.best[key] = score;
    }
    recordRanking(key, dailySeed, score, store.userName);
    saveStore(store);
  },
  getBest(key) {
    return store.best[key] ?? null;
  },
  getUserName() {
    return store.userName || 'Equipe';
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
    if (panels[sheetKey]) selectSheet(sheetKey);
  }
};

const bomberBoards = {
  campanha: new BombermanSheet(document.getElementById('board-campanha'), 'campaign', callbacks),
  arena: new BombermanSheet(document.getElementById('board-arena'), 'arena', callbacks)
};

const minesBoards = {
  padrao: new MinesweeperSheet(document.getElementById('board-padrao'), MODES.padrao, callbacks),
  diario: new MinesweeperSheet(document.getElementById('board-diario'), MODES.diario, callbacks)
};

renderResumoExecutivo(document.getElementById('board-resumo'));

// --- Ranking ---
function recordRanking(aba, seed, score, user) {
  const cleanUser = (user || 'Equipe').trim().slice(0, 14) || 'Equipe';
  const timeBased = isTimeMode(aba);
  const existing = store.ranking.find((r) => r.aba === aba && r.seed === seed && r.user === cleanUser);
  if (existing) {
    if (timeBased ? score < existing.score : score > existing.score) existing.score = score;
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

const HINTS = {
  campanha: 'Setas / WASD: mover • Espaço: soltar Macro [3] • Quebre PEND p/ upgrades • ESC: Chefe',
  arena: '1P vs 3 Bots ou 2P no mesmo teclado (WASD+Espaço vs Setas+Enter) • ESC: Chefe',
  padrao: 'Clique esq: abre • Clique dir / F: marca [!] • Clique no número: abre vizinhos • ESC: Chefe',
  diario: 'Lote Diário sincronizado para toda a equipe disputar tempo • ESC: Chefe',
  resumo: 'Modo Executivo ativo — pressione ESC novamente para voltar à sua aba'
};

// --- Tabs & Boss Key ---
function selectSheet(sheetKey, focusTab = false) {
  if (!panels[sheetKey]) return;

  for (const [k, b] of Object.entries(bomberBoards)) b.setPaused(k !== sheetKey);
  for (const [k, b] of Object.entries(minesBoards)) b.setPaused(k !== sheetKey);

  if (sheetKey !== 'resumo') previousGameSheet = sheetKey;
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

  contextHint.textContent = HINTS[sheetKey];
  tbFlagMode.hidden = !(sheetKey === 'padrao' || sheetKey === 'diario');

  if (sheetKey === 'resumo') {
    activeCellRef.textContent = 'C10';
    formulaDisplay.textContent = '=SOMA(C2:C9)';
    statusState.textContent = 'Aprovado';
    statusMines.textContent = 'Realizado: R$ 575.000';
    statusTime.textContent = 'Execução: 97,9%';
    document.title = 'Orcamento_Q4_2026_FINAL.xlsx — SheetPro 365';
  } else if (bomberBoards[sheetKey]) {
    const b = bomberBoards[sheetKey];
    statusSeed.textContent = String(dailySeed);
    b._updateDashboard();
    b._syncFormula();
    document.title = `${sheetKey.toUpperCase()} — Auditoria_Fiscal_Q4_2026.xlsx`;
  } else if (minesBoards[sheetKey]) {
    const b = minesBoards[sheetKey];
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
  for (const b of Object.values(minesBoards)) b.setFlagMode(flagMode);
}

function toggleStealthIcons() {
  stealthIcons = !stealthIcons;
  tbStealthIcons.setAttribute('aria-pressed', String(stealthIcons));
  tbStealthIcons.textContent = stealthIcons ? '🕶 Modo Discreto' : '💣 Bonequinhos';
  for (const b of Object.values(bomberBoards)) b.setStealthIcons(stealthIcons);
  for (const b of Object.values(minesBoards)) b.setStealthIcons(stealthIcons);
}

function restartCurrentBoard() {
  if (activeSheet === 'resumo') return;
  if (bomberBoards[activeSheet]) {
    bomberBoards[activeSheet].init(stealthIcons);
    return;
  }
  const newSeed = activeSheet === 'diario' ? dailySeed : Math.floor(100000 + Math.random() * 899999);
  minesBoards[activeSheet].init(newSeed, null, stealthIcons, flagMode);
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
  const board = bomberBoards[targetAba] || minesBoards[targetAba];
  const score = board.getShareScore();
  const seed = board.seed || dailySeed;
  const user = inputUserName.value.trim() || store.userName || 'Equipe';
  const code = buildChallengeCode(targetAba, seed, score, user);
  const baseUrl = window.location.origin + window.location.pathname;
  const url = `${baseUrl}?aba=${targetAba}&seed=${seed}&ref=${score}&por=${encodeURIComponent(user)}`;

  const summary = isTimeMode(targetAba)
    ? `auditoria (${targetAba}) em ${formatTime(score)}`
    : `expurgo (${targetAba}) com ${score} pts`;

  sharePreview.value =
    `Atualização Auditoria_Fiscal_Q4 (${user}): ${summary} — Lote #${seed}.\n` +
    `Código de conciliação: ${code}\n` +
    `Abrir planilha: ${url}`;
}

function openShareModal() {
  if (bomberBoards[activeSheet]) bomberBoards[activeSheet].setPaused(true);
  if (minesBoards[activeSheet]) minesBoards[activeSheet].setPaused(true);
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
  if (!parsed || !panels[parsed.aba]) {
    importFeedback.style.color = '#b91c1c';
    importFeedback.textContent = 'Código inválido. Ex: REF-CAMPANHA-20261209-950-ANA.';
    return;
  }
  recordRanking(parsed.aba, parsed.seed, parsed.score, parsed.user);
  importFeedback.style.color = '#107c41';
  importFeedback.textContent = `Resultado de ${parsed.user} importado!`;
  inputImportCode.value = '';
  renderModalRankingTable();
  if (minesBoards[parsed.aba]) {
    minesBoards[parsed.aba].init(parsed.seed, { user: parsed.user, score: parsed.score }, stealthIcons, flagMode);
  }
  selectSheet(parsed.aba);
});

shareDialog.addEventListener('close', () => {
  if (bomberBoards[activeSheet]) bomberBoards[activeSheet].setPaused(false);
  if (minesBoards[activeSheet]) minesBoards[activeSheet].setPaused(false);
});

document.getElementById('menu-help').addEventListener('click', () => helpDialog.showModal());
document.getElementById('menu-file').addEventListener('click', openShareModal);
document.getElementById('menu-data').addEventListener('click', restartCurrentBoard);
document.getElementById('menu-view').addEventListener('click', toggleBossMode);

// Global Keyboard Handling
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
  if (e.target && e.target.getAttribute?.('role') === 'tab') return;

  if (e.code === 'KeyR' && !e.ctrlKey && !e.metaKey) {
    e.preventDefault();
    restartCurrentBoard();
    return;
  }

  if (bomberBoards[activeSheet]) {
    if (bomberBoards[activeSheet].handleKeyDown(e.code)) {
      e.preventDefault();
    }
    return;
  }

  if (minesBoards[activeSheet] && e.code === 'KeyF') {
    e.preventDefault();
    toggleFlagMode();
  }
});

window.addEventListener('keyup', (e) => {
  for (const b of Object.values(bomberBoards)) b.handleKeyUp(e.code);
});

window.addEventListener('blur', () => {
  for (const b of Object.values(bomberBoards)) b.heldKeys.clear();
});

// Boot & URL challenge support
profileInitials.textContent = getInitials(store.userName);

bomberBoards.campanha.init(stealthIcons);
bomberBoards.arena.init(stealthIcons);
minesBoards.padrao.init(Math.floor(100000 + Math.random() * 899999), null, stealthIcons, flagMode);
minesBoards.diario.init(dailySeed, null, stealthIcons, flagMode);

const params = new URLSearchParams(window.location.search);
const paramAba = params.get('aba');
const paramSala = params.get('sala');
const paramSeed = Number(params.get('seed'));
const paramRef = Number(params.get('ref'));
const paramPor = params.get('por');

if (paramSala) {
  selectSheet('arena');
  // Auto-join coworker online Bomberman room once PeerJS script is ready
  const tryJoin = () => {
    if (typeof window.Peer === 'function') {
      bomberBoards.arena.autoJoinOnlineRoom(paramSala, store.userName);
    } else {
      setTimeout(tryJoin, 150);
    }
  };
  tryJoin();
} else if (paramAba && panels[paramAba] && paramAba !== 'resumo') {
  if (Number.isFinite(paramRef) && paramPor) {
    recordRanking(paramAba, Number.isFinite(paramSeed) ? paramSeed : dailySeed, paramRef, paramPor);
    if (minesBoards[paramAba] && Number.isFinite(paramSeed) && paramSeed > 0) {
      minesBoards[paramAba].init(paramSeed, { user: paramPor.slice(0, 14), score: paramRef }, stealthIcons, flagMode);
    }
  }
  selectSheet(paramAba);
} else {
  selectSheet('arena');
}
