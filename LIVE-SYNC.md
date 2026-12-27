# Signal Live Sync (FLUUUTE)

An opt-in desktop workflow for editing the same local `.mid` or `.midi` from Signal, scripts and a game simulator.

## Use

1. Open a local MIDI file or save a new song to a local MIDI file first.
2. Click **Live Sync OFF** in the top navigation bar to enable it.
3. Edit notes normally. Signal saves after a short debounce (300 ms after the last observed change; polling every 150 ms).
4. When a script updates the MIDI, Signal waits for a stable disk revision, then reloads it without resetting the piano-roll zoom or scroll. Playback stops at the current position. It attempts to restore the active track by name/channel, then index.
5. Turn Live Sync off whenever you want manual saving again. Opening a different file or saving a copy stops the session.

If the on-disk and editor versions both change, Live Sync pauses. Use **Reload disk** (you will confirm discarding your local edits) or **Save copy…** to keep your version in a different file. Temporary read/parse errors are retried and never trigger a write.

External reload clears note/control selections, undo/redo history and mute/solo to avoid stale track/event IDs. If live sync is off, the existing manual save behavior is unchanged.

## Build locally

The upstream project currently requires Node 24 and pnpm 10.34.5 (see `package.json`). With those installed:

```sh
git clone --branch fluuute-live-sync https://github.com/ludovic-loridan/signal.git
cd signal
pnpm install --frozen-lockfile
pnpm exec turbo run build --filter='./packages/*'
npm ci --prefix electron
pnpm dev:electron
```

For a separate local macOS package:

```sh
SKIP_SIGNING=true pnpm package:electron:darwin
```

The fork's desktop bundle is named Signal Live Sync and uses a separate macOS bundle identifier for Darwin packages. Do not replace an existing Signal installation until the fork has been tested. Packaging or launching a self-built app may require local signing/configuration. The fork workflow builds an unsigned Apple Silicon artifact when GitHub Actions is enabled; it uses placeholder Firebase settings for the local-only workflow. If developing locally, use the same environment variables from the workflow if the upstream app requires Firebase configuration. This project does not modify FLUUUTE or its simulator.

## Safety and verification

- The disk revision is compared by exact bytes, not timestamps.
- Updates are staged in a temporary file in the same directory and atomically renamed after a second comparison. Symlinks and hard links are rejected.
- There is still a narrow unavoidable race between the final check and atomic rename if another process writes without coordinating. For strict cross-process safety, have all writers share an advisory lock.
- Unit tests: `pnpm --dir app test -- src/services/LiveSync.test.ts`
- The low-level sync engine and the guarded writer have been exercised with Node on macOS; verify the entire desktop build and UI on a disposable MIDI before using it on a production level.
