import { useEffect, useRef } from "react";
import { FiPlus } from "react-icons/fi";
import { usePresentationStore } from "../../store/presentationStore";
import { takeLive, useScheduleStore } from "../../store/scheduleStore";
import { isReadableOnWhite, useThemeStore } from "../../store/themeStore";

interface Props {
  /** "preview" is what the operator is preparing, "live" is the projector. */
  mode: "preview" | "live";
}

export default function SlidePane({ mode }: Props) {
  const isLivePane = mode === "live";
  const cursor = usePresentationStore((s) => (isLivePane ? s.liveCursor : s.cursor));
  const goTo = usePresentationStore((s) => (isLivePane ? s.goToLive : s.goTo));
  const isBlank = usePresentationStore((s) => s.isBlank);
  const fontFamily = usePresentationStore((s) => s.fontFamily);
  const fontColor = usePresentationStore((s) => s.fontColor);
  const theme = useThemeStore((s) => s.theme);
  const addToSchedule = useScheduleStore((s) => s.add);
  const activeRef = useRef<HTMLButtonElement>(null);
  const item = cursor?.item ?? null;
  // Pale projector colours (white is the default) would vanish on the white
  // cards, so those fall back to the theme's own dark text in this preview.
  const lineColor = theme === "light" && !isReadableOnWhite(fontColor) ? undefined : fontColor;

  // Keeps the current slide in view when it is changed from the keyboard.
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest" });
  }, [cursor]);

  function renderBody() {
    if (!item) {
      return (
        <p className="slide-pane-empty">
          {isLivePane
            ? "Nothing is on the projector. Press Go Live to show the preview."
            : "Choose a hymn, scripture, media or note to see it here first."}
        </p>
      );
    }

    if (item.type === "media" && item.media) {
      const src = `obh-media://${item.media.id}`;
      return (
        <div className="media-preview-stage">
          {item.media.kind === "image" ? (
            <img src={src} alt="" />
          ) : (
            <video src={src} muted loop={item.media.loop} autoPlay playsInline />
          )}
        </div>
      );
    }

    return (
      <div className="slide-grid">
        {item.slides.map((slide, i) => (
          <button
            key={slide.id}
            ref={i === cursor?.index ? activeRef : undefined}
            className={`slide-thumb${i === cursor?.index ? " active" : ""}`}
            onClick={() => goTo(i)}
            onDoubleClick={isLivePane ? undefined : takeLive}
          >
            <span className="slide-label">{slide.label}</span>
            {slide.lines.map((line, li) => (
              <span className="slide-line" style={{ fontFamily, color: lineColor }} key={li}>
                {line}
              </span>
            ))}
          </button>
        ))}
      </div>
    );
  }

  const source = item?.source;

  return (
    <section
      className={`slide-pane slide-pane--${mode}${item ? " has-item" : ""}`}
      aria-label={isLivePane ? "Live" : "Preview"}
    >
      <header className="slide-pane-header">
        <span className="slide-pane-tag">{isLivePane ? "Live" : "Preview"}</span>
        <h2 title={item?.title}>{item?.title}</h2>
        {isLivePane && isBlank && <span className="slide-pane-blank">Screen blank</span>}
        {!isLivePane && source && !item.scheduleEntryId && (
          <button className="btn btn-icon" onClick={() => addToSchedule(source)}>
            <FiPlus aria-hidden="true" /> Schedule
          </button>
        )}
      </header>
      <div className="slide-pane-body" data-loads-preview>
        {renderBody()}
      </div>
    </section>
  );
}
