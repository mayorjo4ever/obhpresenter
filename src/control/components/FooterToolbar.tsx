import { usePresentationStore } from "../../store/presentationStore";
import { takeLive } from "../../store/scheduleStore";

export default function FooterToolbar() {
  const previous = usePresentationStore((s) => s.previous);
  const next = usePresentationStore((s) => s.next);
  const toggleBlank = usePresentationStore((s) => s.toggleBlank);
  const stopLive = usePresentationStore((s) => s.stopLive);
  const isBlank = usePresentationStore((s) => s.isBlank);
  const isLive = usePresentationStore((s) => s.isLive);
  const cursor = usePresentationStore((s) => (s.isLive ? s.liveCursor : s.cursor));
  const hasPreview = usePresentationStore((s) => s.item !== null);
  const splitLongVerses = usePresentationStore((s) => s.splitLongVerses);
  const setSplitLongVerses = usePresentationStore((s) => s.setSplitLongVerses);
  const displayMode = usePresentationStore((s) => s.displayMode);
  const setDisplayMode = usePresentationStore((s) => s.setDisplayMode);

  // The arrows follow the live slides, or the preview when nothing is live.
  const disabled = !cursor;

  // "Two lines" and "One line" are two different mechanisms under the
  // hood (splitLongVerses chunks a verse ~2 lines per screen; displayMode
  // "line" instead breaks every single authored line into its own
  // screen), but to the operator they're just three text-layout options.
  const layoutMode: "full" | "two" | "one" =
    displayMode === "line" ? "one" : splitLongVerses ? "two" : "full";

  function setLayoutMode(mode: "full" | "two" | "one") {
    if (mode === "one") {
      setDisplayMode("line");
    } else {
      setDisplayMode("verse");
      setSplitLongVerses(mode === "two");
    }
  }

  return (
    <footer className="footer-toolbar">
      <div className="transport">
        <button disabled={disabled || cursor?.isFirst} onClick={previous}>
          ◀ Prev
        </button>
        <span className="slide-position">
          {cursor
            ? `${isLive ? "Live" : "Preview"} ${cursor.index + 1} / ${cursor.item.slides.length}`
            : "—"}
        </span>
        <button disabled={disabled || cursor?.isLast} onClick={next}>
          Next ▶
        </button>
      </div>

      <div className="split-toggle" title="Applies to content loaded from now on">
        <span className="split-toggle-label">Text layout</span>
        <button
          className={layoutMode === "full" ? "split-option active" : "split-option"}
          onClick={() => setLayoutMode("full")}
        >
          Full text
        </button>
        <button
          className={layoutMode === "two" ? "split-option active" : "split-option"}
          onClick={() => setLayoutMode("two")}
        >
          Two lines
        </button>
        <button
          className={layoutMode === "one" ? "split-option active" : "split-option"}
          onClick={() => setLayoutMode("one")}
        >
          One line
        </button>
      </div>

      <div className="live-controls">
        <button
          className={isBlank ? "btn-active" : ""}
          disabled={!isLive}
          onClick={toggleBlank}
        >
          Blank (B)
        </button>
        <button disabled={!isLive} onClick={stopLive} title="Take everything off the projector">
          End Live
        </button>
        <button
          className="btn-live"
          disabled={!hasPreview}
          onClick={takeLive}
          title="Show the preview on the projector"
        >
          Go Live (Enter)
        </button>
      </div>
    </footer>
  );
}
