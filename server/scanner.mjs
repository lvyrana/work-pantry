import { access, readFile, readdir, stat } from 'node:fs/promises'
import { constants } from 'node:fs'
import { hostname, homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'

const projectDir = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const DEFAULT_CONFIG = {
  scanRoots: ['~/Desktop'],
  capabilityRoots: ['~/.codex/skills', '~/.agents/skills'],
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
const forbiddenBasenames = new Set(['.env', '.env.local', '.env.production', '.env.development', '.git', '.ssh', '.gnupg'])
const forbiddenExtensions = new Set(['.pem', '.key', '.p12', '.pfx'])

const expand = value => path.resolve(value.replace(/^~(?=\/|$)/, homedir()))
const normalize = value => path.resolve(expand(value))
const within = (target, root) => target === root || target.startsWith(`${root}${path.sep}`)
const safeId = value => createHash('sha1').update(value).digest('hex').slice(0, 12)
const exists = async target => access(target, constants.F_OK).then(() => true).catch(() => false)

export async function loadConfig() {
  try {
    const parsed = JSON.parse(await readFile(path.join(projectDir, 'keepstate.config.json'), 'utf8'))
    let local = {}
    try { local = JSON.parse(await readFile(path.join(projectDir, 'keepstate.local.json'), 'utf8')) } catch {}
    return { ...DEFAULT_CONFIG, ...parsed, ...local }
  } catch {
    return DEFAULT_CONFIG
  }
}

function createGuard(config) {
  const explicit = config.explicitExcludedRoots.map(normalize)
  const matched = new Set()

  const classify = target => {
    const absolute = normalize(target)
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
  try { info = await stat(target) } catch { return { bytes: 0, latest: 0 } }
  if (info.isFile()) {
    counter.count += 1
    return { bytes: info.size, latest: info.mtimeMs }
  }
  if (!info.isDirectory()) return { bytes: 0, latest: info.mtimeMs }
  const entries = await safeReadDir(target, guard)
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

async function inspectProject(root, config, guard) {
  const entries = await safeReadDir(root, guard)
  const names = new Set(entries.map(entry => entry.name))
  const lockfiles = entries.filter(entry => entry.isFile() && lockfileNames.has(entry.name)).map(entry => entry.name)
  const runtimePinned = entries.find(entry => entry.isFile() && runtimePinNames.has(entry.name))?.name ?? null
  const cachePaths = []
  const deliverablePaths = []
  const counters = { raw: 0, deliverables: 0, workspace: 0, cache: 0, latest: 0 }
  const counter = { count: 0 }

  async function walk(current, relative = '', depth = 0) {
    if (counter.count >= config.maxFilesPerProject || guard.excluded(current) || depth > 10) return
    const children = await safeReadDir(current, guard)
    if (children.some(child => child.name === '.obsidian')) { guard.mark('obsidian'); return }
    for (const child of children) {
      if (counter.count >= config.maxFilesPerProject) break
      const absolute = path.join(current, child.name)
      if (guard.excluded(absolute)) continue
      const rel = path.join(relative, child.name)
      if (child.isDirectory() && cacheNames.has(child.name)) {
        const sized = await sizeTree(absolute, guard, counter, config.maxFilesPerProject)
        counters.cache += sized.bytes
        counters.latest = Math.max(counters.latest, sized.latest)
        cachePaths.push({ path: rel, kind: cacheNames.get(child.name), logicalBytes: sized.bytes, lastModifiedAt: new Date(sized.latest || Date.now()).toISOString() })
        continue
      }
      if (child.isDirectory()) {
        if (child.name === '.git' || child.name.startsWith('.')) continue
        await walk(absolute, rel, depth + 1)
        continue
      }
      counter.count += 1
      let info
      try { info = await stat(absolute) } catch { continue }
      counters.latest = Math.max(counters.latest, info.mtimeMs)
      const ext = path.extname(child.name).toLowerCase()
      const isDeliverable = deliverableExtensions.has(ext) || /(^|\/)(成品|成果|final|output|deliverables?)(\/|$)/i.test(rel)
      const isRaw = rawExtensions.has(ext) || /(^|\/)(素材|原始|raw|source|assets?)(\/|$)/i.test(rel)
      if (isDeliverable) {
        counters.deliverables += info.size
        if (deliverablePaths.length < 8) deliverablePaths.push({ path: rel, exists: true, sizeBytes: info.size })
      } else if (isRaw) counters.raw += info.size
      else counters.workspace += info.size
    }
  }
  await walk(root)

  const minBytes = Math.round(counters.cache * .76)
  const idleDays = (Date.now() - (counters.latest || Date.now())) / 864e5
  const isRepo = names.has('.git')
  const workingTree = isRepo ? 'unknown' : 'not_applicable'
  const blockReasons = isRepo ? ['Git 工作区未执行动态验证，V0.1 暂不允许执行收尾'] : []
  const lifecycleStatus = blockReasons.length ? 'blocked' : idleDays > 14 ? 'idle_wrap_candidate' : 'active'
  const agents = []
  if (names.has('CLAUDE.md') || names.has('.claude')) agents.push('Claude Code')
  if (names.has('AGENTS.md') || names.has('.codex')) agents.push('Codex')
  if (names.has('.gemini')) agents.push('Gemini')

  return {
    id: safeId(root), name: path.basename(root), rootPath: root.replace(homedir(), '~'), detectedAgents: agents,
    lifecycleStatus, lastActiveAt: new Date(counters.latest || Date.now()).toISOString(), deliverablePaths,
    lockfiles, runtimePinned, reconstructTier: lockfiles.length ? 'theoretical_unverified' : 'not_reconstructible',
    git: { isRepo, workingTree, dirtyFileCount: null, unpushedCommits: null, remoteVerification: 'unverified' },
    blockReasons,
    assets: {
      rawMaterialsBytes: counters.raw,
      deliverablesBytes: counters.deliverables,
      workspaceCodeBytes: counters.workspace,
      reconstructibleCacheLogicalBytes: counters.cache,
      reconstructibleCacheFreeable: {
        minBytes, maxBytes: counters.cache, confidence: counters.cache ? 'medium' : 'low',
        rationale: counters.cache ? '按静态缓存类型估算；APFS 共享块未实测' : '未识别到标准缓存目录',
      },
      cachePaths,
    },
  }
}

async function inspectSkills(roots, guard) {
  const capabilities = []
  const seen = new Set()
  for (const rootValue of roots) {
    const root = expand(rootValue)
    const entries = await safeReadDir(root, guard)
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.') || seen.has(entry.name)) continue
      const skillPath = path.join(root, entry.name)
      const skillFile = path.join(skillPath, 'SKILL.md')
      if (!(await exists(skillFile))) continue
      seen.add(entry.name)
      let declaredVersion = null
      try {
        const head = (await readFile(skillFile, 'utf8')).slice(0, 4096)
        declaredVersion = head.match(/^version:\s*['"]?([^'"\n]+)['"]?/m)?.[1]?.trim() ?? null
      } catch {}
      const children = await safeReadDir(skillPath, guard)
      capabilities.push({
        id: `skill-${safeId(skillPath)}`, name: entry.name, kind: 'skill', configPath: skillPath.replace(homedir(), '~'),
        declaredVersion, usedBy: root.includes('.agents') ? ['共享 Agent'] : ['Codex'], hasLocalModifications: false,
        permissions: {
          network: 'unknown_static', fileWrite: 'unknown_static', secretsEnvRef: false,
          executableScripts: children.some(child => child.name === 'scripts' && child.isDirectory()),
          dataScopeNote: '仅静态登记；未执行脚本或网络探针',
        },
      })
    }
  }
  return capabilities
}

async function inspectKnownTools() {
  const known = [
    ['Codex', 'agent', '/Applications/Codex.app', ['Codex']],
    ['Antigravity', 'agent', '/Applications/Antigravity.app', ['Antigravity']],
    ['Hermes', 'agent', '/Applications/Hermes.app', ['Hermes']],
    ['AWS Quick', 'agent', '/Applications/Amazon Quick.app', ['AWS Quick']],
    ['Codex CLI', 'cli', '/opt/homebrew/bin/codex', ['Codex']],
    ['Claude Code', 'cli', '/opt/homebrew/bin/claude', ['Claude Code']],
    ['Node.js', 'cli', '/opt/homebrew/bin/node', ['本机项目']],
  ]
  const records = []
  for (const [name, kind, target, usedBy] of known) {
    if (!(await exists(target))) continue
    records.push({
      id: `${kind}-${safeId(target)}`, name, kind, configPath: target, declaredVersion: null, usedBy,
      hasLocalModifications: false,
      permissions: { network: 'unknown_static', fileWrite: 'unknown_static', secretsEnvRef: false, executableScripts: kind === 'cli', dataScopeNote: '仅确认安装路径存在；未运行版本命令' },
    })
  }
  const mcpConfig = path.join(homedir(), '.codex', 'config.toml')
  if (await exists(mcpConfig)) records.push({
    id: 'mcp-codex-config', name: 'Codex MCP 配置', kind: 'mcp', configPath: '~/.codex/config.toml', declaredVersion: null, usedBy: ['Codex'],
    hasLocalModifications: false,
    permissions: { network: 'unknown_static', fileWrite: 'unknown_static', secretsEnvRef: false, executableScripts: false, dataScopeNote: '为避免凭证泄漏，V0.1 不读取配置正文' },
  })
  return records
}

export async function createSnapshot(inputConfig) {
  const startedAt = Date.now()
  const config = { ...DEFAULT_CONFIG, ...(inputConfig ?? await loadConfig()) }
  const guard = createGuard(config)
  const roots = config.scanRoots.map(expand)
  const discovered = []
  for (const root of roots) await discoverProjects(root, config, guard, 0, discovered)
  const projects = []
  for (const root of discovered) projects.push(await inspectProject(root, config, guard))
  const capabilities = [
    ...await inspectSkills(config.capabilityRoots, guard),
    ...await inspectKnownTools(),
  ]
  const logicalTotalBytes = projects.reduce((sum, project) => sum + project.assets.rawMaterialsBytes + project.assets.deliverablesBytes + project.assets.workspaceCodeBytes + project.assets.reconstructibleCacheLogicalBytes, 0)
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
      estimatedFreeable: { minBytes, maxBytes, confidence: maxBytes ? 'medium' : 'low', rationale: '标准缓存目录逻辑体积的保守区间；APFS 独占块未实测' },
      trashedBytes: 0,
      verifiedFreedBytes: 0,
    },
    projects: projects.sort((a, b) => b.lastActiveAt.localeCompare(a.lastActiveAt)),
    capabilities,
  }
}
