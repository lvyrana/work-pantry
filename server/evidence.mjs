import path from 'node:path'
import { localize } from './language.mjs'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { lstat, realpath } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { taskReport } from './scanner.mjs'

const run = promisify(execFile)
const helper = fileURLToPath(new URL('./office_facts.py', import.meta.url))
const digest = text => createHash('sha256').update(text).digest('hex')
export const fingerprint = obj => digest(JSON.stringify(obj))
export async function fileHash(file) {
  const sum = createHash('sha256')
  for await (const part of createReadStream(file)) sum.update(part)
  return sum.digest('hex')
}

// No shell, no extracted files. Optional readers return a hold on failure.
async function facts(file) {
  const opts = { cwd: path.dirname(helper), timeout: 20000, maxBuffer: 8*1024*1024 }
  try {
    if (/\.(pptx|docx|xlsx)$/i.test(file)) {
      const { stdout } = await run('python3', ['-I','-B',helper,file], opts)
      return JSON.parse(stdout)
    }
    if (/\.pdf$/i.test(file)) {
      const { stdout } = await run('pdftotext', ['-layout',file,'-'], opts)
      const pages = stdout.split('\f')
      if (!pages.at(-1).trim()) pages.pop()
      const bodies = pages.map(s => s.trim() ? digest(s.trim()) : null)
      return { pages: bodies.length, bodies, unavailable: !bodies.some(Boolean) }
    }
    return {}
  } catch { return { unavailable: true } }
}

export async function snapshot(target, config, lang = 'zh') {
  const root = await realpath(target)
  const task = await taskReport(root, config)
  if (task.incomplete) throw Error('扫描不完整，无法生成整批方案')
  const sources = new Map(task.sources.map(f => [f.path,f]))
  const paths = new Map()
  for (const f of task.deliverablePaths) {
    paths.set(f.path, f.pinned ? '指定保留' : f.flaggedFinal ? '交付线索' : '对照')
  }
  for (const [name, f] of sources) paths.set(name, f.speechDraft ? '待核讲稿' : '讲稿或交接')
  for (const f of task.assets.reviewFiles) paths.set(f.path, f.kind)
  // Never read raw material for content comparisons, even if its name resembles a note.
  for (const f of task.originals) paths.delete(f.path)
  const candidates = new Set(task.assets.reviewFiles.map(f => f.path))
  for (const f of task.sources) if (f.speechDraft) candidates.add(f.path)
  const files = []
  for (const rel of [...paths.keys()].sort()) {
    const absolute = path.join(root, rel)
    const st = await lstat(absolute)
    if (!st.isFile() || await realpath(absolute) !== absolute) throw Error('文件路径已变化，请重新核对')
    const sha256 = await fileHash(absolute)
    const info = await facts(absolute)
    const after = await lstat(absolute)
    if (after.ino !== st.ino || after.dev !== st.dev || after.size !== st.size ||
        after.mtimeMs !== st.mtimeMs || after.ctimeMs !== st.ctimeMs) throw Error('读取时文件已变化，请重新核对')
    files.push({ id: files.length + 1, path: rel, candidate: candidates.has(rel), kind: localize(lang, paths.get(rel)),
      logicalBytes: st.size, ino: String(st.ino), dev: String(st.dev), mtimeMs: st.mtimeMs,
      links: st.nlink, sha256, info, speech: sources.get(rel)?.speech })
  }
  return { format: 'work-pantry-review-v1', root, files, ...(lang === 'en' ? {lang} : {}) }
}

const stem = name => name.replace(/\.[^.]+$/, '').replace(/[_ .-]?(预览|试看版|preview)$/i,'').toLowerCase()

// Keep facts separate from decisions. Index pages once instead of prompting with every deck.
export function brief(review) {
  const { files } = review
  const copies = new Map(), bodies = new Map(), notes = new Map(), media = new Map()
  function add(index, key, id) {
    if (!key) return
    if (!index.has(key)) index.set(key, new Set())
    index.get(key).add(id)
  }
  for (const f of files) {
    add(copies, f.sha256, f.id)
    for (const key of f.info.bodies ?? []) add(bodies, key, f.id)
    for (const [,key] of f.info.notes ?? []) add(notes, key, f.id)
    for (const key of f.info.media ?? []) add(media, key, f.id)
  }
  const rows = files.map(f => {
    const info = f.info
    const row = { id: f.id, path: f.path, kind: f.kind, bytes: f.logicalBytes }
    if (f.speech) row.speech = f.speech
    if (info.pages) row.pages = info.pages
    if (!f.candidate) row.protected = true
    if (f.links > 1) row.hardlink = true
    if (info.unavailable) row.unreadable = true
    if (info.missingMediaPages?.length) row.missingMediaPages = info.missingMediaPages
    const same = copies.get(f.sha256)
    if (same.size > 1) row.sameAs = [...same].find(id => id !== f.id)
    if (info.notes?.length) {
      row.notePages = new Set(info.notes.map(([page]) => page)).size
      row.uniqueNotePages = [...new Set(info.notes.filter(([,k]) => notes.get(k).size === 1).map(([page]) => page))]
    }
    if (info.media?.length) row.uniqueMedia = info.media.filter(k => media.get(k).size === 1).length
    if (info.embeddings?.length) row.embeddedFiles = info.embeddings.length
    if (f.candidate && info.bodies?.length) {
      const overlap = new Map()
      for (const k of info.bodies) {
        for (const id of bodies.get(k) ?? []) if (id !== f.id) overlap.set(id,(overlap.get(id) ?? 0) + 1)
      }
      const [best] = [...overlap].sort((a,b) => b[1]-a[1])
      if (best) {
        row.matchId = best[0]
        row.matchingTextPages = best[1]
        row.checkPages = info.bodies.flatMap((k,i) => bodies.get(k)?.has(best[0]) ? [] : [i+1])
      }
    }
    if (f.candidate && /\.pdf$/i.test(f.path)) {
      const shorter = files.find(x => /\.pptx$/i.test(x.path) && stem(x.path) === stem(f.path) && x.info.pages < info.pages)
      if (shorter) row.shorterSource = shorter.id
    }
    return row
  })
  return { reviewId: fingerprint(review), root: review.root, rows }
}
