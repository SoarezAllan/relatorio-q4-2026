// Real-Time Online Multiplayer Room Manager via PeerJS (WebRTC DataChannels — Zero Backend on GitHub Pages)

const PEER_PREFIX = 'sheetpro-bm26-';

export class OnlineRoomManager {
  constructor(handlers) {
    // handlers: { onStatus, onLobbyUpdate, onGuestInput, onStateSnapshot, onChat, onError }
    this.h = handlers;
    this.peer = null;
    this.role = 'offline'; // 'offline' | 'host' | 'guest'
    this.roomCode = '';
    this.myName = 'Equipe';
    this.mySlot = 0;

    // Host state
    this.guestConns = new Map(); // slot (1..3) -> { conn, name }
    // Guest state
    this.hostConn = null;
  }

  _ensurePeerJS() {
    if (typeof window.Peer !== 'function') {
      this.h.onError('Biblioteca de conexão online (PeerJS) ainda não carregou. Verifique a internet e recarregue.');
      return false;
    }
    return true;
  }

  disconnect() {
    for (const { conn } of this.guestConns.values()) {
      try { conn.close(); } catch {}
    }
    this.guestConns.clear();
    if (this.hostConn) {
      try { this.hostConn.close(); } catch {}
      this.hostConn = null;
    }
    if (this.peer) {
      try { this.peer.destroy(); } catch {}
      this.peer = null;
    }
    this.role = 'offline';
    this.roomCode = '';
    this.mySlot = 0;
    this.h.onStatus('offline', 'Modo Local (Offline)');
    this.h.onLobbyUpdate(this.getRoster());
  }

  createRoom(userName, customCode = null) {
    if (!this._ensurePeerJS()) return;
    this.disconnect();
    this.myName = (userName || 'Host').trim().slice(0, 14) || 'Host';
    const code = customCode || String(Math.floor(1000 + Math.random() * 9000));
    this.roomCode = code;
    this.role = 'host';
    this.mySlot = 0;

    this.h.onStatus('connecting', `Abrindo sala #${code}...`);

    const peer = new window.Peer(PEER_PREFIX + code, {
      config: {
        iceServers: [
          { urls: 'stun:stun.l.google.com:19302' },
          { urls: 'stun:stun1.l.google.com:19302' }
        ]
      }
    });
    this.peer = peer;

    peer.on('open', () => {
      this.h.onStatus('host', `Sala #${code} ativa (Você é P1)`);
      this.h.onLobbyUpdate(this.getRoster());
    });

    peer.on('connection', (conn) => {
      conn.on('open', () => {
        // Assign first free slot 1..3
        let slot = null;
        for (let s = 1; s <= 3; s++) {
          if (!this.guestConns.has(s)) { slot = s; break; }
        }
        if (slot === null) {
          conn.send({ type: 'full' });
          setTimeout(() => conn.close(), 200);
          return;
        }
        this.guestConns.set(slot, { conn, name: `Colega ${slot + 1}` });
        conn.send({ type: 'welcome', slot, roomCode: this.roomCode, roster: this.getRoster() });
        this._broadcastRoster();

        conn.on('data', (msg) => {
          if (!msg || typeof msg !== 'object') return;
          if (msg.type === 'hello' && msg.name) {
            const entry = this.guestConns.get(slot);
            if (entry) entry.name = String(msg.name).trim().slice(0, 14) || `Colega ${slot + 1}`;
            this._broadcastRoster();
          } else if (msg.type === 'input') {
            this.h.onGuestInput(slot, msg);
          } else if (msg.type === 'chat') {
            const entry = this.guestConns.get(slot);
            const sender = entry ? entry.name : `P${slot + 1}`;
            this.broadcastChat(sender, msg.text);
          }
        });

        conn.on('close', () => {
          this.guestConns.delete(slot);
          this._broadcastRoster();
        });
      });
    });

    peer.on('error', (err) => {
      if (err.type === 'unavailable-id') {
        // Code collision — retry automatically with new 4-digit code
        this.createRoom(this.myName, String(Math.floor(1000 + Math.random() * 9000)));
        return;
      }
      this.h.onError(`Erro de rede (${err.type || 'conexão'}). Tente novamente.`);
    });
  }

  joinRoom(code, userName) {
    if (!this._ensurePeerJS()) return;
    const cleanCode = String(code || '').replace(/\D/g, '').slice(0, 6);
    if (!cleanCode) {
      this.h.onError('Digite o código numérico da sala (ex: 4821).');
      return;
    }

    this.disconnect();
    this.myName = (userName || 'Colega').trim().slice(0, 14) || 'Colega';
    this.roomCode = cleanCode;
    this.role = 'guest';
    this.h.onStatus('connecting', `Conectando à sala #${cleanCode}...`);

    const peer = new window.Peer({
      config: {
        iceServers: [
          { urls: 'stun:stun.l.google.com:19302' },
          { urls: 'stun:stun1.l.google.com:19302' }
        ]
      }
    });
    this.peer = peer;

    peer.on('open', () => {
      const conn = peer.connect(PEER_PREFIX + cleanCode, { reliable: true });
      this.hostConn = conn;

      conn.on('open', () => {
        conn.send({ type: 'hello', name: this.myName });
      });

      conn.on('data', (msg) => {
        if (!msg || typeof msg !== 'object') return;
        if (msg.type === 'full') {
          this.h.onError('Sala cheia (máximo 4 jogadores).');
          this.disconnect();
        } else if (msg.type === 'welcome') {
          this.mySlot = msg.slot;
          this.h.onStatus('guest', `Conectado à sala #${cleanCode} (Você é P${msg.slot + 1})`);
          this.h.onLobbyUpdate(msg.roster || []);
        } else if (msg.type === 'roster') {
          this.h.onLobbyUpdate(msg.roster || []);
        } else if (msg.type === 'state') {
          this.h.onStateSnapshot(msg.payload);
        } else if (msg.type === 'chat') {
          this.h.onChat(msg.sender, msg.text);
        }
      });

      conn.on('close', () => {
        this.h.onError('Conexão com o anfitrião encerrada.');
        this.disconnect();
      });
    });

    peer.on('error', (err) => {
      this.h.onError(`Não foi possível entrar na sala #${cleanCode} (${err.type || 'indisponível'}).`);
      this.disconnect();
    });
  }

  getRoster() {
    if (this.role === 'offline') {
      return [{ slot: 0, name: this.myName, isHuman: true }];
    }
    const list = [{ slot: 0, name: this.myName, isHuman: true }];
    for (const [slot, info] of this.guestConns.entries()) {
      list.push({ slot, name: info.name, isHuman: true });
    }
    return list.sort((a, b) => a.slot - b.slot);
  }

  _broadcastRoster() {
    const roster = this.getRoster();
    this.h.onLobbyUpdate(roster);
    for (const { conn } of this.guestConns.values()) {
      if (conn.open) conn.send({ type: 'roster', roster });
    }
  }

  broadcastState(payload) {
    if (this.role !== 'host') return;
    for (const { conn } of this.guestConns.values()) {
      if (conn.open) conn.send({ type: 'state', payload });
    }
  }

  sendGuestInput(dir, bomb = false) {
    if (this.role !== 'guest' || !this.hostConn?.open) return;
    this.hostConn.send({ type: 'input', dir, bomb });
  }

  sendChat(text) {
    if (this.role === 'host') {
      this.broadcastChat(this.myName, text);
    } else if (this.role === 'guest' && this.hostConn?.open) {
      this.hostConn.send({ type: 'chat', text });
    } else {
      this.h.onChat(this.myName, text);
    }
  }

  broadcastChat(sender, text) {
    this.h.onChat(sender, text);
    if (this.role === 'host') {
      for (const { conn } of this.guestConns.values()) {
        if (conn.open) conn.send({ type: 'chat', sender, text });
      }
    }
  }
}
