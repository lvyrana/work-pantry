import { access, readFile, readdir, realpath, stat } from 'node:fs/promises'
import path from 'node:path'
import { homedir } from 'node:os'
import { createHash } from 'node:crypto'

const home = homedir()
const short = p => p.startsWith(home + '/') ? '~' + p.slice(home.length) : p
const expand = p => p.replace(/^~(?=\/|$)/, home)
const jsonFile = async p => { try { return JSON.parse(await readFile(p,'utf8')) } catch { return {} } }
const exists = p => access(p).then(() => true, () => false)
const repoName = /^[\w.-]+\/[\w.-]+$/
function record(name, kind, location, user) {
  const id = createHash('sha256').update(kind + location + name).digest('hex').slice(0,16)
  return { id, name, kind, configPath: short(location), usedBy: [user], declaredVersion: null, source: null,
    hasLocalModifications: null, permissions: { network:'unknown_static', fileWrite:'unknown_static', secretsEnvRef:null, executableScripts:false, dataScopeNote:'静态记录' } }
}
export async function inventory(roots, guard) {
  const records = [], byReal = new Map()
  const lock = (await jsonFile(path.join(home,'.agents/.skill-lock.json'))).skills ?? {}
  for (const root of roots.map(expand)) {
    if (guard.excluded(root)) continue
    const user = root.includes('/.claude/') ? 'Claude Code' : 'Codex'
    for (const entry of await readdir(root,{withFileTypes:true}).catch(()=>[])) {
      if (entry.name.startsWith('.') || !(entry.isDirectory() || entry.isSymbolicLink())) continue
      const at = path.join(root,entry.name)
      const dest = await realpath(at).catch(()=>null)
      if (!dest || guard.excluded(dest)) continue
      const skill = path.join(dest,'SKILL.md')
      if (!(await exists(skill))) continue
      if (byReal.has(dest)) {
        const r = byReal.get(dest)
        if (!r.usedBy.includes(user)) r.usedBy.push(user)
        continue
      }
      const r = record(entry.name,'skill',dest,user)
      byReal.set(dest,r)
      const header = (await readFile(skill,'utf8').catch(()=>'')).split(/^---\s*$/m)[1] ?? ''
      r.declaredVersion = header.match(/^version:\s*['"]?([\w.\-]+)/m)?.[1] ?? null
      r.permissions.executableScripts = await exists(path.join(dest,'scripts'))
      const metadata = lock[entry.name]
      if (metadata?.sourceType === 'github' && repoName.test(metadata.source) && /^([\w. -]+\/)*SKILL\.md$/.test(metadata.skillPath ?? '') && !metadata.skillPath.includes('..')) {
        r.source = 'https://github.com/' + metadata.source
        r.updateRef = {repo:metadata.source,file:metadata.skillPath}
      }
      records.push(r)
    }
  }
  const codexFile = path.join(home,'.codex/config.toml')
  const toml = await readFile(codexFile,'utf8').catch(()=>'')
  // Export server names only. Commands, URLs, arguments and environment values stay private.
  for (const m of toml.matchAll(/^\s*\[mcp_servers\.(?:"([\w.-]+)"|'([\w.-]+)'|([\w-]+))\]\s*(?:#.*)?$/gm)) {
    records.push(record(m[1]||m[2]||m[3], 'mcp', codexFile,'Codex'))
  }
  const claudeFile = path.join(home,'.claude.json')
  const claude = await jsonFile(claudeFile)
  for (const name of Object.keys(claude.mcpServers ?? {})) records.push(record(name,'mcp',claudeFile,'Claude Code'))
  const locations = [...new Set([...(process.env.PATH||'').split(path.delimiter), path.join(home,'.npm-global/bin'),path.join(home,'.local/bin'),'/opt/homebrew/bin','/usr/local/bin','/usr/bin'].filter(Boolean))]
  for (const [bin,label] of Object.entries({claude:'Claude Code',codex:'Codex CLI',node:'Node.js',uv:'uv',pnpm:'pnpm',ffmpeg:'FFmpeg',pandoc:'Pandoc'})) {
    for (const folder of locations) {
      const target = path.join(folder,bin)
      if (!(await stat(target).catch(()=>null))?.isFile()) continue
      const r = record(label,'cli',target,'本机')
      const real = await realpath(target)
      const brew = real.match(/\/Cellar\/([^/]+)\/([^/]+)\//)
      if (brew) { r.source='Homebrew'; r.declaredVersion=brew[2]; r.formula=brew[1] }
      else {
        const packAt=real.match(/^(.*\/node_modules\/(?:@[^/]+\/)?[^/]+)\//)?.[1]
        if (packAt) {
          const pkg=await jsonFile(path.join(packAt,'package.json'))
          if (pkg.name && pkg.version) {r.source='npm'; r.declaredVersion=pkg.version; r.npmName=pkg.name}
        }
      }
      records.push(r)
      break
    }
  }
  for (const [app,name] of [['Codex','Codex'],['Antigravity','Antigravity'],['Hermes','Hermes'],['Amazon Quick','AWS Quick']]) {
    const dest='/Applications/'+app+'.app'
    if (await exists(dest)) records.push(record(name,'agent',dest,'本机'))
  }
  return records
}
