export type VarEnv = Record<string, number>;

/**
 * Safely evaluates a TikZ / pgfmath arithmetic expression with a variable map.
 * Supports +, -, *, /, ^, parentheses, pi, e, sin/cos/tan (degrees by default, or `r` suffix for radians),
 * sqrt, abs, exp, ln, log10, min, max, round, floor, ceil.
 */
export function evalTikzMath(
  exprRaw: string,
  env: VarEnv = {},
  radiansByDefault = false
): number {
  let expr = exprRaw.trim();
  if (!expr) return NaN;

  // Strip surrounding braces if any
  if (expr.startsWith('{') && expr.endsWith('}')) {
    expr = expr.slice(1, -1).trim();
  }

  // Strip common TikZ units (cm = 1, mm = 0.1, pt = 1/28.45)
  expr = expr
    .replace(/(\d+(?:\.\d+)?)\s*cm/gi, '($1)')
    .replace(/(\d+(?:\.\d+)?)\s*mm/gi, '($1*0.1)')
    .replace(/(\d+(?:\.\d+)?)\s*pt/gi, '($1*0.03514)');

  // Replace \varName or plain varName with values from env (longest names first)
  const varKeys = Object.keys(env).sort((a, b) => b.length - a.length);
  for (const key of varKeys) {
    const val = env[key];
    if (!Number.isFinite(val)) continue;
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const prefixBoundary = /^[A-Za-z_]/.test(key) ? '(?<![A-Za-z0-9_\\\\])' : '';
    const regex = new RegExp(`${prefixBoundary}${escaped}(?![A-Za-z0-9_])`, 'g');
    expr = expr.replace(regex, `(${val})`);
  }

  // Replace TikZ radian marker e.g. (\x r), ((1.5) r), or (2*pi r) -> rad(...)
  let prevExpr = '';
  while (prevExpr !== expr) {
    prevExpr = expr;
    expr = expr.replace(
      /\b(sin|cos|tan|cot)\s*\(([^()]*(?:\([^()]*\)[^()]*)*?)\s+r\)/gi,
      (_m, fn, arg) => `${fn.toLowerCase()}r(${arg})`
    );
  }

  // Convert ^ to ** for exponentiation.
  // JS forbids unary +/- immediately before ** (SyntaxError on `-x**3`),
  // so rewrite `-x^3` / `+x^2` into `-(x**3)` / `+(x**2)`.
  expr = expr.replace(
    /(^|[^A-Za-z0-9_)\]])([+\-])\s*([A-Za-z_][A-Za-z0-9_]*|\([^()]*\))\s*\^\s*(\([^()]*\)|[A-Za-z_][A-Za-z0-9_]*|\d+(?:\.\d+)?)/g,
    '$1$2($3**$4)'
  );
  expr = expr.replace(/\^/g, '**');

  // Allowed identifiers check before evaluating
  const scope: Record<string, unknown> = {
    pi: Math.PI,
    PI: Math.PI,
    e: Math.E,
    sin: (v: number) => Math.sin(radiansByDefault ? v : (v * Math.PI) / 180),
    cos: (v: number) => Math.cos(radiansByDefault ? v : (v * Math.PI) / 180),
    tan: (v: number) => Math.tan(radiansByDefault ? v : (v * Math.PI) / 180),
    cot: (v: number) => 1 / Math.tan(radiansByDefault ? v : (v * Math.PI) / 180),
    sinr: (rad: number) => Math.sin(rad),
    cosr: (rad: number) => Math.cos(rad),
    tanr: (rad: number) => Math.tan(rad),
    cotr: (rad: number) => 1 / Math.tan(rad),
    asin: (v: number) => Math.asin(v),
    acos: (v: number) => Math.acos(v),
    atan: (v: number) => Math.atan(v),
    sqrt: Math.sqrt,
    abs: Math.abs,
    exp: Math.exp,
    ln: Math.log,
    log: Math.log,
    log10: Math.log10,
    min: Math.min,
    max: Math.max,
    round: Math.round,
    floor: Math.floor,
    ceil: Math.ceil,
  };

  // Strip safe tokens and verify nothing unexpected remains
  const stripped = expr
    .replace(
      /\b(pi|PI|e|sinr|cosr|tanr|cotr|sin|cos|tan|cot|asin|acos|atan|sqrt|abs|exp|ln|log10|log|min|max|round|floor|ceil)\b/g,
      ''
    )
    .replace(/[0-9+\-*/().,\s]/g, '');

  if (stripped.length > 0) {
    return NaN;
  }

  try {
    const argNames = Object.keys(scope);
    const argValues = Object.values(scope);
    const fn = new Function(...argNames, `"use strict"; return (${expr});`);
    const res = fn(...argValues);
    return typeof res === 'number' && Number.isFinite(res) ? res : NaN;
  } catch {
    return NaN;
  }
}

/**
 * Expands TikZ foreach list items including `a,b,...,c` numeric progressions.
 */
export function expandForeachItems(rawList: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < rawList.length; i++) {
    const item = rawList[i].trim();
    if (item === '...' && i >= 1 && i + 1 < rawList.length) {
      const endVal = parseFloat(rawList[i + 1]);
      const startVal = parseFloat(out[out.length - 1]);
      const prevVal = out.length >= 2 ? parseFloat(out[out.length - 2]) : NaN;
      const step =
        !Number.isNaN(prevVal) && !Number.isNaN(startVal)
          ? startVal - prevVal
          : startVal <= endVal
          ? 1
          : -1;

      if (!Number.isNaN(startVal) && !Number.isNaN(endVal) && Math.abs(step) > 1e-6) {
        let cur = startVal + step;
        let guard = 0;
        while (
          guard++ < 100 &&
          ((step > 0 && cur <= endVal + 1e-6) || (step < 0 && cur >= endVal - 1e-6))
        ) {
          out.push(String(Math.round(cur * 1000) / 1000));
          cur += step;
        }
        i++; // skip endVal since we included it
        continue;
      }
    }
    out.push(item);
  }
  return out;
}
