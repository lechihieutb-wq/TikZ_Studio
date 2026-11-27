export interface ColorOption {
  label: string;
  tikz: string;
  hex: string;
}

export const TIKZ_PALETTE: ColorOption[] = [
  { label: 'Đen mực', tikz: 'black', hex: '#0f172a' },
  { label: 'Xanh dương', tikz: 'blue', hex: '#2563eb' },
  { label: 'Đỏ', tikz: 'red', hex: '#dc2626' },
  { label: 'Xanh ngọc', tikz: 'teal', hex: '#0d9488' },
  { label: 'Xanh lá', tikz: 'green!60!black', hex: '#059669' },
  { label: 'Cam', tikz: 'orange', hex: '#ea580c' },
  { label: 'Tím', tikz: 'violet', hex: '#7c3aed' },
  { label: 'Xám', tikz: 'gray', hex: '#64748b' },
];

const TIKZ_TO_HEX: Record<string, string> = {
  black: '#0f172a',
  white: '#ffffff',
  blue: '#2563eb',
  red: '#dc2626',
  teal: '#0d9488',
  cyan: '#0891b2',
  green: '#16a34a',
  emerald: '#059669',
  'green!60!black': '#059669',
  'blue!70!black': '#1d4ed8',
  'red!70!black': '#b91c1c',
  orange: '#ea580c',
  amber: '#d97706',
  yellow: '#ca8a04',
  purple: '#7c3aed',
  violet: '#7c3aed',
  magenta: '#db2777',
  pink: '#ec4899',
  brown: '#92400e',
  gray: '#64748b',
  darkgray: '#334155',
  lightgray: '#94a3b8',
};

export function tikzColorToHex(rawColor?: string, fallback = '#0f172a'): string {
  if (!rawColor) return fallback;
  const cleaned = rawColor.trim().toLowerCase();
  if (cleaned.startsWith('#') && (cleaned.length === 4 || cleaned.length === 7)) {
    return cleaned;
  }
  if (TIKZ_TO_HEX[cleaned]) {
    return TIKZ_TO_HEX[cleaned];
  }
  // Handle tint like blue!15 or red!20!white
  const baseName = cleaned.split('!')[0]?.trim();
  if (baseName && TIKZ_TO_HEX[baseName]) {
    return TIKZ_TO_HEX[baseName];
  }
  return fallback;
}

export function hexToTikzColor(hex?: string, tint?: string): string {
  if (!hex) return tint ? `blue!${tint}` : 'black';
  const normalized = hex.trim().toLowerCase();
  if (normalized === '#ffffff' || normalized === '#fff') {
    return tint ? `white!${tint}` : 'white';
  }
  const matched = TIKZ_PALETTE.find((c) => c.hex.toLowerCase() === normalized);
  const base = matched ? matched.tikz : 'blue';
  if (tint) {
    const cleanBase = base.includes('!') ? base.split('!')[0] : base;
    return `${cleanBase}!${tint}`;
  }
  return base;
}
