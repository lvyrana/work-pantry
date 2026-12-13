import { lstat, readFile, readdir, realpath, stat } from 'node:fs/promises'
import { inventory } from './registry.mjs'
import { realpathSync } from 'node:fs'
import { hostname, homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'

const projectDir = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const DEFAULT_CONFIG = {
  scanRoots: ['~/Desktop'],
  capabilityRoots: ['~/.codex/skills', '~/.agents/skills', '~/.claude/skills'],
  explicitExcludedRoots: ['~/Library/Mobile Documents', '~/Pictures/Photos Library.photoslibrary', '~/.codex/plugins/cache'],
  maxProjectDepth: 3,
  maxProjects: 80,
  maxFilesPerProject: 30000,
}

const projectMarkers = new Set(['package.json', 'pyproject.toml', 'uv.lock', 'requirements.txt', 'Cargo.toml', 'go.mod', '.git', 'AGENTS.md', 'CLAUDE.md'])
const lockfileNames = new Set(['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lockb', 'uv.lock', 'poetry.lock', 'Pipfile.lock', 'Cargo.lock', 'go.sum'])
const runtimePinNames = new Set(['.python-version', '.node-version', '.nvmrc', 'mise.toml', '.tool-versions'])
const cacheNames = new Map([
  ['node_modules', 'Node 依赖'], ['.venv', 'Python 环境'], ['venv', 'Python 环境'], ['__pycache__', 'Python 缓存'],
  ['.cache', '通用缓存'], ['.next', 'Next.js 构建缓存'], ['dist', '构建产物'], ['build', '构建产物'],
  ['coverage', '测试覆盖缓存'], ['.pytest_cache', 'Pytest 缓存'], ['.turbo', 'Turborepo 缓存'],
])
const deliverableExtensions = new Set(['.pptx', '.docx', '.pdf', '.mp4', '.mov', '.xlsx', '.key'])
const rawExtensions = new Set(['.jpg', '.jpeg', '.heic', '.raw', '.wav', '.aiff', '.psd', '.ai'])
const officeOutputs = new Set(['.pptx', '.pdf', '.docx', '.xlsx'])
const rawDirectory = /(^|\/)(素材|原始素材|原始|原稿|raw|sources?|assets?)(\/|$)/i
const finalDirectory = /(^|\/)(成品|已交付|final|deliverables?)(\/|$)/i
const finalLabel = /终稿|终版|最终版|定稿|(?:^|[ _.\-])final(?:[ _.\-]|$)/i
const processDirSegment = /^(草稿|试排|预览|渲染预览|过程文件|过程稿|中间文件|临时|临时文件|tmp|temp|drafts?|previews?|renders?|scratch|staging|\.work|\.drafts)$/i
const processFileExtensions = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.pdf', '.mp4', '.mov', '.tmp', '.temp', '.bak', '.log', '.html', '.htm'])

function topProcessFolder(relative) {
  if (!relative) return null
  const segments = relative.split('/').filter(Boolean)
  const prefix = []
  for (const seg of segments) {
    prefix.push(seg)
    const joined = prefix.join('/')
    if (rawDirectory.test(joined) || finalDirectory.test(joined)) return null
    if (processDirSegment.test(seg)) return joined
  }
  return null
}

function reviewKind(name, ext) {
  if (!officeOutputs.has(ext)) return null
  if (/备份|(?:^|[ _.\-])backup(?:[ _.\-]|$)/i.test(name)) return '修改前备份'
  if (/预览|试看|试做|检查版|(?:^|[ _.\-])preview(?:[ _.\-]|$)/i.test(name)) return '预览与试做'
  if (!finalLabel.test(name) && /初稿|草稿|(?:^|[^a-z0-9])v\d+(?:\.\d+)*(?=$|[^a-z0-9])/i.test(name)) return '版本稿'
  return null
}
const forbiddenBasenames = new Set(['.env', '.env.local', '.env.production', '.env.development', '.git', '.ssh', '.gnupg'])
const forbiddenExtensions = new Set(['.pem', '.key', '.p12', '.pfx'])

const expand = value => path.resolve(value.replace(/^~(?=\/|$)/, homedir()))
const normalize = value => {
  const p = expand(value)
  try { return realpathSync.native(p) } catch { return p }
}
const within = (target, root) => target === root || target.startsWith(`${root}${path.sep}`)
const safeId = value => createHash('sha1').update(value).digest('hex').slice(0, 12)


async function readJsonIfExists(filePath) {
  try { return JSON.parse(await readFile(filePath, 'utf8')) } catch { return null }
}

export async function loadConfig() {
  try {
    const parsed = await readJsonIfExists(path.join(projectDir, 'work-pantry.config.json'))
      ?? await readJsonIfExists(path.join(projectDir, 'keepstate.config.json'))
      ?? {}
    const local = await readJsonIfExists(path.join(projectDir, 'work-pantry.local.json'))
      ?? await readJsonIfExists(path.join(projectDir, 'keepstate.local.json'))
      ?? {}
    return { ...DEFAULT_CONFIG, ...parsed, ...local, explicitExcludedRoots: [...new Set([...DEFAULT_CONFIG.explicitExcludedRoots, ...(parsed.explicitExcludedRoots ?? []), ...(local.explicitExcludedRoots ?? [])])] }
  } catch {
    return DEFAULT_CONFIG
  }
}

export function createGuard(config) {
  const explicit = config.explicitExcludedRoots.map(normalize)
  const matched = new Set()

  const classify = target => {
    const absolute = path.resolve(target)
    const base = path.basename(absolute)
    const lower = absolute.toLowerCase()
    if (explicit.some(root => within(absolute, root))) return 'explicit'
    if (forbiddenBasenames.has(base) || base.startsWith('.env') || forbiddenExtensions.has(path.extname(base).toLowerCase())) return 'secrets'
    if (base === '.obsidian' || lower.includes(`${path.sep}.obsidian${path.sep}`) || lower.includes('obsidian')) return 'obsidian'
    if (lower.includes(`${path.sep}mobile documents${path.sep}`) || lower.includes(`${path.sep}icloud drive${path.sep}`)) return 'icloud'
    if (lower.includes('.photoslibrary')) return 'photos'
    if (lower.includes('backups.backupdb') || lower.includes(`${path.sep}.timemachine`)) return 'timemachine'
    if (within(absolute, path.join(homedir(), '.codex', 'plugins', 'cache'))) return 'codex-cache'
    return null
  }

  return {
    excluded(target) {
      const rule = classify(target)
      if (rule) matched.add(rule === 'explicit' ? 'explicit' : rule)
      return Boolean(rule)
    },
    mark(rule) { matched.add(rule) },
    matched,
  }
}

async function safeReadDir(target, guard) {
  if (guard.excluded(target)) return []
  try { return await readdir(target, { withFileTypes: true }) } catch { return [] }
}

async function discoverProjects(root, config, guard, depth = 0, found = []) {
  if (found.length >= config.maxProjects || depth > config.maxProjectDepth || guard.excluded(root)) return found
  const entries = await safeReadDir(root, guard)
  if (!entries.length) return found
  if (entries.some(entry => entry.name === '.obsidian')) {
    guard.mark('obsidian')
    return found
  }
  const names = new Set(entries.map(entry => entry.name))
  const hasMarker = [...projectMarkers].some(marker => names.has(marker))
  const hasDeliverable = depth <= 1 && entries.some(entry => entry.isFile() && deliverableExtensions.has(path.extname(entry.name).toLowerCase()))
  const hasNamedOutput = depth <= 1 && entries.some(entry => entry.isDirectory() && /^(成品|成果|final|output|deliverables?)$/i.test(entry.name))

  if (depth > 0 && (hasMarker || hasDeliverable || hasNamedOutput)) {
    found.push(root)
    return found
  }

  for (const entry of entries) {
    if (found.length >= config.maxProjects) break
    if (!entry.isDirectory() || entry.name.startsWith('.') || cacheNames.has(entry.name)) continue
    await discoverProjects(path.join(root, entry.name), config, guard, depth + 1, found)
  }
  return found
}

async function sizeTree(target, guard, counter, maxFiles) {
  if (counter.count >= maxFiles || guard.excluded(target)) return { bytes: 0, latest: 0 }
  let info
  try { info = await lstat(target) } catch { return { bytes: 0, latest: 0 } }
  if (info.isSymbolicLink()) return { bytes: 0, latest: 0 }
  if (info.isFile()) {
    counter.count += 1
    return { bytes: info.size, latest: info.mtimeMs }
  }
  if (!info.isDirectory()) return { bytes: 0, latest: info.mtimeMs }
  const entries = await safeReadDir(target, guard)
  if (entries.some(entry => entry.name === '.obsidian')) { guard.mark('obsidian'); return { bytes: 0, latest: 0 } }
  let bytes = 0
  let latest = info.mtimeMs
  for (const entry of entries) {
    if (counter.count >= maxFiles) break
    const child = path.join(target, entry.name)
    if (guard.excluded(child)) continue
    const result = await sizeTree(child, guard, counter, maxFiles)
    bytes += result.bytes
    latest = Math.max(latest, result.latest)
  }
  return { bytes, latest }
}

async function inspectProject(root, config, guard, task = null) {
  const retained = new Set(task?.keep ?? [])
  const originals = [], sources = [], workingFiles = []
  let incomplete = false
  const entries = await safeReadDir(root, guard)
  const names = new Set(entries.map(entry => entry.name))
  const lockfiles = entries.filter(entry => entry.isFile() && lockfileNames.has(entry.name)).map(entry => entry.name)
  const runtimePinned = entries.find(entry => entry.isFile() && runtimePinNames.has(entry.name))?.name ?? null
  const cachePaths = []
  const deliverablePaths = []
  const reviewFiles = []
  const folderStats = new Map()
  let reviewBytes = 0

  function ensureFolder(folderPath) {
    let entry = folderStats.get(folderPath)
    if (!entry) {
      entry = { path: folderPath, fileCount: 0, logicalBytes: 0, retainedCount: 0, retainedSamples: [], files: [] }
      folderStats.set(folderPath, entry)
    }
    return entry
  }

  const counters = { raw: 0, deliverables: 0, workspace: 0, cache: 0, latest: 0 }
  const counter = { count: 0 }

  async function walk(current, relative = '', depth = 0) {
    if (guard.excluded(current)) return
    if (counter.count >= config.maxFilesPerProject || depth > 10) { incomplete = true; return }
    const children = await readdir(current,{withFileTypes:true}).catch(() => {incomplete=true;return []})
    if (children.some(child => child.name === '.obsidian')) { guard.mark('obsidian'); return }
    for (const child of children) {
      if (counter.count >= config.maxFilesPerProject) { incomplete = true; break }
      const absolute = path.join(current, child.name)
      const rel = path.join(relative, child.name)
      const parentProcessFolder = topProcessFolder(relative)
      if (guard.excluded(absolute)) {
        if (parentProcessFolder) {
          const entry = ensureFolder(parentProcessFolder)
          entry.retainedCount += 1
          if (entry.retainedSamples.length < 3) entry.retainedSamples.push('受保护项')
        }
        continue
      }
      if (child.isDirectory() && cacheNames.has(child.name)) {
        const sized = await sizeTree(absolute, guard, counter, config.maxFilesPerProject)
        counters.cache += sized.bytes
        counters.latest = Math.max(counters.latest, sized.latest)
        cachePaths.push({ path: rel, kind: cacheNames.get(child.name), logicalBytes: sized.bytes, lastModifiedAt: new Date(sized.latest || Date.now()).toISOString() })
        if (parentProcessFolder) {
          const entry = ensureFolder(parentProcessFolder)
          entry.retainedCount += 1
          if (entry.retainedSamples.length < 3) entry.retainedSamples.push(rel + '/')
        }
        continue
      }
      if (child.isDirectory()) {
        if (child.name.startsWith('.') && !['.work','.drafts'].includes(child.name)) {
          if (parentProcessFolder) {
            const entry = ensureFolder(parentProcessFolder)
            entry.retainedCount += 1
            if (entry.retainedSamples.length < 3) entry.retainedSamples.push(rel + '/')
          }
          continue
        }
        await walk(absolute, rel, depth + 1)
        continue
      }
      if (!child.isFile()) {
        if (parentProcessFolder) {
          const entry = ensureFolder(parentProcessFolder)
          entry.retainedCount += 1
          if (entry.retainedSamples.length < 3) entry.retainedSamples.push(rel)
        }
        continue
      }
      counter.count += 1
      let info
      try { info = await stat(absolute) } catch { incomplete = true; continue }
      counters.latest = Math.max(counters.latest, info.mtimeMs)
      const ext = path.extname(child.name).toLowerCase()
      const processFolder = topProcessFolder(relative)
      const script = /讲稿|演讲|发言稿|开场|(?:^|[ _.\-])(speech|speaker[ _-]?notes)(?:[ _.\-]|$)/i.test(child.name)
      const source = /交接|手改|手工修改|里程碑|(?:^|[ _.\-])(handoff|milestone)(?:[ _.\-]|$)/i.test(child.name)
      const isSourceNote = script || source
      const isDeliverable = deliverableExtensions.has(ext) || /(^|\/)(成品|成果|final|output|deliverables?)(\/|$)/i.test(rel)
      const isRaw = rawDirectory.test(relative) || (rawExtensions.has(ext) && !processFolder)
      const protectedFile = retained.has(rel) || finalDirectory.test(relative) || finalLabel.test(child.name)
      const file = { path: rel, logicalBytes: info.size, mtimeMs: info.mtimeMs, ino: String(info.ino), dev: String(info.dev) }
      // Exclude source notes from routine recycling, even outside process folders.
      const kind = !protectedFile && !isRaw && !isSourceNote && (reviewKind(child.name, ext) || (processFolder && processFileExtensions.has(ext) ? '预览与试做' : null))
      if (processFolder) {
        const entry = ensureFolder(processFolder)
        if (kind) {
          entry.fileCount += 1
          entry.logicalBytes += info.size
          entry.files.push(rel)
        } else {
          entry.retainedCount += 1
          if (entry.retainedSamples.length < 3) entry.retainedSamples.push(rel)
        }
      }
      if (task && isRaw) originals.push(file)
      else if (task && !kind && !protectedFile && !isDeliverable) workingFiles.push(file)
      if (task && isSourceNote && !isRaw) {
        // A separate batch-only category. Never offer a speech in manual or folder cleanup.
        const speech = script && !source && ext === '.docx'
          ? (/开场|片段|选段|结尾|opening|fragment|excerpt/i.test(child.name) ? 'fragment' : 'script') : undefined
        const speechDraft = Boolean(speech && !protectedFile && (speech === 'fragment' || reviewKind(child.name,ext)))
        sources.push({ ...file, speech, speechDraft })
      }
      if (isRaw) counters.raw += info.size
      else if (kind) {
        reviewBytes += info.size
        reviewFiles.push({ ...file, kind, processFolder })
      } else if (isDeliverable || protectedFile) {
        counters.deliverables += info.size
        deliverablePaths.push({ path: rel, exists: true, sizeBytes: info.size, flaggedFinal: protectedFile || finalLabel.test(child.name), pinned: retained.has(rel), time: info.mtimeMs })
      }
      else counters.workspace += info.size
    }
  }
  await walk(root)

  const reviewFolders = [...folderStats.values()]
    .filter(f => f.fileCount > 0)
    .map(f => ({
      ...f,
      safeToRecycleWhole: !incomplete && f.retainedCount === 0 && f.fileCount > 0,
      recommendation: !incomplete && f.retainedCount === 0
        ? '只发现过程稿，仍需核对用途'
        : '混合目录，整夹保留',
    }))
    .sort((a, b) => Number(b.safeToRecycleWhole) - Number(a.safeToRecycleWhole) || b.logicalBytes - a.logicalBytes)

  deliverablePaths.sort((a,b) => Number(b.pinned) - Number(a.pinned) || Number(b.flaggedFinal) - Number(a.flaggedFinal) || b.time - a.time)
  reviewFiles.sort((a,b) => b.logicalBytes - a.logicalBytes)
  const idleDays = (Date.now() - (counters.latest || Date.now())) / 864e5
  const isRepo = names.has('.git')
  const workingTree = isRepo ? 'unknown' : 'not_applicable'
  const blockReasons = isRepo ? ['仅做预览，执行前还需核对 Git 工作区和推送状态'] : []
  const lifecycleStatus = blockReasons.length ? 'blocked' : idleDays > 14 ? 'idle_wrap_candidate' : 'active'
  const agents = []
  if (names.has('CLAUDE.md') || names.has('.claude')) agents.push('Claude Code')
  if (names.has('AGENTS.md') || names.has('.codex')) agents.push('Codex')
  if (names.has('.gemini')) agents.push('Gemini')

  return {
    id: safeId(root), name: path.basename(root), rootPath: root.replace(homedir(), '~'), detectedAgents: agents,
    lifecycleStatus, lastActiveAt: new Date(counters.latest || Date.now()).toISOString(), isTask: Boolean(task), incomplete: incomplete || counter.count >= config.maxFilesPerProject, originals, sources, workingFiles, deliverablePaths: task ? deliverablePaths : deliverablePaths.slice(0, 8), documentCount: deliverablePaths.length,
    lockfiles, runtimePinned, reconstructTier: lockfiles.length ? 'theoretical_unverified' : 'not_reconstructible',
    git: { isRepo, workingTree, dirtyFileCount: null, unpushedCommits: null, remoteVerification: 'unverified' },
    blockReasons,
    assets: {
      rawMaterialsBytes: counters.raw,
      reviewBytes, reviewFiles, reviewFolders,
      deliverablesBytes: counters.deliverables,
      workspaceCodeBytes: counters.workspace,
      reconstructibleCacheLogicalBytes: counters.cache,
      reconstructibleCacheFreeable: {
        minBytes: 0, maxBytes: counters.cache, confidence: 'low',
        rationale: '仅记录缓存文件逻辑大小，独占磁盘空间未测量',
      },
      cachePaths,
    },
  }
}

export async function taskReport(target, suppliedConfig) {
  const config = suppliedConfig ?? await loadConfig()
  const root = await realpath(expand(target))
  const guard = createGuard(config)
  if (!config.scanRoots.some(p => within(root, normalize(p)) && root !== normalize(p))) throw Error('请选择已登记范围内的一个任务文件夹')
  for (let p=root; p!==path.dirname(p); p=path.dirname(p)) {
    if (guard.excluded(p) || await stat(path.join(p,'.obsidian')).then(()=>true,()=>false)) throw Error('这个目录在保护范围内')
  }
  if (!(await stat(root)).isDirectory()) throw Error('需要一个任务文件夹')
  // A registered keep must also survive a review opened at a parent or subdirectory.
  const keep = []
  for (const task of config.tasks ?? []) {
    for (const pin of task.keep ?? []) {
      const file = path.resolve(normalize(task.root), pin)
      if (within(file,root)) keep.push(path.relative(root,file))
    }
  }
  return inspectProject(root,config,guard,{ keep })
}

export async function createSnapshot(inputConfig) {
  const startedAt = Date.now()
  const config = { ...DEFAULT_CONFIG, ...(inputConfig ?? await loadConfig()) }
  const guard = createGuard(config)
  const roots = config.scanRoots.map(normalize)
  const discovered = []
  for (const root of roots) await discoverProjects(root, config, guard, 0, discovered)
  const projects = []
  const taskRoots = (config.tasks ?? []).map(t => normalize(t.root))
  for (const task of config.tasks ?? []) projects.push(await taskReport(task.root,config))
  for (const root of discovered) {
    if (taskRoots.some(t => within(root,t))) continue
    const projectGuard = createGuard({ ...config, explicitExcludedRoots: [...config.explicitExcludedRoots, ...taskRoots] })
    projects.push(await inspectProject(root,config,projectGuard))
    for (const rule of projectGuard.matched) guard.matched.add(rule)
  }
  const capabilities = await inventory(config.capabilityRoots, guard)
  const logicalTotalBytes = projects.reduce((sum, project) => sum + project.assets.rawMaterialsBytes + project.assets.deliverablesBytes + project.assets.reviewBytes + project.assets.workspaceCodeBytes + project.assets.reconstructibleCacheLogicalBytes, 0)
  const minBytes = projects.reduce((sum, project) => sum + project.assets.reconstructibleCacheFreeable.minBytes, 0)
  const maxBytes = projects.reduce((sum, project) => sum + project.assets.reconstructibleCacheFreeable.maxBytes, 0)
  const rules = [
    ['obsidian', 'Obsidian 笔记库', ['**/.obsidian/**']],
    ['icloud', 'iCloud 同步目录', ['~/Library/Mobile Documents/**']],
    ['photos', '系统照片库', ['**/*.photoslibrary/**']],
    ['timemachine', 'Time Machine', ['/Volumes/*/Backups.backupdb/**']],
    ['codex-cache', 'Codex 官方缓存', ['~/.codex/plugins/cache/**']],
    ['secrets', '.env 与密钥文件', ['**/.env*', '**/*.pem', '**/*.key']],
  ]
  return {
    schemaVersion: '0.1.0', dataSource: 'live_scan', scannedAt: new Date().toISOString(),
    scanDurationMs: Date.now() - startedAt, hostName: hostname(), profile: config.profile, exclusionVerifiedAt: new Date().toISOString(),
    exclusionRules: rules.map(([ruleId, label, patterns]) => ({ ruleId, label, patterns, active: true, matchedEntrySkipped: guard.matched.has(ruleId) || (ruleId === 'obsidian' && guard.matched.has('explicit')) })),
    spaceLedger: {
      logicalTotalBytes,
      estimatedFreeable: { minBytes, maxBytes, confidence: 'low', rationale: '缓存文件逻辑大小，独占磁盘空间未测量' },
      trashedBytes: 0,
      verifiedFreedBytes: 0,
    },
    projects: projects.sort((a, b) => b.lastActiveAt.localeCompare(a.lastActiveAt)),
    capabilities,
  }
}
