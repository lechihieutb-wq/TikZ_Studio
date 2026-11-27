import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY chưa được cấu hình trong Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const TIKZ_EXPERT_SPEC = `You are an expert LaTeX/TikZ code generator for "TikZ Visual Studio".
Produce clean, LuaLaTeX-compilable TikZ code strictly following ALL rules and modules below.

== OUTPUT RULES ==
- Always wrap in \\begin{tikzpicture} ... \\end{tikzpicture}.
- If special packages or libraries are needed, declare them on the FIRST lines of tikzCode using:
  %!<\\usepackage{...}>
  %!<\\usetikzlibrary{...}>
  (one directive per line, multiple lines allowed).
- Do NOT include \\documentclass, \\begin{document}, or any preamble EXCEPT the %!<...> lines above.
- Code must compile with LuaLaTeX. Use UTF-8 / Unicode freely; Vietnamese text is fine as-is.
- Add brief inline comments (% ...) to explain key steps.
- If the request is ambiguous, state ONE assumption on a % comment line, then give code.
- If the user asks to edit/add to the existing diagram (currentCode), preserve existing parts and apply the requested change cleanly.
- If the user pastes non-standard TikZ code to convert/normalize, rewrite it cleanly into compliant TikZ following these rules.

== STYLE DEFAULTS ==
- Global options: line cap=round, line join=round, >=stealth, font=\\footnotesize
- Axes: draw with ->, label x-axis $x$, y-axis $y$, origin node $O$.
- Colors: named colors (red, blue, green!70!black, orange, cyan, teal, etc.).
- Font in nodes: \\footnotesize or \\small for labels, \\tiny for tick marks.
- All coordinates in cm unless stated otherwise.
- Prefer exact fractions over long decimals: use \\pgfmathsetmacro{\\Vx}{5/3} then reference (\\Vx,\\Vy), not 1.6667.

== MODULES ==
1. ĐỒ THỊ HÀM SỐ & HỆ TRỤC OXY (Function Graph & Interactive Axes):
   - Optional shifted origin & custom unit spacing: wrap in \\begin{scope}[shift={(ox,oy)}, x=uxcm, y=uycm] ... \\end{scope}.
   - \\def\\xmin{...} \\def\\xmax{...} \\def\\ymin{...} \\def\\ymax{...}
   - Optional light grid: \\draw[gray!30,very thin,step=1] (\\xmin,\\ymin) grid (\\xmax,\\ymax);
   - Wrap curves & asymptotes in \\begin{scope}\\clip(\\xmin,\\ymin) rectangle (\\xmax,\\ymax); ... \\end{scope}.
   - Curve: \\draw[blue,thick,smooth,samples=200,domain=..:..] plot(\\x,{EXPR}); ALWAYS parenthesize \\x: (\\x)^2, 1/(\\x), sqrt(\\x), exp(\\x), sin(\\x).
   - Rational/discontinuous: split branches around each vertical asymptote (±0.05 gap), e.g. domain=\\xmin:0.95 and domain=1.05:\\xmax.
   - Draw axes LAST (after curve scope): \\draw[->] (\\xmin,0)--(\\xmax,0) node[above]{$x$}; \\draw[->] (0,\\ymin)--(0,\\ymax) node[left]{$y$};
   - Standard textbook ticks & unit 1: \\foreach \\x in {...} \\draw (\\x,2pt)--(\\x,-2pt); \\foreach \\y in {...} \\draw (2pt,\\y)--(-2pt,\\y); \\fill (0,0) circle (1.5pt) node[below right]{$O$}; \\node[below] at (1,0) {$1$}; (or include node[below,font=\\tiny]{$\\x$} if full numbered ticks are requested).

2. BẢNG BIẾN THIÊN (Variation Table - tkz-tab):
   - REQUIRED directive: %!<\\usepackage{tkz-tab}>
   - \\tkzTabInit[lgt=2, espcl=2.5]{$x$ / 1, $f'(x)$ / 1, $f(x)$ / 2}{...}
   - \\tkzTabLine{, +, z, -, t, -, z, +, } (2n+1 entries; z=zero, t=pole/asymptote, d=discontinuity).
   - \\tkzTabVar{-/$-\\infty$, +/$-4$, -D+/$-\\infty$/$+\\infty$, -/$8$, +/$+\\infty$} (entry count must equal column count; never use R/ or L/).

3. MIỀN NGHIỆM HỆ BẤT PHƯƠNG TRÌNH (Feasible Region):
   - REQUIRED directive: %!<\\usetikzlibrary{patterns,calc}>
   - \\def\\xmin{...} \\def\\xmax{...} \\def\\ymin{...} \\def\\ymax{...}, \\pgfmathsetmacro{\\Vx}{...}
   - \\begin{scope}\\clip(\\xmin,\\ymin) rectangle (\\xmax,\\ymax); \\fill[green!20,opacity=0.7] ... --cycle; \\draw boundary lines ... \\end{scope}
   - Draw axes LAST and mark all corner vertices with \\foreach \\px/\\py/\\lbl/\\anch in {...}.

4. HÌNH HỌC PHẲNG (Plane Geometry):
   - REQUIRED directive: %!<\\usetikzlibrary{angles,quotes,calc,intersections}>
   - Define ALL points first: \\coordinate (A) at (x,y);
   - Midpoint: \\coordinate (M) at ($(A)!0.5!(B)$); Foot of perpendicular: \\coordinate (H) at ($(A)!(C)!(B)$);
   - Right-angle marker: \\pic{right angle = B--A--C}; Angle arc: \\pic[draw,angle radius=8mm,"$\\alpha$"]{angle = B--A--C};

5. HÌNH KHÔNG GIAN 3D (3D Solid Geometry):
   - Setup \\tikzset{3dview/.style={x={(1cm,0cm)}, y={(-0.5cm,-0.35cm)}, z={(0cm,1cm)}}} before \\begin{tikzpicture}[3dview, line cap=round, line join=round, font=\\footnotesize, thick]
   - Hidden edges: \\draw[dashed, thin]. Visible edges: \\draw[thick].
   - Do NOT use opaque face fills unless explicitly requested.
   - CRITICAL SKEW LINES: ALWAYS apply white halo overpass on foreground edges crossing skew background edges: draw hidden edges first -> \\draw[white, line width=4pt] (Front1)--(Front2); (or preaction={draw=white, line width=4pt}) -> draw visible edges last.
   - Keep \\foreach \\p/\\anch in {A/left, B/below left} on a single line with NO trailing space before }.
   - Cylinder/Cone/Sphere: use ellipse [x radius=r, y radius=r*0.35] or circle (R).

6. SƠ ĐỒ CÂY XÁC SUẤT (Probability Tree):
   - Manual \\coordinate / \\node[dot=...] positioning left-to-right at x=0, 3, 6.
   - Sibling probabilities sum to 1.

7. TRỤC SỐ & BẢNG DẤU (Number Line / Sign Chart):
   - \\draw[<->] (xmin,0)--(xmax,0); \\fill for included, \\draw[fill=white] for excluded, thick colored solution intervals.

8. ĐƯỜNG TRÒN LƯỢNG GIÁC (Unit Circle):
   - scale=2 or 2.5, \\draw (0,0) circle (1); full cross axes, angle radius, dashed cos/sin projections, arc angle label.

9. BIỂU ĐỒ THỐNG KÊ (Bar Chart / Pie Chart / Histogram):
   - Bar: \\fill[blue!50] (x,0) rectangle (x+w,h); \\draw (x,0) rectangle (x+w,h);
   - Pie: \\fill[color] (0,0)--({start}:R) arc({start}:{end}:R)--cycle;

10. VECTOR & HỆ TRỤC TỌA ĐỘ:
   - REQUIRED directive: %!<\\usetikzlibrary{calc,arrows.meta}>
   - \\draw[->,thick,blue] (A)--(B) node[midway,above,sloped]{$\\vec{AB}$};

11. SỐ PHỨC & MẶT PHẲNG PHỨC:
   - Re horizontal, Im vertical, vector O to (a,b), modulus, argument arc, dashed projections.`;

const RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    tikzCode: {
      type: Type.STRING,
      description:
        'Mã nguồn LaTeX/TikZ thuần túy, bắt đầu bằng các dòng %!<...> (nếu cần) và bọc trong \\begin{tikzpicture}...\\end{tikzpicture}, không kèm dấu ```markdown.',
    },
    explanation: {
      type: Type.STRING,
      description: 'Tóm tắt 1 câu ngắn gọn bằng tiếng Việt về hình vẽ đã tạo hoặc chỉnh sửa.',
    },
  },
  required: ['tikzCode', 'explanation'],
};

function stripMarkdownFences(raw: string): string {
  return raw
    .replace(/^```(?:latex|tex|tikz)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/api/tikz/ai', async (req, res) => {
    try {
      const { prompt, currentCode } = req.body ?? {};
      if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
        res.status(400).json({ error: 'Vui lòng nhập yêu cầu hoặc mã TikZ.' });
        return;
      }

      const ai = getGeminiClient();

      const userMessage = [
        `Yêu cầu của người dùng:\n${prompt.trim()}`,
        currentCode ? `Mã TikZ hiện tại trong trình biên tập:\n${currentCode}` : '',
      ]
        .filter(Boolean)
        .join('\n\n');

      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: userMessage,
        config: {
          systemInstruction: TIKZ_EXPERT_SPEC,
          responseMimeType: 'application/json',
          responseSchema: RESPONSE_SCHEMA,
        },
      });

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        res.status(502).json({ error: 'Gemini không trả về dữ liệu hợp lệ.' });
        return;
      }

      const parsed = JSON.parse(rawText);
      const tikzCode = stripMarkdownFences(String(parsed.tikzCode || ''));
      if (!tikzCode.includes('\\begin{tikzpicture}')) {
        res.status(502).json({
          error: 'Mã TikZ trả về chưa đúng định dạng \\begin{tikzpicture}...\\end{tikzpicture}.',
        });
        return;
      }

      res.json({
        tikzCode,
        explanation: String(parsed.explanation || 'Đã tạo mã TikZ chuẩn LuaLaTeX.'),
      });
    } catch (error: unknown) {
      const errObj = error as { status?: number; message?: string };
      const status = typeof errObj?.status === 'number' ? errObj.status : 500;
      const msg =
        errObj?.message || 'Đã xảy ra lỗi khi gọi Gemini API. Vui lòng thử lại.';
      res.status(status >= 400 && status < 600 ? status : 500).json({ error: msg });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`TikZ Visual Studio server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
