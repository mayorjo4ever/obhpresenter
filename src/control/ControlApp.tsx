import { useEffect, useRef, useState } from "react";
import {
  FiCast,
  FiClock,
  FiDroplet,
  FiImage,
  FiInfo,
  FiMenu,
  FiMonitor,
  FiMoon,
  FiSmartphone,
  FiSun,
  FiType,
} from "react-icons/fi";
import { Hymn } from "../shared/types";
import { usePresentationStore } from "../store/presentationStore";
import { useRecorderStore } from "../store/recorderStore";
import { takeLive, useScheduleStore } from "../store/scheduleStore";
import { useThemeStore } from "../store/themeStore";
import { getChapterVerses, getVerses } from "../data/bibleAdapter";
import HymnList from "./components/HymnList";
import HeaderMenu from "./components/HeaderMenu";
import SchedulePanel from "./components/SchedulePanel";
import SlidePane from "./components/SlidePane";
import FooterToolbar from "./components/FooterToolbar";
import AddSongModal from "./components/AddSongModal";
import BiblePanel from "./components/BiblePanel";
import MediaPanel from "./components/MediaPanel";
import NotesPanel from "./components/NotesPanel";
import HistoryModal from "./components/HistoryModal";
import BackgroundModal from "./components/BackgroundModal";
import FontModal from "./components/FontModal";
import AboutModal from "./components/AboutModal";
import DisplayModal from "./components/DisplayModal";
import RecorderButton from "./components/RecorderButton";
import RecorderModal from "./components/RecorderModal";
import RemoteModal from "./components/RemoteModal";
import VoiceCommandButton from "./components/VoiceCommandButton";
import hymnsData from "../data/hymns.json";
import iconUrl from "../../assets/icon.png";
import { buildBibleItem } from "../engine/presentationEngine";
import { startRemoteControl } from "./remoteControl";

const libraryHymns: Hymn[] = (hymnsData as { hymns: Hymn[] }).hymns.map((h) => ({
  ...h,
  source: "library" as const,
}));

type SidebarTab = "hymns" | "bible" | "media" | "notes";

export default function ControlApp() {
  const [projectorOpen, setProjectorOpen] = useState(false);
  const [customSongs, setCustomSongs] = useState<Hymn[]>([]);
  const [showAddSong, setShowAddSong] = useState(false);
  const [showBackground, setShowBackground] = useState(false);
  const [showFont, setShowFont] = useState(false);
  const [showAbout, setShowAbout] = useState(false);
  const [showDisplays, setShowDisplays] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [showRecorder, setShowRecorder] = useState(false);
  const [showRemote, setShowRemote] = useState(false);
  const [activeTab, setActiveTab] = useState<SidebarTab>("hymns");
  const loadHymn = usePresentationStore((s) => s.loadHymn);
  const loadItem = usePresentationStore((s) => s.loadItem);
  const theme = useThemeStore((s) => s.theme);
  const toggleTheme = useThemeStore((s) => s.toggleTheme);

  useEffect(() => {
    window.obh?.listCustomSongs().then((songs) => setCustomSongs(songs ?? []));
  }, []);

  useEffect(() => {
    // Restore the last-used background on startup so the operator doesn't
    // have to re-pick it every time the app opens.
    window.obh?.loadBackgroundImage().then((dataUrl) => {
      if (dataUrl) usePresentationStore.getState().setBackground(dataUrl);
    });
  }, []);

  useEffect(() => {
    // Same idea for the projector font — restore the operator's last
    // choice instead of always resetting to Georgia.
    window.obh?.loadFont().then((font) => {
      if (font) usePresentationStore.getState().setFontFamily(font);
    });
  }, []);

  useEffect(() => {
    window.obh?.loadFontColor().then((color) => {
      if (color) usePresentationStore.getState().setFontColor(color);
    });
  }, []);

  useEffect(() => {
    void useRecorderStore.getState().restoreUnsaved();
    void useScheduleStore.getState().restore();
  }, []);

  useEffect(() => {
    // Global transport hotkeys — right/left arrows advance slides, the
    // way EasyWorship/ProPresenter operators expect, regardless of which
    // panel has focus (as long as they're not typing in a text field).
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement;
      if (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
      // Keys pressed in an open window or menu are not meant for the slides.
      if (document.querySelector(".modal-overlay, .header-menu-list")) return;

      const { next, previous, toggleBlank } = usePresentationStore.getState();
      if (e.key === "ArrowRight" || e.key === " ") {
        e.preventDefault();
        next();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        previous();
      } else if (e.key === "b" || e.key === "B") {
        toggleBlank();
      } else if (e.key === "Enter" && !e.repeat) {
        // On an ordinary button Enter presses that button. In the lists the
        // focus is just left over from the click that chose the item.
        if (target.closest("button") && !target.closest("[data-loads-preview]")) return;
        e.preventDefault();
        takeLive();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  async function handleOpenProjector() {
    await window.obh?.openProjector();
    setProjectorOpen(true);
  }

  async function handleSaveSong(song: Hymn) {
    const updated = await window.obh?.saveCustomSong(song);
    setCustomSongs(updated ?? []);
  }

  async function handleDeleteSong(id: string) {
    const updated = await window.obh?.deleteCustomSong(id);
    setCustomSongs(updated ?? []);
  }

  const displayMode = usePresentationStore((s) => s.displayMode);
  const splitLongVerses = usePresentationStore((s) => s.splitLongVerses);
  const setSplitLongVerses = usePresentationStore((s) => s.setSplitLongVerses);
  const allSongs = [...libraryHymns, ...customSongs];

  const allSongsRef = useRef(allSongs);
  useEffect(() => {
    allSongsRef.current = allSongs;
  });
  useEffect(() => startRemoteControl(() => allSongsRef.current), []);

  const [voiceStatus, setVoiceStatus] = useState<string | null>(null);
  const [voiceProblem, setVoiceProblem] = useState<string | null>(null);

  function handleVoiceProblem(message: string | null) {
    setVoiceStatus(null);
    setVoiceProblem(message);
  }

  function handleVoiceHymn(number: number) {
    const hymn = allSongs.find((h) => String(h.id) === String(number));
    if (hymn) {
      loadHymn(hymn);
      setVoiceStatus(`Loaded Hymn ${number}`);
    } else {
      setVoiceProblem(`No hymn numbered ${number}`);
    }
  }

  async function handleVoiceBible(book: string, chapter: number, verse: number | null) {
    const verses =
      verse !== null
        ? await getVerses({ book, chapter, startVerse: verse, endVerse: verse })
        : await getChapterVerses(book, chapter);

    if (verses.length === 0) {
      setVoiceProblem(`Couldn't find ${book} ${chapter}${verse !== null ? `:${verse}` : ""}`);
      return;
    }

    const first = verses[0].verse;
    const last = verses[verses.length - 1].verse;
    const bibleItem = buildBibleItem(
      { book, chapter, startVerse: verse ?? first, endVerse: verse ?? last },
      verses,
      displayMode,
      splitLongVerses
    );
    loadItem(bibleItem);
    setVoiceStatus(
      verse !== null
        ? `Loaded ${book} ${chapter}:${verse}`
        : `Loaded ${book} ${chapter} (${verses.length} verses)`
    );
  }

  return (
    <div className="control-shell">
      <header className="control-header">
        <div className="brand-lockup">
          <img className="brand-icon" src={iconUrl} alt="" />
          <div className="brand-text">
            <span className="brand">Only Believe</span>
            <span className="brand-subtitle">Hymns &amp; Bible</span>
          </div>
        </div>
        <div className="header-actions">
          {voiceProblem ? (
            <span className="voice-heard voice-heard-miss" title={voiceProblem} role="status">
              {voiceProblem}
            </span>
          ) : (
            voiceStatus && (
              <span className="voice-heard" role="status">
                {voiceStatus}
              </span>
            )
          )}
          <VoiceCommandButton
            onHymnCommand={handleVoiceHymn}
            onBibleCommand={handleVoiceBible}
            onProblem={handleVoiceProblem}
          />
          <RecorderButton onClick={() => setShowRecorder(true)} />
          <span className="header-separator" />
          <HeaderMenu
            label="Appearance"
            icon={<FiDroplet aria-hidden="true" />}
            items={[
              {
                label: "Slide background",
                icon: <FiImage aria-hidden="true" />,
                onSelect: () => setShowBackground(true),
              },
              {
                label: "Slide font and colour",
                icon: <FiType aria-hidden="true" />,
                onSelect: () => setShowFont(true),
              },
              {
                label: theme === "light" ? "Dark mode" : "White mode",
                icon:
                  theme === "light" ? <FiMoon aria-hidden="true" /> : <FiSun aria-hidden="true" />,
                onSelect: toggleTheme,
              },
            ]}
          />
          <HeaderMenu
            label="Menu"
            icon={<FiMenu aria-hidden="true" />}
            items={[
              {
                label: "Phone remote",
                icon: <FiSmartphone aria-hidden="true" />,
                onSelect: () => setShowRemote(true),
              },
              {
                label: "Displays and wireless",
                icon: <FiCast aria-hidden="true" />,
                onSelect: () => setShowDisplays(true),
              },
              {
                label: "Service history",
                icon: <FiClock aria-hidden="true" />,
                onSelect: () => setShowHistory(true),
              },
              {
                label: "About",
                icon: <FiInfo aria-hidden="true" />,
                onSelect: () => setShowAbout(true),
              },
            ]}
          />
          <button className="btn btn-primary btn-icon" onClick={handleOpenProjector}>
            <FiMonitor aria-hidden="true" />
            {projectorOpen ? "Projector Open" : "Open Projector"}
          </button>
        </div>
      </header>

      <div className="control-body">
        <aside className="control-sidebar">
          <div className="sidebar-tabs">
            <button
              className={activeTab === "hymns" ? "tab active" : "tab"}
              onClick={() => setActiveTab("hymns")}
            >
              <span className="tab-icon" aria-hidden="true">🎵</span>
              <span className="tab-label">Hymns</span>
            </button>
            <button
              className={activeTab === "bible" ? "tab active" : "tab"}
              onClick={() => setActiveTab("bible")}
            >
              <span className="tab-icon" aria-hidden="true">📖</span>
              <span className="tab-label">Bible</span>
            </button>
            <button
              className={activeTab === "media" ? "tab active" : "tab"}
              onClick={() => setActiveTab("media")}
            >
              <span className="tab-icon" aria-hidden="true">🎬</span>
              <span className="tab-label">Media</span>
            </button>
            <button
              className={activeTab === "notes" ? "tab active" : "tab"}
              onClick={() => setActiveTab("notes")}
            >
              <span className="tab-icon" aria-hidden="true">📝</span>
              <span className="tab-label">Notes</span>
            </button>
          </div>

          {activeTab === "hymns" ? (
            <>
              <div className="sidebar-toolbar">
                <button
                  className="btn btn-add-song"
                  onClick={() => setShowAddSong(true)}
                >
                  + Add Song
                </button>
              </div>
              <HymnList
                hymns={allSongs}
                onSelect={loadHymn}
                onDelete={handleDeleteSong}
              />
            </>
          ) : activeTab === "bible" ? (
            <BiblePanel />
          ) : activeTab === "media" ? (
            <MediaPanel />
          ) : (
            <NotesPanel />
          )}
        </aside>

        <SchedulePanel />

        <main className="control-main">
          <SlidePane mode="preview" />
          <SlidePane mode="live" />
        </main>
      </div>

      <FooterToolbar />

      {showAddSong && (
        <AddSongModal onClose={() => setShowAddSong(false)} onSave={handleSaveSong} />
      )}

      {showBackground && (
        <BackgroundModal onClose={() => setShowBackground(false)} />
      )}

      {showFont && <FontModal onClose={() => setShowFont(false)} />}

      {showAbout && <AboutModal onClose={() => setShowAbout(false)} />}

      {showDisplays && <DisplayModal onClose={() => setShowDisplays(false)} />}

      {showRecorder && <RecorderModal onClose={() => setShowRecorder(false)} />}

      {showRemote && <RemoteModal onClose={() => setShowRemote(false)} />}

      {showHistory && <HistoryModal onClose={() => setShowHistory(false)} />}
    </div>
  );
}
