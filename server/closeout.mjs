import path from 'node:path'
import { homedir } from 'node:os'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { realpath, lstat, mkdtemp, mkdir, rename, rmdir, stat, readFile } from 'node:fs/promises'
import { taskReport } from './scanner.mjs'
import { fileHash } from './evidence.mjs'
import { savePrivate } from './weekly.mjs'
const run = promisify(execFile)
export const bytes = n => n>=1e6 ? (n/1e6).toFixed(1)+' MB' : n>=1000 ? (n/1000).toFixed(1)+' KB' : n+' B'
export function markdown(report) {
  const files = report.assets.reviewFiles ?? []
  const folders = report.assets.reviewFolders ?? []
  const safeFolderPaths = new Set(folders.filter(f => f.safeToRecycleWhole).map(f => f.path))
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
  text.push('## 过程文件夹（优先复核）','')
  if (!folders.length) {
    text.push('本次未发现。')
  } else {
    for (const f of folders) {
      const detail = f.safeToRecycleWhole
        ? `${f.fileCount} 份 · ${bytes(f.logicalBytes)} · ${f.recommendation}`
        : `${f.fileCount} 份过程稿（${bytes(f.logicalBytes)}），另含 ${f.retainedCount} 份保留/工作文件（如：${f.retainedSamples.join('、')}）· ${f.recommendation}`
      text.push(`- ${f.path}/ · ${detail}`)
    }
  }
  text.push('')
  const looseFiles = files.filter(f => !safeFolderPaths.has(f.processFolder))
  for (const kind of ['预览与试做','修改前备份','版本稿']) {
    const rows=looseFiles.filter(f=>f.kind===kind)
    const label = safeFolderPaths.size ? `${kind}（过程文件夹外）` : kind
    section(label+' · '+rows.length+' 份 · '+bytes(rows.reduce((n,r)=>n+r.logicalBytes,0)), rows)
  }
  section('工具缓存',report.assets.cachePaths)
  section('其他工作文件，原位保留',report.workingFiles.filter(f=>!report.sources.some(s=>s.path===f.path)))
  return text.join('\n')+'\n以上为文件大小。已移动 0 项；实际释放空间 0 B。\n'
}
export async function verifyGit(file) {
  let repo=false
  for(let dir=path.dirname(file);dir!==path.dirname(dir);dir=path.dirname(dir)) {
    if(await lstat(path.join(dir,'.git')).then(()=>true,()=>false)){repo=true;break}
  }
  if (!repo) return
  const git=async(...args)=>(await run('/usr/bin/git',['--no-optional-locks','-c','core.fsmonitor=false','-C',path.dirname(file),...args],{timeout:4000})).stdout.trim()
  const tracked=await git('ls-files','--','./'+path.basename(file))
  if(tracked) throw Error('Git 跟踪的文件保留在原处')
  const dirty=await git('status','--porcelain','--untracked-files=all','--ignore-submodules=none')
  if(dirty) throw Error('Git 工作区有未提交内容，已停止')
  const unpushed=await git('rev-list','--count','@{upstream}..HEAD').catch(()=>{throw Error('无法核实 Git 上游，已停止')})
  if(unpushed!=='0') throw Error('Git 工作区有未推送内容，已停止')
}
export async function recycle(planPath, selected, confirmed, {config, trash = path.join(homedir(),'.Trash')} = {}) {
  if (!confirmed || !selected.length) throw Error('需要验收成品、逐项勾选和明确确认')
  const plan=JSON.parse(await readFile(planPath,'utf8'))
  if (plan.format || !plan.assets?.reviewFiles) throw Error('此命令只接受原始手工核对单')
  return moveChecked(plan, selected, {config, trash})
}

export async function moveChecked(plan, selected, {config, trash = path.join(homedir(),'.Trash'), batchId} = {}) {
  if (!selected.length) throw Error('没有确认的回收项')
  const root=await realpath(plan.rootPath.replace(/^~(?=\/)/,homedir()))
  const current=await taskReport(root, config)
  if(current.incomplete) throw Error('扫描不完整，已停止')
  const expandedFiles = new Set()
  const foldersToClean = new Set()
  for (const rawRel of selected) {
    const rel = rawRel.replace(/\/+$/, '')
    const prevFolder = (plan.assets.reviewFolders ?? []).find(x => x.path === rel)
    const nowFolder = (current.assets.reviewFolders ?? []).find(x => x.path === rel)
    if (prevFolder || nowFolder) {
      if (!prevFolder || !nowFolder || !prevFolder.safeToRecycleWhole || !nowFolder.safeToRecycleWhole) {
        throw Error('过程文件夹含保留/工作文件或状态已变化，禁止整夹回收，请逐项核对')
      }
      const prevSet = [...prevFolder.files].sort()
      const nowSet = [...nowFolder.files].sort()
      if (prevSet.length !== nowSet.length || prevSet.some((f, i) => f !== nowSet[i])) {
        throw Error('过程文件夹内容已变化，请重新生成核对单')
      }
      for (const f of nowSet) expandedFiles.add(f)
      foldersToClean.add(rel)
    } else {
      expandedFiles.add(rel)
    }
  }
  const eligible = batchId ? [...current.assets.reviewFiles, ...current.sources.filter(f=>f.speechDraft)] : current.assets.reviewFiles
  const targets=[]
  for (const rel of expandedFiles) {
    const previous=plan.assets.reviewFiles.find(x=>x.path===rel)
    const now=eligible.find(x=>x.path===rel)
    if (!now || !previous || now.ino!==previous.ino || now.dev!==previous.dev || now.logicalBytes!==previous.logicalBytes || now.mtimeMs!==previous.mtimeMs) throw Error('文件已变化或不属于本次过程稿，请重新核对')
    const original=path.join(root,rel)
    if(await realpath(original)!==original || !(await lstat(original)).isFile()) throw Error('文件路径已变化')
    await verifyGit(original)
    targets.push({...now,original,sha256:previous.sha256})
  }
  const trashDev=String((await stat(trash)).dev)
  if(targets.some(t=>t.dev!==trashDev)) throw Error('文件位于另一个卷，已停止')
  const dest=await mkdtemp(path.join(trash,'项目收尾-'+new Date().toISOString().slice(0,10)+'-'))
  const journal={batchId,date:new Date().toISOString(),root,folders:[...foldersToClean],files:targets.map(t=>({...t,destination:path.join(dest,'文件',t.path),status:'待移入'}))}
  const manifest=path.join(dest,'回收清单.json')
  await savePrivate(manifest,JSON.stringify(journal,null,2))
  try {
    for(const f of journal.files) {
      const info=await lstat(f.original)
      if(String(info.ino)!==f.ino || String(info.dev)!==f.dev || info.size!==f.logicalBytes || info.mtimeMs!==f.mtimeMs || await realpath(f.original)!==f.original) throw Error('文件已变化；已完成部分见 '+manifest)
      if(f.sha256 && await fileHash(f.original)!==f.sha256) throw Error('文件内容已变化')
      await mkdir(path.dirname(f.destination),{recursive:true})
      await rename(f.original,f.destination)
      f.status='已移入'
      if (f.sha256 && await fileHash(f.destination)!==f.sha256) throw Error('移入后内容校验失败')
      await savePrivate(manifest,JSON.stringify(journal,null,2))
    }
  } catch (error) {
    await savePrivate(manifest,JSON.stringify(journal,null,2)).catch(()=>{})
    throw Error(error.message+'。操作中断，请先核查 '+manifest)
  }
  const candidateDirs = new Set()
  for (const f of journal.files) {
    if (!foldersToClean.has(f.processFolder)) continue
    let dir = path.dirname(f.original)
    const folderAbs = path.join(root, f.processFolder)
    while (dir === folderAbs || dir.startsWith(folderAbs + path.sep)) {
      candidateDirs.add(dir)
      if (dir === folderAbs) break
      dir = path.dirname(dir)
    }
  }
  for (const dir of [...candidateDirs].sort((a, b) => b.length - a.length)) {
    try { await rmdir(dir) } catch {}
  }
  return manifest
}
