// Corporate Bomberman Engine with Classic SVG Characters + Real-Time Online Multiplayer (PeerJS)

import { colLetter, escapeHtml } from './utils.js';
import { BM_SPRITES } from './bmSprites.js';
import { OnlineRoomManager } from './netRoom.js';

const CELL_EMPTY = 0;
const CELL_WALL = 1;
const CELL_SOFT = 2;

const POWERUPS = ['bomb', 'range', 'speed'];

const PLAYER_THEMES = [
  { id: 0, name: 'P1 (Verde)', cls: 'bm-p1', stealth: 'P1' },
  { id: 1, name: 'P2 (Azul)',  cls: 'bm-p2', stealth: 'P2' },
  { id: 2, name: 'P3 (Ouro)',  cls: 'bm-p3', stealth: 'P3' },
  { id: 3, name: 'P4 (Roxo)',  cls: 'bm-p4', stealth: 'P4' }
];

export class BombermanSheet {
  constructor(container, mode, callbacks) {
    this.container = container;
    this.mode = mode; // 'campaign' | 'arena'
    this.cb = callbacks;

    this.rows = 11;
    this.cols = 15;
    this.grid = [];
    this.powerups = new Map();
    this.bombs = [];
    this.blasts = [];
    this.players = [];
    this.enemies = [];

    this.stage = 1;
    this.score = 0;
    this.lives = 3;
    this.twoPlayerLocal = false;
    this.fillBotsOnline = true;
    this.roundWins = [0, 0, 0, 0];

    this.stealthIcons = false; // Default: Classic Bomberman characters!
    this.paused = true;
    this.running = false;
    this.status = 'playing';
    this.statusMessage = '';
    this.elapsedMs = 0;

    this.rafId = null;
    this.lastTs = 0;
    this.heldKeys = new Set();
    this.tdRefs = [];

    // Online multiplayer state (Arena mode)
    this.net = null;
    this.netRole = 'offline'; // 'offline' | 'host' | 'guest'
    this.netStatusText = 'Modo Local (Offline)';
    this.netRoster = [];
    this.remoteInputs = new Map(); // slot -> { dir, bomb }
    this.syncAccumMs = 0;
    this.guestInputCdMs = 0;
    this.chatLog = [];

    if (this.mode === 'arena') {
      this._initNet();
    }
  }

  _initNet() {
    this.net = new OnlineRoomManager({
      onStatus: (role, text) => {
        this.netRole = role;
        this.netStatusText = text;
        this._updateOnlinePanel();
        if (role === 'host') {
          this._setupRound();
        } else if (role === 'guest') {
          this._stopLoop();
          this.status = 'playing';
          this._startGuestInputLoop();
        }
      },
      onLobbyUpdate: (roster) => {
        this.netRoster = roster;
        this._updateOnlinePanel();
        if (this.netRole === 'host') {
          this._applyOnlineRosterToPlayers();
          this._broadcastSnapshot();
        }
      },
      onGuestInput: (slot, msg) => {
        if (this.netRole !== 'host') return;
        const prev = this.remoteInputs.get(slot) || { dir: null, bomb: false };
        this.remoteInputs.set(slot, {
          dir: msg.dir || null,
          bomb: prev.bomb || Boolean(msg.bomb)
        });
        if (msg.bomb) {
          const p = this.players[slot];
          if (p && p.alive && this.status === 'playing') this._placeBomb(p);
        }
      },
      onStateSnapshot: (snap) => {
        if (this.netRole !== 'guest') return;
        this._applySnapshot(snap);
      },
      onChat: (sender, text) => {
        const isAlert = text.includes('Chefe');
        this.chatLog.unshift({ sender, text, isAlert });
        if (this.chatLog.length > 5) this.chatLog.pop();
        this._renderChatLog();
      },
      onError: (msg) => {
        this.chatLog.unshift({ sender: 'Rede', text: msg, isAlert: true });
        if (this.chatLog.length > 5) this.chatLog.pop();
        this._renderChatLog();
        this._updateOnlinePanel();
      }
    });
  }

  autoJoinOnlineRoom(code, userName) {
    if (this.mode !== 'arena' || !this.net) return;
    this.net.joinRoom(code, userName);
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
    if (this.netRole !== 'offline') return;
    this.twoPlayerLocal = Boolean(enabled);
    this.roundWins = [0, 0, 0, 0];
    this._setupRound();
  }

  setStealthIcons(stealth) {
    this.stealthIcons = stealth;
    this._paintAllCells(true);
  }

  setPaused(paused) {
    this.paused = paused;
    if (paused) {
      this.heldKeys.clear();
      this._stopLoop();
    } else if (this.netRole === 'guest') {
      this._startGuestInputLoop();
    } else if (this.status === 'playing') {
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
    if (this.running || this.paused || this.netRole === 'guest') return;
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

  _startGuestInputLoop() {
    if (this.running || this.paused || this.netRole !== 'guest') return;
    this.running = true;
    this.lastTs = performance.now();
    const tick = (now) => {
      if (!this.running) return;
      const dt = Math.min(60, now - this.lastTs);
      this.lastTs = now;
      this.guestInputCdMs -= dt;
      if (this.guestInputCdMs <= 0) {
        const dir = this._readLocalSingleDir();
        if (dir) {
          this.net.sendGuestInput(dir, false);
          this.guestInputCdMs = 85;
        }
      }
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  _applyOnlineRosterToPlayers() {
    const humanSlots = new Set(this.netRoster.map((r) => r.slot));
    const nameMap = new Map(this.netRoster.map((r) => [r.slot, r.name]));
    for (const p of this.players) {
      if (humanSlots.has(p.id)) {
        p.isBot = false;
        p.name = nameMap.get(p.id) || PLAYER_THEMES[p.id].name;
      } else {
        p.isBot = true;
        p.name = `Bot ${p.id + 1}`;
        if (!this.fillBotsOnline) p.alive = false;
      }
    }
  }

  _setupRound() {
    if (this.netRole === 'guest') return; // Only Host starts rounds online
    this._stopLoop();
    this.bombs = [];
    this.blasts = [];
    this.powerups.clear();
    this.enemies = [];
    this.remoteInputs.clear();
    this.elapsedMs = 0;
    this.status = 'playing';
    this.statusMessage = '';

    this.grid = Array.from({ length: this.rows }, (_, r) =>
      Array.from({ length: this.cols }, (_, c) => {
        if (r === 0 || r === this.rows - 1 || c === 0 || c === this.cols - 1) return CELL_WALL;
        if (r % 2 === 0 && c % 2 === 0) return CELL_WALL;
        return CELL_EMPTY;
      })
    );

    const safeZones = new Set([
      '1,1', '1,2', '2,1',
      `1,${this.cols - 2}`, `1,${this.cols - 3}`, `2,${this.cols - 2}`,
      `${this.rows - 2},1`, `${this.rows - 3},1`, `${this.rows - 2},2`,
      `${this.rows - 2},${this.cols - 2}`, `${this.rows - 2},${this.cols - 3}`, `${this.rows - 3},${this.cols - 2}`
    ]);

    const softCoords = [];
    const fillDensity = this.mode === 'arena' ? 0.62 : Math.min(0.66, 0.50 + this.stage * 0.04);
    for (let r = 1; r < this.rows - 1; r++) {
      for (let c = 1; c < this.cols - 1; c++) {
        if (this.grid[r][c] !== CELL_EMPTY || safeZones.has(`${r},${c}`)) continue;
        if (Math.random() < fillDensity) {
          this.grid[r][c] = CELL_SOFT;
          softCoords.push([r, c]);
        }
      }
    }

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

    if (this.mode === 'campaign') {
      const prev = this.players[0];
      this.players = [
        {
          id: 0,
          name: this.cb.getUserName(),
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

      const freeCells = [];
      for (let r = 1; r < this.rows - 1; r++) {
        for (let c = 1; c < this.cols - 1; c++) {
          if (this.grid[r][c] === CELL_EMPTY && r + c >= 7) freeCells.push([r, c]);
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
      const spawns = [
        [1, 1],
        [this.rows - 2, this.cols - 2],
        [1, this.cols - 2],
        [this.rows - 2, 1]
      ];
      const onlineHumans = new Map(this.netRoster.map((r) => [r.slot, r.name]));
      this.players = spawns.map(([r, c], i) => {
        let isBot = true;
        let name = `Bot ${i + 1}`;
        let alive = true;
        if (this.netRole === 'host') {
          if (i === 0) {
            isBot = false;
            name = this.cb.getUserName();
          } else if (onlineHumans.has(i)) {
            isBot = false;
            name = onlineHumans.get(i);
          } else {
            isBot = true;
            alive = this.fillBotsOnline;
          }
        } else {
          if (i === 0) { isBot = false; name = this.cb.getUserName(); }
          else if (i === 1 && this.twoPlayerLocal) { isBot = false; name = 'Colega (P2)'; }
        }
        return {
          id: i,
          name,
          r,
          c,
          alive,
          isBot,
          maxBombs: 1,
          range: 2,
          moveDelay: 145,
          moveCd: 0,
          aiCd: 180 + i * 70,
          invulnMs: 800
        };
      });
    }

    this._buildWorkspaceDOM();
    this._paintAllCells(true);
    this._updateDashboard();
    this._syncFormula();
    if (this.netRole === 'host') this._broadcastSnapshot();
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

    // Online Guest forwards input to Host!
    if (this.netRole === 'guest') {
      const dir = this._codeToDir(code);
      const isBomb = code === 'Space' || code === 'Enter';
      if (dir || isBomb) this.net.sendGuestInput(dir, isBomb);
      return true;
    }

    if (this.status !== 'playing') {
      if (code === 'Space' || code === 'Enter') {
        if (this.status === 'stageClear') {
          this.stage++;
          this._setupRound();
        } else if (this.status === 'gameover') {
          this.init(this.stealthIcons);
        } else {
          this._setupRound();
        }
      }
      return true;
    }

    if (this.mode === 'arena' && this.netRole === 'offline' && this.twoPlayerLocal) {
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

  nudgeDirection(dr, dc) {
    if (this.netRole === 'guest') {
      this.net.sendGuestInput([dr, dc], false);
      return;
    }
    if (this.status !== 'playing') return;
    const p = this.players[0];
    if (p && p.alive) this._tryMoveEntity(p, dr, dc);
  }

  dropBombAction() {
    if (this.netRole === 'guest') {
      this.net.sendGuestInput(null, true);
      return;
    }
    if (this.status !== 'playing') return;
    const p = this.players[0];
    if (p && p.alive) this._placeBomb(p);
  }

  _codeToDir(code) {
    if (code === 'KeyW' || code === 'ArrowUp') return [-1, 0];
    if (code === 'KeyS' || code === 'ArrowDown') return [1, 0];
    if (code === 'KeyA' || code === 'ArrowLeft') return [0, -1];
    if (code === 'KeyD' || code === 'ArrowRight') return [0, 1];
    return null;
  }

  _readLocalSingleDir() {
    const h = this.heldKeys;
    if (h.has('KeyW') || h.has('ArrowUp')) return [-1, 0];
    if (h.has('KeyS') || h.has('ArrowDown')) return [1, 0];
    if (h.has('KeyA') || h.has('ArrowLeft')) return [0, -1];
    if (h.has('KeyD') || h.has('ArrowRight')) return [0, 1];
    return null;
  }

  _readPlayerDir(playerId) {
    // Online guest controlled via remoteInputs
    if (this.netRole === 'host' && playerId > 0) {
      const rem = this.remoteInputs.get(playerId);
      if (rem && rem.dir) {
        const d = rem.dir;
        rem.dir = null;
        return d;
      }
      return null;
    }

    const h = this.heldKeys;
    const useSplit = this.mode === 'arena' && this.netRole === 'offline' && this.twoPlayerLocal;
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

  _update(dt) {
    if (this.status !== 'playing') return;
    this.elapsedMs += dt;

    for (const p of this.players) {
      if (!p.alive) continue;
      if (p.invulnMs > 0) p.invulnMs = Math.max(0, p.invulnMs - dt);
      if (p.moveCd > 0) p.moveCd = Math.max(0, p.moveCd - dt);

      if (!p.isBot && p.moveCd <= 0) {
        const dir = this._readPlayerDir(p.id);
        if (dir && this._tryMoveEntity(p, dir[0], dir[1])) {
          p.moveCd = p.moveDelay;
        }
      } else if (p.isBot) {
        p.aiCd -= dt;
        if (p.aiCd <= 0) {
          this._stepBotAI(p);
          p.aiCd = Math.max(150, p.moveDelay + 50);
        }
      }
    }

    for (const e of this.enemies) {
      if (!e.alive) continue;
      e.moveCd -= dt;
      if (e.moveCd <= 0) {
        this._stepEnemy(e);
        e.moveCd = e.moveDelay;
      }
    }

    for (let i = this.bombs.length - 1; i >= 0; i--) {
      this.bombs[i].fuseMs -= dt;
      if (this.bombs[i].fuseMs <= 0) this._detonateBomb(i);
    }

    for (let i = this.blasts.length - 1; i >= 0; i--) {
      this.blasts[i].ttlMs -= dt;
      if (this.blasts[i].ttlMs <= 0) this.blasts.splice(i, 1);
    }

    this._checkCollisions();
    this._paintAllCells();
    this._updateDashboard();

    if (this.netRole === 'host') {
      this.syncAccumMs += dt;
      if (this.syncAccumMs >= 50 || this.status !== 'playing') {
        this.syncAccumMs = 0;
        this._broadcastSnapshot();
      }
    }
  }

  _broadcastSnapshot() {
    if (!this.net || this.netRole !== 'host') return;
    this.net.broadcastState({
      grid: this.grid,
      powerups: Array.from(this.powerups.entries()),
      bombs: this.bombs.map((b) => ({ r: b.r, c: b.c, fuseMs: Math.round(b.fuseMs) })),
      blasts: this.blasts.map((b) => ({ r: b.r, c: b.c })),
      players: this.players.map((p) => ({
        id: p.id, name: p.name, r: p.r, c: p.c, alive: p.alive,
        maxBombs: p.maxBombs, range: p.range, invulnMs: Math.round(p.invulnMs)
      })),
      roundWins: this.roundWins,
      status: this.status,
      statusMessage: this.statusMessage
    });
  }

  _applySnapshot(snap) {
    if (!snap) return;
    this.grid = snap.grid;
    this.powerups = new Map(snap.powerups || []);
    this.bombs = snap.bombs || [];
    this.blasts = snap.blasts || [];
    this.players = snap.players || [];
    this.roundWins = snap.roundWins || [0, 0, 0, 0];
    this.status = snap.status || 'playing';
    this.statusMessage = snap.statusMessage || '';

    if (!this.tdRefs.length) this._buildWorkspaceDOM();
    this._paintAllCells();
    this._updateDashboard();
    this._syncFormula();
  }

  _isWalkable(r, c) {
    if (r < 0 || r >= this.rows || c < 0 || c >= this.cols) return false;
    if (this.grid[r][c] !== CELL_EMPTY) return false;
    for (const b of this.bombs) {
      if (b.r === r && b.c === c) return false;
    }
    return true;
  }

  _tryMoveEntity(ent, dr, dc) {
    const nr = ent.r + dr;
    const nc = ent.c + dc;
    if (!this._isWalkable(nr, nc)) return false;

    ent.r = nr;
    ent.c = nc;

    if (ent.id !== undefined) {
      const key = `${nr},${nc}`;
      const pu = this.powerups.get(key);
      if (pu && this.grid[nr][nc] === CELL_EMPTY) {
        if (pu === 'exit') {
          if (this.enemies.every((e) => !e.alive)) {
            this.score += 500 * this.stage;
            this.status = 'stageClear';
            this.statusMessage = `✓ Fase ${this.stage} concluída! (+${500 * this.stage} pts)`;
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

    this.bombs.push({ r: p.r, c: p.c, owner: p.id, range: p.range, fuseMs: 2100 });
    if (p.id === 0) this._syncFormula();
  }

  _detonateBomb(index) {
    const b = this.bombs[index];
    if (!b) return;
    this.bombs.splice(index, 1);

    const addBlast = (r, c) => {
      this.blasts.push({ r, c, ttlMs: 360 });
      const chainIdx = this.bombs.findIndex((ob) => ob.r === r && ob.c === c);
      if (chainIdx !== -1) this.bombs[chainIdx].fuseMs = Math.min(this.bombs[chainIdx].fuseMs, 40);
    };

    addBlast(b.r, b.c);
    for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      for (let step = 1; step <= b.range; step++) {
        const nr = b.r + dr * step;
        const nc = b.c + dc * step;
        if (nr < 0 || nr >= this.rows || nc < 0 || nc >= this.cols) break;
        const tile = this.grid[nr][nc];
        if (tile === CELL_WALL) break;
        if (tile === CELL_SOFT) {
          this.grid[nr][nc] = CELL_EMPTY;
          addBlast(nr, nc);
          if (b.owner === 0) this.score += 20;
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

    if (e.type === 'hunter' && p && p.alive) {
      const sorted = dirs
        .filter(([dr, dc]) => this._isWalkable(e.r + dr, e.c + dc) && !this._isDangerCell(e.r + dr, e.c + dc))
        .sort((a, b) =>
          (Math.abs(e.r + a[0] - p.r) + Math.abs(e.c + a[1] - p.c)) -
          (Math.abs(e.r + b[0] - p.r) + Math.abs(e.c + b[1] - p.c))
        );
      if (sorted.length) {
        e.dir = sorted[0];
        this._tryMoveEntity(e, e.dir[0], e.dir[1]);
        return;
      }
    }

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
    if (this._isDangerCell(bot.r, bot.c)) {
      const safeMoves = dirs.filter(([dr, dc]) => this._isWalkable(bot.r + dr, bot.c + dc) && !this._isDangerCell(bot.r + dr, bot.c + dc));
      const pool = safeMoves.length ? safeMoves : dirs.filter(([dr, dc]) => this._isWalkable(bot.r + dr, bot.c + dc));
      if (pool.length) {
        const [dr, dc] = pool[Math.floor(Math.random() * pool.length)];
        this._tryMoveEntity(bot, dr, dc);
      }
      return;
    }

    const nearTarget = dirs.some(([dr, dc]) => {
      const nr = bot.r + dr;
      const nc = bot.c + dc;
      if (this.grid[nr]?.[nc] === CELL_SOFT) return true;
      return this.players.some((op) => op.id !== bot.id && op.alive && Math.abs(op.r - bot.r) + Math.abs(op.c - bot.c) <= 2);
    });

    const escapeCount = dirs.filter(([dr, dc]) => this._isWalkable(bot.r + dr, bot.c + dc) && !this._isDangerCell(bot.r + dr, bot.c + dc)).length;
    if (nearTarget && escapeCount >= 1 && Math.random() < 0.36) {
      this._placeBomb(bot);
      return;
    }

    const safeMoves = dirs.filter(([dr, dc]) => this._isWalkable(bot.r + dr, bot.c + dc) && !this._isDangerCell(bot.r + dr, bot.c + dc));
    if (!safeMoves.length) return;
    const rivals = this.players.filter((op) => op.id !== bot.id && op.alive);
    if (rivals.length && Math.random() < 0.65) {
      const target = rivals[0];
      safeMoves.sort((a, b) =>
        (Math.abs(bot.r + a[0] - target.r) + Math.abs(bot.c + a[1] - target.c)) -
        (Math.abs(bot.r + b[0] - target.r) + Math.abs(bot.c + b[1] - target.c))
      );
      this._tryMoveEntity(bot, safeMoves[0][0], safeMoves[0][1]);
    } else {
      const [dr, dc] = safeMoves[Math.floor(Math.random() * safeMoves.length)];
      this._tryMoveEntity(bot, dr, dc);
    }
  }

  _checkCollisions() {
    const blastSet = new Set(this.blasts.map((b) => `${b.r},${b.c}`));

    for (const e of this.enemies) {
      if (e.alive && blastSet.has(`${e.r},${e.c}`)) {
        e.alive = false;
        this.score += 150;
        this.cb.onScore('campanha', this.score);
      }
    }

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
            this.statusMessage = `⚠ Fim de jogo na Fase ${this.stage} — Pontuação final: ${this.score} pts.`;
            this._stopLoop();
            this.cb.onScore('campanha', this.score);
          } else {
            p.r = 1;
            p.c = 1;
            p.invulnMs = 2000;
          }
        } else {
          p.alive = false;
        }
      }
    }

    if (this.mode === 'arena' && this.status === 'playing') {
      const alive = this.players.filter((p) => p.alive);
      if (alive.length <= 1) {
        this._stopLoop();
        if (alive.length === 1) {
          const winner = alive[0];
          this.roundWins[winner.id]++;
          const label = winner.name || PLAYER_THEMES[winner.id].name;
          const isHumanWin = !winner.isBot;
          this.status = isHumanWin ? 'roundWin' : 'roundLoss';
          this.statusMessage = `🏆 ${label} venceu o round! (P1: ${this.roundWins[0]} | P2: ${this.roundWins[1]} | P3: ${this.roundWins[2]} | P4: ${this.roundWins[3]})`;
          if (winner.id === 0) {
            this.cb.onScore('arena', this.roundWins[0]);
          }
        } else {
          this.status = 'roundLoss';
          this.statusMessage = '⚡ Empate explosivo! Inicie o próximo round.';
        }
      }
    }
  }

  _paintAllCells(force = false) {
    const blastSet = new Set(this.blasts.map((b) => `${b.r},${b.c}`));
    const bombMap = new Map();
    for (const b of this.bombs) bombMap.set(`${b.r},${b.c}`, b);
    const enemyMap = new Map();
    for (const e of this.enemies) if (e.alive) enemyMap.set(`${e.r},${e.c}`, e);
    const playerMap = new Map();
    for (const p of this.players) if (p.alive) playerMap.set(`${p.r},${p.c}`, p);

    const exitUnlocked = this.mode === 'campaign' && this.enemies.every((e) => !e.alive);
    const s = this.stealthIcons;

    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const td = this.tdRefs[r]?.[c];
        if (!td) continue;
        const key = `${r},${c}`;
        const tile = this.grid[r][c];

        let cls = 'bm-cell bm-empty';
        let html = '';
        let rk = 'empty';

        if (tile === CELL_WALL) {
          cls = s ? 'bm-cell bm-wall' : 'bm-cell bm-sprite-cell bm-wall-bg';
          html = s ? '' : BM_SPRITES.wallBlock;
          rk = `wall:${s}`;
        } else if (tile === CELL_SOFT) {
          cls = s ? 'bm-cell bm-soft' : 'bm-cell bm-sprite-cell bm-soft-bg';
          html = s ? 'PEND' : BM_SPRITES.softBlock;
          rk = `soft:${s}`;
        } else if (blastSet.has(key)) {
          cls = s ? 'bm-cell bm-blast' : 'bm-cell bm-sprite-cell bm-blast-bg';
          html = s ? '#ERR!' : BM_SPRITES.blast;
          rk = `blast:${s}`;
        } else if (playerMap.has(key)) {
          const p = playerMap.get(key);
          const theme = PLAYER_THEMES[p.id] || PLAYER_THEMES[0];
          const blink = p.invulnMs > 0 && Math.floor(p.invulnMs / 140) % 2 === 0;
          cls = s ? `bm-cell ${theme.cls}${blink ? ' bm-blink' : ''}` : `bm-cell bm-sprite-cell ${theme.cls}-ring${blink ? ' bm-blink' : ''}`;
          html = s ? theme.stealth : BM_SPRITES.players[p.id % 4];
          rk = `p:${p.id}:${blink}:${s}`;
        } else if (enemyMap.has(key)) {
          const e = enemyMap.get(key);
          cls = s ? 'bm-cell bm-enemy' : 'bm-cell bm-sprite-cell';
          html = s ? '#N/A' : (e.type === 'hunter' ? BM_SPRITES.enemyHunter : BM_SPRITES.enemyPatrol);
          rk = `e:${e.type}:${s}`;
        } else if (bombMap.has(key)) {
          const b = bombMap.get(key);
          const secs = Math.max(1, Math.ceil(b.fuseMs / 700));
          const hot = b.fuseMs < 650;
          cls = s ? `bm-cell bm-bomb${hot ? ' bm-bomb-hot' : ''}` : 'bm-cell bm-sprite-cell';
          html = s ? `[${secs}]` : BM_SPRITES.bomb(secs, hot);
          rk = `bomb:${secs}:${hot}:${s}`;
        } else {
          const pu = this.powerups.get(key);
          if (pu) {
            if (pu === 'exit') {
              cls = s ? `bm-cell ${exitUnlocked ? 'bm-exit-open' : 'bm-exit-locked'}` : 'bm-cell bm-sprite-cell';
              html = s ? (exitUnlocked ? 'OK→' : 'LOCK') : (exitUnlocked ? BM_SPRITES.powerup.exitOpen : BM_SPRITES.powerup.exitLocked);
              rk = `exit:${exitUnlocked}:${s}`;
            } else {
              const labels = { bomb: '+B', range: '+R', speed: '+V' };
              cls = s ? `bm-cell bm-pu bm-pu-${pu}` : 'bm-cell bm-sprite-cell';
              html = s ? labels[pu] : BM_SPRITES.powerup[pu];
              rk = `pu:${pu}:${s}`;
            }
          }
        }

        if (force || td.dataset.rk !== rk) {
          td.dataset.rk = rk;
          td.className = cls;
          td.innerHTML = html;
        }
      }
    }
  }

  _updateDashboard() {
    const mySlot = this.netRole === 'guest' ? this.net.mySlot : 0;
    const me = this.players[mySlot] || this.players[0];
    const setText = (sel, txt) => {
      const el = this.container.querySelector(`[data-stat="${sel}"]`);
      if (el) el.textContent = txt;
    };

    if (this.mode === 'campaign') {
      const aliveEnemies = this.enemies.filter((e) => e.alive).length;
      setText('primary', `Fase ${this.stage}`);
      setText('primary-sub', `${aliveEnemies} inimigo(s) restante(s)`);
      setText('score', `${this.score.toLocaleString('pt-BR')} pts`);
      setText('lives', `${this.lives} vida(s)`);
      setText('power', `B:${me?.maxBombs || 1} • R:${me?.range || 2}`);
      this.cb.onStatus({
        state: this.status === 'playing' ? `Fase ${this.stage}` : 'Aguardando',
        mines: `Inimigos: ${aliveEnemies}`,
        time: `Pontos: ${this.score}`
      });
    } else {
      const alivePlayers = this.players.filter((p) => p.alive).length;
      setText('primary', `${alivePlayers} / 4 ativos`);
      setText('primary-sub', this.netStatusText);
      setText('score', `P1:${this.roundWins[0]} • P2:${this.roundWins[1]}`);
      setText('lives', `P3:${this.roundWins[2]} • P4:${this.roundWins[3]}`);
      setText('power', `B:${me?.maxBombs || 1} • R:${me?.range || 2}`);
      this.cb.onStatus({
        state: this.netRole === 'offline' ? 'Arena Local' : `Online #${this.net.roomCode}`,
        mines: `Ativos: ${alivePlayers}/4`,
        time: `Vitórias P${mySlot + 1}: ${this.roundWins[mySlot] || 0}`
      });
    }

    const banner = this.container.querySelector('[data-slot="result-banner"]');
    if (banner) {
      if (this.status !== 'playing') {
        banner.hidden = false;
        const good = this.status === 'stageClear' || this.status === 'roundWin';
        banner.className = `result-banner ${good ? 'is-win' : 'is-loss'}`;
        banner.querySelector('[data-slot="banner-msg"]').textContent = this.statusMessage;
        const nextBtn = banner.querySelector('[data-action="next"]');
        if (nextBtn) {
          nextBtn.hidden = this.netRole === 'guest';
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

  _updateOnlinePanel() {
    if (this.mode !== 'arena') return;
    const statusEl = this.container.querySelector('[data-online="status"]');
    if (statusEl) {
      statusEl.textContent = this.netStatusText;
      statusEl.className = `kpi-badge ${this.netRole === 'offline' ? '' : 'is-good'}`;
    }

    const roomBox = this.container.querySelector('[data-online="room-active"]');
    const joinBox = this.container.querySelector('[data-online="room-setup"]');
    if (roomBox && joinBox) {
      const connected = this.netRole === 'host' || this.netRole === 'guest';
      roomBox.hidden = !connected;
      joinBox.hidden = connected;
    }

    const codeDisplay = this.container.querySelector('[data-online="code"]');
    if (codeDisplay) codeDisplay.textContent = this.net?.roomCode ? `#${this.net.roomCode}` : '';

    const rosterEl = this.container.querySelector('[data-online="roster"]');
    if (rosterEl) {
      const slots = [0, 1, 2, 3].map((s) => {
        const found = this.netRoster.find((r) => r.slot === s);
        const label = found ? escapeHtml(found.name) : this.fillBotsOnline ? `Bot ${s + 1}` : 'Vazio';
        const tag = found ? (s === 0 ? 'Host' : 'Online') : this.fillBotsOnline ? 'IA' : '—';
        return `<li class="roster-row"><span class="roster-avatar">${BM_SPRITES.players[s]}</span><span class="roster-name">${label}</span><span class="kpi-badge ${found ? 'is-good' : ''}">${tag}</span></li>`;
      });
      rosterEl.innerHTML = slots.join('');
    }
  }

  _renderChatLog() {
    const el = this.container.querySelector('[data-online="chat-log"]');
    if (!el) return;
    if (!this.chatLog.length) {
      el.innerHTML = `<div class="chat-empty">Envie um alerta rápido para os colegas da sala.</div>`;
      return;
    }
    el.innerHTML = this.chatLog
      .map(
        (m) =>
          `<div class="chat-msg ${m.isAlert ? 'is-alert' : ''}"><strong>${escapeHtml(m.sender)}:</strong> ${escapeHtml(m.text)}</div>`
      )
      .join('');
  }

  _syncFormula() {
    const mySlot = this.netRole === 'guest' ? this.net.mySlot : 0;
    const p = this.players[mySlot] || this.players[0];
    if (!p) return;
    const ref = `${colLetter(p.c)}${p.r + 1}`;
    const cmd = this.mode === 'campaign'
      ? `=EXPURGAR.LOTE(${ref}; ALCANCE(${p.range}); FASE(${this.stage})) /* Pontos: ${this.score} */`
      : `=ARENA.ONLINE(${ref}; SALA("${this.net?.roomCode || 'LOCAL'}"); P1=${this.roundWins[0]}; P2=${this.roundWins[1]})`;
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
    const titleText = isArena ? 'BOMBERMAN ARENA ONLINE (ATÉ 4 JOGADORES)' : `BOMBERMAN CAMPANHA — FASE ${this.stage}`;
    const subTag = isArena
      ? this.netRole === 'offline'
        ? this.twoPlayerLocal ? '2P Mesmo Teclado + 2 Bots' : 'Offline: 1P vs 3 Bots (ou crie Sala Online →)'
        : `Sala Online #${this.net.roomCode}`
      : 'Destrua os blocos, pegue upgrades e chegue na porta!';

    const onlineCardHtml = isArena
      ? `
        <div class="side-card online-card">
          <h3><span>Sala Online (Colegas)</span><span class="kpi-badge" data-online="status">${escapeHtml(this.netStatusText)}</span></h3>

          <div data-online="room-setup" class="online-block">
            <button type="button" class="btn-primary" style="width:100%" data-online-act="create">🌐 Criar Sala Online</button>
            <div class="import-row">
              <input type="text" maxlength="6" placeholder="Código (ex: 4821)" data-online-input="code" />
              <button type="button" class="btn-secondary" data-online-act="join">Entrar</button>
            </div>
            <label class="bot-check">
              <input type="checkbox" data-online-input="bots" ${this.fillBotsOnline ? 'checked' : ''} />
              Completar vagas vazias com Bots
            </label>
          </div>

          <div data-online="room-active" class="online-block" hidden>
            <div class="room-code-bar">
              <span>Sala <strong data-online="code"></strong></span>
              <button type="button" class="btn-secondary" data-online-act="copy-link">📋 Copiar Link</button>
              <button type="button" class="btn-secondary" data-online-act="leave">Sair</button>
            </div>
            <ul class="roster-list" data-online="roster"></ul>
            <div class="quick-chat-btns">
              <button type="button" class="chat-pill is-boss" data-chat="🚨 Chefe vindo! Aperta ESC!">🚨 Chefe!</button>
              <button type="button" class="chat-pill" data-chat="🔥 Revanche!">🔥 Revanche</button>
              <button type="button" class="chat-pill" data-chat="👏 Jogada boa!">👏 Boa!</button>
              <button type="button" class="chat-pill" data-chat="☕ Pausa pro café">☕ Café</button>
            </div>
            <div class="chat-log" data-online="chat-log"></div>
          </div>
        </div>`
      : '';

    this.container.innerHTML = `
      <!-- Top Executive KPI Strip -->
      <div class="kpi-strip">
        <div class="kpi-card">
          <div class="kpi-top">
            <span class="kpi-label">${isArena ? 'Participantes' : 'Etapa Atual'}</span>
            <span class="kpi-badge is-good">Ativo</span>
          </div>
          <div class="kpi-value" data-stat="primary">${isArena ? '4 / 4 ativos' : `Fase ${this.stage}`}</div>
          <div class="kpi-sub" data-stat="primary-sub">${escapeHtml(subTag)}</div>
        </div>

        <div class="kpi-card is-blue">
          <div class="kpi-top">
            <span class="kpi-label">${isArena ? 'Placar P1 • P2' : 'Pontuação'}</span>
            <span class="kpi-badge">Ao vivo</span>
          </div>
          <div class="kpi-value" data-stat="score">${isArena ? 'P1:0 • P2:0' : `${this.score} pts`}</div>
          <div class="kpi-sub">${isArena ? 'Disputa por rounds' : 'Bônus por inimigos e fases'}</div>
        </div>

        <div class="kpi-card is-amber">
          <div class="kpi-top">
            <span class="kpi-label">Upgrades Ativos</span>
            <span class="kpi-badge is-warn">Power-ups</span>
          </div>
          <div class="kpi-value" data-stat="power">B:1 • R:2</div>
          <div class="kpi-sub">💣 +Bomba • 🔥 +Raio • ⚡ +Vel</div>
        </div>

        <div class="kpi-card is-navy">
          <div class="kpi-top">
            <span class="kpi-label">${isArena ? 'Placar P3 • P4' : 'Vidas Restantes'}</span>
            <span class="kpi-badge">ESC = Chefe</span>
          </div>
          <div class="kpi-value" data-stat="lives">${isArena ? 'P3:0 • P4:0' : `${this.lives} vida(s)`}</div>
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
              <span class="sheet-card-tag">${escapeHtml(subTag)}</span>
            </div>
            <div class="sheet-card-actions">
              ${
                isArena && this.netRole === 'offline'
                  ? `<button type="button" class="card-mini-btn ${this.twoPlayerLocal ? 'is-active' : ''}" data-action="toggle-2p">${this.twoPlayerLocal ? '👥 2P Local ATIVO' : '👥 2P Mesmo Teclado'}</button>`
                  : ''
              }
              <button type="button" class="card-mini-btn" data-action="restart">↻ Novo Round (R)</button>
            </div>
          </div>
          <div class="table-scroll">${tableHtml}</div>
        </div>

        <aside class="side-panel" aria-label="Sala online e controles">
          ${onlineCardHtml}

          <div class="side-card">
            <h3>Controles</h3>
            <ul class="shortcut-list">
              <li><span>${isArena && this.twoPlayerLocal && this.netRole === 'offline' ? 'P1 Mover' : 'Mover Bonequinho'}</span><kbd>${isArena && this.twoPlayerLocal && this.netRole === 'offline' ? 'W A S D' : 'Setas / WASD'}</kbd></li>
              <li><span>${isArena && this.twoPlayerLocal && this.netRole === 'offline' ? 'P1 Bomba' : 'Soltar Bomba'}</span><kbd>Espaço</kbd></li>
              ${
                isArena && this.twoPlayerLocal && this.netRole === 'offline'
                  ? `<li><span>P2 Mover</span><kbd>↑ ← ↓ →</kbd></li>
                     <li><span>P2 Bomba</span><kbd>Enter</kbd></li>`
                  : ''
              }
              <li><span>Modo Chefe (Orçamento)</span><kbd>ESC</kbd></li>
            </ul>
          </div>

          <div class="side-card">
            <h3>Toque / Mouse Rápido</h3>
            <div class="dpad-mini">
              <span></span>
              <button type="button" class="btn-secondary" data-move="-1,0">↑</button>
              <span></span>
              <button type="button" class="btn-secondary" data-move="0,-1">←</button>
              <button type="button" class="btn-primary" data-drop="0">💣</button>
              <button type="button" class="btn-secondary" data-move="0,1">→</button>
              <span></span>
              <button type="button" class="btn-secondary" data-move="1,0">↓</button>
              <span></span>
            </div>
          </div>
        </aside>
      </div>
    `;

    this.tdRefs = Array.from({ length: this.rows }, () => Array(this.cols));
    this.container.querySelectorAll('[data-br]').forEach((td) => {
      this.tdRefs[Number(td.dataset.br)][Number(td.dataset.bc)] = td;
    });

    // Core buttons
    this.container.querySelector('[data-action="restart"]')?.addEventListener('click', () => {
      if (this.netRole === 'guest') return;
      if (this.mode === 'arena') this._setupRound();
      else this.init(this.stealthIcons);
    });
    this.container.querySelector('[data-action="toggle-2p"]')?.addEventListener('click', () => this.setTwoPlayerLocal(!this.twoPlayerLocal));
    this.container.querySelector('[data-action="next"]')?.addEventListener('click', () => {
      if (this.netRole === 'guest') return;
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
        this.nudgeDirection(dr, dc);
      });
    });
    this.container.querySelector('[data-drop]')?.addEventListener('click', () => this.dropBombAction());

    // Online lobby bindings
    if (isArena) {
      this.container.querySelector('[data-online-act="create"]')?.addEventListener('click', () => {
        this.net.createRoom(this.cb.getUserName());
      });
      this.container.querySelector('[data-online-act="join"]')?.addEventListener('click', () => {
        const code = this.container.querySelector('[data-online-input="code"]')?.value || '';
        this.net.joinRoom(code, this.cb.getUserName());
      });
      this.container.querySelector('[data-online-input="bots"]')?.addEventListener('change', (e) => {
        this.fillBotsOnline = Boolean(e.target.checked);
      });
      this.container.querySelector('[data-online-act="leave"]')?.addEventListener('click', () => {
        this.net.disconnect();
        this._setupRound();
      });
      this.container.querySelector('[data-online-act="copy-link"]')?.addEventListener('click', async (e) => {
        const baseUrl = window.location.origin + window.location.pathname;
        const link = `${baseUrl}?aba=arena&sala=${this.net.roomCode}`;
        const msg = `📊 Revisão da Planilha Q4 (Sala #${this.net.roomCode}): ${link}`;
        try { await navigator.clipboard.writeText(msg); } catch {}
        e.target.textContent = '✓ Copiado!';
        setTimeout(() => { e.target.textContent = '📋 Copiar Link'; }, 1800);
      });
      this.container.querySelectorAll('[data-chat]').forEach((btn) => {
        btn.addEventListener('click', () => this.net.sendChat(btn.dataset.chat));
      });
      this._updateOnlinePanel();
      this._renderChatLog();
    }
  }
}
