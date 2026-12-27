import { describe, expect, it, vi } from "vitest"
import { equalBytes, LiveSync, type LiveSyncStatus } from "./LiveSync"

const data = (n: number) => Uint8Array.of(n).buffer

const fixture = () => {
  let disk = data(1)
  let local = data(1)
  let path = "/project/music.midi"
  let now = 0
  let status: LiveSyncStatus = "off"
  let saved = true
  const write = vi.fn(async (_path: string, expected: ArrayBuffer, next: ArrayBuffer) => {
    if (!equalBytes(expected, disk)) return false
    disk = next
    return true
  })
  const reload = vi.fn((bytes: ArrayBuffer) => { local = bytes })
  const session = new LiveSync(path, {
    current: () => ({ path, bytes: local, saved }),
    read: async () => disk,
    write,
    canonical: (bytes) => bytes,
    reload,
    markSaved: (bytes) => { if (equalBytes(local, bytes)) saved = true },
    status: (next) => { status = next },
    now: () => now,
  })
  return {
    session, write, reload,
    edit: (n: number) => { local = data(n); saved = false },
    external: (n: number) => { disk = data(n) },
    advance: (ms: number) => { now += ms },
    switchFile: () => { path = "/other.mid" },
    disk: () => new Uint8Array(disk)[0],
    status: () => status,
    saved: () => saved,
    connect: async () => { await session.tick(); await session.tick() },
  }
}

describe("Live Sync", () => {
  it("debounces editor changes and does not reload its own write", async () => {
    const f = fixture()
    await f.connect()
    f.edit(2)
    await f.session.tick()
    f.advance(299)
    await f.session.tick()
    expect(f.write).not.toHaveBeenCalled()
    f.advance(1)
    await f.session.tick()
    await f.session.tick()
    expect(f.disk()).toBe(2)
    expect(f.saved()).toBe(true)
    expect(f.write).toHaveBeenCalledTimes(1)
    expect(f.reload).not.toHaveBeenCalled()
  })

  it("reloads a stable external revision without writing it back", async () => {
    const f = fixture()
    await f.connect()
    f.external(3)
    await f.session.tick()
    expect(f.reload).not.toHaveBeenCalled()
    await f.session.tick()
    expect(f.reload).toHaveBeenCalledTimes(1)
    expect(f.write).not.toHaveBeenCalled()
  })

  it("pauses on simultaneous edits until explicitly reloaded", async () => {
    const f = fixture()
    await f.connect()
    f.edit(2)
    f.external(3)
    await f.session.tick()
    await f.session.tick()
    await f.session.tick(true)
    expect(f.status()).toBe("conflict")
    expect(f.write).not.toHaveBeenCalled()
    expect(f.saved()).toBe(false)
    expect(f.disk()).toBe(3)
    await f.session.reloadDisk()
    expect(f.status()).toBe("watching")
    expect(f.saved()).toBe(true)
    expect(f.reload).toHaveBeenCalledTimes(1)
  })

  it("does not lose an edit made while the guarded write is pending", async () => {
    const f = fixture()
    await f.connect()
    f.edit(2)
    f.write.mockImplementationOnce(async () => { f.edit(3); return true })
    await f.session.tick(true)
    expect(f.saved()).toBe(false)
  })

  it("does not write after a guarded write detects a race", async () => {
    const f = fixture()
    await f.connect()
    f.edit(2)
    f.write.mockImplementationOnce(async () => false)
    await f.session.tick(true)
    expect(f.status()).toBe("conflict")
    expect(f.saved()).toBe(false)
  })

  it("stops when the active path changes", async () => {
    const f = fixture()
    await f.connect()
    f.edit(2)
    f.switchFile()
    await f.session.tick(true)
    expect(f.status()).toBe("off")
    expect(f.write).not.toHaveBeenCalled()
  })
})
