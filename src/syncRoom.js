// Real-Time Shared Listening Room & Chunked P2P MP3 Sharing via PeerJS (WebRTC DataChannels)

const PEER_PREFIX = 'syncwave-room-';
const CHUNK_SIZE = 60 * 1024; // 60KB chunks safe for WebRTC DataChannel

export class MusicSyncRoom {
  constructor(handlers) {
    // handlers: { onStatus, onRoster, onStateSync, onActionRequest, onChat, onReaction, onFileReceived, onTransferProgress, onError }
    this.h = handlers;
    this.peer = null;
    this.role = 'solo'; // 'solo' | 'host' | 'guest'
    this.roomCode = '';
    this.myId = `u_${Math.random().toString(36).slice(2, 8)}`;
    this.myName = 'Ouvinte';

    this.guests = new Map(); // peerId -> { conn, name, id }
    this.hostConn = null;

    // P2P File chunk reassembly buffers: fileId -> { meta, chunks, received }
    this.incomingFiles = new Map();
    // Host cache of raw ArrayBuffers for P2P shared tracks so late joiners also get them!
    this.sharedFileCache = new Map(); // trackId -> { meta, buffer }
  }

  setMyName(name) {
    this.myName = (name || 'Ouvinte').trim().slice(0, 16) || 'Ouvinte';
    if (this.role === 'host') {
      this._broadcastRoster();
    } else if (this.role === 'guest' && this.hostConn?.open) {
      this.hostConn.send({ type: 'rename', name: this.myName });
    } else {
      this.h.onRoster(this.getRoster());
    }
  }

  _checkPeerJS() {
    if (typeof window.Peer !== 'function') {
      this.h.onError('PeerJS ainda está carregando. Aguarde um segundo e tente novamente.');
      return false;
    }
    return true;
  }

  disconnect() {
    for (const { conn } of this.guests.values()) {
      try { conn.close(); } catch {}
    }
    this.guests.clear();
    if (this.hostConn) {
      try { this.hostConn.close(); } catch {}
      this.hostConn = null;
    }
    if (this.peer) {
      try { this.peer.destroy(); } catch {}
      this.peer = null;
    }
    this.role = 'solo';
    this.roomCode = '';
    this.h.onStatus('solo', '');
    this.h.onRoster(this.getRoster());
  }

  createRoom(customCode = null) {
    if (!this._checkPeerJS()) return;
    this.disconnect();
    const code = customCode || String(Math.floor(1000 + Math.random() * 9000));
    this.roomCode = code;
    this.role = 'host';
    this.h.onStatus('connecting', code);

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
      this.h.onStatus('host', code);
      this.h.onRoster(this.getRoster());
    });

    peer.on('connection', (conn) => {
      conn.on('open', () => {
        const guestId = conn.peer;
        this.guests.set(guestId, { conn, name: 'Colega', id: guestId });
        this._broadcastRoster();

        // Send current playback state + cached P2P files to new joiner
        this.h.onGuestJoined?.(conn);
        for (const { meta, buffer } of this.sharedFileCache.values()) {
          this._sendFileToConn(conn, meta, buffer);
        }

        conn.on('data', (msg) => this._handleHostMessage(guestId, msg));
        conn.on('close', () => {
          const left = this.guests.get(guestId);
          this.guests.delete(guestId);
          this._broadcastRoster();
          if (left) this.broadcastChat('Sistema', `${left.name} saiu da sala.`, true);
        });
      });
    });

    peer.on('error', (err) => {
      if (err.type === 'unavailable-id') {
        this.createRoom(String(Math.floor(1000 + Math.random() * 9000)));
        return;
      }
      this.h.onError(`Erro ao criar sala (${err.type || 'rede'}).`);
    });
  }

  joinRoom(code) {
    if (!this._checkPeerJS()) return;
    const clean = String(code || '').replace(/\D/g, '').slice(0, 6);
    if (!clean) {
      this.h.onError('Informe o código numérico da sala (ex: 4821).');
      return;
    }
    this.disconnect();
    this.roomCode = clean;
    this.role = 'guest';
    this.h.onStatus('connecting', clean);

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
      const conn = peer.connect(PEER_PREFIX + clean, { reliable: true });
      this.hostConn = conn;

      conn.on('open', () => {
        this.h.onStatus('guest', clean);
        conn.send({ type: 'hello', name: this.myName });
      });

      conn.on('data', (msg) => this._handleGuestMessage(msg));
      conn.on('close', () => {
        this.h.onError('A sala foi encerrada pelo anfitrião.');
        this.disconnect();
      });
    });

    peer.on('error', (err) => {
      this.h.onError(`Não foi possível conectar na sala #${clean} (${err.type || 'indisponível'}).`);
      this.disconnect();
    });
  }

  _handleHostMessage(guestId, msg) {
    if (!msg || typeof msg !== 'object') return;
    const entry = this.guests.get(guestId);

    if (msg.type === 'hello' || msg.type === 'rename') {
      if (entry && msg.name) {
        const isFirst = msg.type === 'hello';
        entry.name = String(msg.name).trim().slice(0, 16) || 'Colega';
        this._broadcastRoster();
        if (isFirst) this.broadcastChat('Sistema', `${entry.name} entrou na sala! 🎧`, true);
      }
    } else if (msg.type === 'action') {
      this.h.onActionRequest(guestId, entry?.name || 'Colega', msg.action);
    } else if (msg.type === 'chat') {
      this.broadcastChat(entry?.name || 'Colega', msg.text, false);
    } else if (msg.type === 'react') {
      this.broadcastReaction(msg.emoji);
    } else if (msg.type === 'file-start' || msg.type === 'file-chunk' || msg.type === 'file-end') {
      this._handleIncomingFileMsg(msg, guestId);
    }
  }

  _handleGuestMessage(msg) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'roster') {
      this.h.onRoster(msg.roster || []);
    } else if (msg.type === 'sync') {
      this.h.onStateSync(msg.state);
    } else if (msg.type === 'chat') {
      this.h.onChat(msg.sender, msg.text, Boolean(msg.system));
    } else if (msg.type === 'react') {
      this.h.onReaction(msg.emoji);
    } else if (msg.type === 'file-start' || msg.type === 'file-chunk' || msg.type === 'file-end') {
      this._handleIncomingFileMsg(msg, null);
    }
  }

  getRoster() {
    const me = { id: this.myId, name: this.myName, isHost: this.role !== 'guest' };
    if (this.role === 'solo') return [me];
    const list = [me];
    for (const g of this.guests.values()) {
      list.push({ id: g.id, name: g.name, isHost: false });
    }
    return list;
  }

  _broadcastRoster() {
    const roster = this.getRoster();
    this.h.onRoster(roster);
    for (const { conn } of this.guests.values()) {
      if (conn.open) conn.send({ type: 'roster', roster });
    }
  }

  broadcastState(state, targetConn = null) {
    if (this.role !== 'host') return;
    const payload = { type: 'sync', state };
    if (targetConn) {
      if (targetConn.open) targetConn.send(payload);
      return;
    }
    for (const { conn } of this.guests.values()) {
      if (conn.open) conn.send(payload);
    }
  }

  sendAction(action) {
    if (this.role === 'guest' && this.hostConn?.open) {
      this.hostConn.send({ type: 'action', action });
    }
  }

  broadcastChat(sender, text, system = false) {
    const clean = String(text || '').trim().slice(0, 160);
    if (!clean) return;
    this.h.onChat(sender, clean, system);
    if (this.role === 'host') {
      for (const { conn } of this.guests.values()) {
        if (conn.open) conn.send({ type: 'chat', sender, text: clean, system });
      }
    }
  }

  sendChat(text) {
    if (this.role === 'guest' && this.hostConn?.open) {
      this.hostConn.send({ type: 'chat', text });
    } else {
      this.broadcastChat(this.myName, text, false);
    }
  }

  broadcastReaction(emoji) {
    this.h.onReaction(emoji);
    if (this.role === 'host') {
      for (const { conn } of this.guests.values()) {
        if (conn.open) conn.send({ type: 'react', emoji });
      }
    }
  }

  sendReaction(emoji) {
    if (this.role === 'guest' && this.hostConn?.open) {
      this.hostConn.send({ type: 'react', emoji });
    } else {
      this.broadcastReaction(emoji);
    }
  }

  // --- P2P Local Audio File Sharing (Chunked ArrayBuffer over WebRTC) ---
  async shareLocalFile(trackId, file) {
    const buffer = await file.arrayBuffer();
    const meta = {
      trackId,
      name: file.name,
      mime: file.type || 'audio/mpeg',
      size: buffer.byteLength,
      totalChunks: Math.ceil(buffer.byteLength / CHUNK_SIZE)
    };

    if (this.role === 'host') {
      this.sharedFileCache.set(trackId, { meta, buffer });
      for (const { conn } of this.guests.values()) {
        if (conn.open) this._sendFileToConn(conn, meta, buffer);
      }
    } else if (this.role === 'guest' && this.hostConn?.open) {
      this._sendFileToConn(this.hostConn, meta, buffer);
    }
  }

  _sendFileToConn(conn, meta, buffer) {
    if (!conn.open) return;
    conn.send({ type: 'file-start', meta });
    let idx = 0;
    const pump = () => {
      if (!conn.open) return;
      const batch = 6;
      for (let b = 0; b < batch && idx < meta.totalChunks; b++, idx++) {
        const start = idx * CHUNK_SIZE;
        const slice = buffer.slice(start, start + CHUNK_SIZE);
        conn.send({ type: 'file-chunk', trackId: meta.trackId, idx, data: slice });
      }
      this.h.onTransferProgress(Math.round((idx / meta.totalChunks) * 100), meta.name);
      if (idx < meta.totalChunks) {
        setTimeout(pump, 16);
      } else {
        conn.send({ type: 'file-end', trackId: meta.trackId });
        setTimeout(() => this.h.onTransferProgress(null, ''), 900);
      }
    };
    pump();
  }

  _handleIncomingFileMsg(msg, fromGuestId) {
    if (msg.type === 'file-start') {
      this.incomingFiles.set(msg.meta.trackId, {
        meta: msg.meta,
        chunks: new Array(msg.meta.totalChunks),
        received: 0
      });
      this.h.onTransferProgress(1, msg.meta.name);
    } else if (msg.type === 'file-chunk') {
      const rec = this.incomingFiles.get(msg.trackId);
      if (!rec) return;
      rec.chunks[msg.idx] = msg.data;
      rec.received++;
      this.h.onTransferProgress(Math.round((rec.received / rec.meta.totalChunks) * 100), rec.meta.name);
    } else if (msg.type === 'file-end') {
      const rec = this.incomingFiles.get(msg.trackId);
      if (!rec) return;
      this.incomingFiles.delete(msg.trackId);
      const blob = new Blob(rec.chunks, { type: rec.meta.mime });
      const blobUrl = URL.createObjectURL(blob);
      this.h.onTransferProgress(null, '');
      this.h.onFileReceived(rec.meta.trackId, blobUrl, rec.meta.name);

      // If Host received file from a Guest, cache and relay to all other Guests!
      if (this.role === 'host' && fromGuestId) {
        blob.arrayBuffer().then((buf) => {
          this.sharedFileCache.set(rec.meta.trackId, { meta: rec.meta, buffer: buf });
          for (const [gid, { conn }] of this.guests.entries()) {
            if (gid !== fromGuestId && conn.open) {
              this._sendFileToConn(conn, rec.meta, buf);
            }
          }
        });
      }
    }
  }
}
