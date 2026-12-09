// Unified Synchronized Audio Engine: YouTube IFrame API + Native Audio (URL / P2P MP3 Blob) + Built-in Synth Radio

import { SynthRadioEngine } from './synthRadio.js';

export function extractYouTubeId(rawUrl) {
  const str = String(rawUrl || '').trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(str)) return str;
  try {
    const u = new URL(str);
    if (u.hostname.includes('youtu.be')) {
      const id = u.pathname.slice(1).split('/')[0];
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (u.hostname.includes('youtube.com')) {
      const v = u.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const parts = u.pathname.split('/').filter(Boolean);
      const markerIdx = parts.findIndex((p) => p === 'embed' || p === 'shorts' || p === 'live');
      if (markerIdx !== -1 && parts[markerIdx + 1] && /^[a-zA-Z0-9_-]{11}$/.test(parts[markerIdx + 1])) {
        return parts[markerIdx + 1];
      }
    }
  } catch {
    return null;
  }
  return null;
}

export async function fetchYouTubeTitle(videoId) {
  try {
    const res = await fetch(`https://noembed.com/embed?url=https://www.youtube.com/watch?v=${videoId}`);
    if (!res.ok) return null;
    const data = await res.json();
    return data?.title || null;
  } catch {
    return null;
  }
}

export class UnifiedPlayer {
  constructor(audioEl, ytHostId, callbacks) {
    // callbacks: { onEnded, onAutoplayBlocked, onError }
    this.audio = audioEl;
    this.ytHostId = ytHostId;
    this.cb = callbacks;
    this.radio = new SynthRadioEngine();

    this.currentTrack = null; // { id, type: 'youtube'|'audio'|'radio', ... }
    this.isPlaying = false;
    this.volume = 75; // 0..100
    this.muted = false;

    this.ytPlayer = null;
    this.ytReady = false;
    this.ytApiRequested = false;
    this.pendingYtLoad = null;

    this.localBlobs = new Map(); // trackId -> objectURL

    this.audio.volume = this.volume / 100;
    this.audio.addEventListener('ended', () => {
      if (this.currentTrack?.type === 'audio') {
        this.isPlaying = false;
        this.cb.onEnded();
      }
    });
    this.audio.addEventListener('error', () => {
      if (this.currentTrack?.type === 'audio') {
        this.cb.onError('Não foi possível reproduzir este link de áudio.');
      }
    });
  }

  registerLocalBlob(trackId, blobUrl) {
    this.localBlobs.set(trackId, blobUrl);
  }

  hasLocalBlob(trackId) {
    return this.localBlobs.has(trackId);
  }

  _ensureYouTubeAPI() {
    if (this.ytReady && this.ytPlayer) return;
    if (this.ytApiRequested) return;
    this.ytApiRequested = true;

    const initPlayer = () => {
      this.ytPlayer = new window.YT.Player(this.ytHostId, {
        width: '240',
        height: '135',
        playerVars: {
          autoplay: 0,
          controls: 1,
          rel: 0,
          modestbranding: 1,
          playsinline: 1
        },
        events: {
          onReady: () => {
            this.ytReady = true;
            this.applyVolume();
            if (this.pendingYtLoad) {
              const { videoId, startSec, autoplay } = this.pendingYtLoad;
              this.pendingYtLoad = null;
              this._loadYtVideo(videoId, startSec, autoplay);
            }
          },
          onStateChange: (ev) => {
            // 0 = ENDED
            if (ev.data === 0 && this.currentTrack?.type === 'youtube') {
              this.isPlaying = false;
              this.cb.onEnded();
            }
          },
          onError: () => {
            if (this.currentTrack?.type === 'youtube') {
              this.cb.onError('Este vídeo do YouTube não permite reprodução incorporada. Tente outro link ou uma Rádio Interna.');
            }
          }
        }
      });
    };

    if (window.YT && window.YT.Player) {
      initPlayer();
    } else {
      window.onYouTubeIframeAPIReady = initPlayer;
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      document.head.appendChild(tag);
    }
  }

  _loadYtVideo(videoId, startSec, autoplay) {
    if (!this.ytReady || !this.ytPlayer) {
      this.pendingYtLoad = { videoId, startSec, autoplay };
      this._ensureYouTubeAPI();
      return;
    }
    this.applyVolume();
    if (autoplay) {
      this.ytPlayer.loadVideoById({ videoId, startSeconds: Math.max(0, startSec) });
    } else {
      this.ytPlayer.cueVideoById({ videoId, startSeconds: Math.max(0, startSec) });
    }
  }

  stopAllEngines() {
    this.radio.stop();
    this.audio.pause();
    if (this.ytReady && this.ytPlayer) {
      try { this.ytPlayer.pauseVideo(); } catch {}
    }
  }

  loadAndSync(track, isPlaying, targetSec, forceReload = false) {
    if (!track) {
      this.stopAllEngines();
      this.currentTrack = null;
      this.isPlaying = false;
      return;
    }

    const sameTrack = !forceReload && this.currentTrack && this.currentTrack.id === track.id;
    const prevType = this.currentTrack?.type;
    this.currentTrack = track;
    this.isPlaying = isPlaying;

    if (!sameTrack) {
      this.stopAllEngines();
    } else if (prevType && prevType !== track.type) {
      this.stopAllEngines();
    }

    if (track.type === 'radio') {
      if (!sameTrack) this.radio.load(track.stationId, targetSec);
      else if (Math.abs(this.radio.getPosition() - targetSec) > 1.5) this.radio.seek(targetSec);
      this.applyVolume();
      if (isPlaying) this.radio.play();
      else this.radio.pause();
      return;
    }

    if (track.type === 'audio') {
      const src = track.isLocalFile ? this.localBlobs.get(track.id) : track.url;
      if (!src) return; // Still receiving P2P chunks
      if (!sameTrack || this.audio.src !== src) {
        this.audio.src = src;
        this.audio.currentTime = Math.max(0, targetSec);
      } else if (Math.abs(this.audio.currentTime - targetSec) > 1.4) {
        this.audio.currentTime = Math.max(0, targetSec);
      }
      this.applyVolume();
      if (isPlaying) {
        this.audio.play().catch(() => this.cb.onAutoplayBlocked());
      } else {
        this.audio.pause();
      }
      return;
    }

    if (track.type === 'youtube') {
      this._ensureYouTubeAPI();
      if (!sameTrack) {
        this._loadYtVideo(track.videoId, targetSec, isPlaying);
      } else if (this.ytReady && this.ytPlayer) {
        try {
          const cur = this.ytPlayer.getCurrentTime?.() || 0;
          if (Math.abs(cur - targetSec) > 1.8) {
            this.ytPlayer.seekTo(Math.max(0, targetSec), true);
          }
          if (isPlaying) this.ytPlayer.playVideo();
          else this.ytPlayer.pauseVideo();
        } catch {}
      }
    }
  }

  unlockAndResume(targetSec) {
    if (!this.currentTrack) return;
    this.loadAndSync(this.currentTrack, true, targetSec, false);
  }

  setVolume(volPercent, muted) {
    this.volume = Math.max(0, Math.min(100, Number(volPercent)));
    this.muted = Boolean(muted);
    this.applyVolume();
  }

  applyVolume() {
    const v = this.muted ? 0 : this.volume / 100;
    this.audio.volume = v;
    this.audio.muted = this.muted;
    this.radio.setVolume(this.volume / 100, this.muted);
    if (this.ytReady && this.ytPlayer) {
      try {
        if (this.muted) this.ytPlayer.mute();
        else {
          this.ytPlayer.unMute();
          this.ytPlayer.setVolume(this.volume);
        }
      } catch {}
    }
  }

  getPosition() {
    if (!this.currentTrack) return 0;
    if (this.currentTrack.type === 'radio') return this.radio.getPosition();
    if (this.currentTrack.type === 'audio') return this.audio.currentTime || 0;
    if (this.currentTrack.type === 'youtube' && this.ytReady && this.ytPlayer) {
      try { return this.ytPlayer.getCurrentTime?.() || 0; } catch { return 0; }
    }
    return 0;
  }

  getDuration() {
    if (!this.currentTrack) return 0;
    if (this.currentTrack.type === 'radio') return 0; // Live endless radio
    if (this.currentTrack.type === 'audio') {
      const d = this.audio.duration;
      return Number.isFinite(d) && d > 0 ? d : 0;
    }
    if (this.currentTrack.type === 'youtube' && this.ytReady && this.ytPlayer) {
      try {
        const d = this.ytPlayer.getDuration?.() || 0;
        return Number.isFinite(d) && d > 0 ? d : 0;
      } catch { return 0; }
    }
    return 0;
  }

  getAnalyser() {
    if (this.currentTrack?.type === 'radio') return this.radio.getAnalyser();
    return null;
  }
}
