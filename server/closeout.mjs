import path from 'node:path'
import { homedir } from 'node:os'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { realpath, lstat, mkdtemp, mkdir, rename, stat, readFile } from 'node:fs/promises'
import { taskReport } from './scanner.mjs'
import { savePrivate } from './weekly.mjs'
const run = promisify(execFile)
export const bytes = n => n>=1e6 ? (n/1e6).toFixed(1)+' MB' : n>=1000 ? (n/1000).toFixed(1)+' KB' : n+' B'
export function markdown(report) {
  const files = report.assets.reviewFiles
  const text=['# '+report.name+' · 收尾核对单','',report.rootPath,'',...(report.incomplete?['扫描未完成，请核对可访问范围。','']:[])]
  function section(label, rows) {
    text.push('## '+label,'')
    if (!rows.length) text.push('本次未发现。')
    for (const r of rows) text.push('- '+r.path+' · '+bytes(r.logicalBytes ?? r.sizeBytes))
    text.push('')
  }
  section('终稿线索（由你确认交付版本）',report.deliverablePaths.filter(f=>f.flaggedFinal))
  section('讲稿和交接说明',report.sources)
  section('原始素材',report.originals)
  section('其他交付文件或可编辑源稿',report.deliverablePaths.filter(f=>!f.flaggedFinal && !report.sources.some(s=>s.path===f.path)))
  for (const kind of ['预览与试做','修改前备份','版本稿']) {
    const rows=files.filter(f=>f.kind===kind)
    section(kind+' · '+rows.length+' 份 · '+bytes(rows.reduce((n,r)=>n+r.logicalBytes,0)), rows)
  }
  section('工具缓存',report.assets.cachePaths)
  section('其他工作文件，原位保留',report.workingFiles.filter(f=>!report.sources.some(s=>s.path===f.path)))
  return text.join('\n')+'\n以上为文件大小。已移动 0 项；实际释放空间 0 B。\n'
}
async function verifyGit(file) {
  let repo=false
  for(let dir=path.dirname(file);dir!==path.dirname(dir);dir=path.dirname(dir)) {
    if(await lstat(path.join(dir,'.git')).then(()=>true,()=>false)){repo=true;break}
  }
  if (!repo) return
  const git=async(...args)=>(await run('/usr/bin/git',['--no-optional-locks','-c','core.fsmonitor=false','-C',path.dirname(file),...args],{timeout:4000})).stdout.trim()
  const dirty=await git('status','--porcelain','--untracked-files=all','--ignore-submodules=none')
  if(dirty) throw Error('Git 工作区有未提交内容，已停止')
  const unpushed=await git('rev-list','--count','@{upstream}..HEAD')
  if(unpushed!=='0') throw Error('Git 工作区有未推送内容，已停止')
}
export async function recycle(planPath, selected, confirmed, {config, trash = path.join(homedir(),'.Trash')} = {}) {
  if (!confirmed || !selected.length) throw Error('需要验收成品、逐项勾选和明确确认')
  const plan=JSON.parse(await readFile(planPath,'utf8'))
  const root=await realpath(plan.rootPath.replace(/^~(?=\/)/,homedir()))
  const current=await taskReport(root, config)
  if(current.incomplete) throw Error('扫描不完整，已停止')
  const targets=[]
  for (const rel of new Set(selected)) {
    const previous=plan.assets.reviewFiles.find(x=>x.path===rel)
    const now=current.assets.reviewFiles.find(x=>x.path===rel)
    if (!now || !previous || now.ino!==previous.ino || now.dev!==previous.dev || now.logicalBytes!==previous.logicalBytes || now.mtimeMs!==previous.mtimeMs) throw Error('文件已变化或不属于本次过程稿，请重新核对')
    const original=path.join(root,rel)
    if(await realpath(original)!==original || !(await lstat(original)).isFile()) throw Error('文件路径已变化')
    await verifyGit(original)
    targets.push({...now,original})
  }
  const trashDev=String((await stat(trash)).dev)
  if(targets.some(t=>t.dev!==trashDev)) throw Error('文件位于另一个卷，已停止')
  const dest=await mkdtemp(path.join(trash,'项目收尾-'+new Date().toISOString().slice(0,10)+'-'))
  const journal={date:new Date().toISOString(),root,files:targets.map(t=>({...t,destination:path.join(dest,'文件',t.path),status:'待移入'}))}
  const manifest=path.join(dest,'回收清单.json')
  await savePrivate(manifest,JSON.stringify(journal,null,2))
  for(const f of journal.files) {
    const info=await lstat(f.original)
    if(String(info.ino)!==f.ino || String(info.dev)!==f.dev || info.size!==f.logicalBytes || info.mtimeMs!==f.mtimeMs || await realpath(f.original)!==f.original) throw Error('文件已变化；已完成部分见 '+manifest)
    await mkdir(path.dirname(f.destination),{recursive:true})
    await rename(f.original,f.destination)
    f.status='已移入'; await savePrivate(manifest,JSON.stringify(journal,null,2))
  }
  return manifest
}
