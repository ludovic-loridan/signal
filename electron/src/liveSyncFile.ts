import { randomUUID } from "node:crypto"
import { lstat, open, readFile, rename, unlink } from "node:fs/promises"
import { basename, dirname, isAbsolute, join } from "node:path"

// Stage a complete MIDI next to the destination and atomically replace it only
// if its bytes still match the revision the renderer read. External writers
// that do not coordinate with us can still race the final compare/rename.
export async function writeMidiIfUnchanged(
  path: string,
  expected: ArrayBuffer,
  data: ArrayBuffer,
): Promise<boolean> {
  if (!isAbsolute(path) || !/\.midi?$/i.test(path)) {
    throw new Error("Live Sync requires an absolute MIDI file path.")
  }
  const stat = await lstat(path)
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1) {
    throw new Error("Live Sync requires a regular MIDI file, not a link.")
  }
  const previous = Buffer.from(expected)
  if (!(await readFile(path)).equals(previous)) return false
  const temp = join(dirname(path), "." + basename(path) + "." + randomUUID() + ".tmp")
  try {
    const file = await open(temp, "wx", stat.mode & 0o777)
    try {
      await file.writeFile(Buffer.from(data))
      await file.sync()
    } finally {
      await file.close()
    }
    const current = await lstat(path)
    if (!current.isFile() || current.isSymbolicLink() || current.ino !== stat.ino ||
        !(await readFile(path)).equals(previous)) return false
    await rename(temp, path)
    return true
  } finally {
    await unlink(temp).catch(() => undefined)
  }
}
