// High-Performance Stealth Minesweeper Engine (Zero-flicker cell DOM updates + Chord reveal + Boss Pause)

import { mulberry32, colLetter, formatBRL, escapeHtml } from './utils.js';

export const MODES = {
  rapida:   { key: 'rapida',   label: 'AUDITORIA RÁPIDA (9×9 — 10 GLOSAS)',        rows: 9,  cols: 9,  mines: 10 },
  padrao:   { key: 'padrao',   label: 'AUDITORIA PADRÃO (12×16 — 32 GLOSAS)',      rows: 12, cols: 16, mines: 32 },
  completa: { key: 'completa', label: 'AUDITORIA COMPLETA (16×26 — 85 GLOSAS)',    rows: 16, cols: 26, mines: 85 },
  diario:   { key: 'diario',   label: 'LOTE DIÁRIO SINCRONIZADO (12×18 — 38 GLOSAS)', rows: 12, cols: 18, mines: 38 }
};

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

    this._buildTableDOM();
    this._updateSidebar();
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
      btn.textContent = flagMode ? '⚑ Modo: Marcar Glosa [!]' : '🔍 Modo: Auditar Célula';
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
      const el = this.container.querySelector('[data-stat="time"]');
      if (el) el.textContent = `${this.elapsed}s`;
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
        // First click + 8 neighbors ALWAYS safe -> instant satisfying cascade!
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

    // Pro Chord click on already-open number cell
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
    this._updateSidebar();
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
    this._updateSidebar();
    this._syncFormula(`${colLetter(c + 1)}${r + 4}`);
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
        td.className = `mine-cell mine-open m-n${cell.adj}`;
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

  _updateSidebar() {
    const flags = this._countFlags();
    const remaining = this.totalMines - flags;
    const safeTotal = this.rows * this.cols - this.totalMines;
    const pct = Math.round((this._countOpened() / safeTotal) * 100);
    const best = this.cb.getBest(this.cfg.key);

    const set = (sel, text, cls = null) => {
      const el = this.container.querySelector(`[data-stat="${sel}"]`);
      if (!el) return;
      el.textContent = text;
      if (cls !== null) el.className = cls;
    };

    set('mines', String(remaining));
    set('time', `${this.elapsed}s`);
    set('progress', `${pct}%`);
    set('best', best !== null ? `${best}s` : '—');

    if (this.won) {
      set('status', `Concluída (${this.elapsed}s)`, 'cell-good');
    } else if (this.over) {
      set('status', '#REF! Glosa aberta', 'cell-bad');
    } else if (this.placed) {
      set('status', 'Em conferência', 'cell-good');
    } else {
      set('status', 'Aguardando 1º clique', 'cell-label');
    }

    this.cb.onStatus({
      state: this.won ? 'Concluído' : this.over ? 'Pendência' : 'Pronto',
      mines: `Glosas: ${remaining}`,
      time: `Tempo: ${this.elapsed}s`
    });
  }

  _syncFormula(ref) {
    this.lastRef = ref;
    const flags = this._countFlags();
    const endCol = colLetter(this.cols);
    const endRow = this.rows + 3;
    this.cb.onFormula(ref, `=CONT.SE(B4:${endCol}${endRow}; "[!]") /* Glosas marcadas: ${flags}/${this.totalMines} */`);
  }

  getShareScore() {
    return this.won ? this.elapsed : this.elapsed || 999;
  }

  _buildTableDOM() {
    const totalCols = this.cols + 4; // A(row idx) + board cols + spacer + 2 sidebar cols
    const headers = [];
    for (let i = 0; i < totalCols; i++) headers.push(colLetter(i));

    const cellW = this.cols >= 24 ? 27 : 32;
    const colWidths = [36, 26, ...Array(this.cols).fill(cellW), 18, 134, 96];

    const benchLabel = this.benchmark ? `Ref. (${escapeHtml(this.benchmark.user)})` : 'Recorde Pessoal';
    const benchVal = this.benchmark ? `${this.benchmark.score}s` : this.cb.getBest(this.cfg.key) !== null ? `${this.cb.getBest(this.cfg.key)}s` : '—';

    const sideRows = [
      `<td class="cell-label">Status</td><td data-stat="status" class="cell-label">Aguardando</td>`,
      `<td class="cell-label">Glosas Restantes</td><td data-stat="mines" class="cell-num cell-bold">${this.totalMines}</td>`,
      `<td class="cell-label">Tempo Decorrido</td><td data-stat="time" class="cell-num cell-bold">0s</td>`,
      `<td class="cell-label">Concluído</td><td data-stat="progress" class="cell-num">0%</td>`,
      `<td class="cell-label">${benchLabel}</td><td data-stat="best" class="cell-num ${this.benchmark ? 'cell-warn' : ''}">${benchVal}</td>`,
      `<td colspan="2"><button type="button" class="cell-btn ${this.flagMode ? 'is-active' : ''}" data-action="flag-toggle">${this.flagMode ? '⚑ Modo: Marcar Glosa [!]' : '🔍 Modo: Auditar Célula'}</button></td>`,
      `<td colspan="2"><button type="button" class="cell-btn" data-action="reset">↻ Novo Lote (R)</button></td>`,
      `<td colspan="2"><button type="button" class="cell-btn" data-action="share">↗ Desafiar Colega</button></td>`,
      `<td class="cell-label">Botão Pânico</td><td class="cell-num cell-bold">ESC</td>`
    ];

    let html = `<table class="excel-table"><colgroup>${colWidths.map((w) => `<col style="width:${w}px">`).join('')}</colgroup>`;
    html += `<thead><tr><th class="corner-th"></th>${headers.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>`;

    // Row 1: Title banner
    html += `<tr><th class="row-num">1</th><td></td><td colspan="${this.cols}" class="cell-sec-head">${this.cfg.label} — LOTE #${this.seed}</td><td></td><td colspan="2" class="cell-sec-head">RESUMO DA CONFERÊNCIA</td></tr>`;

    // Row 2: Column labels
    html += `<tr><th class="row-num">2</th><td class="cell-col-head">#</td>${Array.from({ length: this.cols }, (_, i) => `<td class="cell-col-head">${i + 1}</td>`).join('')}<td></td>${sideRows[0]}</tr>`;

    // Row 3: Subtitle + second sidebar stat
    html += `<tr><th class="row-num">3</th><td></td><td colspan="${this.cols}" class="cell-label">1º clique abre área segura • Clique direito (ou F) sinaliza [!] • Clique no número abre vizinhos.</td><td></td>${sideRows[1]}</tr>`;

    // Board Rows (starting at Excel Row 4)
    for (let r = 0; r < this.rows; r++) {
      const sideIdx = r + 2;
      const sideHtml = sideRows[sideIdx] || `<td></td><td></td>`;
      html += `<tr><th class="row-num">${r + 4}</th><td class="cell-label" style="text-align:center">${r + 1}</td>`;
      for (let c = 0; c < this.cols; c++) {
        html += `<td class="mine-cell mine-hidden" data-mr="${r}" data-mc="${c}">·</td>`;
      }
      html += `<td></td>${sideHtml}</tr>`;
    }

    // Extra empty rows for spreadsheet authenticity
    const extraStart = this.rows + 4;
    for (let row = extraStart; row <= Math.max(extraStart + 3, 18); row++) {
      html += `<tr><th class="row-num">${row}</th>${'<td></td>'.repeat(totalCols)}</tr>`;
    }

    html += `</tbody></table>`;
    this.container.innerHTML = html;

    // Cache cell refs & bind fast delegated events
    this.tdRefs = Array.from({ length: this.rows }, () => Array(this.cols));
    this.container.querySelectorAll('[data-mr]').forEach((td) => {
      const r = Number(td.dataset.mr);
      const c = Number(td.dataset.mc);
      this.tdRefs[r][c] = td;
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

    table.addEventListener('auxclick', (e) => {
      if (e.button !== 1) return;
      const td = e.target.closest('[data-mr]');
      if (!td) return;
      e.preventDefault();
      this.openCell(Number(td.dataset.mr), Number(td.dataset.mc));
    });

    const flagBtn = this.container.querySelector('[data-action="flag-toggle"]');
    if (flagBtn) flagBtn.addEventListener('click', () => this.cb.onToggleFlagMode());
    const resetBtn = this.container.querySelector('[data-action="reset"]');
    if (resetBtn) resetBtn.addEventListener('click', () => this.cb.onRestart());
    const shareBtn = this.container.querySelector('[data-action="share"]');
    if (shareBtn) shareBtn.addEventListener('click', () => this.cb.onOpenShare());
  }
}

// Realistic Q4 Financial Budget Report (Boss Key / ESC!)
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
  const totalVar = (((totalReal - totalOrc) / totalOrc) * 100).toFixed(1).replace('.', ',');

  const headers = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
  const colWidths = [36, 210, 115, 115, 92, 125, 220, 96];

  let html = `<table class="excel-table"><colgroup>${colWidths.map((w) => `<col style="width:${w}px">`).join('')}</colgroup>`;
  html += `<thead><tr><th class="corner-th"></th>${headers.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>`;

  html += `<tr><th class="row-num">1</th><td colspan="7" class="cell-sec-head">RELATÓRIO EXECUTIVO DE EXECUÇÃO ORÇAMENTÁRIA — 4º TRIMESTRE / 2026 (CONSOLIDADO)</td></tr>`;
  html += `<tr><th class="row-num">2</th><td class="cell-col-head">Centro de Custo</td><td class="cell-col-head">Orçado (R$)</td><td class="cell-col-head">Realizado (R$)</td><td class="cell-col-head">Desvio (%)</td><td class="cell-col-head">Execução</td><td class="cell-col-head">Observações da Controladoria</td><td class="cell-col-head">Status</td></tr>`;

  rows.forEach(([dept, orc, real, obs, pct], idx) => {
    const diff = (((real - orc) / orc) * 100).toFixed(1).replace('.', ',');
    const isOver = real > orc;
    html += `<tr>
      <th class="row-num">${idx + 3}</th>
      <td>${dept}</td>
      <td class="cell-num">${formatBRL(orc)}</td>
      <td class="cell-num">${formatBRL(real)}</td>
      <td class="cell-num ${isOver ? 'cell-warn' : 'cell-good'}">${isOver ? '+' : ''}${diff}%</td>
      <td><div class="bar-track"><div class="bar-fill ${isOver ? '' : 'is-green'}" style="width:${Math.min(100, pct)}%"></div></div></td>
      <td class="cell-label">${obs}</td>
      <td class="${isOver ? 'cell-warn' : 'cell-good'}">${isOver ? 'Atenção' : 'Regular'}</td>
    </tr>`;
  });

  html += `<tr>
    <th class="row-num">11</th>
    <td class="cell-bold">TOTAL CONSOLIDADO Q4</td>
    <td class="cell-num cell-bold">${formatBRL(totalOrc)}</td>
    <td class="cell-num cell-bold">${formatBRL(totalReal)}</td>
    <td class="cell-num cell-good cell-bold">${totalVar}%</td>
    <td class="cell-num cell-bold">97,8%</td>
    <td class="cell-label">Economia acumulada de ${formatBRL(totalOrc - totalReal)}</td>
    <td class="cell-good cell-bold">Aprovado</td>
  </tr>`;

  html += `<tr><th class="row-num">12</th><td colspan="7"></td></tr>`;
  html += `<tr><th class="row-num">13</th><td colspan="4" class="cell-sec-head">RESUMO DE PREMISSAS MACROECONÔMICAS</td><td colspan="3" class="cell-sec-head">GOVERNANÇA</td></tr>`;
  html += `<tr><th class="row-num">14</th><td class="cell-label">Taxa de Reajuste Contratual</td><td class="cell-num">4,45% a.a.</td><td class="cell-label">Câmbio Projetado</td><td class="cell-num">R$ 5,42</td><td class="cell-label">Última Revisão</td><td colspan="2">Controladoria Interna — Q4/2026</td></tr>`;
  html += `<tr><th class="row-num">15</th><td class="cell-label">Margem Operacional Alvo</td><td class="cell-num">22,0%</td><td class="cell-label">Margem Realizada</td><td class="cell-num cell-good">23,4%</td><td class="cell-label">Aprovação Diretoria</td><td colspan="2" class="cell-good">Validado sem ressalvas</td></tr>`;

  for (let r = 16; r <= 20; r++) {
    html += `<tr><th class="row-num">${r}</th>${'<td></td>'.repeat(7)}</tr>`;
  }

  html += `</tbody></table>`;
  container.innerHTML = html;
}
