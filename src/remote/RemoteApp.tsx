import { FormEvent, ReactNode, useEffect, useRef, useState } from "react";
import {
  FiBook,
  FiCheck,
  FiChevronDown,
  FiChevronLeft,
  FiChevronRight,
  FiChevronUp,
  FiEye,
  FiEyeOff,
  FiFileText,
  FiFilm,
  FiLayers,
  FiList,
  FiMusic,
  FiPlus,
  FiSearch,
  FiSquare,
  FiX,
} from "react-icons/fi";
import { REMOTE_CODE_LENGTH, RemoteItem, RemoteState, RemoteTarget } from "../shared/remote";
import { connectWithCode, send, useRemoteStore } from "./connection";

type Tab = "slides" | "schedule" | "find";

export default function RemoteApp() {
  const status = useRemoteStore((s) => s.status);
  const state = useRemoteStore((s) => s.state);
  const [tab, setTab] = useState<Tab>("slides");

  if (status === "code") return <CodeScreen />;

  const { live, preview } = state;
  const connected = status === "connected";
  // The big buttons follow the live slides, or the preview when nothing is live.
  const current = live ?? preview;
  // An item stays in the preview after it goes live. Offering it again
  // would only take the congregation back to its first slide.
  const upNext = preview && preview.id !== live?.id ? preview : null;

  return (
    <div className="remote">
      <header className="remote-header">
        {connected ? (
          <>
            <span className={live ? "tag tag-live" : "tag"}>{live ? "Live" : "Not live"}</span>
            <h1>{live?.title ?? "Nothing on the projector"}</h1>
          </>
        ) : (
          <h1>Not connected</h1>
        )}
      </header>
      {!connected && (
        <p className="remote-lost" role="status">
          {status === "connecting"
            ? "Connecting to the computer…"
            : "Can't reach the computer. Trying again… Check that Phone remote is on and that this phone is on the same WiFi."}
        </p>
      )}

      <nav className="remote-tabs">
        <TabButton current={tab} tab="slides" onSelect={setTab}>
          <FiLayers aria-hidden="true" /> Slides
        </TabButton>
        <TabButton current={tab} tab="schedule" onSelect={setTab}>
          <FiList aria-hidden="true" /> Schedule
        </TabButton>
        <TabButton current={tab} tab="find" onSelect={setTab}>
          <FiSearch aria-hidden="true" /> Find
        </TabButton>
      </nav>

      <main className="remote-main" inert={!connected}>
        {tab === "slides" && <SlidesTab state={state} current={current} />}
        {tab === "schedule" && <ScheduleTab state={state} />}
        {/* Stays mounted so that a search isn't lost by looking at the slides. */}
        <div hidden={tab !== "find"}>
          <FindTab />
        </div>
      </main>

      <footer className="remote-footer" inert={!connected}>
        {upNext && (
          <div className="up-next">
            <div>
              <span className="up-next-label">Ready to show</span>
              <span className="up-next-title">{upNext.title}</span>
            </div>
            <button
              className="go-live"
              onClick={() => {
                send({ type: "goLive", itemId: upNext.id });
                setTab("slides");
              }}
            >
              Go Live
            </button>
          </div>
        )}
        <div className="transport">
          <button
            disabled={!current || current.index === 0}
            onClick={() => send({ type: "previous" })}
          >
            <FiChevronLeft aria-hidden="true" /> Back
          </button>
          <button
            className="transport-next"
            disabled={!current || current.index >= current.slides.length - 1}
            onClick={() => send({ type: "next" })}
          >
            Next <FiChevronRight aria-hidden="true" />
          </button>
        </div>
      </footer>
    </div>
  );
}

function TabButton(props: {
  tab: Tab;
  current: Tab;
  onSelect: (tab: Tab) => void;
  children: ReactNode;
}) {
  const active = props.tab === props.current;
  return (
    <button
      className={active ? "active" : ""}
      aria-pressed={active}
      onClick={() => props.onSelect(props.tab)}
    >
      {props.children}
    </button>
  );
}

function CodeScreen() {
  const problem = useRemoteStore((s) => s.codeProblem);
  const [entered, setEntered] = useState("");

  function submit(e: FormEvent) {
    e.preventDefault();
    connectWithCode(entered);
  }

  return (
    <form className="code-screen" onSubmit={submit}>
      <h1>Only Believe</h1>
      <label htmlFor="code">
        Enter the code shown on the computer, under Menu, Phone remote.
      </label>
      <input
        id="code"
        inputMode="numeric"
        autoComplete="off"
        maxLength={REMOTE_CODE_LENGTH}
        value={entered}
        onChange={(e) => setEntered(e.target.value.replace(/\D/g, ""))}
      />
      {problem && <p role="alert">{problem}</p>}
      <button className="go-live" disabled={entered.length !== REMOTE_CODE_LENGTH}>
        Connect
      </button>
    </form>
  );
}

function SlidesTab({ state, current }: { state: RemoteState; current: RemoteItem | null }) {
  const activeRef = useRef<HTMLButtonElement>(null);
  const { live, isBlank } = state;

  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [current?.id, current?.index]);

  if (!current) {
    return (
      <p className="remote-empty">Choose something from Schedule or Find to get it ready.</p>
    );
  }

  return (
    <>
      {live ? (
        <div className="live-tools">
          <button
            className={isBlank ? "is-on" : ""}
            aria-pressed={isBlank}
            onClick={() => send({ type: "blank", on: !isBlank })}
          >
            {isBlank ? <FiEye aria-hidden="true" /> : <FiEyeOff aria-hidden="true" />}
            {isBlank ? "Show screen again" : "Blank screen"}
          </button>
          <EndLiveButton key={live.id} />
        </div>
      ) : (
        <p className="preview-note">Only you can see this until you press Go Live.</p>
      )}
      <ol className="slides">
        {current.slides.map((slide, i) => (
          <li key={i}>
            <button
              ref={i === current.index ? activeRef : undefined}
              className={i === current.index ? "slide active" : "slide"}
              aria-current={i === current.index || undefined}
              onClick={() => send({ type: "goTo", itemId: current.id, index: i })}
            >
              <span className="slide-label">{slide.label}</span>
              {slide.lines.map((line, li) => (
                <span key={li}>{line}</span>
              ))}
            </button>
          </li>
        ))}
      </ol>
    </>
  );
}

/** Asks for a second tap, because a stray one would clear the projector. */
function EndLiveButton() {
  const [sure, setSure] = useState(false);

  useEffect(() => {
    if (!sure) return;
    const timer = setTimeout(() => setSure(false), 3000);
    return () => clearTimeout(timer);
  }, [sure]);

  return (
    <button
      className={sure ? "is-on" : ""}
      onClick={() => (sure ? send({ type: "endLive" }) : setSure(true))}
    >
      <FiSquare aria-hidden="true" />
      {sure ? "Tap again to end" : "End live"}
    </button>
  );
}

const TYPE_ICONS = { hymn: FiMusic, bible: FiBook, note: FiFileText, media: FiFilm };

function ScheduleTab({ state }: { state: RemoteState }) {
  const [editing, setEditing] = useState(false);

  if (state.schedule.length === 0) {
    return (
      <p className="remote-empty">
        The service schedule is empty. Press + beside a hymn or scripture in Find to add it.
      </p>
    );
  }
  const last = state.schedule.length - 1;
  return (
    <>
      <button
        className="edit-schedule"
        aria-pressed={editing}
        onClick={() => setEditing(!editing)}
      >
        {editing ? "Done" : "Edit schedule"}
      </button>
      <ol className={editing ? "rows is-editing" : "rows"}>
        {state.schedule.map((entry, i) => {
          const Icon = TYPE_ICONS[entry.type];
          const isLive = entry.id === state.liveEntryId;
          const isReady = !isLive && entry.id === state.previewEntryId;
          return (
            <li key={entry.id} className="row-line">
              <button
                className={isReady ? "row is-ready" : "row"}
                disabled={entry.missing || editing}
                onClick={() => send({ type: "previewEntry", entryId: entry.id })}
              >
                <Icon aria-hidden="true" />
                <span className="row-title">{entry.title}</span>
                {entry.missing && <span className="row-note">File missing</span>}
                {isLive && <span className="tag tag-live">Live</span>}
                {isReady && <span className="tag tag-ready">Ready</span>}
              </button>
              {editing && (
                <>
                  <button
                    className="row-tool"
                    aria-label={`Move ${entry.title} up`}
                    disabled={i === 0}
                    onClick={() => send({ type: "moveEntry", entryId: entry.id, by: -1 })}
                  >
                    <FiChevronUp aria-hidden="true" />
                  </button>
                  <button
                    className="row-tool"
                    aria-label={`Move ${entry.title} down`}
                    disabled={i === last}
                    onClick={() => send({ type: "moveEntry", entryId: entry.id, by: 1 })}
                  >
                    <FiChevronDown aria-hidden="true" />
                  </button>
                  <button
                    className="row-tool"
                    aria-label={`Remove ${entry.title}`}
                    onClick={() => send({ type: "removeEntry", entryId: entry.id })}
                  >
                    <FiX aria-hidden="true" />
                  </button>
                </>
              )}
            </li>
          );
        })}
      </ol>
    </>
  );
}

/** Shows a tick for a moment, which also stops a double tap adding it twice. */
function AddButton({ target, title }: { target: RemoteTarget; title: string }) {
  const [added, setAdded] = useState(false);

  useEffect(() => {
    if (!added) return;
    const timer = setTimeout(() => setAdded(false), 2000);
    return () => clearTimeout(timer);
  }, [added]);

  return (
    <button
      className={added ? "row-tool is-added" : "row-tool"}
      aria-label={added ? `${title} added to the schedule` : `Add ${title} to the schedule`}
      onClick={() => {
        if (added) return;
        send({ type: "addToSchedule", target });
        setAdded(true);
      }}
    >
      {added ? <FiCheck aria-hidden="true" /> : <FiPlus aria-hidden="true" />}
    </button>
  );
}

function FindTab() {
  const status = useRemoteStore((s) => s.status);
  const reply = useRemoteStore((s) => s.reply);
  const previewTitle = useRemoteStore((s) => s.state.preview?.title);
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const text = query.trim();

  // Also asks again after a lost connection, in case the answer was lost.
  useEffect(() => {
    if (!text || status !== "connected") return;
    const timer = setTimeout(() => send({ type: "search", query: text }), 250);
    return () => clearTimeout(timer);
  }, [text, status]);

  // Until the new answer arrives, the previous results stay on screen.
  const results = text && reply ? reply.results : [];
  const answered = reply?.query === text;

  return (
    <div className="find">
      <input
        ref={inputRef}
        type="search"
        aria-label="Find a hymn or scripture"
        placeholder="Hymn number, John 3:16, or words"
        autoComplete="off"
        autoCorrect="off"
        maxLength={200}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {!text && (
        <p className="remote-empty">
          Tap a result to get it ready, then press Go Live to show it. Press + to add it to the
          service schedule instead.
        </p>
      )}
      {text && answered && results.length === 0 && (
        <p className="remote-empty">Nothing found for "{text}".</p>
      )}
      <ol className="rows">
        {results.map((result) => {
          const Icon = TYPE_ICONS[result.target.type];
          return (
            <li key={JSON.stringify(result.target)} className="row-line">
              <button
                className="row"
                onClick={() => {
                  // Puts the phone's keyboard away so that Go Live is in view.
                  inputRef.current?.blur();
                  send({ type: "load", target: result.target });
                }}
              >
                <Icon aria-hidden="true" />
                <span className="row-title">
                  {result.title}
                  <span className="row-detail">{result.detail}</span>
                </span>
              </button>
              <AddButton target={result.target} title={result.title} />
            </li>
          );
        })}
      </ol>
      <span className="visually-hidden" role="status">
        {previewTitle && `${previewTitle} is ready`}
      </span>
    </div>
  );
}
