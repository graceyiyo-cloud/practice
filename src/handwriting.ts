/**
 * On-device handwriting recognition for single lowercase letters (a–z).
 *
 * Works fully offline with no model download: each letter has a few
 * hand-made stroke templates drawn on 四線格 (four-line writing paper), and
 * a written letter is matched against them with a point-cloud matcher in the
 * style of the $P recognizer (stroke order and direction don't matter).
 * The position on the four lines is used too, so tall letters (b, d, h, k, l),
 * letters below the baseline (g, j, p, q, y) and short ones can be told apart.
 *
 * Coordinates are in "line units": the four guide lines sit at y = 0, 1, 2, 3.
 * Short letters live between lines 1 and 2, the baseline is y = 2.
 *
 * When the child picks another candidate, that drawing is kept as a personal
 * sample (in localStorage), so the recognizer gets better for that hand.
 */

export type Point = { x: number; y: number };
export type Stroke = Point[];

type Template = {
  letter: string;
  cloud: Point[];
  top: number;
  bottom: number;
  personal?: boolean;
};

const CLOUD_SIZE = 40;
const PERSONAL_KEY = "little-words-handwriting-samples-v1";
const PERSONAL_PER_LETTER = 6;

// ---------- template drawing helpers ----------

const arc = (
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  from: number,
  to: number,
  steps = 18,
): Stroke =>
  Array.from({ length: steps + 1 }, (_, i) => {
    const a = ((from + ((to - from) * i) / steps) * Math.PI) / 180;
    return { x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a) };
  });

const line = (...xy: number[]): Stroke => {
  const out: Stroke = [];
  for (let i = 0; i + 1 < xy.length; i += 2) out.push({ x: xy[i], y: xy[i + 1] });
  return out;
};

const join = (...parts: Stroke[]): Stroke => parts.flat();
const dot = (x: number, y: number): Stroke => arc(x, y, 0.05, 0.05, 0, 360, 6);

// Angles are in screen degrees: 0 = right, 90 = down, 180 = left, 270 = up.
const bowl = (cx = 0.5) => arc(cx, 1.5, 0.45, 0.5, -20, -380);

const GLYPHS: Record<string, Stroke[][]> = {
  a: [
    [bowl(), line(0.95, 1, 0.95, 2)],
    [join(bowl(), line(0.95, 1.1, 0.95, 2))],
    [join(arc(0.5, 1.25, 0.4, 0.3, 200, 360), line(0.9, 1.25, 0.9, 2)), arc(0.5, 1.7, 0.4, 0.3, 0, -300)],
  ],
  b: [
    [line(0.05, 0, 0.05, 2), arc(0.5, 1.5, 0.45, 0.5, 180, 540)],
    [join(line(0.05, 0, 0.05, 2), arc(0.5, 1.5, 0.45, 0.5, 160, -160))],
  ],
  c: [[arc(0.55, 1.5, 0.45, 0.5, -40, -320)]],
  d: [
    [bowl(0.45), line(0.95, 0, 0.95, 2)],
    [join(bowl(0.45), line(0.95, 0, 0.95, 2))],
  ],
  e: [[join(line(0.08, 1.5, 0.95, 1.5), arc(0.5, 1.5, 0.45, 0.5, 0, -315))]],
  f: [
    [join(arc(0.8, 0.45, 0.35, 0.4, -30, -180), line(0.45, 0.45, 0.45, 2)), line(0.1, 1, 0.9, 1)],
    [join(arc(0.75, 0.35, 0.3, 0.3, -20, -180), line(0.45, 0.35, 0.45, 2)), line(0.15, 1.05, 0.85, 1.05)],
  ],
  g: [
    [bowl(), join(line(0.95, 1, 0.95, 2.55), arc(0.55, 2.55, 0.4, 0.4, 0, 160))],
    [join(bowl(), line(0.95, 1, 0.95, 2.6), arc(0.55, 2.6, 0.4, 0.35, 0, 170))],
  ],
  h: [
    [line(0.05, 0, 0.05, 2), join(arc(0.5, 1.45, 0.45, 0.45, 180, 360), line(0.95, 1.45, 0.95, 2))],
    [join(line(0.05, 0, 0.05, 2), arc(0.5, 1.5, 0.45, 0.5, 180, 360), line(0.95, 1.5, 0.95, 2))],
  ],
  i: [
    [line(0.5, 1, 0.5, 2), dot(0.5, 0.5)],
    [line(0.5, 1, 0.5, 2), dot(0.5, 0.65)],
  ],
  j: [
    [join(line(0.65, 1, 0.65, 2.6), arc(0.3, 2.6, 0.35, 0.35, 0, 160)), dot(0.65, 0.55)],
    [line(0.6, 1, 0.6, 2.9), dot(0.6, 0.55)],
  ],
  k: [
    [line(0.05, 0, 0.05, 2), line(0.9, 1, 0.05, 1.55), line(0.35, 1.35, 0.95, 2)],
    [line(0.05, 0, 0.05, 2), line(0.9, 1, 0.05, 1.5, 0.95, 2)],
  ],
  l: [
    [line(0.5, 0, 0.5, 2)],
    [join(line(0.45, 0, 0.45, 1.75), arc(0.7, 1.75, 0.25, 0.25, 180, 90))],
  ],
  m: [
    [
      line(0.05, 1, 0.05, 2),
      join(arc(0.3, 1.4, 0.25, 0.4, 180, 360), line(0.55, 1.4, 0.55, 2)),
      join(arc(0.8, 1.4, 0.25, 0.4, 180, 360), line(1.05, 1.4, 1.05, 2)),
    ],
    [
      join(
        line(0.05, 2, 0.05, 1),
        line(0.05, 1.45),
        arc(0.3, 1.4, 0.25, 0.4, 180, 360),
        line(0.55, 2, 0.55, 1.4),
        arc(0.8, 1.4, 0.25, 0.4, 180, 360),
        line(1.05, 2),
      ),
    ],
  ],
  n: [
    [line(0.05, 1, 0.05, 2), join(arc(0.5, 1.45, 0.45, 0.45, 180, 360), line(0.95, 1.45, 0.95, 2))],
    [join(line(0.05, 1, 0.05, 2, 0.05, 1.45), arc(0.5, 1.45, 0.45, 0.45, 180, 360), line(0.95, 2))],
  ],
  o: [
    [arc(0.5, 1.5, 0.45, 0.5, -90, -450)],
    [arc(0.5, 1.5, 0.45, 0.5, -90, 270)],
  ],
  p: [
    [line(0.05, 1, 0.05, 3), arc(0.5, 1.5, 0.45, 0.5, 180, 540)],
    [join(line(0.05, 3, 0.05, 1), arc(0.5, 1.5, 0.45, 0.5, 200, 520))],
  ],
  q: [
    [bowl(), line(0.95, 1, 0.95, 3)],
    [join(bowl(), line(0.95, 1, 0.95, 2.85), line(1.15, 2.65))],
  ],
  r: [
    [line(0.1, 1, 0.1, 2), arc(0.55, 1.45, 0.45, 0.45, 180, 300)],
    [join(line(0.1, 1, 0.1, 2, 0.1, 1.5), arc(0.55, 1.5, 0.45, 0.45, 180, 300))],
  ],
  s: [
    [join(arc(0.5, 1.25, 0.4, 0.25, -25, -270), arc(0.5, 1.75, 0.4, 0.25, -90, 155))],
  ],
  t: [
    [join(line(0.45, 0.35, 0.45, 1.8), arc(0.7, 1.8, 0.25, 0.2, 180, 60)), line(0.1, 1, 0.85, 1)],
    [line(0.45, 0.35, 0.45, 2), line(0.1, 1, 0.85, 1)],
  ],
  u: [
    [join(line(0.05, 1, 0.05, 1.55), arc(0.5, 1.55, 0.45, 0.45, 180, 0)), line(0.95, 1, 0.95, 2)],
    [join(line(0.05, 1, 0.05, 1.55), arc(0.5, 1.55, 0.45, 0.45, 180, 0), line(0.95, 1, 0.95, 2))],
    [join(line(0.05, 1, 0.05, 1.5), arc(0.5, 1.5, 0.45, 0.5, 180, 0), line(0.95, 1))],
  ],
  v: [[line(0, 1, 0.5, 2, 1, 1)]],
  w: [[line(0, 1, 0.3, 2, 0.6, 1.2, 0.9, 2, 1.2, 1)]],
  x: [
    [line(0.05, 1, 0.95, 2), line(0.95, 1, 0.05, 2)],
    [line(0.05, 1, 0.95, 2), line(0.05, 2, 0.95, 1)],
  ],
  y: [
    [line(0.05, 1, 0.5, 2), line(0.95, 1, 0.25, 3)],
    [line(0.05, 1, 0.5, 1.95, 0.95, 1, 0.25, 3)],
    [join(line(0.05, 1, 0.05, 1.5), arc(0.5, 1.5, 0.45, 0.45, 180, 0)), join(line(0.95, 1, 0.95, 2.6), arc(0.55, 2.6, 0.4, 0.35, 0, 170))],
  ],
  z: [[line(0.05, 1, 0.95, 1, 0.05, 2, 0.95, 2)]],
};

// ---------- point-cloud matching ----------

const pathLength = (points: Point[]) => {
  let d = 0;
  for (let i = 1; i < points.length; i += 1)
    d += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  return d;
};

/** Resample all strokes together to n points spread evenly along the ink. */
const resample = (strokes: Stroke[], n: number): Point[] => {
  const usable = strokes.filter((s) => s.length > 0);
  // A tap (dot) has no length: give it a tiny length so it still counts.
  const lengths = usable.map((s) => Math.max(pathLength(s), 0.04));
  const total = lengths.reduce((a, b) => a + b, 0);
  const out: Point[] = [];
  usable.forEach((stroke, si) => {
    const count = Math.max(1, Math.round((lengths[si] / total) * n));
    if (stroke.length === 1 || pathLength(stroke) === 0) {
      for (let k = 0; k < count; k += 1) out.push({ ...stroke[0] });
      return;
    }
    const step = pathLength(stroke) / Math.max(1, count - 1);
    let acc = 0;
    let prev = stroke[0];
    out.push({ ...prev });
    let added = 1;
    for (let i = 1; i < stroke.length && added < count; i += 1) {
      let cur = stroke[i];
      let d = Math.hypot(cur.x - prev.x, cur.y - prev.y);
      while (acc + d >= step && added < count) {
        const t = (step - acc) / d;
        const q = { x: prev.x + t * (cur.x - prev.x), y: prev.y + t * (cur.y - prev.y) };
        out.push(q);
        added += 1;
        prev = q;
        d = Math.hypot(cur.x - prev.x, cur.y - prev.y);
        acc = 0;
      }
      acc += d;
      prev = cur;
    }
    while (added < count) {
      out.push({ ...stroke[stroke.length - 1] });
      added += 1;
    }
  });
  // Round-off can leave one point too many or too few.
  while (out.length > n) out.splice(Math.floor(out.length / 2), 1);
  while (out.length < n) out.push({ ...out[out.length - 1] });
  return out;
};

/** Center on the centroid and scale by the larger side, keeping the shape. */
const normalize = (points: Point[]): Point[] => {
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y);
  const size = Math.max(
    Math.max(...xs) - Math.min(...xs),
    Math.max(...ys) - Math.min(...ys),
    0.15,
  );
  const cx = xs.reduce((a, b) => a + b, 0) / points.length,
    cy = ys.reduce((a, b) => a + b, 0) / points.length;
  return points.map((p) => ({ x: (p.x - cx) / size, y: (p.y - cy) / size }));
};

const cloudDistance = (a: Point[], b: Point[], start: number) => {
  const n = a.length;
  const matched = new Array<boolean>(n).fill(false);
  let sum = 0;
  let i = start;
  do {
    let min = Infinity,
      index = -1;
    for (let j = 0; j < n; j += 1) {
      if (matched[j]) continue;
      const d = Math.hypot(a[i].x - b[j].x, a[i].y - b[j].y);
      if (d < min) {
        min = d;
        index = j;
      }
    }
    matched[index] = true;
    const weight = 1 - ((i - start + n) % n) / n;
    sum += weight * min;
    i = (i + 1) % n;
  } while (i !== start);
  return sum;
};

const greedyMatch = (a: Point[], b: Point[]) => {
  const step = Math.floor(Math.sqrt(a.length));
  let best = Infinity;
  for (let i = 0; i < a.length; i += step)
    best = Math.min(best, cloudDistance(a, b, i), cloudDistance(b, a, i));
  return best / a.length;
};

const extent = (strokes: Stroke[]) => {
  const ys = strokes.flat().map((p) => p.y);
  return { top: Math.min(...ys), bottom: Math.max(...ys) };
};

const makeTemplate = (letter: string, strokes: Stroke[], personal = false): Template => ({
  letter,
  cloud: normalize(resample(strokes, CLOUD_SIZE)),
  ...extent(strokes),
  personal,
});

const builtIn: Template[] = Object.entries(GLYPHS).flatMap(([letter, variants]) =>
  variants.map((strokes) => makeTemplate(letter, strokes)),
);

// ---------- personal samples ----------

type SavedSample = { letter: string; strokes: Stroke[] };

const readPersonal = (): SavedSample[] => {
  try {
    const raw = localStorage.getItem(PERSONAL_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

let personalCache: Template[] | null = null;
const personalTemplates = () => {
  if (!personalCache)
    personalCache = readPersonal()
      .filter((s) => /^[a-z]$/.test(s.letter) && Array.isArray(s.strokes))
      .map((s) => makeTemplate(s.letter, s.strokes, true));
  return personalCache;
};

/** Keep this drawing as an example of `letter`, so next time it's recognized. */
export const learnSample = (letter: string, strokes: Stroke[]) => {
  if (!/^[a-z]$/.test(letter) || !strokes.flat().length) return;
  const rounded = strokes.map((s) =>
    s.map((p) => ({ x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100 })),
  );
  const all = readPersonal();
  const same = all.filter((s) => s.letter === letter);
  const others = all.filter((s) => s.letter !== letter);
  const next = [...others, ...same.slice(-(PERSONAL_PER_LETTER - 1)), { letter, strokes: rounded }];
  try {
    localStorage.setItem(PERSONAL_KEY, JSON.stringify(next));
  } catch {
    /* storage full or blocked: recognition still works without samples */
  }
  personalCache = null;
};

export const personalSampleCount = () => readPersonal().length;
export const clearPersonalSamples = () => {
  try {
    localStorage.removeItem(PERSONAL_KEY);
  } catch {
    /* ignore */
  }
  personalCache = null;
};

// ---------- recognition ----------

// How much a letter's height on the four lines counts next to its shape.
const POSITION_WEIGHT = 0.18;

export type Candidate = { letter: string; score: number };

/** Returns letters best first. Strokes must be in line units (see top). */
export const recognize = (strokes: Stroke[], limit = 4): Candidate[] => {
  const ink = strokes.filter((s) => s.length);
  if (!ink.length) return [];
  const cloud = normalize(resample(ink, CLOUD_SIZE));
  const { top, bottom } = extent(ink);
  const best = new Map<string, number>();
  for (const template of [...builtIn, ...personalTemplates()]) {
    const shape = greedyMatch(cloud, template.cloud);
    const position =
      Math.abs(top - template.top) + Math.abs(bottom - template.bottom);
    // Personal samples are the child's own hand, so trust them a little more.
    const score = (shape + POSITION_WEIGHT * position) * (template.personal ? 0.9 : 1);
    const prev = best.get(template.letter);
    if (prev === undefined || score < prev) best.set(template.letter, score);
  }
  return [...best.entries()]
    .map(([letter, score]) => ({ letter, score }))
    .sort((a, b) => a.score - b.score)
    .slice(0, limit);
};

/** Exposed for tests: the built-in example strokes for each letter. */
export const glyphs = GLYPHS;
