import { LabelFontFamily, TikzLabel } from '../types/tikz';

export interface LabelFontFamilyDef {
  id: LabelFontFamily;
  label: string;
  shortLabel: string;
  cssFamily: string;
  defaultItalic: boolean;
  tikzCmd: string;
}

export const LABEL_FONT_FAMILIES: LabelFontFamilyDef[] = [
  {
    id: 'math',
    label: 'Toán học (Serif nghiêng)',
    shortLabel: 'Toán học',
    cssFamily: "Georgia, 'Times New Roman', serif",
    defaultItalic: true,
    tikzCmd: '',
  },
  {
    id: 'serif',
    label: 'Serif (Times / Georgia)',
    shortLabel: 'Serif',
    cssFamily: "'Times New Roman', Georgia, serif",
    defaultItalic: false,
    tikzCmd: '\\rmfamily',
  },
  {
    id: 'sans',
    label: 'Sans-serif (Không chân)',
    shortLabel: 'Sans',
    cssFamily: "'Plus Jakarta Sans', Arial, sans-serif",
    defaultItalic: false,
    tikzCmd: '\\sffamily',
  },
  {
    id: 'mono',
    label: 'Monospace (Chữ đều)',
    shortLabel: 'Mono',
    cssFamily: "'JetBrains Mono', Consolas, monospace",
    defaultItalic: false,
    tikzCmd: '\\ttfamily',
  },
];

export interface LabelFontSizeDef {
  px: number;
  label: string;
  tikzCmd: string;
}

export const LABEL_FONT_SIZES: LabelFontSizeDef[] = [
  { px: 11, label: '11 px (tiny)', tikzCmd: '\\tiny' },
  { px: 12, label: '12 px (scriptsize)', tikzCmd: '\\scriptsize' },
  { px: 13, label: '13 px (footnotesize)', tikzCmd: '\\footnotesize' },
  { px: 14, label: '14 px (small)', tikzCmd: '\\small' },
  { px: 16, label: '16 px (chuẩn)', tikzCmd: '\\normalsize' },
  { px: 19, label: '19 px (large)', tikzCmd: '\\large' },
  { px: 22, label: '22 px (Large)', tikzCmd: '\\Large' },
  { px: 26, label: '26 px (LARGE)', tikzCmd: '\\LARGE' },
  { px: 30, label: '30 px (huge)', tikzCmd: '\\huge' },
];

export interface MathSymbolItem {
  display: string;
  latex: string;
  title: string;
}

export const COMMON_MATH_SYMBOLS: MathSymbolItem[] = [
  { display: '°', latex: '^\\circ', title: 'Độ (góc)' },
  { display: 'α', latex: '\\alpha', title: 'Alpha' },
  { display: 'β', latex: '\\beta', title: 'Beta' },
  { display: 'γ', latex: '\\gamma', title: 'Gamma' },
  { display: 'θ', latex: '\\theta', title: 'Theta' },
  { display: 'φ', latex: '\\varphi', title: 'Phi' },
  { display: 'π', latex: '\\pi', title: 'Số Pi' },
  { display: 'Δ', latex: '\\Delta', title: 'Delta / Tam giác' },
  { display: '∞', latex: '\\infty', title: 'Vô cực' },
  { display: '√', latex: '\\sqrt{x}', title: 'Căn bậc hai' },
  { display: 'a/b', latex: '\\frac{a}{b}', title: 'Phân số' },
  { display: 'x²', latex: '^{2}', title: 'Bình phương / Số mũ' },
  { display: 'xₙ', latex: '_{n}', title: 'Chỉ số dưới' },
  { display: 'a⃗', latex: '\\vec{a}', title: 'Véc-tơ' },
  { display: '∠', latex: '\\angle ', title: 'Góc' },
  { display: '⊥', latex: '\\perp ', title: 'Vuông góc' },
  { display: '∥', latex: '\\parallel ', title: 'Song song' },
  { display: '△', latex: '\\triangle ', title: 'Tam giác' },
  { display: '±', latex: '\\pm ', title: 'Cộng trừ' },
  { display: '×', latex: '\\times ', title: 'Nhân' },
  { display: '·', latex: '\\cdot ', title: 'Chấm nhân' },
  { display: '≤', latex: '\\le ', title: 'Nhỏ hơn hoặc bằng' },
  { display: '≥', latex: '\\ge ', title: 'Lớn hơn hoặc bằng' },
  { display: '≠', latex: '\\ne ', title: 'Khác' },
  { display: '≈', latex: '\\approx ', title: 'Xấp xỉ' },
  { display: '∈', latex: '\\in ', title: 'Thuộc' },
  { display: '⇒', latex: '\\Rightarrow ', title: 'Suy ra' },
  { display: '⇔', latex: '\\Leftrightarrow ', title: 'Tương đương' },
];

export function resolveLabelTypography(lbl: Pick<TikzLabel, 'fontFamily' | 'fontSize' | 'fontWeight' | 'fontStyle'>): {
  fontFamilyCss: string;
  fontSize: number;
  fontWeight: 'normal' | 'bold';
  fontStyle: 'normal' | 'italic';
} {
  const familyKey: LabelFontFamily = lbl.fontFamily || 'math';
  const def = LABEL_FONT_FAMILIES.find((f) => f.id === familyKey) || LABEL_FONT_FAMILIES[0];
  const fontSize = lbl.fontSize && lbl.fontSize >= 8 && lbl.fontSize <= 48 ? lbl.fontSize : 16;
  const fontWeight = lbl.fontWeight === 'bold' ? 'bold' : 'normal';
  const fontStyle = lbl.fontStyle
    ? lbl.fontStyle
    : def.defaultItalic
    ? 'italic'
    : 'normal';

  return {
    fontFamilyCss: def.cssFamily,
    fontSize,
    fontWeight,
    fontStyle,
  };
}

export function buildTikzFontOption(
  lbl: Pick<TikzLabel, 'fontFamily' | 'fontSize' | 'fontWeight' | 'fontStyle'>
): string | null {
  const parts: string[] = [];
  if (lbl.fontSize && lbl.fontSize !== 16) {
    let nearest = LABEL_FONT_SIZES[4];
    let bestDiff = Infinity;
    for (const s of LABEL_FONT_SIZES) {
      const diff = Math.abs(s.px - lbl.fontSize);
      if (diff < bestDiff) {
        bestDiff = diff;
        nearest = s;
      }
    }
    if (nearest.tikzCmd && nearest.tikzCmd !== '\\normalsize') {
      parts.push(nearest.tikzCmd);
    }
  }
  const fam = LABEL_FONT_FAMILIES.find((f) => f.id === lbl.fontFamily);
  if (fam && fam.tikzCmd) {
    parts.push(fam.tikzCmd);
  }
  if (lbl.fontWeight === 'bold') {
    parts.push('\\bfseries');
  }
  if (lbl.fontStyle === 'italic' && lbl.fontFamily && lbl.fontFamily !== 'math') {
    parts.push('\\itshape');
  } else if (lbl.fontStyle === 'normal' && (!lbl.fontFamily || lbl.fontFamily === 'math')) {
    parts.push('\\upshape');
  }
  if (parts.length === 0) return null;
  return `font=${parts.join('')}`;
}

export function parseTikzFontOption(
  optsStr: string
): Pick<TikzLabel, 'fontFamily' | 'fontSize' | 'fontWeight' | 'fontStyle'> {
  const m = optsStr.match(/\bfont\s*=\s*([^,\]]+)/);
  if (!m) return {};
  const raw = m[1].trim();
  const out: Pick<TikzLabel, 'fontFamily' | 'fontSize' | 'fontWeight' | 'fontStyle'> = {};

  if (/\\tiny\b/.test(raw)) out.fontSize = 11;
  else if (/\\scriptsize\b/.test(raw)) out.fontSize = 12;
  else if (/\\footnotesize\b/.test(raw)) out.fontSize = 13;
  else if (/\\small\b/.test(raw)) out.fontSize = 14;
  else if (/\\normalsize\b/.test(raw)) out.fontSize = 16;
  else if (/\\large\b/.test(raw)) out.fontSize = 19;
  else if (/\\Large\b/.test(raw)) out.fontSize = 22;
  else if (/\\LARGE\b/.test(raw)) out.fontSize = 26;
  else if (/\\huge\b/i.test(raw)) out.fontSize = 30;

  if (/\\sffamily\b/.test(raw)) out.fontFamily = 'sans';
  else if (/\\ttfamily\b/.test(raw)) out.fontFamily = 'mono';
  else if (/\\rmfamily\b/.test(raw)) out.fontFamily = 'serif';

  if (/\\bfseries\b/.test(raw)) out.fontWeight = 'bold';
  if (/\\itshape\b/.test(raw)) out.fontStyle = 'italic';
  else if (/\\upshape\b/.test(raw)) out.fontStyle = 'normal';

  return out;
}

/**
 * Inserts a LaTeX math symbol token into an input value at the current selection/caret,
 * keeping `$ ... $` delimiters neat when typing formulas.
 */
export function insertMathSymbolInText(
  currentText: string,
  latexToken: string,
  selStart?: number | null,
  selEnd?: number | null
): { nextText: string; nextCursor: number } {
  const trimmed = currentText.trim();
  if (!trimmed) {
    const nextText = `$${latexToken}$`;
    return { nextText, nextCursor: nextText.length - 1 };
  }

  let start = selStart ?? currentText.length;
  let end = selEnd ?? currentText.length;

  // If caret is at the very end right after a closing '$', step inside before '$'
  if (
    start === end &&
    start === currentText.length &&
    currentText.startsWith('$') &&
    currentText.endsWith('$') &&
    currentText.length >= 2
  ) {
    start = currentText.length - 1;
    end = currentText.length - 1;
  }

  const nextText = currentText.slice(0, start) + latexToken + currentText.slice(end);
  return {
    nextText,
    nextCursor: start + latexToken.length,
  };
}
