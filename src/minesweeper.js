// High-Performance Stealth Minesweeper BI Dashboard Engine

import { mulberry32, colLetter, formatBRL, escapeHtml } from './utils.js';

export const MODES = {
  padrao:   { key: 'padrao',   title: 'Auditoria Padrão',   subtitle: '12×16 • 32 glosas', rows: 12, cols: 16, mines: 32 },
  rapida:   { key: 'rapida',   title: 'Auditoria Rápida',   subtitle: '9×9 • 10 glosas',   rows: 9,  cols: 9,  mines: 10 },
  completa: { key: 'completa', title: 'Auditoria Completa', subtitle: '16×26 • 85 glosas', rows: 16, cols: 26, mines: 85 },
  diario:   { key: 'diario',   title: 'Lote Diário Equipe', subtitle: '12×18 • 38 glosas', rows: 12, cols: 18, mines: 38 }
};

export function formatTime(sec) {
  const m = String(Math.floor(sec / 60)).padStart(2, '0');
  const s = String(sec % 60).padStart(2, '0');
  return `${m}:${s}`;
}

export class MinesweeperSheet {
  constructor(container, config, callbacks) {
    this.container = container;
    this.cfg = config;
    this.cb = callbacks;

    this.rows = config.rows;
    this.cols = config.cols;
    this.totalMines = config.mines;

    this.cells = [];
    this.tdRefs = [];
    this.placed = false;
    this.over = false;
    this.won = false;
    this.elapsed = 0;
    this.timerId = null;
    this.paused = false;
    this.seed = 0;
    this.benchmark = null;
    this.stealthIcons = true;
    this.flagMode = false;
    this.lastRef = 'B4';
    this.previewCoords = [];
  }

  init(seed, benchmark = null, stealthIcons = this.stealthIcons, flagMode = this.flagMode) {
    this.stopTimer();
    this.seed = seed;
    this.benchmark = benchmark;
    this.stealthIcons = stealthIcons;
    this.flagMode = flagMode;
    this.placed = false;
    this.over = false;
    this.won = false;
    this.elapsed = 0;
    this.paused = false;

    this.cells = Array.from({ length: this.rows }, () =>
      Array.from({ length: this.cols }, () => ({
        mine: false,
        open: false,
        flag: false,
        adj: 0,
        exploded: false,
        wrongFlag: false
      }))
    );

    this._buildWorkspaceDOM();
    this._updateDashboard();
    this._syncFormula('B4');
  }

  setPaused(p) {
    this.paused = p;
  }

  setFlagMode(flagMode) {
    this.flagMode = flagMode;
    const btn = this.container.querySelector('[data-action="flag-toggle"]');
    if (btn) {
      btn.classList.toggle('is-active', flagMode);
      btn.textContent = flagMode ? '⚑ Bandeira ATIVA' : '⚑ Modo Bandeira (F)';
    }
  }

  setStealthIcons(stealth) {
    this.stealthIcons = stealth;
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        this._paintCell(r, c);
      }
    }
  }

  refreshRanking() {
    const el = this.container.querySelector('[data-slot="sidebar-ranking"]');
    if (el) el.innerHTML = this.cb.renderRankingHTML(this.cfg.key);
  }

  stopTimer() {
    if (this.timerId) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
  }

  _startTimer() {
    if (this.timerId) return;
    this.timerId = setInterval(() => {
      if (this.paused || this.over || this.won) return;
      this.elapsed++;
      const formatted = formatTime(this.elapsed);
      const el = this.container.querySelector('[data-stat="time"]');
      if (el) el.textContent = formatted;
      this.cb.onTick(this.cfg.key, this.elapsed);
    }, 1000);
  }

  _neighbors(r, c, fn) {
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (dr === 0 && dc === 0) continue;
        const nr = r + dr;
        const nc = c + dc;
        if (nr >= 0 && nr < this.rows && nc >= 0 && nc < this.cols) fn(nr, nc);
      }
    }
  }

  _placeMines(safeR, safeC) {
    const rng = mulberry32(this.seed ^ (this.rows * 7919 + this.cols * 104729));
    const candidates = [];
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        if (Math.abs(r - safeR) <= 1 && Math.abs(c - safeC) <= 1) continue;
        candidates.push([r, c]);
      }
    }
    for (let i = candidates.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
    }
    const mineCount = Math.min(this.totalMines, candidates.length);
    for (let i = 0; i < mineCount; i++) {
      const [r, c] = candidates[i];
      this.cells[r][c].mine = true;
    }
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        if (this.cells[r][c].mine) continue;
        let adj = 0;
        this._neighbors(r, c, (nr, nc) => {
          if (this.cells[nr][nc].mine) adj++;
        });
        this.cells[r][c].adj = adj;
      }
    }
    this.placed = true;
    this._startTimer();
  }

  openCell(r, c) {
    if (this.over || this.won) return;
    const cell = this.cells[r][c];
    if (cell.flag) return;

    if (!this.placed) this._placeMines(r, c);

    // Chord open on already-revealed number cell
    if (cell.open && cell.adj > 0) {
      let flags = 0;
      this._neighbors(r, c, (nr, nc) => {
        if (this.cells[nr][nc].flag) flags++;
      });
      if (flags === cell.adj) {
        this._neighbors(r, c, (nr, nc) => {
          if (!this.cells[nr][nc].open && !this.cells[nr][nc].flag) {
            this._revealFlood(nr, nc);
          }
        });
      }
    } else if (!cell.open) {
      this._revealFlood(r, c);
    }

    this._checkWin();
    this._updateDashboard();
    this._syncFormula(`${colLetter(c + 1)}${r + 4}`);
  }

  _revealFlood(startR, startC) {
    const stack = [[startR, startC]];
    while (stack.length) {
      const [r, c] = stack.pop();
      const cell = this.cells[r][c];
      if (cell.open || cell.flag) continue;
      cell.open = true;

      if (cell.mine) {
        cell.exploded = true;
        this._handleLoss();
        return;
      }

      this._paintCell(r, c);

      if (cell.adj === 0) {
        this._neighbors(r, c, (nr, nc) => {
          if (!this.cells[nr][nc].open && !this.cells[nr][nc].flag) {
            stack.push([nr, nc]);
          }
        });
      }
    }
  }

  _handleLoss() {
    this.over = true;
    this.stopTimer();
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const cell = this.cells[r][c];
        if (cell.mine && !cell.flag) {
          cell.open = true;
          this._paintCell(r, c);
        } else if (!cell.mine && cell.flag) {
          cell.wrongFlag = true;
          this._paintCell(r, c);
        }
      }
    }
  }

  toggleFlag(r, c) {
    if (this.over || this.won) return;
    const cell = this.cells[r][c];
    if (cell.open) return;
    cell.flag = !cell.flag;
    this._paintCell(r, c);
    this._updateDashboard();
    this._syncFormula(`${colLetter(c + 1)}${r + 4}`);
  }

  _showChordPreview(r, c) {
    this._clearChordPreview();
    if (this.over || this.won) return;
    const cell = this.cells[r][c];
    if (!cell.open || cell.adj <= 0) return;
    this._neighbors(r, c, (nr, nc) => {
      if (!this.cells[nr][nc].open && !this.cells[nr][nc].flag) {
        this.tdRefs[nr][nc]?.classList.add('chord-preview');
        this.previewCoords.push([nr, nc]);
      }
    });
  }

  _clearChordPreview() {
    for (const [nr, nc] of this.previewCoords) {
      this.tdRefs[nr]?.[nc]?.classList.remove('chord-preview');
    }
    this.previewCoords = [];
  }

  _checkWin() {
    if (this.over) return;
    let remainingSafe = 0;
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        if (!this.cells[r][c].mine && !this.cells[r][c].open) remainingSafe++;
      }
    }
    if (remainingSafe === 0) {
      this.won = true;
      this.stopTimer();
      for (let r = 0; r < this.rows; r++) {
        for (let c = 0; c < this.cols; c++) {
          if (this.cells[r][c].mine && !this.cells[r][c].flag) {
            this.cells[r][c].flag = true;
            this._paintCell(r, c);
          }
        }
      }
      this.cb.onWin(this.cfg.key, this.elapsed);
      this.refreshRanking();
    }
  }

  _countFlags() {
    let f = 0;
    for (const row of this.cells) for (const c of row) if (c.flag) f++;
    return f;
  }

  _countOpened() {
    let n = 0;
    for (const row of this.cells) for (const c of row) if (c.open && !c.mine) n++;
    return n;
  }

  _paintCell(r, c) {
    const td = this.tdRefs[r]?.[c];
    if (!td) return;
    const cell = this.cells[r][c];

    if (cell.wrongFlag) {
      td.className = 'mine-cell mine-hit';
      td.textContent = this.stealthIcons ? 'ERR' : '✕';
      return;
    }

    if (cell.open) {
      if (cell.mine) {
        td.className = cell.exploded ? 'mine-cell mine-hit mine-boom' : 'mine-cell mine-hit';
        td.textContent = this.stealthIcons ? '#REF!' : '✹';
      } else {
        const clickable = cell.adj > 0 ? ' is-clickable' : '';
        td.className = `mine-cell mine-open m-n${cell.adj}${clickable}`;
        td.textContent = cell.adj > 0 ? String(cell.adj) : '';
      }
    } else if (cell.flag) {
      td.className = 'mine-cell mine-flag';
      td.textContent = this.stealthIcons ? '[!]' : '⚑';
    } else {
      td.className = 'mine-cell mine-hidden';
      td.textContent = '·';
    }
  }

  _updateDashboard() {
    const flags = this._countFlags();
    const remaining = this.totalMines - flags;
    const safeTotal = this.rows * this.cols - this.totalMines;
    const opened = this._countOpened();
    const pct = Math.round((opened / safeTotal) * 100);
    const best = this.cb.getBest(this.cfg.key);

    const setText = (sel, txt) => {
      const el = this.container.querySelector(`[data-stat="${sel}"]`);
      if (el) el.textContent = txt;
    };

    setText('mines', String(remaining));
    setText('mines-sub', `${flags} marcadas de ${this.totalMines}`);
    setText('time', formatTime(this.elapsed));
    setText('progress-pct', `${pct}%`);
    setText('progress-sub', `${opened} / ${safeTotal} células válidas`);
    if (!this.benchmark) {
      setText('best', best !== null ? formatTime(best) : '--:--');
    }

    const bar = this.container.querySelector('[data-stat="progress-bar"]');
    if (bar) bar.style.width = `${pct}%`;

    const badge = this.container.querySelector('[data-stat="status-badge"]');
    if (badge) {
      if (this.won) {
        badge.className = 'kpi-badge is-good';
        badge.textContent = '✓ Aprovada';
      } else if (this.over) {
        badge.className = 'kpi-badge is-bad';
        badge.textContent = '✕ Pendência';
      } else if (this.placed) {
        badge.className = 'kpi-badge is-good';
        badge.textContent = '● Ativa';
      } else {
        badge.className = 'kpi-badge';
        badge.textContent = 'Pronta';
      }
    }

    // Inline Executive Result Banner
    const banner = this.container.querySelector('[data-slot="result-banner"]');
    if (banner) {
      if (this.won) {
        banner.hidden = false;
        banner.className = 'result-banner is-win';
        banner.querySelector('[data-slot="banner-msg"]').textContent =
          `✓ Auditoria aprovada em ${formatTime(this.elapsed)} (${this.elapsed}s) sem nenhuma glosa perdida!`;
      } else if (this.over) {
        banner.hidden = false;
        banner.className = 'result-banner is-loss';
        banner.querySelector('[data-slot="banner-msg"]').textContent =
          `⚠ Erro #REF!: uma glosa oculta foi aberta após ${formatTime(this.elapsed)}. Recalcule para tentar de novo!`;
      } else {
        banner.hidden = true;
      }
    }

    this.cb.onStatus({
      state: this.won ? 'Concluído' : this.over ? 'Pendência #REF!' : this.placed ? 'Em andamento' : 'Pronto',
      mines: `Glosas: ${remaining}`,
      time: `Tempo: ${formatTime(this.elapsed)}`
    });
  }

  _syncFormula(ref) {
    this.lastRef = ref;
    const flags = this._countFlags();
    const endCol = colLetter(this.cols);
    const endRow = this.rows + 1;
    this.cb.onFormula(ref, `=CONT.SE(A2:${endCol}${endRow}; "[!]") /* Glosas sinalizadas: ${flags}/${this.totalMines} */`);
  }

  getShareScore() {
    return this.won ? this.elapsed : this.elapsed || 999;
  }

  _buildWorkspaceDOM() {
    const headers = [];
    for (let i = 0; i < this.cols; i++) headers.push(colLetter(i));

    const cellW = this.cols >= 24 ? 28 : this.cols >= 18 ? 31 : 34;
    const colWidths = [34, ...Array(this.cols).fill(cellW)];

    const best = this.cb.getBest(this.cfg.key);
    const recordTitle = this.benchmark ? `Benchmark (${escapeHtml(this.benchmark.user)})` : 'Recorde Pessoal';
    const recordValue = this.benchmark ? formatTime(this.benchmark.score) : best !== null ? formatTime(best) : '--:--';
    const recordSub = this.benchmark
      ? `Meta do colega neste lote #${this.seed}`
      : this.cfg.key === 'diario'
        ? 'Mesmo tabuleiro p/ toda a equipe hoje'
        : `Nível: ${this.cfg.title}`;

    const NAV_TABS = [
      { key: 'campanha', title: 'Expurgo Campanha', subtitle: 'Bomberman Fases' },
      { key: 'arena', title: 'Arena Equipe 4P', subtitle: '1P vs Bots / 2P Local' },
      { key: 'padrao', title: 'Auditoria Minas', subtitle: '12×16 • 32 glosas' },
      { key: 'diario', title: 'Lote Diário', subtitle: '12×18 • Equipe' }
    ];

    const levelListHtml = NAV_TABS
      .map(
        (m) => `
        <button type="button" class="level-item ${m.key === this.cfg.key ? 'is-current' : ''}" data-switch-level="${m.key}">
          <span>${m.title}</span>
          <small>${m.subtitle}</small>
        </button>`
      )
      .join('');

    let tableHtml = `<table class="excel-table"><colgroup>${colWidths.map((w) => `<col style="width:${w}px">`).join('')}</colgroup>`;
    tableHtml += `<thead><tr><th class="corner-th"></th>${headers.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>`;
    for (let r = 0; r < this.rows; r++) {
      tableHtml += `<tr><th class="row-num">${r + 1}</th>`;
      for (let c = 0; c < this.cols; c++) {
        tableHtml += `<td class="mine-cell mine-hidden" data-mr="${r}" data-mc="${c}">·</td>`;
      }
      tableHtml += `</tr>`;
    }
    tableHtml += `</tbody></table>`;

    this.container.innerHTML = `
      <!-- Top Executive KPI Strip -->
      <div class="kpi-strip">
        <div class="kpi-card">
          <div class="kpi-top">
            <span class="kpi-label">Glosas Restantes</span>
            <span class="kpi-badge" data-stat="status-badge">Pronta</span>
          </div>
          <div class="kpi-value" data-stat="mines">${this.totalMines}</div>
          <div class="kpi-sub" data-stat="mines-sub">0 marcadas de ${this.totalMines}</div>
        </div>

        <div class="kpi-card is-blue">
          <div class="kpi-top">
            <span class="kpi-label">Cronômetro</span>
            <span class="kpi-badge">Lote #${this.seed}</span>
          </div>
          <div class="kpi-value" data-stat="time">00:00</div>
          <div class="kpi-sub">Inicia no 1º clique seguro</div>
        </div>

        <div class="kpi-card is-amber">
          <div class="kpi-top">
            <span class="kpi-label">Conferência</span>
            <span class="kpi-badge is-good" data-stat="progress-pct">0%</span>
          </div>
          <div class="mini-progress-track"><div class="mini-progress-fill" data-stat="progress-bar"></div></div>
          <div class="kpi-sub" data-stat="progress-sub">0 / ${this.rows * this.cols - this.totalMines} células válidas</div>
        </div>

        <div class="kpi-card is-navy">
          <div class="kpi-top">
            <span class="kpi-label">${recordTitle}</span>
            <span class="kpi-badge ${this.benchmark ? 'is-warn' : ''}">${this.benchmark ? 'Desafio' : 'Melhor'}</span>
          </div>
          <div class="kpi-value" data-stat="best">${recordValue}</div>
          <div class="kpi-sub">${recordSub}</div>
        </div>
      </div>

      <!-- Inline Win/Loss Banner -->
      <div class="result-banner" data-slot="result-banner" hidden>
        <span data-slot="banner-msg"></span>
        <div class="banner-actions">
          <button type="button" class="btn-secondary" data-action="share">↗ Desafiar Colega</button>
          <button type="button" class="btn-primary" data-action="reset">↻ Novo Lote (R)</button>
        </div>
      </div>

      <!-- 2-Column Executive Workspace -->
      <div class="workspace-split">
        <div class="sheet-card">
          <div class="sheet-card-header">
            <div class="sheet-card-title">
              <span>${this.cfg.title.toUpperCase()}</span>
              <span class="sheet-card-tag">${this.cfg.subtitle}</span>
            </div>
            <div class="sheet-card-actions">
              <button type="button" class="card-mini-btn ${this.flagMode ? 'is-active' : ''}" data-action="flag-toggle">${this.flagMode ? '⚑ Bandeira ATIVA' : '⚑ Modo Bandeira (F)'}</button>
              <button type="button" class="card-mini-btn" data-action="reset">↻ Novo Lote</button>
              <button type="button" class="card-mini-btn" data-action="share">↗ Desafiar</button>
            </div>
          </div>
          <div class="table-scroll">${tableHtml}</div>
        </div>

        <aside class="side-panel" aria-label="Painel auxiliar de auditoria">
          <div class="side-card">
            <h3>Níveis de Auditoria</h3>
            <div class="level-list">${levelListHtml}</div>
          </div>

          <div class="side-card">
            <h3>Ranking do Setor</h3>
            <div data-slot="sidebar-ranking">${this.cb.renderRankingHTML(this.cfg.key)}</div>
          </div>

          <div class="side-card">
            <h3>Atalhos Rápidos</h3>
            <ul class="shortcut-list">
              <li><span>Abrir célula / vizinhos</span><kbd>Clique Esq</kbd></li>
              <li><span>Marcar glosa [!]</span><kbd>Clique Dir / F</kbd></li>
              <li><span>Novo tabuleiro</span><kbd>R</kbd></li>
              <li><span>Modo Chefe (Orçamento)</span><kbd>ESC</kbd></li>
            </ul>
          </div>
        </aside>
      </div>
    `;

    // Cache cell refs
    this.tdRefs = Array.from({ length: this.rows }, () => Array(this.cols));
    this.container.querySelectorAll('[data-mr]').forEach((td) => {
      this.tdRefs[Number(td.dataset.mr)][Number(td.dataset.mc)] = td;
    });

    const table = this.container.querySelector('table');
    table.addEventListener('click', (e) => {
      const td = e.target.closest('[data-mr]');
      if (!td) return;
      const r = Number(td.dataset.mr);
      const c = Number(td.dataset.mc);
      if (this.flagMode) this.toggleFlag(r, c);
      else this.openCell(r, c);
    });

    table.addEventListener('contextmenu', (e) => {
      const td = e.target.closest('[data-mr]');
      if (!td) return;
      e.preventDefault();
      this.toggleFlag(Number(td.dataset.mr), Number(td.dataset.mc));
    });

    table.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      const td = e.target.closest('[data-mr]');
      if (!td) return;
      this._showChordPreview(Number(td.dataset.mr), Number(td.dataset.mc));
    });

    table.addEventListener('mouseup', () => this._clearChordPreview());
    table.addEventListener('mouseleave', () => this._clearChordPreview());

    this.container.querySelectorAll('[data-action="flag-toggle"]').forEach((btn) =>
      btn.addEventListener('click', () => this.cb.onToggleFlagMode())
    );
    this.container.querySelectorAll('[data-action="reset"]').forEach((btn) =>
      btn.addEventListener('click', () => this.cb.onRestart())
    );
    this.container.querySelectorAll('[data-action="share"]').forEach((btn) =>
      btn.addEventListener('click', () => this.cb.onOpenShare())
    );
    this.container.querySelectorAll('[data-switch-level]').forEach((btn) =>
      btn.addEventListener('click', () => this.cb.onSwitchSheet(btn.dataset.switchLevel))
    );
  }
}

// Upgraded Realistic Executive Q4 Financial Dashboard (Boss Key / ESC!)
export function renderResumoExecutivo(container) {
  const rows = [
    ['Operações & Logística', 145000, 141200, 'Dentro do teto previsto', 97],
    ['Tecnologia & Nuvem', 98000, 101400, 'Upgrade de cluster Q4', 103],
    ['Comercial & Expansão', 120000, 114800, 'Campanha regional concluída', 96],
    ['Marketing Institucional', 64000, 61900, 'Reajuste mídia programática', 97],
    ['Recursos Humanos', 52000, 50800, 'Treinamentos finalizados', 98],
    ['Administrativo & Facilities', 38500, 37200, 'Renegociação de contratos', 97],
    ['Jurídico & Compliance', 29000, 28100, 'Auditoria externa em dia', 97],
    ['Pesquisa & Novos Projetos', 41000, 39600, 'Piloto Q1 aprovado', 97]
  ];

  const totalOrc = rows.reduce((s, r) => s + r[1], 0);
  const totalReal = rows.reduce((s, r) => s + r[2], 0);
  const economy = totalOrc - totalReal;
  const totalVar = (((totalReal - totalOrc) / totalOrc) * 100).toFixed(1).replace('.', ',');

  const headers = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
  const colWidths = [34, 215, 118, 118, 90, 130, 230, 96];

  let tableHtml = `<table class="excel-table"><colgroup>${colWidths.map((w) => `<col style="width:${w}px">`).join('')}</colgroup>`;
  tableHtml += `<thead><tr><th class="corner-th"></th>${headers.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>`;
  tableHtml += `<tr><th class="row-num">1</th><td class="cell-col-head">Centro de Custo</td><td class="cell-col-head">Orçado (R$)</td><td class="cell-col-head">Realizado (R$)</td><td class="cell-col-head">Desvio (%)</td><td class="cell-col-head">Execução</td><td class="cell-col-head">Observações da Controladoria</td><td class="cell-col-head">Status</td></tr>`;

  rows.forEach(([dept, orc, real, obs, pct], idx) => {
    const diff = (((real - orc) / orc) * 100).toFixed(1).replace('.', ',');
    const isOver = real > orc;
    tableHtml += `<tr>
      <th class="row-num">${idx + 2}</th>
      <td class="cell-bold">${dept}</td>
      <td class="cell-num">${formatBRL(orc)}</td>
      <td class="cell-num">${formatBRL(real)}</td>
      <td class="cell-num ${isOver ? 'cell-warn' : 'cell-good'}">${isOver ? '+' : ''}${diff}%</td>
      <td><div class="bar-track"><div class="bar-fill ${isOver ? '' : 'is-green'}" style="width:${Math.min(100, pct)}%"></div></div></td>
      <td class="cell-label">${obs}</td>
      <td class="${isOver ? 'cell-warn' : 'cell-good'}">${isOver ? 'Atenção' : 'Regular'}</td>
    </tr>`;
  });

  tableHtml += `<tr>
    <th class="row-num">10</th>
    <td class="cell-bold">TOTAL CONSOLIDADO Q4</td>
    <td class="cell-num cell-bold">${formatBRL(totalOrc)}</td>
    <td class="cell-num cell-bold">${formatBRL(totalReal)}</td>
    <td class="cell-num cell-good cell-bold">${totalVar}%</td>
    <td class="cell-num cell-bold">97,9%</td>
    <td class="cell-label">Economia acumulada de ${formatBRL(economy)}</td>
    <td class="cell-good cell-bold">Aprovado</td>
  </tr>`;

  tableHtml += `</tbody></table>`;

  container.innerHTML = `
    <div class="kpi-strip">
      <div class="kpi-card is-navy">
        <div class="kpi-top"><span class="kpi-label">Orçado Q4 / 2026</span><span class="kpi-badge">Meta</span></div>
        <div class="kpi-value">${formatBRL(totalOrc)}</div>
        <div class="kpi-sub">8 centros de custo consolidados</div>
      </div>
      <div class="kpi-card is-blue">
        <div class="kpi-top"><span class="kpi-label">Realizado Q4</span><span class="kpi-badge is-good">97,9%</span></div>
        <div class="kpi-value">${formatBRL(totalReal)}</div>
        <div class="kpi-sub">Fechamento preliminar controladoria</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-top"><span class="kpi-label">Economia Gerada</span><span class="kpi-badge is-good">${totalVar}%</span></div>
        <div class="kpi-value">${formatBRL(economy)}</div>
        <div class="kpi-sub">Abaixo do teto orçamentário</div>
      </div>
      <div class="kpi-card is-amber">
        <div class="kpi-top"><span class="kpi-label">Margem Operacional</span><span class="kpi-badge is-good">+1,4 p.p.</span></div>
        <div class="kpi-value">23,4%</div>
        <div class="kpi-sub">Alvo trimestral: 22,0%</div>
      </div>
    </div>

    <div class="sheet-card">
      <div class="sheet-card-header">
        <div class="sheet-card-title">
          <span>RELATÓRIO EXECUTIVO DE EXECUÇÃO ORÇAMENTÁRIA — Q4 / 2026</span>
          <span class="sheet-card-tag">Controladoria Interna</span>
        </div>
        <span class="sheet-card-tag">Validado sem ressalvas</span>
      </div>
      <div class="table-scroll">${tableHtml}</div>
    </div>
  `;
}
