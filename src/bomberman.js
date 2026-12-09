// Corporate Bomberman Engine (Campaign Stages + 4P Arena / 2P Local Same-Keyboard)
// Rendered inside crisp Excel 365 BI Dashboard cells with zero-flicker DOM updates.

import { colLetter, escapeHtml } from './utils.js';

const CELL_EMPTY = 0;
const CELL_WALL = 1;  // Indestructible pillar
const CELL_SOFT = 2;  // Destructible record block

const POWERUPS = ['bomb', 'range', 'speed'];

const PLAYER_THEMES = [
  { id: 0, name: 'Você (P1)', cls: 'bm-p1', stealth: 'P1', classic: '🧑‍💼' },
  { id: 1, name: 'Colega (P2)', cls: 'bm-p2', stealth: 'P2', classic: '👩‍💻' },
  { id: 2, name: 'Analista C', cls: 'bm-p3', stealth: 'C3', classic: '🤖' },
  { id: 3, name: 'Analista D', cls: 'bm-p4', stealth: 'D4', classic: '🤖' }
];

export class BombermanSheet {
  constructor(container, mode, callbacks) {
    // mode: 'campaign' | 'arena'
    this.container = container;
    this.mode = mode;
    this.cb = callbacks;

    this.rows = 11;
    this.cols = 15;
    this.grid = [];
    this.powerups = new Map(); // "r,c" -> 'bomb'|'range'|'speed'|'exit'
    this.bombs = [];           // { r, c, owner, range, fuseMs, maxFuseMs }
    this.blasts = [];          // { r, c, ttlMs }
    this.players = [];         // { id, r, c, alive, isBot, maxBombs, range, moveDelay, moveCd, aiCd, score }
    this.enemies = [];         // Campaign enemies: { r, c, type, moveCd, dir, alive }

    this.stage = 1;
    this.score = 0;
    this.lives = 3;
    this.twoPlayerLocal = false; // Arena toggle: 1P vs 3 Bots OR 2P local + 2 Bots
    this.roundWins = [0, 0, 0, 0];

    this.stealthIcons = true;
    this.paused = true;
    this.running = false;
    this.status = 'ready'; // 'ready' | 'playing' | 'stageClear' | 'gameover' | 'roundWin' | 'roundLoss'
    this.statusMessage = '';
    this.elapsedMs = 0;

    this.rafId = null;
    this.lastTs = 0;
    this.heldKeys = new Set();
    this.tdRefs = [];
  }

  init(stealthIcons = this.stealthIcons) {
    this.stealthIcons = stealthIcons;
    this.stage = 1;
    this.score = 0;
    this.lives = 3;
    this.roundWins = [0, 0, 0, 0];
    this._setupRound();
  }

  setTwoPlayerLocal(enabled) {
    this.twoPlayerLocal = Boolean(enabled);
    this.roundWins = [0, 0, 0, 0];
    this._setupRound();
  }

  setStealthIcons(stealth) {
    this.stealthIcons = stealth;
    this._paintAllCells();
  }

  setPaused(paused) {
    this.paused = paused;
    if (paused) {
      this.heldKeys.clear();
      this._stopLoop();
    } else if (this.status === 'playing' || this.status === 'ready') {
      this._startLoop();
    }
  }

  _stopLoop() {
    this.running = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  _startLoop() {
    if (this.running || this.paused) return;
    this.running = true;
    this.lastTs = performance.now();
    const tick = (now) => {
      if (!this.running) return;
      const dt = Math.min(60, now - this.lastTs);
      this.lastTs = now;
      this._update(dt);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  _setupRound() {
    this._stopLoop();
    this.bombs = [];
    this.blasts = [];
    this.powerups.clear();
    this.enemies = [];
    this.elapsedMs = 0;
    this.status = 'playing';
    this.statusMessage = '';

    // Build classic Bomberman checkerboard grid
    this.grid = Array.from({ length: this.rows }, (_, r) =>
      Array.from({ length: this.cols }, (_, c) => {
        if (r === 0 || r === this.rows - 1 || c === 0 || c === this.cols - 1) return CELL_WALL;
        if (r % 2 === 0 && c % 2 === 0) return CELL_WALL;
        return CELL_EMPTY;
      })
    );

    // Safe corner spawn zones
    const safeZones = new Set([
      '1,1', '1,2', '2,1',
      `1,${this.cols - 2}`, `1,${this.cols - 3}`, `2,${this.cols - 2}`,
      `${this.rows - 2},1`, `${this.rows - 3},1`, `${this.rows - 2},2`,
      `${this.rows - 2},${this.cols - 2}`, `${this.rows - 2},${this.cols - 3}`, `${this.rows - 3},${this.cols - 2}`
    ]);

    const softCoords = [];
    const fillDensity = this.mode === 'arena' ? 0.64 : Math.min(0.68, 0.52 + this.stage * 0.04);
    for (let r = 1; r < this.rows - 1; r++) {
      for (let c = 1; c < this.cols - 1; c++) {
        if (this.grid[r][c] !== CELL_EMPTY) continue;
        if (safeZones.has(`${r},${c}`)) continue;
        if (Math.random() < fillDensity) {
          this.grid[r][c] = CELL_SOFT;
          softCoords.push([r, c]);
        }
      }
    }

    // Shuffle soft blocks to hide power-ups (& Exit portal in campaign!)
    for (let i = softCoords.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [softCoords[i], softCoords[j]] = [softCoords[j], softCoords[i]];
    }

    let idx = 0;
    if (this.mode === 'campaign' && softCoords.length > 0) {
      const [er, ec] = softCoords[idx++];
      this.powerups.set(`${er},${ec}`, 'exit');
    }

    const puCount = this.mode === 'arena' ? 12 : 7;
    for (let i = 0; i < puCount && idx < softCoords.length; i++, idx++) {
      const [pr, pc] = softCoords[idx];
      this.powerups.set(`${pr},${pc}`, POWERUPS[i % POWERUPS.length]);
    }

    // Spawn players
    if (this.mode === 'campaign') {
      const prev = this.players[0];
      this.players = [
        {
          id: 0,
          r: 1,
          c: 1,
          alive: true,
          isBot: false,
          maxBombs: prev ? Math.min(4, prev.maxBombs) : 1,
          range: prev ? Math.min(5, prev.range) : 2,
          moveDelay: prev ? prev.moveDelay : 145,
          moveCd: 0,
          invulnMs: 1200
        }
      ];

      // Spawn enemies in free cells away from (1,1)
      const freeCells = [];
      for (let r = 1; r < this.rows - 1; r++) {
        for (let c = 1; c < this.cols - 1; c++) {
          if (this.grid[r][c] === CELL_EMPTY && r + c >= 7) {
            freeCells.push([r, c]);
          }
        }
      }
      for (let i = freeCells.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [freeCells[i], freeCells[j]] = [freeCells[j], freeCells[i]];
      }
      const enemyTotal = Math.min(freeCells.length, 3 + this.stage);
      for (let i = 0; i < enemyTotal; i++) {
        const [er, ec] = freeCells[i];
        const isHunter = i >= 2;
        this.enemies.push({
          r: er,
          c: ec,
          type: isHunter ? 'hunter' : 'patrol',
          moveDelay: isHunter ? Math.max(250, 390 - this.stage * 20) : Math.max(300, 460 - this.stage * 20),
          moveCd: 300 + i * 90,
          dir: [0, 1],
          alive: true
        });
      }
    } else {
      // 4P Arena Mode!
      const spawns = [
        [1, 1],
        [this.rows - 2, this.cols - 2],
        [1, this.cols - 2],
        [this.rows - 2, 1]
      ];
      this.players = spawns.map(([r, c], i) => ({
        id: i,
        r,
        c,
        alive: true,
        isBot: i === 0 ? false : i === 1 ? !this.twoPlayerLocal : true,
        maxBombs: 1,
        range: 2,
        moveDelay: 145,
        moveCd: 0,
        aiCd: 180 + i * 70,
        invulnMs: 800
      }));
    }

    this._buildWorkspaceDOM();
    this._paintAllCells();
    this._updateDashboard();
    this._syncFormula();
    if (!this.paused) this._startLoop();
  }

  handleKeyDown(code) {
    if (this.paused) return false;
    const isGameKey = [
      'KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space',
      'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter'
    ].includes(code);
    if (!isGameKey) return false;

    this.heldKeys.add(code);

    if (this.status !== 'playing') {
      if (code === 'Space' || code === 'Enter') {
        if (this.status === 'stageClear') {
          this.stage++;
          this._setupRound();
        } else if (this.status === 'roundWin' || this.status === 'roundLoss') {
          this._setupRound();
        } else if (this.status === 'gameover') {
          this.init(this.stealthIcons);
        }
      }
      return true;
    }

    // Drop bomb triggers immediately
    if (this.mode === 'arena' && this.twoPlayerLocal) {
      if (code === 'Space') this._placeBomb(this.players[0]);
      if (code === 'Enter') this._placeBomb(this.players[1]);
    } else {
      if (code === 'Space' || code === 'Enter') this._placeBomb(this.players[0]);
    }
    return true;
  }

  handleKeyUp(code) {
    this.heldKeys.delete(code);
  }

  nudgeDirection(dr, dc, playerIndex = 0) {
    if (this.status !== 'playing') return;
    const p = this.players[playerIndex];
    if (p && p.alive) this._tryMoveEntity(p, dr, dc);
  }

  dropBombAction(playerIndex = 0) {
    if (this.status !== 'playing') return;
    const p = this.players[playerIndex];
    if (p && p.alive) this._placeBomb(p);
  }

  _update(dt) {
    if (this.status !== 'playing') return;
    this.elapsedMs += dt;

    // 1. Human player input
    for (const p of this.players) {
      if (!p.alive) continue;
      if (p.invulnMs > 0) p.invulnMs = Math.max(0, p.invulnMs - dt);
      if (p.moveCd > 0) p.moveCd = Math.max(0, p.moveCd - dt);

      if (!p.isBot && p.moveCd <= 0) {
        const dir = this._readPlayerDir(p.id);
        if (dir) {
          if (this._tryMoveEntity(p, dir[0], dir[1])) {
            p.moveCd = p.moveDelay;
          }
        }
      } else if (p.isBot) {
        p.aiCd -= dt;
        if (p.aiCd <= 0) {
          this._stepBotAI(p);
          p.aiCd = Math.max(150, p.moveDelay + 45);
        }
      }
    }

    // 2. Campaign enemies
    for (const e of this.enemies) {
      if (!e.alive) continue;
      e.moveCd -= dt;
      if (e.moveCd <= 0) {
        this._stepEnemy(e);
        e.moveCd = e.moveDelay;
      }
    }

    // 3. Bombs countdown
    for (let i = this.bombs.length - 1; i >= 0; i--) {
      const b = this.bombs[i];
      b.fuseMs -= dt;
      if (b.fuseMs <= 0) {
        this._detonateBomb(i);
      }
    }

    // 4. Blasts TTL
    for (let i = this.blasts.length - 1; i >= 0; i--) {
      this.blasts[i].ttlMs -= dt;
      if (this.blasts[i].ttlMs <= 0) this.blasts.splice(i, 1);
    }

    // 5. Check hazards (blasts & enemy contact)
    this._checkCollisions();

    // 6. Repaint grid & live stats
    this._paintAllCells();
    this._updateDashboard();
  }

  _readPlayerDir(playerId) {
    const h = this.heldKeys;
    const useSplit = this.mode === 'arena' && this.twoPlayerLocal;
    if (playerId === 0) {
      if (h.has('KeyW') || (!useSplit && h.has('ArrowUp'))) return [-1, 0];
      if (h.has('KeyS') || (!useSplit && h.has('ArrowDown'))) return [1, 0];
      if (h.has('KeyA') || (!useSplit && h.has('ArrowLeft'))) return [0, -1];
      if (h.has('KeyD') || (!useSplit && h.has('ArrowRight'))) return [0, 1];
    } else if (playerId === 1 && useSplit) {
      if (h.has('ArrowUp')) return [-1, 0];
      if (h.has('ArrowDown')) return [1, 0];
      if (h.has('ArrowLeft')) return [0, -1];
      if (h.has('ArrowRight')) return [0, 1];
    }
    return null;
  }

  _isWalkable(r, c, ignoreBombAt = null) {
    if (r < 0 || r >= this.rows || c < 0 || c >= this.cols) return false;
    if (this.grid[r][c] !== CELL_EMPTY) return false;
    for (const b of this.bombs) {
      if (b.r === r && b.c === c) {
        if (ignoreBombAt && ignoreBombAt.r === r && ignoreBombAt.c === c) continue;
        return false;
      }
    }
    return true;
  }

  _tryMoveEntity(ent, dr, dc) {
    const nr = ent.r + dr;
    const nc = ent.c + dc;
    if (!this._isWalkable(nr, nc)) return false;

    ent.r = nr;
    ent.c = nc;

    // Collect revealed power-up / exit if player
    if (ent.id !== undefined) {
      const key = `${nr},${nc}`;
      const pu = this.powerups.get(key);
      if (pu && this.grid[nr][nc] === CELL_EMPTY) {
        if (pu === 'exit') {
          if (this.enemies.every((e) => !e.alive)) {
            this.score += 500 * this.stage;
            this.status = 'stageClear';
            this.statusMessage = `✓ Lote #${this.stage} expurgado com sucesso! (+${500 * this.stage} pts)`;
            this._stopLoop();
            this.cb.onScore('campanha', this.score);
          }
        } else {
          this.powerups.delete(key);
          if (pu === 'bomb') ent.maxBombs = Math.min(5, ent.maxBombs + 1);
          if (pu === 'range') ent.range = Math.min(6, ent.range + 1);
          if (pu === 'speed') ent.moveDelay = Math.max(92, ent.moveDelay - 16);
          if (ent.id === 0) {
            this.score += 100;
            this.cb.onScore('campanha', this.score);
          }
        }
      }
      if (ent.id === 0) this._syncFormula();
    }
    return true;
  }

  _placeBomb(p) {
    if (!p || !p.alive) return;
    const activeOwned = this.bombs.filter((b) => b.owner === p.id).length;
    if (activeOwned >= p.maxBombs) return;
    if (this.bombs.some((b) => b.r === p.r && b.c === p.c)) return;

    this.bombs.push({
      r: p.r,
      c: p.c,
      owner: p.id,
      range: p.range,
      fuseMs: 2100,
      maxFuseMs: 2100
    });
    if (p.id === 0) this._syncFormula();
  }

  _detonateBomb(index) {
    const b = this.bombs[index];
    if (!b) return;
    this.bombs.splice(index, 1);

    const addBlast = (r, c) => {
      this.blasts.push({ r, c, ttlMs: 360 });
      // Chain-react any other bomb caught in this blast!
      const chainIdx = this.bombs.findIndex((ob) => ob.r === r && ob.c === c);
      if (chainIdx !== -1) {
        this.bombs[chainIdx].fuseMs = Math.min(this.bombs[chainIdx].fuseMs, 40);
      }
    };

    addBlast(b.r, b.c);
    const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    for (const [dr, dc] of dirs) {
      for (let step = 1; step <= b.range; step++) {
        const nr = b.r + dr * step;
        const nc = b.c + dc * step;
        if (nr < 0 || nr >= this.rows || nc < 0 || nc >= this.cols) break;
        const tile = this.grid[nr][nc];
        if (tile === CELL_WALL) break;
        if (tile === CELL_SOFT) {
          this.grid[nr][nc] = CELL_EMPTY;
          addBlast(nr, nc);
          if (b.owner === 0) {
            this.score += 20;
          }
          break;
        }
        addBlast(nr, nc);
      }
    }
  }

  _isDangerCell(r, c) {
    if (this.blasts.some((bl) => bl.r === r && bl.c === c)) return true;
    for (const b of this.bombs) {
      if (b.r === r && b.c === c) return true;
      if (b.r === r && Math.abs(b.c - c) <= b.range) {
        let blocked = false;
        const step = Math.sign(c - b.c);
        for (let cc = b.c + step; cc !== c; cc += step) {
          if (this.grid[r][cc] !== CELL_EMPTY) { blocked = true; break; }
        }
        if (!blocked) return true;
      }
      if (b.c === c && Math.abs(b.r - r) <= b.range) {
        let blocked = false;
        const step = Math.sign(r - b.r);
        for (let rr = b.r + step; rr !== r; rr += step) {
          if (this.grid[rr][c] !== CELL_EMPTY) { blocked = true; break; }
        }
        if (!blocked) return true;
      }
    }
    return false;
  }

  _stepEnemy(e) {
    const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    const p = this.players[0];

    // Hunter chases player if safe
    if (e.type === 'hunter' && p && p.alive) {
      const sorted = dirs
        .filter(([dr, dc]) => this._isWalkable(e.r + dr, e.c + dc) && !this._isDangerCell(e.r + dr, e.c + dc))
        .sort((a, b) => {
          const da = Math.abs(e.r + a[0] - p.r) + Math.abs(e.c + a[1] - p.c);
          const db = Math.abs(e.r + b[0] - p.r) + Math.abs(e.c + b[1] - p.c);
          return da - db;
        });
      if (sorted.length) {
        e.dir = sorted[0];
        this._tryMoveEntity(e, e.dir[0], e.dir[1]);
        return;
      }
    }

    // Try continuing current direction, else pick random walkable
    if (this._isWalkable(e.r + e.dir[0], e.c + e.dir[1]) && Math.random() < 0.72) {
      this._tryMoveEntity(e, e.dir[0], e.dir[1]);
      return;
    }
    const valid = dirs.filter(([dr, dc]) => this._isWalkable(e.r + dr, e.c + dc));
    if (valid.length) {
      e.dir = valid[Math.floor(Math.random() * valid.length)];
      this._tryMoveEntity(e, e.dir[0], e.dir[1]);
    }
  }

  _stepBotAI(bot) {
    const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    const inDanger = this._isDangerCell(bot.r, bot.c);

    // 1. Escape danger urgently!
    if (inDanger) {
      const safeMoves = dirs.filter(([dr, dc]) => this._isWalkable(bot.r + dr, bot.c + dc) && !this._isDangerCell(bot.r + dr, bot.c + dc));
      if (safeMoves.length) {
        const [dr, dc] = safeMoves[Math.floor(Math.random() * safeMoves.length)];
        this._tryMoveEntity(bot, dr, dc);
        return;
      }
      const anyMoves = dirs.filter(([dr, dc]) => this._isWalkable(bot.r + dr, bot.c + dc));
      if (anyMoves.length) {
        const [dr, dc] = anyMoves[Math.floor(Math.random() * anyMoves.length)];
        this._tryMoveEntity(bot, dr, dc);
      }
      return;
    }

    // 2. Check if adjacent to a soft block or rival player -> drop bomb if we have a safe escape!
    const nearTarget = dirs.some(([dr, dc]) => {
      const nr = bot.r + dr;
      const nc = bot.c + dc;
      if (this.grid[nr]?.[nc] === CELL_SOFT) return true;
      return this.players.some((op) => op.id !== bot.id && op.alive && Math.abs(op.r - bot.r) + Math.abs(op.c - bot.c) <= 2);
    });

    const escapeCount = dirs.filter(([dr, dc]) => this._isWalkable(bot.r + dr, bot.c + dc) && !this._isDangerCell(bot.r + dr, bot.c + dc)).length;
    if (nearTarget && escapeCount >= 1 && Math.random() < 0.38) {
      this._placeBomb(bot);
      return;
    }

    // 3. Move safely toward power-up or nearest rival
    const safeMoves = dirs.filter(([dr, dc]) => this._isWalkable(bot.r + dr, bot.c + dc) && !this._isDangerCell(bot.r + dr, bot.c + dc));
    if (!safeMoves.length) return;

    const rivals = this.players.filter((op) => op.id !== bot.id && op.alive);
    if (rivals.length && Math.random() < 0.65) {
      const target = rivals[0];
      safeMoves.sort((a, b) => {
        const da = Math.abs(bot.r + a[0] - target.r) + Math.abs(bot.c + a[1] - target.c);
        const db = Math.abs(bot.r + b[0] - target.r) + Math.abs(bot.c + b[1] - target.c);
        return da - db;
      });
      this._tryMoveEntity(bot, safeMoves[0][0], safeMoves[0][1]);
    } else {
      const [dr, dc] = safeMoves[Math.floor(Math.random() * safeMoves.length)];
      this._tryMoveEntity(bot, dr, dc);
    }
  }

  _checkCollisions() {
    const blastSet = new Set(this.blasts.map((b) => `${b.r},${b.c}`));

    // Enemies hit by blast
    for (const e of this.enemies) {
      if (e.alive && blastSet.has(`${e.r},${e.c}`)) {
        e.alive = false;
        this.score += 150;
        this.cb.onScore('campanha', this.score);
      }
    }

    // Players hit by blast or campaign enemy
    for (const p of this.players) {
      if (!p.alive || p.invulnMs > 0) continue;
      const hitBlast = blastSet.has(`${p.r},${p.c}`);
      const hitEnemy = this.mode === 'campaign' && this.enemies.some((e) => e.alive && e.r === p.r && e.c === p.c);

      if (hitBlast || hitEnemy) {
        if (this.mode === 'campaign') {
          this.lives--;
          if (this.lives <= 0) {
            p.alive = false;
            this.status = 'gameover';
            this.statusMessage = `⚠ Sessão encerrada na Fase ${this.stage} — Pontuação final: ${this.score} pts.`;
            this._stopLoop();
            this.cb.onScore('campanha', this.score);
          } else {
            // Respawn safely at (1,1)
            p.r = 1;
            p.c = 1;
            p.invulnMs = 2000;
          }
        } else {
          p.alive = false;
        }
      }
    }

    // Check Arena round end
    if (this.mode === 'arena' && this.status === 'playing') {
      const alive = this.players.filter((p) => p.alive);
      if (alive.length <= 1) {
        this._stopLoop();
        if (alive.length === 1) {
          const winner = alive[0];
          this.roundWins[winner.id]++;
          const label = PLAYER_THEMES[winner.id].name;
          const isHumanWin = !winner.isBot;
          this.status = isHumanWin ? 'roundWin' : 'roundLoss';
          this.statusMessage = isHumanWin
            ? `✓ ${label} venceu a rodada! (Placar: P1 ${this.roundWins[0]} × ${this.roundWins[1]} P2)`
            : `⚠ ${label} venceu esta rodada! Pressione Espaço ou Novo Round para a revanche.`;
          if (winner.id === 0) {
            this.score += 300;
            this.cb.onScore('arena', this.roundWins[0]);
          }
        } else {
          this.status = 'roundLoss';
          this.statusMessage = '⚠ Empate simultâneo! Pressione Espaço para o próximo round.';
        }
      }
    }
  }

  _paintAllCells() {
    const blastSet = new Set(this.blasts.map((b) => `${b.r},${b.c}`));
    const bombMap = new Map();
    for (const b of this.bombs) bombMap.set(`${b.r},${b.c}`, b);
    const enemySet = new Set(this.enemies.filter((e) => e.alive).map((e) => `${e.r},${e.c}`));
    const playerMap = new Map();
    for (const p of this.players) {
      if (p.alive) playerMap.set(`${p.r},${p.c}`, p);
    }

    const exitUnlocked = this.mode === 'campaign' && this.enemies.every((e) => !e.alive);
    const s = this.stealthIcons;

    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const td = this.tdRefs[r]?.[c];
        if (!td) continue;
        const key = `${r},${c}`;
        const tile = this.grid[r][c];

        if (tile === CELL_WALL) {
          td.className = 'bm-cell bm-wall';
          td.textContent = s ? '' : '▪';
          continue;
        }
        if (tile === CELL_SOFT) {
          td.className = 'bm-cell bm-soft';
          td.textContent = s ? 'PEND' : '📦';
          continue;
        }
        if (blastSet.has(key)) {
          td.className = 'bm-cell bm-blast';
          td.textContent = s ? '#ERR!' : '💥';
          continue;
        }
        if (playerMap.has(key)) {
          const p = playerMap.get(key);
          const theme = PLAYER_THEMES[p.id];
          const blink = p.invulnMs > 0 && Math.floor(p.invulnMs / 140) % 2 === 0;
          td.className = `bm-cell ${theme.cls}${blink ? ' bm-blink' : ''}`;
          td.textContent = s ? theme.stealth : theme.classic;
          continue;
        }
        if (enemySet.has(key)) {
          td.className = 'bm-cell bm-enemy';
          td.textContent = s ? '#N/A' : '👾';
          continue;
        }
        if (bombMap.has(key)) {
          const b = bombMap.get(key);
          const secs = Math.max(1, Math.ceil(b.fuseMs / 700));
          td.className = `bm-cell bm-bomb${b.fuseMs < 650 ? ' bm-bomb-hot' : ''}`;
          td.textContent = s ? `[${secs}]` : `💣${secs}`;
          continue;
        }
        const pu = this.powerups.get(key);
        if (pu) {
          if (pu === 'exit') {
            td.className = `bm-cell ${exitUnlocked ? 'bm-exit-open' : 'bm-exit-locked'}`;
            td.textContent = exitUnlocked ? (s ? 'OK→' : '🚪') : (s ? 'LOCK' : '🔒');
          } else {
            const labels = {
              bomb: s ? '+B' : '💣+',
              range: s ? '+R' : '🔥+',
              speed: s ? '+V' : '⚡+'
            };
            td.className = `bm-cell bm-pu bm-pu-${pu}`;
            td.textContent = labels[pu];
          }
          continue;
        }

        td.className = 'bm-cell bm-empty';
        td.textContent = '';
      }
    }
  }

  _updateDashboard() {
    const p1 = this.players[0];
    const setText = (sel, txt) => {
      const el = this.container.querySelector(`[data-stat="${sel}"]`);
      if (el) el.textContent = txt;
    };

    if (this.mode === 'campaign') {
      const aliveEnemies = this.enemies.filter((e) => e.alive).length;
      setText('primary', `Fase ${this.stage}`);
      setText('primary-sub', `${aliveEnemies} anomalia(s) restante(s)`);
      setText('score', `${this.score.toLocaleString('pt-BR')} pts`);
      setText('lives', `${this.lives} vida(s)`);
      setText('power', `B:${p1?.maxBombs || 1} • R:${p1?.range || 2}`);
      this.cb.onStatus({
        state: this.status === 'playing' ? `Fase ${this.stage}` : 'Aguardando',
        mines: `Anomalias: ${aliveEnemies}`,
        time: `Pontos: ${this.score}`
      });
    } else {
      const alivePlayers = this.players.filter((p) => p.alive).length;
      setText('primary', `${alivePlayers} / 4 ativos`);
      setText('primary-sub', this.twoPlayerLocal ? '2 Jogadores + 2 Bots' : '1 Jogador vs 3 Bots');
      setText('score', `P1: ${this.roundWins[0]} × ${this.roundWins[1]} :P2`);
      setText('lives', `Bots: ${this.roundWins[2] + this.roundWins[3]}`);
      setText('power', `B:${p1?.maxBombs || 1} • R:${p1?.range || 2}`);
      this.cb.onStatus({
        state: 'Arena 4P',
        mines: `Ativos: ${alivePlayers}/4`,
        time: `P1 Vitórias: ${this.roundWins[0]}`
      });
    }

    const banner = this.container.querySelector('[data-slot="result-banner"]');
    if (banner) {
      if (this.status !== 'playing' && this.status !== 'ready') {
        banner.hidden = false;
        const good = this.status === 'stageClear' || this.status === 'roundWin';
        banner.className = `result-banner ${good ? 'is-win' : 'is-loss'}`;
        banner.querySelector('[data-slot="banner-msg"]').textContent = this.statusMessage;
        const nextBtn = banner.querySelector('[data-action="next"]');
        if (nextBtn) {
          nextBtn.textContent =
            this.status === 'stageClear'
              ? `→ Próxima Fase (${this.stage + 1})`
              : this.status === 'gameover'
                ? '↻ Recomeçar Campanha'
                : '↻ Próximo Round';
        }
      } else {
        banner.hidden = true;
      }
    }
  }

  _syncFormula() {
    const p1 = this.players[0];
    if (!p1) return;
    const ref = `${colLetter(p1.c)}${p1.r + 1}`;
    const cmd = this.mode === 'campaign'
      ? `=EXPURGAR.LOTE(${ref}; ALCANCE(${p1.range}); FASE(${this.stage})) /* Pontos: ${this.score} */`
      : `=ARENA.CONSOLIDAR(${ref}; P1=${this.roundWins[0]}; P2=${this.roundWins[1]})`;
    this.cb.onFormula(ref, cmd);
  }

  getShareScore() {
    return this.mode === 'campaign' ? this.score : this.roundWins[0];
  }

  _buildWorkspaceDOM() {
    const headers = [];
    for (let i = 0; i < this.cols; i++) headers.push(colLetter(i));
    const colWidths = [34, ...Array(this.cols).fill(42)];

    let tableHtml = `<table class="excel-table"><colgroup>${colWidths.map((w) => `<col style="width:${w}px">`).join('')}</colgroup>`;
    tableHtml += `<thead><tr><th class="corner-th"></th>${headers.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>`;
    for (let r = 0; r < this.rows; r++) {
      tableHtml += `<tr><th class="row-num">${r + 1}</th>`;
      for (let c = 0; c < this.cols; c++) {
        tableHtml += `<td class="bm-cell bm-empty" data-br="${r}" data-bc="${c}"></td>`;
      }
      tableHtml += `</tr>`;
    }
    tableHtml += `</tbody></table>`;

    const isArena = this.mode === 'arena';
    const titleText = isArena ? 'ARENA CORPORATIVA 4P (BOMBERMAN)' : `EXPURGO DE LOTES — FASE ${this.stage}`;
    const subTag = isArena ? (this.twoPlayerLocal ? '2P Mesmo Teclado + 2 Bots' : '1P vs 3 Bots') : 'Limpe anomalias e encontre OK→';

    this.container.innerHTML = `
      <!-- Top Executive KPI Strip -->
      <div class="kpi-strip">
        <div class="kpi-card">
          <div class="kpi-top">
            <span class="kpi-label">${isArena ? 'Participantes' : 'Etapa Atual'}</span>
            <span class="kpi-badge is-good">Ativo</span>
          </div>
          <div class="kpi-value" data-stat="primary">${isArena ? '4 / 4 ativos' : `Fase ${this.stage}`}</div>
          <div class="kpi-sub" data-stat="primary-sub">${subTag}</div>
        </div>

        <div class="kpi-card is-blue">
          <div class="kpi-top">
            <span class="kpi-label">${isArena ? 'Placar P1 × P2' : 'Pontuação'}</span>
            <span class="kpi-badge">Tempo Real</span>
          </div>
          <div class="kpi-value" data-stat="score">${isArena ? 'P1: 0 × 0 :P2' : `${this.score} pts`}</div>
          <div class="kpi-sub">${isArena ? 'Melhor de rodadas no setor' : 'Destrua PEND e #N/A'}</div>
        </div>

        <div class="kpi-card is-amber">
          <div class="kpi-top">
            <span class="kpi-label">Upgrades Ativos</span>
            <span class="kpi-badge is-warn">Power-ups</span>
          </div>
          <div class="kpi-value" data-stat="power">B:1 • R:2</div>
          <div class="kpi-sub">+B Bombas • +R Raio • +V Velocidade</div>
        </div>

        <div class="kpi-card is-navy">
          <div class="kpi-top">
            <span class="kpi-label">${isArena ? 'Vitórias Bots' : 'Vidas Restantes'}</span>
            <span class="kpi-badge">ESC = Chefe</span>
          </div>
          <div class="kpi-value" data-stat="lives">${isArena ? 'Bots: 0' : `${this.lives} vida(s)`}</div>
          <div class="kpi-sub">Recorde: ${escapeHtml(String(this.cb.getBest(isArena ? 'arena' : 'campanha') ?? 0))}</div>
        </div>
      </div>

      <!-- Inline Result Banner -->
      <div class="result-banner" data-slot="result-banner" hidden>
        <span data-slot="banner-msg"></span>
        <div class="banner-actions">
          <button type="button" class="btn-primary" data-action="next">↻ Continuar</button>
        </div>
      </div>

      <!-- 2-Column Executive Workspace -->
      <div class="workspace-split">
        <div class="sheet-card">
          <div class="sheet-card-header">
            <div class="sheet-card-title">
              <span>${titleText}</span>
              <span class="sheet-card-tag">${subTag}</span>
            </div>
            <div class="sheet-card-actions">
              ${
                isArena
                  ? `<button type="button" class="card-mini-btn ${this.twoPlayerLocal ? 'is-active' : ''}" data-action="toggle-2p">${this.twoPlayerLocal ? '👥 Modo 2P ATIVO' : '👥 Ativar 2P (Mesmo Teclado)'}</button>`
                  : ''
              }
              <button type="button" class="card-mini-btn" data-action="restart">↻ Reiniciar (R)</button>
            </div>
          </div>
          <div class="table-scroll">${tableHtml}</div>
        </div>

        <aside class="side-panel" aria-label="Controles e legenda Bomberman">
          <div class="side-card">
            <h3>Controles</h3>
            <ul class="shortcut-list">
              <li><span>${isArena && this.twoPlayerLocal ? 'P1 Mover (Verde)' : 'Mover célula'}</span><kbd>${isArena && this.twoPlayerLocal ? 'W A S D' : 'Setas / WASD'}</kbd></li>
              <li><span>${isArena && this.twoPlayerLocal ? 'P1 Soltar Macro [3]' : 'Soltar Macro [3]'}</span><kbd>Espaço</kbd></li>
              ${
                isArena && this.twoPlayerLocal
                  ? `<li><span>P2 Mover (Azul)</span><kbd>↑ ← ↓ →</kbd></li>
                     <li><span>P2 Soltar Macro</span><kbd>Enter</kbd></li>`
                  : ''
              }
              <li><span>Modo Chefe (Orçamento)</span><kbd>ESC</kbd></li>
            </ul>
          </div>

          <div class="side-card">
            <h3>Controle Rápido (Mouse/Toque)</h3>
            <div class="dpad-mini">
              <span></span>
              <button type="button" class="btn-secondary" data-move="-1,0">↑</button>
              <span></span>
              <button type="button" class="btn-secondary" data-move="0,-1">←</button>
              <button type="button" class="btn-primary" data-drop="0">[3]</button>
              <button type="button" class="btn-secondary" data-move="0,1">→</button>
              <span></span>
              <button type="button" class="btn-secondary" data-move="1,0">↓</button>
              <span></span>
            </div>
          </div>

          <div class="side-card">
            <h3>Legenda da Planilha</h3>
            <ul class="shortcut-list">
              <li><span><strong>P1 / P2</strong> — Jogadores</span><span class="kpi-badge is-good">Ativo</span></li>
              <li><span><strong>[3]</strong> — Macro / Bomba</span><span class="kpi-badge is-warn">Explode</span></li>
              <li><span><strong>PEND</strong> — Bloco destrutível</span><span class="kpi-badge">Quebra</span></li>
              <li><span><strong>+B / +R / +V</strong> — Upgrades</span><span class="kpi-badge is-good">Bônus</span></li>
              <li><span><strong>#N/A</strong> — Anomalia inimiga</span><span class="kpi-badge is-bad">Evite</span></li>
            </ul>
          </div>
        </aside>
      </div>
    `;

    this.tdRefs = Array.from({ length: this.rows }, () => Array(this.cols));
    this.container.querySelectorAll('[data-br]').forEach((td) => {
      this.tdRefs[Number(td.dataset.br)][Number(td.dataset.bc)] = td;
    });

    this.container.querySelector('[data-action="restart"]')?.addEventListener('click', () => this.init(this.stealthIcons));
    this.container.querySelector('[data-action="toggle-2p"]')?.addEventListener('click', () => this.setTwoPlayerLocal(!this.twoPlayerLocal));
    this.container.querySelector('[data-action="next"]')?.addEventListener('click', () => {
      if (this.status === 'stageClear') {
        this.stage++;
        this._setupRound();
      } else if (this.status === 'gameover') {
        this.init(this.stealthIcons);
      } else {
        this._setupRound();
      }
    });

    this.container.querySelectorAll('[data-move]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [dr, dc] = btn.dataset.move.split(',').map(Number);
        this.nudgeDirection(dr, dc, 0);
      });
    });
    this.container.querySelector('[data-drop]')?.addEventListener('click', () => this.dropBombAction(0));
  }
}
