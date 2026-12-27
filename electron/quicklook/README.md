# MIDI Quick Look (macOS, Apple Silicon)

Select a `.mid` or `.midi` file in Finder and press Space. The preview loads and plays the file using the macOS General MIDI sound bank, with a Play/Pause button and seek slider. Finder's Preview pane may also start playback when a file is selected. Closing or switching previews stops the old player. No network access or changes to the MIDI file are needed.

## Local build

After building the renderer and installing Electron dependencies as described in LIVE-SYNC.md, run `npm run package:darwin:local` in `electron/` on an Apple Silicon Mac with the Command Line Tools installed. This packages the local app, adds the sandboxed Quick Look extension and verifies its ad-hoc signature. Install the generated app in Applications, then launch it once. The existing Linux cross-build does not include this native extension.

The preview uses macOS's sound bank, not Signal's or FLUUUTE's synthesizer.
