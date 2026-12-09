// Utilities: Deterministic daily PRNG, storage, and disguised corporate challenge codes

export function getTodaySeed() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return Number(`${y}${m}${day}`);
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function colLetter(idx) {
  let s = '';
  let n = idx;
  while (n >= 0) {
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = Math.floor(n / 26) - 1;
  }
  return s;
}

export function normalizeText(str) {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z]/g, '');
}

const STORAGE_KEY = 'sheetpro_q4_data_v1';

export function loadStore() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        userName: parsed.userName || 'Equipe',
        best: { rapida: null, padrao: null, completa: null, diario: null, ...(parsed.best || {}) },
        ranking: Array.isArray(parsed.ranking) ? parsed.ranking : []
      };
    }
  } catch {
    // ignore storage errors
  }
  return {
    userName: 'Equipe',
    best: { rapida: null, padrao: null, completa: null, diario: null },
    ranking: []
  };
}

export function saveStore(data) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // ignore
  }
}

export function getInitials(name) {
  const clean = (name || 'EQ').trim().toUpperCase();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).slice(0, 2);
  return clean.slice(0, 2) || 'EQ';
}

export function formatBRL(val) {
  return 'R$ ' + Number(val || 0).toLocaleString('pt-BR');
}

export function buildChallengeCode(aba, seed, score, userName) {
  const safeUser = normalizeText(userName || 'EQ').slice(0, 10) || 'EQ';
  const safeAba = aba.toUpperCase();
  return `REF-${safeAba}-${seed}-${score}-${safeUser}`;
}

export function parseChallengeCode(code) {
  const m = String(code || '')
    .trim()
    .toUpperCase()
    .match(/^REF-(RAPIDA|PADRAO|COMPLETA|DIARIO)-(\d+)-(\d+)-([A-Z0-9]{1,12})$/);
  if (!m) return null;
  return {
    aba: m[1].toLowerCase(),
    seed: Number(m[2]),
    score: Number(m[3]),
    user: m[4]
  };
}

export function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
