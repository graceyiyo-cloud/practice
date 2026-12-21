import React, { useCallback, useEffect, useRef, useState } from "react";
import { Delete, Eraser, Space } from "lucide-react";
import { learnSample, recognize, type Stroke } from "./handwriting";

type Props = {
  /** A letter was written (or picked from the suggestions). */
  onLetter: (letter: string) => void;
  /** Replace the letter that was just written with another one. */
  onReplace: (letter: string) => void;
  onDelete: () => void;
  /** Shown in 完整拼字, where words like "good morning" need a space. */
  onSpace?: () => void;
  disabled?: boolean;
};

// Wait this long after the pen lifts before reading the letter, so letters
// with more than one stroke (i, j, t, f, k, x) can be finished.
const PAUSE_MS = 750;
const PAD_HEIGHT = 165;
const MARGIN = 18;

export default function HandwritingPad({ onLetter, onReplace, onDelete, onSpace, disabled }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const strokes = useRef<Stroke[]>([]);
  const drawing = useRef<Stroke | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const [last, setLast] = useState<{ letter: string; others: string[]; strokes: Stroke[] } | null>(null);
  // The pad reads a letter a moment after the pen lifts; use the newest handlers then.
  const handlers = useRef({ onLetter, onReplace });
  handlers.current = { onLetter, onReplace };

  // Line units: the four lines sit at y = 0..3, see handwriting.ts.
  const gap = () => (PAD_HEIGHT - MARGIN * 2) / 3;
  const toUnits = (event: React.PointerEvent) => {
    const rect = canvas.current!.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) / gap(),
      y: (event.clientY - rect.top - MARGIN) / gap(),
    };
  };

  const redraw = useCallback(() => {
    const el = canvas.current;
    if (!el) return;
    const dpr = window.devicePixelRatio || 1;
    const width = el.clientWidth;
    if (el.width !== Math.round(width * dpr) || el.height !== Math.round(PAD_HEIGHT * dpr)) {
      el.width = Math.round(width * dpr);
      el.height = Math.round(PAD_HEIGHT * dpr);
    }
    const ctx = el.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, PAD_HEIGHT);
    // 四線格: the baseline (third line) is drawn stronger.
    for (let k = 0; k < 4; k += 1) {
      const y = MARGIN + k * gap();
      ctx.beginPath();
      ctx.setLineDash(k === 1 ? [6, 6] : []);
      ctx.strokeStyle = k === 2 ? "#e9a090" : "#d9cfc1";
      ctx.lineWidth = k === 2 ? 2 : 1.2;
      ctx.moveTo(10, y);
      ctx.lineTo(width - 10, y);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.strokeStyle = "#29384b";
    ctx.lineWidth = 7;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const stroke of [...strokes.current, ...(drawing.current ? [drawing.current] : [])]) {
      if (!stroke.length) continue;
      ctx.beginPath();
      stroke.forEach((p, i) => {
        const x = p.x * gap(),
          y = MARGIN + p.y * gap();
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      if (stroke.length === 1) ctx.lineTo(stroke[0].x * gap() + 0.1, MARGIN + stroke[0].y * gap());
      ctx.stroke();
    }
  }, []);

  useEffect(() => {
    redraw();
    window.addEventListener("resize", redraw);
    return () => {
      window.removeEventListener("resize", redraw);
      window.clearTimeout(timer.current);
    };
  }, [redraw]);

  const clearInk = () => {
    window.clearTimeout(timer.current);
    strokes.current = [];
    drawing.current = null;
    redraw();
  };

  const read = () => {
    const ink = strokes.current;
    if (!ink.length) return;
    const found = recognize(ink);
    clearInk();
    if (!found.length) return;
    setLast({ letter: found[0].letter, others: found.slice(1, 4).map((c) => c.letter), strokes: ink });
    handlers.current.onLetter(found[0].letter);
  };

  const down = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (disabled) return;
    event.preventDefault();
    window.clearTimeout(timer.current);
    canvas.current?.setPointerCapture(event.pointerId);
    drawing.current = [toUnits(event)];
    redraw();
  };
  const move = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return;
    event.preventDefault();
    const events = event.nativeEvent.getCoalescedEvents?.() ?? [event.nativeEvent];
    for (const e of events) {
      const rect = canvas.current!.getBoundingClientRect();
      drawing.current.push({
        x: (e.clientX - rect.left) / gap(),
        y: (e.clientY - rect.top - MARGIN) / gap(),
      });
    }
    redraw();
  };
  const up = () => {
    if (!drawing.current) return;
    strokes.current = [...strokes.current, drawing.current];
    drawing.current = null;
    redraw();
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(read, PAUSE_MS);
  };

  const pick = (letter: string) => {
    if (!last) return;
    learnSample(letter, last.strokes);
    handlers.current.onReplace(letter);
    setLast(null);
  };

  return (
    <div className={`hw-pad${disabled ? " off" : ""}`}>
      <canvas
        ref={canvas}
        style={{ height: PAD_HEIGHT }}
        aria-label="手寫板：在四線格上寫一個英文字母"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
      />
      <div className="hw-row">
        {last ? (
          <div className="hw-others" aria-live="polite">
            <span>寫的不是 {last.letter}？</span>
            {last.others.map((letter) => (
              <button key={letter} type="button" onClick={() => pick(letter)}>
                {letter}
              </button>
            ))}
          </div>
        ) : (
          <span className="hw-hint">一次寫一個字母，寫完停一下；寫錯可以點上面的字母重寫</span>
        )}
        <div className="hw-tools">
          {onSpace && (
            <button type="button" aria-label="空格" title="空格" onClick={() => { clearInk(); setLast(null); onSpace(); }}>
              <Space size={18} />
            </button>
          )}
          <button type="button" aria-label="擦掉正在寫的字" title="擦掉正在寫的字" onClick={clearInk}>
            <Eraser size={18} />
          </button>
          <button
            type="button"
            aria-label="刪掉前一個字母"
            title="刪掉前一個字母"
            onClick={() => {
              clearInk();
              setLast(null);
              onDelete();
            }}
          >
            <Delete size={18} />
          </button>
        </div>
      </div>
    </div>
  );
}
