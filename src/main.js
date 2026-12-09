// SyncWave Main App: Shared Queue, Synchronized Playback, Range Sliders, Visualizer & Chat

import { getStationMeta } from './synthRadio.js';
import { UnifiedPlayer, extractYouTubeId, fetchYouTubeTitle } from './playerEngine.js';
import { MusicSyncRoom } from './syncRoom.js';

const NAME_KEY = 'syncwave_username_v1';

// DOM Refs
const inputUsername = document.getElementById('input-username');
const userAvatar = document.getElementById('user-avatar');
const headerStatusDot = document.getElementById('header-status-dot');
const headerRoomText = document.getElementById('header-room-text');
const btnCopyInvite = document.getElementById('btn-copy-invite');

const roleChip = document.getElementById('role-chip');
const roomDisconnected = document.getElementById('room-disconnected');
const roomConnected = document.getElementById('room-connected');
const connectedRoomCode = document.getElementById('connected-room-code');
const btnCreateRoom = document.getElementById('btn-create-room');
const inputRoomCode = document.getElementById('input-room-code');
const btnJoinRoom = document.getElementById('btn-join-room');
const btnCopyCode = document.getElementById('btn-copy-code');
const btnLeaveRoom = document.getElementById('btn-leave-room');
const chkCollabMode = document.getElementById('chk-collab-mode');
const collabToggleWrap = document.getElementById('collab-toggle-wrap');
const roomFeedback = document.getElementById('room-feedback');

const listenerCount = document.getElementById('listener-count');
const listenerList = document.getElementById('listener-list');

const unlockBanner = document.getElementById('unlock-banner');
const btnUnlockAudio = document.getElementById('btn-unlock-audio');

const reactionStage = document.getElementById('reaction-stage');
const coverWrap = document.getElementById('cover-wrap');
const coverEmoji = document.getElementById('cover-emoji');
const coverImg = document.getElementById('cover-img');
const ytFrameWrap = document.getElementById('yt-frame-wrap');
const btnToggleVideo = document.getElementById('btn-toggle-video');

const trackSourceBadge = document.getElementById('track-source-badge');
const trackAddedBy = document.getElementById('track-added-by');
const trackTitle = document.getElementById('track-title');
const trackSubtitle = document.getElementById('track-subtitle');

const eqCanvas = document.getElementById('eq-canvas');
const eqCtx = eqCanvas.getContext('2d');

const seekSlider = document.getElementById('seek-slider');
const timeCurrent = document.getElementById('time-current');
const timeTotal = document.getElementById('time-total');

const btnPrev = document.getElementById('btn-prev');
const btnPlay = document.getElementById('btn-play');
const btnNext = document.getElementById('btn-next');
const btnVoteSkip = document.getElementById('btn-vote-skip');
const skipVotesBadge = document.getElementById('skip-votes-badge');

const btnMute = document.getElementById('btn-mute');
const volumeSlider = document.getElementById('volume-slider');
const volumePct = document.getElementById('volume-pct');

const formAddUrl = document.getElementById('form-add-url');
const inputMusicUrl = document.getElementById('input-music-url');
const inputMusicTitle = document.getElementById('input-music-title');
const btnPickFile = document.getElementById('btn-pick-file');
const inputLocalFile = document.getElementById('input-local-file');
const transferChip = document.getElementById('transfer-chip');
const addFeedback = document.getElementById('add-feedback');

const queueCount = document.getElementById('queue-count');
const queueList = document.getElementById('queue-list');
const chatFeed = document.getElementById('chat-feed');
const formChat = document.getElementById('form-chat');
const inputChat = document.getElementById('input-chat');

// Helpers
function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function fmtSec(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function getInitials(name) {
  const parts = String(name || 'EQ').trim().toUpperCase().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).slice(0, 2);
  return (parts[0] || 'EQ').slice(0, 2);
}

// Modern Range Slider CSS Custom Property Sync (MWG slider guide compliant)
function syncSlider(el, formattedText) {
  el.style.setProperty('--attr-min', el.min || 0);
  el.style.setProperty('--attr-max', el.max || 100);
  el.style.setProperty('--control-value', el.value);
  if (formattedText) el.setAttribute('aria-valuetext', formattedText);
}

// Shared Room Playback State (Authoritative on Host / Solo)
const state = {
  queue: [],
  currentIndex: -1,
  isPlaying: false,
  positionSec: 0,
  updatedAt: Date.now(),
  collabMode: true,
  skipVotes: []
};

let userUnlockedAudio = false;
let isDraggingSeek = false;
let showYtVideo = false;
let currentRoster = [];
let muted = false;

// --- Initialize Unified Player ---
const player = new UnifiedPlayer(document.getElementById('native-audio'), 'yt-player', {
  onEnded() {
    if (room.role === 'guest') return; // Host advances queue
    advanceTrack(1);
  },
  onAutoplayBlocked() {
    unlockBanner.hidden = false;
  },
  onError(msg) {
    addFeedback.textContent = msg;
  }
});

// --- Initialize PeerJS Sync Room ---
const room = new MusicSyncRoom({
  onStatus(role, code) {
    const live = role === 'host' || role === 'guest';
    headerStatusDot.classList.toggle('is-live', live);
    btnCopyInvite.hidden = !live;
    roomDisconnected.hidden = live;
    roomConnected.hidden = !live;

    if (role === 'connecting') {
      headerRoomText.textContent = `Conectando #${code}...`;
      roleChip.textContent = 'Conectando';
      roomFeedback.textContent = `Abrindo conexão P2P da sala #${code}...`;
    } else if (role === 'host') {
      headerRoomText.textContent = `AO VIVO • Sala #${code}`;
      roleChip.textContent = '👑 Anfitrião';
      connectedRoomCode.textContent = `#${code}`;
      collabToggleWrap.hidden = false;
      roomFeedback.textContent = `Sala #${code} aberta! Copie o link e envie para seus colegas.`;
      addChatBubble('Sistema', `Sala #${code} criada! Convide colegas pelo link acima.`, true);
    } else if (role === 'guest') {
      headerRoomText.textContent = `Ouvindo • Sala #${code}`;
      roleChip.textContent = '🎧 Ouvinte';
      connectedRoomCode.textContent = `#${code}`;
      collabToggleWrap.hidden = true;
      roomFeedback.textContent = `Conectado à sala #${code} em sincronia!`;
    } else {
      headerRoomText.textContent = 'Modo Solo (Offline)';
      roleChip.textContent = 'Solo';
      roomFeedback.textContent = '';
      unlockBanner.hidden = true;
    }
    renderQueue();
  },

  onRoster(roster) {
    currentRoster = roster;
    listenerCount.textContent = String(roster.length);
    const colors = ['#22d3ee', '#818cf8', '#34d399', '#fbbf24', '#fb7185', '#a78bfa'];
    listenerList.innerHTML = roster
      .map(
        (u, idx) => `
        <li class="listener-item">
          <span class="listener-av" style="background:${colors[idx % colors.length]}">${escapeHtml(getInitials(u.name))}</span>
          <span class="listener-name">${escapeHtml(u.name)}</span>
          <span class="chip ${u.isHost ? 'chip-green' : ''}">${u.isHost ? '👑 DJ' : '🎧'}</span>
        </li>`
      )
      .join('');
    updateSkipBadge();
  },

  onGuestJoined(conn) {
    // Immediately push fresh snapshot to the newcomer
    state.positionSec = player.getPosition();
    state.updatedAt = Date.now();
    room.broadcastState(snapshotState(), conn);
  },

  onStateSync(remote) {
    // Guest applies Host authoritative state
    const latencySec = Math.max(0, Math.min(3, (Date.now() - (remote.updatedAt || Date.now())) / 1000));
    const livePos = remote.isPlaying ? (remote.positionSec || 0) + latencySec : (remote.positionSec || 0);

    state.queue = remote.queue || [];
    state.currentIndex = remote.currentIndex ?? -1;
    state.isPlaying = Boolean(remote.isPlaying);
    state.positionSec = livePos;
    state.updatedAt = Date.now();
    state.collabMode = Boolean(remote.collabMode);
    state.skipVotes = remote.skipVotes || [];

    const track = getCurrentTrack();
    updatePlayerUI();
    renderQueue();
    updateSkipBadge();

    if (track && state.isPlaying && !userUnlockedAudio) {
      unlockBanner.hidden = false;
      player.loadAndSync(track, false, livePos);
    } else {
      player.loadAndSync(track, state.isPlaying, livePos);
    }
  },

  onActionRequest(guestId, guestName, action) {
    // Host validates collaborative permissions and executes guest action
    if (!action) return;
    if (action.kind === 'addTrack' && action.track) {
      addTrackAsHost(action.track);
      room.broadcastChat('Sistema', `${guestName} adicionou "${action.track.title}" na fila.`, true);
      return;
    }
    if (action.kind === 'voteSkip') {
      registerSkipVote(guestId, guestName);
      return;
    }
    if (!state.collabMode) return; // Controls locked to Host

    if (action.kind === 'togglePlay') togglePlayAsHost();
    else if (action.kind === 'next') advanceTrack(1);
    else if (action.kind === 'prev') advanceTrack(-1);
    else if (action.kind === 'seek') seekAsHost(action.sec);
    else if (action.kind === 'selectIndex') selectTrackAsHost(action.index);
    else if (action.kind === 'removeIndex') removeTrackAsHost(action.index);
  },

  onChat(sender, text, system) {
    addChatBubble(sender, text, system);
  },

  onReaction(emoji) {
    spawnFloatingReaction(emoji);
  },

  onFileReceived(trackId, blobUrl, fileName) {
    player.registerLocalBlob(trackId, blobUrl);
    addChatBubble('Sistema', `Arquivo "${fileName}" recebido pela rede P2P! 🎵`, true);
    const cur = getCurrentTrack();
    if (cur && cur.id === trackId) {
      const elapsed = state.isPlaying ? state.positionSec + (Date.now() - state.updatedAt) / 1000 : state.positionSec;
      player.loadAndSync(cur, state.isPlaying && userUnlockedAudio, elapsed, true);
    }
  },

  onTransferProgress(pct, name) {
    if (pct === null) {
      transferChip.hidden = true;
    } else {
      transferChip.hidden = false;
      transferChip.textContent = `P2P ${pct}% (${name.slice(0, 14)})`;
    }
  },

  onError(msg) {
    roomFeedback.textContent = msg;
    addChatBubble('Sistema', msg, true);
  }
});

// --- State Helpers ---
function getCurrentTrack() {
  if (state.currentIndex < 0 || state.currentIndex >= state.queue.length) return null;
  return state.queue[state.currentIndex];
}

function snapshotState() {
  return {
    queue: state.queue,
    currentIndex: state.currentIndex,
    isPlaying: state.isPlaying,
    positionSec: player.getPosition(),
    updatedAt: Date.now(),
    collabMode: state.collabMode,
    skipVotes: state.skipVotes
  };
}

function broadcastIfHost() {
  if (room.role === 'host') {
    room.broadcastState(snapshotState());
  }
}

function canControl() {
  return room.role !== 'guest' || state.collabMode;
}

// --- Host Authoritative Operations ---
function addTrackAsHost(track, playImmediately = false) {
  state.queue.push(track);
  if (playImmediately || state.currentIndex === -1) {
    selectTrackAsHost(state.queue.length - 1, true);
  } else {
    renderQueue();
    broadcastIfHost();
  }
}

function selectTrackAsHost(index, autoplay = true) {
  if (index < 0 || index >= state.queue.length) return;
  state.currentIndex = index;
  state.isPlaying = autoplay;
  state.positionSec = 0;
  state.updatedAt = Date.now();
  state.skipVotes = [];

  const track = getCurrentTrack();
  player.loadAndSync(track, autoplay, 0, true);
  updatePlayerUI();
  renderQueue();
  updateSkipBadge();
  broadcastIfHost();
}

function removeTrackAsHost(index) {
  if (index < 0 || index >= state.queue.length) return;
  const wasCurrent = index === state.currentIndex;
  state.queue.splice(index, 1);

  if (state.queue.length === 0) {
    state.currentIndex = -1;
    state.isPlaying = false;
    player.loadAndSync(null, false, 0);
  } else if (wasCurrent) {
    const nextIdx = Math.min(index, state.queue.length - 1);
    selectTrackAsHost(nextIdx, state.isPlaying);
    return;
  } else if (index < state.currentIndex) {
    state.currentIndex--;
  }
  updatePlayerUI();
  renderQueue();
  broadcastIfHost();
}

function togglePlayAsHost() {
  const track = getCurrentTrack();
  if (!track) {
    if (state.queue.length > 0) selectTrackAsHost(0, true);
    else playBuiltInStation('lofi');
    return;
  }
  state.isPlaying = !state.isPlaying;
  state.positionSec = player.getPosition();
  state.updatedAt = Date.now();
  player.loadAndSync(track, state.isPlaying, state.positionSec);
  updatePlayerUI();
  broadcastIfHost();
}

function advanceTrack(delta) {
  if (!state.queue.length) return;
  const next = (state.currentIndex + delta + state.queue.length) % state.queue.length;
  selectTrackAsHost(next, true);
}

function seekAsHost(sec) {
  const track = getCurrentTrack();
  if (!track || track.type === 'radio') return;
  state.positionSec = Math.max(0, Number(sec) || 0);
  state.updatedAt = Date.now();
  player.loadAndSync(track, state.isPlaying, state.positionSec);
  broadcastIfHost();
}

function registerSkipVote(voterId, voterName) {
  if (!getCurrentTrack()) return;
  if (!state.skipVotes.includes(voterId)) {
    state.skipVotes.push(voterId);
    room.broadcastChat('Sistema', `${voterName} votou para pular a música.`, true);
  }
  const needed = Math.max(1, Math.ceil(currentRoster.length / 2));
  if (state.skipVotes.length >= needed) {
    room.broadcastChat('Sistema', 'Votação aprovada — pulando para a próxima faixa! ⏩', true);
    advanceTrack(1);
  } else {
    updateSkipBadge();
    broadcastIfHost();
  }
}

// --- User Actions (Works seamlessly as Solo, Host, or Guest!) ---
function dispatchAction(action) {
  userUnlockedAudio = true;
  unlockBanner.hidden = true;
  if (room.role === 'guest') {
    room.sendAction(action);
  } else {
    if (action.kind === 'addTrack') addTrackAsHost(action.track, Boolean(action.playNow));
    else if (action.kind === 'togglePlay') togglePlayAsHost();
    else if (action.kind === 'next') advanceTrack(1);
    else if (action.kind === 'prev') advanceTrack(-1);
    else if (action.kind === 'seek') seekAsHost(action.sec);
    else if (action.kind === 'selectIndex') selectTrackAsHost(action.index, true);
    else if (action.kind === 'removeIndex') removeTrackAsHost(action.index);
    else if (action.kind === 'voteSkip') registerSkipVote(room.myId, room.myName);
  }
}

function playBuiltInStation(stationId) {
  const meta = getStationMeta(stationId);
  const track = {
    id: `radio_${stationId}_${Date.now()}`,
    type: 'radio',
    stationId,
    title: meta.title,
    subtitle: meta.subtitle,
    emoji: meta.emoji,
    addedBy: room.myName
  };
  dispatchAction({ kind: 'addTrack', track, playNow: true });
}

// --- UI Rendering ---
function updatePlayerUI() {
  const track = getCurrentTrack();
  btnPlay.textContent = state.isPlaying ? '⏸' : '▶';

  document.querySelectorAll('.station-btn').forEach((btn) => {
    const active = track?.type === 'radio' && track.stationId === btn.dataset.station;
    btn.classList.toggle('is-active', active);
  });

  if (!track) {
    trackSourceBadge.textContent = 'Pronto';
    trackAddedBy.textContent = 'Escolha uma música ou rádio';
    trackTitle.textContent = 'Nenhuma faixa em reprodução';
    trackSubtitle.textContent = 'Cole um link do YouTube, envie um MP3 da sua máquina ou clique em uma Rádio Interna.';
    coverEmoji.textContent = '🎵';
    coverEmoji.hidden = false;
    coverImg.hidden = true;
    ytFrameWrap.hidden = true;
    coverWrap.classList.remove('is-video-open');
    btnToggleVideo.hidden = true;
    return;
  }

  const badgeLabels = {
    youtube: 'YouTube Sync',
    radio: 'Rádio Interna',
    audio: track.isLocalFile ? 'MP3 P2P na Rede' : 'Stream Direto'
  };
  trackSourceBadge.textContent = badgeLabels[track.type] || 'Áudio';
  trackAddedBy.textContent = `Adicionada por ${track.addedBy || 'Equipe'}`;
  trackTitle.textContent = track.title;
  trackSubtitle.textContent = track.subtitle || (track.type === 'youtube' ? 'Sincronizado via YouTube' : 'Áudio sincronizado em tempo real');

  if (track.type === 'youtube') {
    btnToggleVideo.hidden = false;
    btnToggleVideo.textContent = showYtVideo ? '🖼 Modo Capa' : '📺 Mostrar Vídeo';
    coverImg.src = `https://i.ytimg.com/vi/${track.videoId}/hqdefault.jpg`;
    coverImg.hidden = showYtVideo;
    coverEmoji.hidden = true;
    ytFrameWrap.hidden = !showYtVideo;
    coverWrap.classList.toggle('is-video-open', showYtVideo);
  } else {
    btnToggleVideo.hidden = true;
    ytFrameWrap.hidden = true;
    coverWrap.classList.remove('is-video-open');
    coverImg.hidden = true;
    coverEmoji.hidden = false;
    coverEmoji.textContent = track.emoji || (track.isLocalFile ? '💿' : '🎧');
  }

  const controlsLocked = !canControl();
  btnPrev.disabled = controlsLocked;
  btnPlay.disabled = controlsLocked;
  btnNext.disabled = controlsLocked;
  seekSlider.disabled = controlsLocked || track.type === 'radio';
}

function renderQueue() {
  queueCount.textContent = `${state.queue.length} ${state.queue.length === 1 ? 'faixa' : 'faixas'}`;
  if (!state.queue.length) {
    queueList.innerHTML = `<li class="queue-empty">Fila vazia. Adicione um link do YouTube, envie um MP3 local ou clique em uma Rádio Interna!</li>`;
    return;
  }

  const icons = { youtube: '▶', radio: '📻', audio: '💿' };
  queueList.innerHTML = state.queue
    .map((t, idx) => {
      const cur = idx === state.currentIndex;
      return `
        <li class="queue-item ${cur ? 'is-current' : ''}" data-q-idx="${idx}">
          <span aria-hidden="true">${cur && state.isPlaying ? '🔊' : icons[t.type] || '🎵'}</span>
          <div class="q-info">
            <div class="q-title">${escapeHtml(t.title)}</div>
            <div class="q-meta">${escapeHtml(t.addedBy || 'Equipe')} • ${t.type === 'youtube' ? 'YouTube' : t.type === 'radio' ? 'Rádio' : 'Áudio P2P'}</div>
          </div>
          ${canControl() ? `<button type="button" class="q-del" data-q-del="${idx}" title="Remover da fila" aria-label="Remover faixa">✕</button>` : ''}
        </li>`;
    })
    .join('');

  queueList.querySelectorAll('[data-q-idx]').forEach((li) => {
    li.addEventListener('click', (e) => {
      if (e.target.closest('[data-q-del]')) return;
      if (!canControl()) return;
      dispatchAction({ kind: 'selectIndex', index: Number(li.dataset.qIdx) });
    });
  });

  queueList.querySelectorAll('[data-q-del]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      dispatchAction({ kind: 'removeIndex', index: Number(btn.dataset.qDel) });
    });
  });
}

function updateSkipBadge() {
  const needed = Math.max(1, Math.ceil(currentRoster.length / 2));
  skipVotesBadge.textContent = state.skipVotes.length ? `(${state.skipVotes.length}/${needed})` : '';
}

function addChatBubble(sender, text, isSystem = false) {
  const div = document.createElement('div');
  div.className = `chat-bubble ${isSystem ? 'is-system' : ''}`;
  div.innerHTML = isSystem ? escapeHtml(text) : `<strong>${escapeHtml(sender)}:</strong> ${escapeHtml(text)}`;
  chatFeed.appendChild(div);
  while (chatFeed.children.length > 60) chatFeed.removeChild(chatFeed.firstChild);
  chatFeed.scrollTop = chatFeed.scrollHeight;
}

function spawnFloatingReaction(emoji) {
  const span = document.createElement('span');
  span.className = 'float-react';
  span.textContent = emoji;
  span.style.left = `${12 + Math.random() * 76}%`;
  reactionStage.appendChild(span);
  setTimeout(() => span.remove(), 1700);
}

// --- Event Listeners ---
const savedName = localStorage.getItem(NAME_KEY) || `Colega${Math.floor(10 + Math.random() * 89)}`;
inputUsername.value = savedName;
userAvatar.textContent = getInitials(savedName);
room.setMyName(savedName);

inputUsername.addEventListener('input', () => {
  const name = inputUsername.value.trim() || 'Ouvinte';
  userAvatar.textContent = getInitials(name);
  localStorage.setItem(NAME_KEY, name);
  room.setMyName(name);
});

btnCreateRoom.addEventListener('click', () => room.createRoom());
btnJoinRoom.addEventListener('click', () => room.joinRoom(inputRoomCode.value));
inputRoomCode.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') room.joinRoom(inputRoomCode.value);
});
btnLeaveRoom.addEventListener('click', () => room.disconnect());

async function copyInviteLink(btn) {
  const url = `${window.location.origin}${window.location.pathname}?sala=${room.roomCode}`;
  const msg = `🎧 Vem ouvir música junto comigo na sala #${room.roomCode} do SyncWave: ${url}`;
  try { await navigator.clipboard.writeText(msg); } catch {}
  const prev = btn.textContent;
  btn.textContent = '✓ Link Copiado!';
  setTimeout(() => { btn.textContent = prev; }, 1800);
}

btnCopyInvite.addEventListener('click', () => copyInviteLink(btnCopyInvite));
btnCopyCode.addEventListener('click', () => copyInviteLink(btnCopyCode));

chkCollabMode.addEventListener('change', () => {
  state.collabMode = chkCollabMode.checked;
  broadcastIfHost();
  room.broadcastChat('Sistema', state.collabMode ? 'Modo DJ Colaborativo ativado!' : 'Controle restrito ao Anfitrião.', true);
});

document.querySelectorAll('.station-btn').forEach((btn) => {
  btn.addEventListener('click', () => playBuiltInStation(btn.dataset.station));
});

btnUnlockAudio.addEventListener('click', () => {
  userUnlockedAudio = true;
  unlockBanner.hidden = true;
  const elapsed = state.isPlaying ? state.positionSec + (Date.now() - state.updatedAt) / 1000 : state.positionSec;
  player.unlockAndResume(elapsed);
});

btnToggleVideo.addEventListener('click', () => {
  showYtVideo = !showYtVideo;
  updatePlayerUI();
});

btnPlay.addEventListener('click', () => dispatchAction({ kind: 'togglePlay' }));
btnPrev.addEventListener('click', () => dispatchAction({ kind: 'prev' }));
btnNext.addEventListener('click', () => dispatchAction({ kind: 'next' }));
btnVoteSkip.addEventListener('click', () => dispatchAction({ kind: 'voteSkip' }));

// Volume Slider
syncSlider(volumeSlider, `${volumeSlider.value}%`);
volumeSlider.addEventListener('input', () => {
  muted = Number(volumeSlider.value) === 0;
  btnMute.textContent = muted ? '🔇' : '🔊';
  volumePct.textContent = `${volumeSlider.value}%`;
  syncSlider(volumeSlider, `${volumeSlider.value}%`);
  player.setVolume(volumeSlider.value, muted);
});

btnMute.addEventListener('click', () => {
  muted = !muted;
  btnMute.textContent = muted ? '🔇' : '🔊';
  player.setVolume(volumeSlider.value, muted);
});

// Progress Scrubber
syncSlider(seekSlider, '00:00');
seekSlider.addEventListener('input', () => {
  isDraggingSeek = true;
  const label = fmtSec(seekSlider.value);
  timeCurrent.textContent = label;
  syncSlider(seekSlider, label);
});
seekSlider.addEventListener('change', () => {
  isDraggingSeek = false;
  dispatchAction({ kind: 'seek', sec: Number(seekSlider.value) });
});

// Add Music via YouTube or Direct Audio URL
formAddUrl.addEventListener('submit', async (e) => {
  e.preventDefault();
  const url = inputMusicUrl.value.trim();
  const customTitle = inputMusicTitle.value.trim();
  if (!url) return;

  addFeedback.textContent = 'Adicionando faixa...';
  const ytId = extractYouTubeId(url);

  if (ytId) {
    const title = customTitle || (await fetchYouTubeTitle(ytId)) || `YouTube (${ytId})`;
    const track = {
      id: `yt_${ytId}_${Date.now()}`,
      type: 'youtube',
      videoId: ytId,
      title,
      subtitle: 'YouTube sincronizado na sala',
      addedBy: room.myName
    };
    dispatchAction({ kind: 'addTrack', track });
    addFeedback.textContent = `✓ "${title}" adicionada à fila!`;
  } else {
    const fallbackName = url.split('/').pop()?.split('?')[0] || 'Áudio Online';
    const title = customTitle || decodeURIComponent(fallbackName).slice(0, 50);
    const track = {
      id: `aud_${Date.now()}`,
      type: 'audio',
      url,
      isLocalFile: false,
      title,
      subtitle: 'Stream de áudio direto',
      addedBy: room.myName
    };
    dispatchAction({ kind: 'addTrack', track });
    addFeedback.textContent = `✓ "${title}" adicionada à fila!`;
  }

  inputMusicUrl.value = '';
  inputMusicTitle.value = '';
});

// Quick YouTube Radio Presets
document.querySelectorAll('.preset-chip').forEach((btn) => {
  btn.addEventListener('click', () => {
    const ytId = btn.dataset.yt;
    const title = btn.dataset.title;
    const track = {
      id: `yt_${ytId}_${Date.now()}`,
      type: 'youtube',
      videoId: ytId,
      title,
      subtitle: 'Rádio YouTube ao vivo',
      addedBy: room.myName
    };
    dispatchAction({ kind: 'addTrack', track, playNow: state.currentIndex === -1 });
    addFeedback.textContent = `✓ "${title}" na fila!`;
  });
});

// Local MP3/WAV P2P Network Upload!
btnPickFile.addEventListener('click', () => inputLocalFile.click());
inputLocalFile.addEventListener('change', async () => {
  const file = inputLocalFile.files?.[0];
  inputLocalFile.value = '';
  if (!file) return;
  if (file.size > 16 * 1024 * 1024) {
    addFeedback.textContent = 'Arquivo muito grande para envio P2P (máx. 16 MB).';
    return;
  }
  const trackId = `p2p_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const blobUrl = URL.createObjectURL(file);
  player.registerLocalBlob(trackId, blobUrl);

  const cleanTitle = file.name.replace(/\.[^.]+$/, '').slice(0, 55);
  const track = {
    id: trackId,
    type: 'audio',
    isLocalFile: true,
    title: cleanTitle,
    subtitle: `Arquivo local compartilhado na rede (${(file.size / (1024 * 1024)).toFixed(1)} MB)`,
    addedBy: room.myName
  };

  dispatchAction({ kind: 'addTrack', track, playNow: state.currentIndex === -1 });
  if (room.role !== 'solo') {
    addFeedback.textContent = `Enviando "${cleanTitle}" pela rede para os colegas...`;
    await room.shareLocalFile(trackId, file);
    addFeedback.textContent = `✓ "${cleanTitle}" compartilhada com a sala!`;
  } else {
    addFeedback.textContent = `✓ "${cleanTitle}" carregada (crie uma sala para enviar aos colegas)!`;
  }
});

// Chat & Reactions
formChat.addEventListener('submit', (e) => {
  e.preventDefault();
  const txt = inputChat.value.trim();
  if (!txt) return;
  room.sendChat(txt);
  inputChat.value = '';
});

document.querySelectorAll('.react-btn').forEach((btn) => {
  btn.addEventListener('click', () => room.sendReaction(btn.dataset.react));
});

// Spacebar play/pause when not typing
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && !['INPUT', 'TEXTAREA', 'BUTTON'].includes(e.target?.tagName)) {
    e.preventDefault();
    if (canControl()) dispatchAction({ kind: 'togglePlay' });
  }
});

// --- Periodic Sync Heartbeat (Host -> Guests every 2.5s) & Progress Bar Tick ---
setInterval(() => {
  const track = getCurrentTrack();
  if (!isDraggingSeek && track) {
    const pos = player.getPosition();
    const dur = player.getDuration();
    timeCurrent.textContent = fmtSec(pos);
    timeTotal.textContent = dur > 0 ? fmtSec(dur) : 'AO VIVO';
    if (dur > 0) {
      seekSlider.max = String(Math.floor(dur));
      seekSlider.value = String(Math.min(Math.floor(dur), Math.floor(pos)));
      syncSlider(seekSlider, `${fmtSec(pos)} de ${fmtSec(dur)}`);
    } else {
      seekSlider.max = '100';
      seekSlider.value = state.isPlaying ? '100' : '0';
      syncSlider(seekSlider, 'Ao vivo');
    }
  }
}, 400);

setInterval(() => {
  if (room.role === 'host' && state.isPlaying) {
    broadcastIfHost();
  }
}, 2500);

// --- Live Canvas Equalizer Visualizer ---
const BAR_COUNT = 36;
const barHeights = new Float32Array(BAR_COUNT).fill(4);

function drawVisualizer() {
  const w = eqCanvas.width;
  const h = eqCanvas.height;
  eqCtx.clearRect(0, 0, w, h);

  const analyser = player.getAnalyser();
  let freqData = null;
  if (analyser && state.isPlaying) {
    freqData = new Uint8Array(analyser.frequencyBinCount);
    analyser.getByteFrequencyData(freqData);
  }

  const gap = 3;
  const barW = (w - gap * (BAR_COUNT + 1)) / BAR_COUNT;
  const t = performance.now() * 0.004;

  for (let i = 0; i < BAR_COUNT; i++) {
    let target = 4;
    if (state.isPlaying) {
      if (freqData) {
        const val = freqData[i % freqData.length] / 255;
        target = Math.max(5, val * (h - 6));
      } else {
        // Smooth organic audio-reactive curve for YouTube / Audio streams
        const wave = Math.sin(t * 1.9 + i * 0.45) * 0.5 + 0.5;
        const wave2 = Math.cos(t * 2.7 - i * 0.28) * 0.5 + 0.5;
        target = 8 + (wave * 0.6 + wave2 * 0.4) * (h - 14);
      }
    }
    barHeights[i] += (target - barHeights[i]) * 0.22;

    const bh = barHeights[i];
    const x = gap + i * (barW + gap);
    const y = h - bh;

    const grad = eqCtx.createLinearGradient(0, y, 0, h);
    grad.addColorStop(0, '#22d3ee');
    grad.addColorStop(0.55, '#818cf8');
    grad.addColorStop(1, '#10b981');
    eqCtx.fillStyle = grad;
    eqCtx.fillRect(x, y, barW, bh);
  }

  requestAnimationFrame(drawVisualizer);
}
requestAnimationFrame(drawVisualizer);

// --- Boot & Auto-Join Room from URL (?sala=4821) ---
renderQueue();
updatePlayerUI();
addChatBubble('Sistema', 'Bem-vindo ao SyncWave! Crie uma sala ou clique em uma Rádio Interna para começar.', true);

const params = new URLSearchParams(window.location.search);
const paramSala = params.get('sala');
if (paramSala) {
  inputRoomCode.value = paramSala;
  const waitPeer = () => {
    if (typeof window.Peer === 'function') room.joinRoom(paramSala);
    else setTimeout(waitPeer, 150);
  };
  waitPeer();
}
