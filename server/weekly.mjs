import path from 'node:path'
import { homedir } from 'node:os'
import { createHash } from 'node:crypto'
import { readFile, mkdir, rename, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { createSnapshot } from './scanner.mjs'

export const reportDir = path.join(homedir(),'Library','Application Support','WorkPantry')
const legacyWeeklyFile = path.join(homedir(),'Library','Application Support','Keepstate','weekly.json')
export const weeklyFile = path.join(reportDir,'weekly.json')
export const readWeekly = () => readFile(weeklyFile,'utf8').then(JSON.parse).catch(() => readFile(legacyWeeklyFile,'utf8').then(JSON.parse).catch(() => null))
export async function savePrivate(file,data) {
  await mkdir(path.dirname(file),{recursive:true,mode:0o700})
  const temp = file+'.'+randomUUID()+'.tmp'
  await writeFile(temp,data,{flag:'wx',mode:0o600})
  await rename(temp,file)
}
async function metadata(url) {
  const response=await fetch(url,{headers:{'User-Agent':'WorkPantry-inventory'}, signal:AbortSignal.timeout(6500), redirect:'error'})
  if (!response.ok) throw Error(String(response.status))
  return response.json()
}
async function checkVersion(r) {
  try {
    if (r.updateRef) {
      const {repo,file}=r.updateRef
      const meta = await metadata('https://api.github.com/repos/'+repo+'/contents/'+file.split('/').map(encodeURIComponent).join('/'))
      const local=await readFile(path.join(r.configPath.replace(/^~(?=\/)/,homedir()),'SKILL.md'))
      const hash=createHash('sha1').update('blob '+local.length+'\0').update(local).digest('hex')
      if (!meta.sha || meta.type !== 'file') return '查询失败'
      return hash===meta.sha ? '技能说明与上游一致' : '技能说明有差异，需核对'
    }
    if (r.formula) {
      const pkg=await metadata('https://formulae.brew.sh/api/formula/'+encodeURIComponent(r.formula)+'.json')
      return compareVersion(r.declaredVersion,pkg.versions?.stable)
    }
    if (r.npmName && ['@openai/codex','@anthropic-ai/claude-code','pnpm'].includes(r.npmName)) {
      const pkg=await metadata('https://registry.npmjs.org/'+encodeURIComponent(r.npmName)+'/latest')
      return compareVersion(r.declaredVersion,pkg.version)
    }
    return '缺少可核对的版本来源'
  } catch { return '查询失败' }
}
export function compareVersion(current,latest) {
  if (!current || !latest) return '查询失败'
  const clean = String(current).replace(/_\d+$/,'')
  if (clean === latest) return '与上游版本一致'
  if (/^\d+(\.\d+)*$/.test(clean) && /^\d+(\.\d+)*$/.test(latest)) {
    const a=clean.split('.').map(Number), b=latest.split('.').map(Number)
    for (let i=0;i<Math.max(a.length,b.length);i++) {
      if ((a[i]??0) !== (b[i]??0)) return (a[i]??0)<(b[i]??0) ? '有新版 '+latest : '本机版本领先'
    }
    return '与上游版本一致'
  }
  return '上游版本不同 '+latest
}
export async function weekly() {
  const previous=await readWeekly()
  const snapshot=await createSnapshot()
  const tools=[]
  for (let i=0;i<snapshot.capabilities.length;i+=6) {
    const batch=await Promise.all(snapshot.capabilities.slice(i,i+6).map(async r=>({
      id:r.id,name:r.name,kind:r.kind,usedBy:r.usedBy,source:r.source,location:r.configPath,
      version:r.declaredVersion,status:await checkVersion(r),permissions:r.permissions
    })))
    tools.push(...batch)
  }
  const duplicates=tools.filter(t=>t.kind==='skill' && tools.some(o=>o.kind==='skill' && o.name===t.name && o.id!==t.id))
  const caches=Object.fromEntries(snapshot.projects.flatMap(p=>p.assets.cachePaths.map(c=>[p.rootPath+'/'+c.path,c.logicalBytes])))
  const growth=Object.entries(caches).filter(([p,n])=>previous?.caches?.[p]!=null && n-previous.caches[p]>=100_000_000)
    .map(([p,n])=>({path:p,delta:n-previous.caches[p]}))
  const attention=tools.filter(t=>/有新版|有差异|上游版本不同|查询失败/.test(t.status))
  const report={date:snapshot.scannedAt,tools,attention,duplicates:duplicates.map(t=>({name:t.name,location:t.location})),caches,growth}
  await savePrivate(weeklyFile,JSON.stringify(report,null,2)+'\n')
  return report
}
