import { PresentationItem } from "../../shared/types";
import { usePresentationStore } from "../../store/presentationStore";
import { isReadableOnWhite, useThemeStore } from "../../store/themeStore";

interface Props {
  item: PresentationItem | null;
}

export default function LivePreview({ item }: Props) {
  const cursorIndex = usePresentationStore((s) => s.cursor?.index ?? -1);
  const goTo = usePresentationStore((s) => s.goTo);
  const fontFamily = usePresentationStore((s) => s.fontFamily);
  const fontColor = usePresentationStore((s) => s.fontColor);
  const theme = useThemeStore((s) => s.theme);
  // Pale projector colours (white is the default) would vanish on the white
  // cards, so those fall back to the theme's own dark text in this preview.
  const lineColor = theme === "light" && !isReadableOnWhite(fontColor) ? undefined : fontColor;

  if (!item) {
    return (
      <div className="live-preview empty">
        <p>Select a hymn to load it here.</p>
      </div>
    );
  }

  if (item.type === "media" && item.media) {
    return (
      <div className="live-preview">
        <h2 className="live-preview-title">{item.title}</h2>
        <div className="media-preview-stage">
          {item.media.kind === "image" ? (
            <img src={`obh-media://${item.media.id}`} alt="" />
          ) : (
            <video
              src={`obh-media://${item.media.id}`}
              muted
              loop={item.media.loop}
              autoPlay
              playsInline
            />
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="live-preview">
      <h2 className="live-preview-title">{item.title}</h2>
      <div className="slide-grid">
        {item.slides.map((slide, i) => (
          <button
            key={slide.id}
            className={`slide-thumb${i === cursorIndex ? " active" : ""}`}
            onClick={() => goTo(i)}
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
    </div>
  );
}
