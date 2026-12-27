import { useStore } from "jotai"
import { useEffect, useState } from "react"
import { songToMidi } from "@signal-app/core"
import { songFromArrayBuffer } from "../../actions/songFromFile"
import { useControlSelection } from "../../features/control-pane/hooks/useControlSelection"
import { pianoRollSlice } from "../../features/piano-roll/hooks/usePianoRoll"
import { useElectronSongFile } from "../../hooks/useElectronSongFile"
import { useHistory } from "../../hooks/useHistory"
import { useSongSelector } from "../../hooks/useSongSelector"
import { useTrackMute } from "../../hooks/useTrackMute"
import {
  equalBytes,
  type LiveSyncStatus,
  reloadLiveSyncDisk,
  startLiveSync,
  stopLiveSync,
} from "../../services/LiveSync"
import { autoSaveService, midiRecorder, player, songStore } from "../../services/services"

const bytesOf = (song: typeof songStore.song) => Uint8Array.from(songToMidi(song)).buffer

export function LiveSyncButton() {
  const filepath = useSongSelector((song) => song.filepath)
  const isSaved = useSongSelector((song) => song.isSaved)
  const cloudSongId = useSongSelector((song) => song.cloudSongId)
  const store = useStore()
  const { clear } = useHistory()
  const { reset: resetMute } = useTrackMute()
  const { resetAllSelections } = useControlSelection()
  const { saveAsSong } = useElectronSongFile()
  const [status, setStatus] = useState<LiveSyncStatus>("off")
  const [detail, setDetail] = useState("")
  const enabled = status !== "off"
  const eligible = /\.midi?$/i.test(filepath) && cloudSongId === null

  useEffect(() => {
    const unsubscribe = songStore.subscribeSongLoaded(() => stopLiveSync())
    return () => {
      unsubscribe()
      stopLiveSync()
    }
  }, [])

  const toggle = () => {
    if (enabled) {
      stopLiveSync()
      return
    }
    try {
      startLiveSync(filepath, {
        current: () => ({
          path: songStore.song.filepath,
          saved: songStore.song.isSaved,
          bytes: bytesOf(songStore.song),
        }),
        read: (path) => window.electronAPI.readFile(path),
        write: (path, expected, next) => window.electronAPI.writeMidiIfUnchanged(path, expected, next),
        canonical: (data, path) => bytesOf(songFromArrayBuffer(data, path)),
        reload: (data, path) => {
          const previous = songStore.song
          const next = songFromArrayBuffer(data, path)
          if (midiRecorder.isRecording) throw new Error("Stop MIDI recording to reload the file.")
          const selected = store.get(pianoRollSlice.state.selectedTrackId)
          const oldTrack = previous.getTrack(selected)
          const index = previous.trackIds.indexOf(selected)
          const track = next.tracks.find((t) =>
            oldTrack !== undefined && t.name === oldTrack.name && t.channel === oldTrack.channel
          ) ?? next.tracks[index] ?? next.tracks.find((t) => !t.isConductorTrack)
          const tick = player.position
          // Do not call SongStore.load(): that resets scroll and editor state.
          player.stopAt(tick)
          songStore.song = next
          if (track) store.set(pianoRollSlice.state.selectedTrackId, track.id)
          store.set(pianoRollSlice.actions.resetSelection)
          resetAllSelections()
          clear()
          // Track IDs are regenerated on MIDI import; avoid stale mute/solo IDs.
          resetMute()
          autoSaveService.onUserExplicitAction()
        },
        markSaved: (data) => {
          const song = songStore.song
          if (!song.isSaved && equalBytes(bytesOf(song), data)) {
            song.isSaved = true
            autoSaveService.onUserExplicitAction()
          }
        },
        status: (next, message = "") => {
          setStatus(next)
          setDetail(message)
          if (next === "off") void window.electronAPI.setLiveSyncEnabled(false)
        },
      })
      void window.electronAPI.setLiveSyncEnabled(true)
    } catch (error) {
      setDetail(String(error))
    }
  }

  return (
    <div style={{
      WebkitAppRegion: "no-drag",
      display: "flex",
      alignItems: "center",
      gap: 6,
      padding: "0 10px",
      whiteSpace: "nowrap",
    } as React.CSSProperties}>
      <button
        type="button"
        aria-pressed={enabled}
        disabled={!enabled && (!eligible || !isSaved)}
        title={detail || (eligible ? "Live Sync: save automatically and watch the open MIDI" : "Open or save a local MIDI file first")}
        onClick={toggle}
        style={{
          border: "1px solid currentColor",
          background: "transparent",
          color: !enabled ? "inherit" : status === "conflict" || status === "error" ? "#f5a623" : "#62d5a0",
          borderRadius: 6,
          padding: "5px 8px",
          cursor: "pointer",
          font: "inherit",
        }}
      >
        Live Sync {enabled ? "ON" : "OFF"}
      </button>
      {enabled && (
        <span role="status" title={detail} style={{ fontSize: 11, opacity: 0.85 }}>
          {status === "watching" ? "Synced" : status === "saving" ? "Saving…" :
            status === "pending" ? "Pending…" : status === "conflict" ? "Conflict" : "Retrying…"}
        </span>
      )}
      {status === "conflict" && (
        <>
          <button type="button" onClick={() => {
            if (window.confirm("Discard your unsaved editor changes and reload the MIDI from disk?")) {
              void reloadLiveSyncDisk()
            }
          }}>Reload disk</button>
          <button type="button" onClick={() => { void saveAsSong() }}>Save copy…</button>
        </>
      )}
    </div>
  )
}
