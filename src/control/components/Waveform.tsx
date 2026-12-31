import { ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { FiZoomIn, FiZoomOut } from "react-icons/fi";
import { currentPosition, useAudioEditorStore } from "../../store/audioEditorStore";
import {
  formatPosition,
  partLength,
  placeParts,
  toFrames,
  totalLength,
} from "../../engine/audioTimeline";

const HEIGHT = 150;
/** Closest zoom: how wide one frame (26 ms) may become */
const MAX_FRAME_WIDTH = 4;
const EDGE_GRAB = 7;

/** A drag shorter than this is a click */
const CLICK_DISTANCE = 4;

/** Picture of the sound: click to move the playhead, drag to select.
 * `children` go in the row under it, beside the zoom buttons. */
export default function Waveform({ children }: { children: ReactNode }) {
  const parts = useAudioEditorStore((s) => s.parts);
  const peaks = useAudioEditorStore((s) => s.peaks);
  const peaksVersion = useAudioEditorStore((s) => s.peaksVersion);
  const selection = useAudioEditorStore((s) => s.selection);
  const playhead = useAudioEditorStore((s) => s.playhead);
  const playing = useAudioEditorStore((s) => s.playing);
  const setSelection = useAudioEditorStore((s) => s.setSelection);
  const setPlayhead = useAudioEditorStore((s) => s.setPlayhead);

  const scrollRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  /** Where the drag began; `anchor` is the end that stays put */
  const dragRef = useRef<{ x: number; anchor: number; resizing: boolean } | null>(null);
  const [width, setWidth] = useState(0);
  const [zoom, setZoom] = useState(1);

  const total = totalLength(parts);
  const maxZoom = Math.max(1, (total * MAX_FRAME_WIDTH) / Math.max(1, width));
  const shownZoom = Math.min(zoom, maxZoom);
  const pixelsPerFrame = total > 0 ? (width * shownZoom) / total : 1;

  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const scroll = scrollRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !scroll || !context || width === 0) return;
    const ratio = window.devicePixelRatio;
    if (canvas.width !== Math.round(width * ratio)) canvas.width = Math.round(width * ratio);
    if (canvas.height !== Math.round(HEIGHT * ratio)) canvas.height = Math.round(HEIGHT * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, HEIGHT);

    const style = getComputedStyle(canvas);
    const color = (name: string) => style.getPropertyValue(name);
    const left = scroll.scrollLeft;
    const toX = (frame: number) => frame * pixelsPerFrame - left;

    if (selection) {
      context.fillStyle = color("--active-bg");
      context.fillRect(toX(selection.from), 0, toX(selection.to) - toX(selection.from), HEIGHT);
    }

    const middle = HEIGHT / 2;
    for (const { part, offset } of placeParts(parts)) {
      const from = Math.max(0, Math.floor(toX(offset)));
      const to = Math.min(width, Math.ceil(toX(offset + partLength(part))));
      if (to <= from) continue;
      const loudness = peaks[part.sourceId];
      context.fillStyle = color("--gold");
      for (let x = from; x < to; x++) {
        const first = part.start + Math.max(0, Math.floor((x + left) / pixelsPerFrame - offset));
        const last = Math.min(
          part.end,
          Math.max(first + 1, part.start + Math.ceil((x + 1 + left) / pixelsPerFrame - offset))
        );
        let peak = 0;
        for (let i = first; i < last; i++) peak = Math.max(peak, loudness?.[i] ?? 0);
        const bar = Math.max(1, Math.min(1, peak) * (HEIGHT - 16));
        context.fillRect(x, middle - bar / 2, 1, bar);
      }
      if (offset > 0) {
        context.fillStyle = color("--ivory");
        context.fillRect(toX(offset) - 1, 0, 2, HEIGHT);
      }
    }

    context.fillStyle = color("--gold-text-bright");
    if (selection) {
      for (const edge of [selection.from, selection.to]) {
        context.fillRect(toX(edge) - 1, 0, 2, HEIGHT);
      }
    }
    context.fillStyle = color("--live");
    context.fillRect(toX(currentPosition()) - 1, 0, 2, HEIGHT);
  }, [parts, peaks, selection, pixelsPerFrame, width]);

  useEffect(draw, [draw, peaksVersion, playhead]);

  useEffect(() => {
    if (!playing) return;
    let request = requestAnimationFrame(function tick() {
      const scroll = scrollRef.current;
      if (scroll && !dragRef.current) {
        // Turn the page when the playhead runs off the edge.
        const x = currentPosition() * pixelsPerFrame - scroll.scrollLeft;
        if (x < 0 || x > width) scroll.scrollLeft += x - width * 0.05;
      }
      draw();
      request = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(request);
  }, [playing, draw, pixelsPerFrame, width]);

  // Keep the playhead in view when zooming, and only then.
  useEffect(() => {
    const scroll = scrollRef.current;
    if (scroll) {
      scroll.scrollLeft = useAudioEditorStore.getState().playhead * pixelsPerFrame - width / 2;
    }
    draw();
  }, [shownZoom]);

  function pointerPosition(e: React.PointerEvent) {
    const x = e.clientX - (canvasRef.current?.getBoundingClientRect().left ?? 0);
    const frame = Math.round((x + (scrollRef.current?.scrollLeft ?? 0)) / pixelsPerFrame);
    return { x, frame: Math.max(0, Math.min(total, frame)) };
  }

  /** The end of the selection under the pointer, if any */
  function edgeAt(frame: number): "from" | "to" | null {
    if (!selection) return null;
    const distance = (edge: number) => Math.abs(edge - frame) * pixelsPerFrame;
    const nearest = distance(selection.from) < distance(selection.to) ? "from" : "to";
    return distance(selection[nearest]) <= EDGE_GRAB ? nearest : null;
  }

  function handlePointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    if (e.button !== 0 || total === 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const { x, frame } = pointerPosition(e);
    const edge = edgeAt(frame);
    const anchor = edge && selection ? selection[edge === "from" ? "to" : "from"] : frame;
    dragRef.current = { x, anchor, resizing: edge !== null };
  }

  function handlePointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    const { x, frame } = pointerPosition(e);
    const drag = dragRef.current;
    if (!drag) {
      e.currentTarget.style.cursor = edgeAt(frame) ? "ew-resize" : "text";
      return;
    }
    if (!drag.resizing && Math.abs(x - drag.x) < CLICK_DISTANCE) return;
    drag.resizing = true;
    if (frame !== drag.anchor) {
      setSelection({ from: Math.min(drag.anchor, frame), to: Math.max(drag.anchor, frame) });
    }
  }

  function handlePointerUp(e: React.PointerEvent) {
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag || drag.resizing) return;
    setSelection(null);
    setPlayhead(pointerPosition(e).frame);
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const step = toFrames(e.shiftKey ? 10 : 1) * (e.key === "ArrowLeft" ? -1 : 1);
    setPlayhead(Math.round(currentPosition()) + step);
  }

  return (
    <>
      <div className="waveform" ref={scrollRef} onScroll={draw}>
        <div style={{ width: width * shownZoom, height: HEIGHT }}>
          <canvas
            ref={canvasRef}
            className="waveform-canvas"
            style={{ width, height: HEIGHT }}
            tabIndex={0}
            role="slider"
            aria-label="Playback position"
            aria-valuemin={0}
            aria-valuemax={total}
            aria-valuenow={playhead}
            aria-valuetext={formatPosition(playhead)}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={() => (dragRef.current = null)}
            onKeyDown={handleKeyDown}
          />
        </div>
      </div>
      <div className="audio-row">
        {children}
        <span className="waveform-zoom">Zoom</span>
        <button
          className="btn btn-icon"
          title="Zoom out"
          aria-label="Zoom out"
          disabled={shownZoom <= 1}
          onClick={() => setZoom(Math.max(1, shownZoom / 2))}
        >
          <FiZoomOut aria-hidden="true" />
        </button>
        <button
          className="btn btn-icon"
          title="Zoom in"
          aria-label="Zoom in"
          disabled={shownZoom >= maxZoom}
          onClick={() => setZoom(Math.min(maxZoom, shownZoom * 2))}
        >
          <FiZoomIn aria-hidden="true" />
        </button>
      </div>
    </>
  );
}
