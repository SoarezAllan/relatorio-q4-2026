// Crisp Classic Bomberman Inline SVG Sprites (4 Character Colors, Animated Bombs, Fire Blasts, Ballom Enemies & Power-ups)

function makeBombermanSVG({ helmet, suit, accent, bobble, boots }) {
  return `<svg class="bm-svg bm-char-svg" viewBox="0 0 32 32" aria-hidden="true">
    <!-- Antenna & Bobble -->
    <line x1="16" y1="6" x2="16" y2="2.5" stroke="#1e293b" stroke-width="2" stroke-linecap="round"/>
    <circle cx="16" cy="2.8" r="2.3" fill="${bobble}" stroke="#1e293b" stroke-width="1"/>
    <!-- Helmet -->
    <rect x="7" y="5.5" width="18" height="12.5" rx="6" fill="${helmet}" stroke="#1e293b" stroke-width="1.6"/>
    <!-- Visor Face -->
    <rect x="10" y="8.5" width="12" height="7" rx="3" fill="#fde68a" stroke="#1e293b" stroke-width="1.2"/>
    <!-- Classic vertical Bomberman eyes -->
    <rect x="12.5" y="10" width="2.1" height="4" rx="1" fill="#0f172a"/>
    <rect x="17.4" y="10" width="2.1" height="4" rx="1" fill="#0f172a"/>
    <circle cx="13.2" cy="11" r="0.6" fill="#ffffff"/>
    <circle cx="18.1" cy="11" r="0.6" fill="#ffffff"/>
    <!-- Body / Suit -->
    <rect x="10" y="17.5" width="12" height="8" rx="3" fill="${suit}" stroke="#1e293b" stroke-width="1.5"/>
    <!-- Belt & Gold Buckle -->
    <rect x="10.5" y="21.5" width="11" height="2" fill="#1e293b"/>
    <rect x="14.2" y="21" width="3.6" height="3" rx="0.6" fill="#facc15"/>
    <!-- Mittens / Hands -->
    <circle cx="7.6" cy="21" r="2.5" fill="${accent}" stroke="#1e293b" stroke-width="1.3"/>
    <circle cx="24.4" cy="21" r="2.5" fill="${accent}" stroke="#1e293b" stroke-width="1.3"/>
    <!-- Boots -->
    <rect x="10" y="25" width="5" height="4.5" rx="2" fill="${boots}" stroke="#1e293b" stroke-width="1.4"/>
    <rect x="17" y="25" width="5" height="4.5" rx="2" fill="${boots}" stroke="#1e293b" stroke-width="1.4"/>
  </svg>`;
}

export const BM_SPRITES = {
  players: [
    // P1: Classic White & Emerald Bomberman
    makeBombermanSVG({ helmet: '#ffffff', suit: '#10b981', accent: '#f43f5e', bobble: '#f43f5e', boots: '#f43f5e' }),
    // P2: Classic Blue Bomberman
    makeBombermanSVG({ helmet: '#f8fafc', suit: '#2563eb', accent: '#facc15', bobble: '#facc15', boots: '#1d4ed8' }),
    // P3: Amber / Gold Bomberman
    makeBombermanSVG({ helmet: '#fffbeb', suit: '#f59e0b', accent: '#ea580c', bobble: '#ea580c', boots: '#b45309' }),
    // P4: Purple Bomberman
    makeBombermanSVG({ helmet: '#faf5ff', suit: '#9333ea', accent: '#06b6d4', bobble: '#06b6d4', boots: '#6b21a8' })
  ],

  bomb: (secs, hot) => `<svg class="bm-svg bm-bomb-svg ${hot ? 'is-hot' : ''}" viewBox="0 0 32 32" aria-hidden="true">
    <!-- Fuse -->
    <path d="M18 8 Q22 4 25 5" fill="none" stroke="#92400e" stroke-width="2" stroke-linecap="round"/>
    <!-- Spark -->
    <circle cx="26" cy="5" r="3" fill="${hot ? '#ef4444' : '#facc15'}"/>
    <circle cx="26" cy="5" r="1.4" fill="#ffffff"/>
    <!-- Cap -->
    <rect x="13" y="7" width="6" height="3" rx="1" fill="#475569" stroke="#0f172a" stroke-width="1.2"/>
    <!-- Body -->
    <circle cx="16" cy="19" r="10" fill="${hot ? '#991b1b' : '#1e293b'}" stroke="#0f172a" stroke-width="1.6"/>
    <!-- Specular shine -->
    <ellipse cx="12.5" cy="15" rx="2.5" ry="1.6" transform="rotate(-30 12.5 15)" fill="#94a3b8" opacity="0.65"/>
    <!-- Countdown digit -->
    <text x="16" y="23" text-anchor="middle" font-size="11" font-weight="800" fill="#fef08a" font-family="Segoe UI, sans-serif">${secs}</text>
  </svg>`,

  blast: `<svg class="bm-svg bm-blast-svg" viewBox="0 0 32 32" aria-hidden="true">
    <polygon points="16,1 20,10 30,8 23,16 31,24 20,22 16,31 12,22 1,24 9,16 2,8 12,10" fill="#f97316"/>
    <polygon points="16,5 19,12 26,11 21,16 26,22 19,20 16,27 13,20 6,22 11,16 6,11 13,12" fill="#facc15"/>
    <circle cx="16" cy="16" r="4.5" fill="#ffffff"/>
  </svg>`,

  enemyPatrol: `<svg class="bm-svg bm-enemy-svg" viewBox="0 0 32 32" aria-hidden="true">
    <!-- Classic Ballom orange balloon monster -->
    <ellipse cx="16" cy="15" rx="10.5" ry="9.5" fill="#f97316" stroke="#7c2d12" stroke-width="1.6"/>
    <ellipse cx="12" cy="11" rx="2.5" ry="1.5" fill="#fed7aa" opacity="0.7"/>
    <circle cx="12.5" cy="14" r="2.2" fill="#ffffff"/>
    <circle cx="19.5" cy="14" r="2.2" fill="#ffffff"/>
    <circle cx="13" cy="14.3" r="1.1" fill="#0f172a"/>
    <circle cx="19" cy="14.3" r="1.1" fill="#0f172a"/>
    <path d="M12 19 Q16 22 20 19" fill="none" stroke="#7c2d12" stroke-width="1.6" stroke-linecap="round"/>
    <path d="M11 24.5 L13 28 M16 25 L16 28.5 M21 24.5 L19 28" stroke="#7c2d12" stroke-width="1.6" stroke-linecap="round"/>
  </svg>`,

  enemyHunter: `<svg class="bm-svg bm-enemy-svg" viewBox="0 0 32 32" aria-hidden="true">
    <!-- Fast crimson hunter enemy -->
    <path d="M6 22 Q6 7 16 6 Q26 7 26 22 L23 27 L19 24 L16 27 L13 24 L9 27 Z" fill="#e11d48" stroke="#881337" stroke-width="1.6"/>
    <polygon points="10,12 15,14.5 10,15.5" fill="#fef08a"/>
    <polygon points="22,12 17,14.5 22,15.5" fill="#fef08a"/>
    <rect x="12" y="19" width="8" height="2.4" rx="1" fill="#ffffff"/>
  </svg>`,

  softBlock: `<svg class="bm-svg" viewBox="0 0 32 32" aria-hidden="true">
    <rect x="1.5" y="1.5" width="29" height="29" rx="3" fill="#d97706" stroke="#78350f" stroke-width="1.6"/>
    <rect x="3" y="3" width="26" height="7" fill="#f59e0b"/>
    <rect x="3" y="12" width="12" height="8" fill="#fbbf24"/>
    <rect x="17" y="12" width="12" height="8" fill="#f59e0b"/>
    <rect x="3" y="22" width="17" height="7" fill="#f59e0b"/>
    <rect x="22" y="22" width="7" height="7" fill="#fbbf24"/>
  </svg>`,

  wallBlock: `<svg class="bm-svg" viewBox="0 0 32 32" aria-hidden="true">
    <rect x="1" y="1" width="30" height="30" rx="2.5" fill="#475569" stroke="#1e293b" stroke-width="1.5"/>
    <path d="M2 30 L2 2 L30 2" fill="none" stroke="#94a3b8" stroke-width="2"/>
    <path d="M30 2 L30 30 L2 30" fill="none" stroke="#1e293b" stroke-width="2"/>
    <rect x="7" y="7" width="18" height="18" rx="2" fill="#334155"/>
  </svg>`,

  powerup: {
    bomb: `<svg class="bm-svg bm-pu-svg" viewBox="0 0 32 32" aria-hidden="true">
      <rect x="2" y="2" width="28" height="28" rx="6" fill="#0284c7" stroke="#0c4a6e" stroke-width="1.5"/>
      <circle cx="15" cy="18" r="7" fill="#0f172a"/>
      <circle cx="23" cy="9" r="3" fill="#fde047"/>
      <text x="23" y="26" text-anchor="middle" font-size="11" font-weight="900" fill="#ffffff">+</text>
    </svg>`,
    range: `<svg class="bm-svg bm-pu-svg" viewBox="0 0 32 32" aria-hidden="true">
      <rect x="2" y="2" width="28" height="28" rx="6" fill="#ea580c" stroke="#7c2d12" stroke-width="1.5"/>
      <path d="M16 6 C21 12 22 17 19 22 C17 25 13 25 11 21 C9 17 12 12 16 6 Z" fill="#fef08a"/>
      <circle cx="16" cy="19" r="3.5" fill="#ffffff"/>
    </svg>`,
    speed: `<svg class="bm-svg bm-pu-svg" viewBox="0 0 32 32" aria-hidden="true">
      <rect x="2" y="2" width="28" height="28" rx="6" fill="#16a34a" stroke="#14532d" stroke-width="1.5"/>
      <polygon points="18,5 9,18 16,18 14,27 23,14 16,14" fill="#fef08a"/>
    </svg>`,
    exitOpen: `<svg class="bm-svg bm-pu-svg" viewBox="0 0 32 32" aria-hidden="true">
      <rect x="3" y="3" width="26" height="26" rx="5" fill="#10b981" stroke="#064e3b" stroke-width="1.8"/>
      <rect x="8" y="7" width="16" height="18" rx="3" fill="#ecfdf5"/>
      <circle cx="20" cy="16" r="2" fill="#059669"/>
    </svg>`,
    exitLocked: `<svg class="bm-svg" viewBox="0 0 32 32" aria-hidden="true">
      <rect x="3" y="3" width="26" height="26" rx="5" fill="#cbd5e1" stroke="#64748b" stroke-width="1.6"/>
      <rect x="10" y="14" width="12" height="10" rx="2" fill="#475569"/>
      <path d="M12 14 V11 A4 4 0 0 1 20 11 V14" fill="none" stroke="#475569" stroke-width="2.2"/>
    </svg>`
  }
};
