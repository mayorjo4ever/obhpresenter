import { contextBridge, ipcRenderer } from "electron";
import {
  BackgroundGalleryState,
  DisplayInfo,
  Hymn,
  IPC,
  ImportedFile,
  LogEntry,
  MediaLibraryState,
  NoteLibraryState,
  ObhBridge,
  ProjectorState,
  WirelessStatus,
} from "./shared/types";
import type { RemoteCommand, RemoteSearchReply, RemoteState, RemoteStatus } from "./shared/remote";

const bridge: ObhBridge = {
  openProjector: () => ipcRenderer.invoke(IPC.OPEN_PROJECTOR),
  closeProjector: () => ipcRenderer.invoke(IPC.CLOSE_PROJECTOR),
  toggleFullscreen: () => ipcRenderer.invoke(IPC.TOGGLE_FULLSCREEN),

  sendState: (state: ProjectorState) => {
    ipcRenderer.send(IPC.STATE_UPDATE, state);
  },

  onState: (cb: (state: ProjectorState) => void) => {
    const listener = (_event: unknown, state: ProjectorState) => cb(state);
    ipcRenderer.on(IPC.STATE_UPDATE, listener);
    return () => ipcRenderer.removeListener(IPC.STATE_UPDATE, listener);
  },

  requestState: () => {
    ipcRenderer.send(IPC.REQUEST_STATE);
  },

  listCustomSongs: () => ipcRenderer.invoke(IPC.SONGS_LIST),
  saveCustomSong: (song: Hymn) => ipcRenderer.invoke(IPC.SONGS_SAVE, song),
  deleteCustomSong: (id: string) => ipcRenderer.invoke(IPC.SONGS_DELETE, id),
  importSongFile: (): Promise<ImportedFile | null> =>
    ipcRenderer.invoke(IPC.SONGS_IMPORT_FILE),

  listBackgroundGallery: (): Promise<BackgroundGalleryState> =>
    ipcRenderer.invoke(IPC.BACKGROUND_GALLERY_LIST),
  addBackgroundImages: (): Promise<BackgroundGalleryState> =>
    ipcRenderer.invoke(IPC.BACKGROUND_GALLERY_ADD),
  removeBackgroundImage: (path: string): Promise<BackgroundGalleryState> =>
    ipcRenderer.invoke(IPC.BACKGROUND_GALLERY_REMOVE, path),
  setActiveBackground: (path: string) =>
    ipcRenderer.invoke(IPC.BACKGROUND_GALLERY_SET_ACTIVE, path),
  clearActiveBackground: (): Promise<BackgroundGalleryState> =>
    ipcRenderer.invoke(IPC.BACKGROUND_GALLERY_CLEAR_ACTIVE),
  loadBackgroundImage: () => ipcRenderer.invoke(IPC.BACKGROUND_LOAD),
  sendBackground: (dataUrl: string | null) => {
    ipcRenderer.send(IPC.BACKGROUND_UPDATE, dataUrl);
  },
  onBackground: (cb: (dataUrl: string | null) => void) => {
    const listener = (_event: unknown, dataUrl: string | null) => cb(dataUrl);
    ipcRenderer.on(IPC.BACKGROUND_UPDATE, listener);
    return () => ipcRenderer.removeListener(IPC.BACKGROUND_UPDATE, listener);
  },
  requestBackground: () => {
    ipcRenderer.send(IPC.BACKGROUND_REQUEST);
  },

  listDisplays: (): Promise<DisplayInfo[]> => ipcRenderer.invoke(IPC.SCREEN_LIST),
  useDisplay: (id: number): Promise<DisplayInfo[]> =>
    ipcRenderer.invoke(IPC.SCREEN_USE, id),
  onDisplaysChanged: (cb: (displays: DisplayInfo[]) => void) => {
    const listener = (_event: unknown, displays: DisplayInfo[]) => cb(displays);
    ipcRenderer.on(IPC.SCREEN_CHANGED, listener);
    return () => ipcRenderer.removeListener(IPC.SCREEN_CHANGED, listener);
  },

  startWirelessDisplay: (): Promise<WirelessStatus> =>
    ipcRenderer.invoke(IPC.WIRELESS_START),
  stopWirelessDisplay: (): Promise<WirelessStatus> =>
    ipcRenderer.invoke(IPC.WIRELESS_STOP),
  getWirelessStatus: (): Promise<WirelessStatus> =>
    ipcRenderer.invoke(IPC.WIRELESS_STATUS),

  listMedia: (): Promise<MediaLibraryState> => ipcRenderer.invoke(IPC.MEDIA_LIST),
  addMedia: (): Promise<MediaLibraryState> => ipcRenderer.invoke(IPC.MEDIA_ADD),
  removeMedia: (id: string): Promise<MediaLibraryState> =>
    ipcRenderer.invoke(IPC.MEDIA_REMOVE, id),

  loadFont: (): Promise<string> => ipcRenderer.invoke(IPC.FONT_LOAD),
  sendFont: (font: string) => ipcRenderer.send(IPC.FONT_UPDATE, font),
  onFont: (cb: (font: string) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, font: string) => cb(font);
    ipcRenderer.on(IPC.FONT_UPDATE, listener);
    return () => ipcRenderer.removeListener(IPC.FONT_UPDATE, listener);
  },
  requestFont: () => ipcRenderer.send(IPC.FONT_REQUEST),

  loadFontColor: (): Promise<string> => ipcRenderer.invoke(IPC.FONT_COLOR_LOAD),
  sendFontColor: (color: string) => ipcRenderer.send(IPC.FONT_COLOR_UPDATE, color),
  onFontColor: (cb: (color: string) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, color: string) => cb(color);
    ipcRenderer.on(IPC.FONT_COLOR_UPDATE, listener);
    return () => ipcRenderer.removeListener(IPC.FONT_COLOR_UPDATE, listener);
  },
  requestFontColor: () => ipcRenderer.send(IPC.FONT_COLOR_REQUEST),

  listNotes: (): Promise<NoteLibraryState> => ipcRenderer.invoke(IPC.NOTE_LIST),
  saveNote: (note: { id?: string; title: string; body: string }): Promise<NoteLibraryState> =>
    ipcRenderer.invoke(IPC.NOTE_SAVE, note),
  removeNote: (id: string): Promise<NoteLibraryState> =>
    ipcRenderer.invoke(IPC.NOTE_REMOVE, id),

  listLog: (): Promise<LogEntry[]> => ipcRenderer.invoke(IPC.LOG_LIST),
  appendLog: (entry: { type: LogEntry["type"]; title: string }) =>
    ipcRenderer.send(IPC.LOG_APPEND, entry),
  exportLog: (): Promise<{ saved: boolean; filePath: string | null }> =>
    ipcRenderer.invoke(IPC.LOG_EXPORT),
  clearLog: (): Promise<LogEntry[]> => ipcRenderer.invoke(IPC.LOG_CLEAR),

  loadScheduleDraft: (): Promise<string | null> =>
    ipcRenderer.invoke(IPC.SCHEDULE_DRAFT_LOAD),
  storeScheduleDraft: (content: string) =>
    ipcRenderer.send(IPC.SCHEDULE_DRAFT_STORE, content),
  openSchedule: (): Promise<{ filePath: string; content: string } | null> =>
    ipcRenderer.invoke(IPC.SCHEDULE_OPEN),
  saveSchedule: (content: string, filePath: string | null): Promise<string | null> =>
    ipcRenderer.invoke(IPC.SCHEDULE_SAVE, content, filePath),

  startRecording: (): Promise<void> => ipcRenderer.invoke(IPC.RECORDING_START),
  appendRecording: (mp3: Uint8Array): Promise<void> =>
    ipcRenderer.invoke(IPC.RECORDING_APPEND, mp3),
  finishRecording: (): Promise<void> => ipcRenderer.invoke(IPC.RECORDING_FINISH),
  getUnsavedRecording: (): Promise<{ seconds: number } | null> =>
    ipcRenderer.invoke(IPC.RECORDING_UNSAVED),
  saveRecording: (): Promise<{ saved: boolean; filePath: string | null }> =>
    ipcRenderer.invoke(IPC.RECORDING_SAVE),
  prepareVoice: (): Promise<void> => ipcRenderer.invoke(IPC.VOICE_PREPARE),
  recognizeVoice: (samples, vocabulary) =>
    ipcRenderer.invoke(IPC.VOICE_RECOGNIZE, samples, vocabulary),

  startRemote: (): Promise<RemoteStatus> => ipcRenderer.invoke(IPC.REMOTE_START),
  stopRemote: (): Promise<RemoteStatus> => ipcRenderer.invoke(IPC.REMOTE_STOP),
  newRemoteCode: (): Promise<RemoteStatus> => ipcRenderer.invoke(IPC.REMOTE_NEW_CODE),
  getRemoteStatus: (): Promise<RemoteStatus> => ipcRenderer.invoke(IPC.REMOTE_STATUS),
  onRemotePhones: (cb: (count: number) => void) => {
    const listener = (_event: unknown, count: number) => cb(count);
    ipcRenderer.on(IPC.REMOTE_PHONES, listener);
    return () => ipcRenderer.removeListener(IPC.REMOTE_PHONES, listener);
  },
  sendRemoteState: (state: RemoteState) => ipcRenderer.send(IPC.REMOTE_STATE, state),
  onRemoteCommand: (cb: (phoneId: string, command: RemoteCommand) => void) => {
    const listener = (_event: unknown, phoneId: string, command: RemoteCommand) =>
      cb(phoneId, command);
    ipcRenderer.on(IPC.REMOTE_COMMAND, listener);
    return () => ipcRenderer.removeListener(IPC.REMOTE_COMMAND, listener);
  },
  replyToRemote: (phoneId: string, reply: RemoteSearchReply) =>
    ipcRenderer.send(IPC.REMOTE_REPLY, phoneId, reply),

  discardRecording: (): Promise<void> => ipcRenderer.invoke(IPC.RECORDING_DISCARD),

  pickAudioFiles: () => ipcRenderer.invoke(IPC.AUDIO_PICK),
  pickPhoto: () => ipcRenderer.invoke(IPC.AUDIO_PICK_PHOTO),
  openAudio: (filePath) => ipcRenderer.invoke(IPC.AUDIO_OPEN, filePath),
  readAudio: (sourceId, from, to) => ipcRenderer.invoke(IPC.AUDIO_READ, sourceId, from, to),
  appendConvertedAudio: (id, mp3) => ipcRenderer.invoke(IPC.AUDIO_CONVERTED_APPEND, id, mp3),
  finishConvertedAudio: (id, name) => ipcRenderer.invoke(IPC.AUDIO_CONVERTED_FINISH, id, name),
  closeAudio: () => ipcRenderer.invoke(IPC.AUDIO_CLOSE),
  saveAudio: (parts, tags) => ipcRenderer.invoke(IPC.AUDIO_SAVE, parts, tags),
};

contextBridge.exposeInMainWorld("obh", bridge);
