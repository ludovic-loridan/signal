export type LiveSyncStatus = "off" | "watching" | "saving" | "pending" | "conflict" | "error"

export interface LiveSnapshot {
  path: string
  saved: boolean
  bytes: ArrayBuffer
}

export interface LiveSyncIO {
  current: () => LiveSnapshot
  read: (path: string) => Promise<ArrayBuffer>
  write: (path: string, expected: ArrayBuffer, next: ArrayBuffer) => Promise<boolean>
  canonical: (bytes: ArrayBuffer, path: string) => ArrayBuffer
  reload: (bytes: ArrayBuffer, path: string) => void
  markSaved: (bytes: ArrayBuffer) => void
  status: (status: LiveSyncStatus, detail?: string) => void
  now?: () => number
}

export const equalBytes = (a: ArrayBuffer, b: ArrayBuffer) => {
  if (a.byteLength !== b.byteLength) return false
  const x = new Uint8Array(a)
  const y = new Uint8Array(b)
  return x.every((value, index) => value === y[index])
}

// A session has one file and one confirmed disk revision. Compare both raw
// disk bytes and serialized editor bytes, not timestamps or the saved flag.
export class LiveSync {
  private disk: ArrayBuffer | null = null
  private candidate: ArrayBuffer | null = null
  private base: ArrayBuffer
  private lastLocal: ArrayBuffer
  private changedAt: number
  private timer: ReturnType<typeof setInterval> | null = null
  private enabled = true
  private busy = false
  private blocked = false

  readonly path: string
  private readonly io: LiveSyncIO

  constructor(path: string, io: LiveSyncIO) {
    this.path = path
    this.io = io
    const current = io.current()
    if (current.path !== path || !current.saved || !path) {
      throw new Error("Save or open a local MIDI file before enabling Live Sync.")
    }
    this.base = current.bytes
    this.lastLocal = current.bytes
    this.changedAt = this.now()
  }

  private now() {
    return this.io.now?.() ?? Date.now()
  }

  get isEnabled() { return this.enabled }

  start() {
    if (this.timer !== null || !this.enabled) return
    this.io.status("watching", "Connecting to file…")
    this.timer = setInterval(() => { void this.tick() }, 150)
    void this.tick()
  }

  stop() {
    this.enabled = false
    if (this.timer !== null) clearInterval(this.timer)
    this.timer = null
    this.io.status("off")
  }

  private stillCurrent() {
    return this.enabled && this.io.current().path === this.path
  }

  private conflict() {
    this.blocked = true
    this.io.status("conflict", "Both the editor and disk changed. Reload disk or save your edits as a separate copy.")
  }

  async tick(force = false) {
    if (!this.enabled || this.busy || this.blocked) return
    if (!this.stillCurrent()) {
      this.stop()
      return
    }
    this.busy = true
    try {
      const disk = await this.io.read(this.path)
      if (!this.stillCurrent()) return
      const local = this.io.current()
      if (!equalBytes(local.bytes, this.lastLocal)) {
        this.lastLocal = local.bytes
        this.changedAt = this.now()
      }
      const dirty = !equalBytes(local.bytes, this.base)

      if (this.disk === null || !equalBytes(disk, this.disk)) {
        // Wait until a changed file has been observed twice; an external editor
        // may be replacing or rewriting it. Never write over an unreadable file.
        if (this.candidate === null || !equalBytes(disk, this.candidate)) {
          this.candidate = disk
          this.io.status("pending", "Checking disk changes…")
          return
        }
        const canonical = this.io.canonical(disk, this.path)
        const diskMatchesLocal = equalBytes(canonical, local.bytes)
        const initialBaseline = this.disk === null && equalBytes(canonical, this.base)
        if (dirty && !diskMatchesLocal && !initialBaseline) {
          this.conflict()
          return
        }
        if (!initialBaseline) {
          if (!diskMatchesLocal) this.io.reload(disk, this.path)
          this.base = this.io.current().bytes
          this.lastLocal = this.base
          this.disk = disk
          this.candidate = null
          this.io.markSaved(this.base)
          this.io.status("watching", "Disk changes synced")
          return
        }
        this.disk = disk
        this.candidate = null
      } else {
        this.candidate = null
      }

      if (!dirty) {
        this.io.markSaved(local.bytes)
        this.io.status("watching", "All changes saved · watching disk")
        return
      }
      if (!force && this.now() - this.changedAt < 300) {
        this.io.status("pending", "Unsaved changes…")
        return
      }
      this.io.status("saving")
      const written = await this.io.write(this.path, disk, local.bytes)
      if (!this.stillCurrent()) return
      if (!written) {
        this.conflict()
        return
      }
      this.disk = local.bytes
      this.base = local.bytes
      this.io.markSaved(local.bytes)
      this.io.status("watching", "All changes saved · watching disk")
    } catch (error) {
      if (this.enabled) {
        this.io.status("error", error instanceof Error ? error.message : String(error))
      }
    } finally {
      this.busy = false
    }
  }

  // Explicit conflict resolution. A failed parse/read leaves the editor intact.
  async reloadDisk() {
    if (!this.enabled || this.busy) return
    this.busy = true
    try {
      const before = this.io.current()
      const disk = await this.io.read(this.path)
      if (!this.stillCurrent() || !equalBytes(before.bytes, this.io.current().bytes)) return
      this.io.canonical(disk, this.path)
      this.io.reload(disk, this.path)
      this.disk = disk
      this.base = this.io.current().bytes
      this.lastLocal = this.base
      this.candidate = null
      this.blocked = false
      this.io.markSaved(this.base)
      this.io.status("watching", "Disk changes synced")
    } catch (error) {
      this.io.status(this.blocked ? "conflict" : "error", error instanceof Error ? error.message : String(error))
    } finally {
      this.busy = false
    }
  }
}

let active: LiveSync | null = null
export const startLiveSync = (path: string, io: LiveSyncIO) => {
  stopLiveSync()
  active = new LiveSync(path, io)
  active.start()
}
export const stopLiveSync = () => {
  active?.stop()
  active = null
}
export const reloadLiveSyncDisk = () => active?.reloadDisk()
export const saveLiveSyncPath = (path: string) =>
  active?.isEnabled && active.path === path ? active.tick(true) : null
