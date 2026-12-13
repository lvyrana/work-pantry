import path from 'node:path'
import { fileCount, localize, reportName } from './language.mjs'
import { tmpdir, homedir } from 'node:os'
import { lstat, mkdtemp, realpath, writeFile, readFile } from 'node:fs/promises'
import { snapshot, brief, fingerprint, fileHash } from './evidence.mjs'
import { bytes, moveChecked, verifyGit } from './closeout.mjs'

const sum = files => files.reduce((n,f) => n + f.logicalBytes, 0)
const save = (p, data) => writeFile(p, data, { flag: 'wx', mode: 0o600 })
const encode = obj => JSON.stringify(obj, null, 2)
const load = async file => JSON.parse(await readFile(file, 'utf8'))
const idOf = batch => fingerprint(batch).slice(0, 20)
const ext = f => path.extname(f.path).toLowerCase()

async function privateDir(root) {
  const base = await realpath(tmpdir())
  if (base === root || base.startsWith(root + path.sep)) throw Error('临时目录不能位于任务中')
  return mkdtemp(path.join(base, 'work-pantry-'))
}

export async function review(target, config, lang = 'zh') {
  const root = await realpath(target.replace(/^~(?=\/)/,homedir()))
  const data = await snapshot(root, config, lang)
  const facts = brief(data)
  const dir = await privateDir(root)
  await save(path.join(dir,'review.json'), encode(data))
  await save(path.join(dir,'brief.json'), JSON.stringify(facts))
  await save(path.join(dir,'choices.json'), encode({reviewId:facts.reviewId,groups:[]}))
  return {dir, candidates:data.files.filter(f=>f.candidate).length, compared:data.files.length,
    message:lang === 'en' ? 'Read brief.json first. Unclassified files stay in place. Moved 0 files.' : '先读 brief.json。未分组项原位保留，已移动 0 项。'}
}

function checkRemoval(f, against, row, lang) {
  const stop = reason => {
    throw Error(lang === 'en' ? 'Keep #'+f.id+' because '+localize(lang, reason) : '保留 #'+f.id+'，'+reason)
  }
  if (f.links !== 1) stop('有多个硬链接')
  if (against.some(x => x.sha256 === f.sha256 && ext(x) === ext(f))) return
  if (f.info.unavailable) stop('无法核对文件内容')
  if (row.shorterSource) stop('预览页数多于同名源稿')
  if (['.pptx','.docx','.xlsx'].includes(ext(f)) &&
      !against.some(x => ext(x) === ext(f) && !x.info.unavailable && !x.info.missingMediaPages?.length))
    stop('缺少可核对的同格式可编辑底稿')
  const notes = new Set(against.flatMap(x => (x.info.notes ?? []).map(([,key])=>key)))
  if (f.info.notes?.some(([,key])=>!notes.has(key))) stop('对照稿没有覆盖全部演讲备注')
  const embedded = new Set(against.flatMap(x => x.info.embeddings ?? []))
  if (f.info.embeddings?.some(key => !embedded.has(key))) stop('存在未覆盖的嵌入文件')
  if (against.every(x => x.info.unavailable)) stop('缺少可用的对照文件')
}

// An ID always points into one exact review. Unclassified candidates remain on disk.
export function decide(data, choices) {
  const facts = brief(data)
  if (choices.reviewId !== facts.reviewId || !Array.isArray(choices.groups))
    throw Error('意见与本次核对单不一致')
  const byId = new Map(data.files.map(f=>[f.id,f]))
  const chosen = new Map()
  const groups = choices.groups.map(g => {
    if (!['keep','hold','trash'].includes(g.action) || typeof g.reason !== 'string' ||
        !g.reason.trim() || /[\r\n]/.test(g.reason) || !Array.isArray(g.ids) || !g.ids.length)
      throw Error('每组需要处置方式、编号和单行理由')
    const files = g.ids.map(id => {
      if (!byId.has(id) || chosen.has(id)) throw Error('编号未知或重复')
      const file = byId.get(id)
      if (!file.candidate && g.action === 'trash') throw Error('禁止回收受保护文件')
      chosen.set(id,g.action)
      return file
    })
    return { ...g, files }
  })
  const hold = data.files.filter(f=>f.candidate && !chosen.has(f.id))
  if (hold.length) groups.push({action:'hold',reason:data.lang === 'en' ? 'Insufficient evidence. Keep in place.' : '依据不足，留在原处',files:hold})
  const selected = []
  for (const g of groups) {
    if (g.action !== 'trash') continue
    if (!Array.isArray(g.against) || !g.against.length) throw Error('缺少保留依据编号 against')
    const anchors = g.against.map(id => {
      const f = byId.get(id)
      if (!f || chosen.get(id)==='trash' || chosen.get(id)==='hold' ||
          (f.candidate && chosen.get(id)!=='keep')) throw Error('对照依据必须是确定保留的文件')
      return f
    })
    for (const file of g.files) {
      if (file.speech && !anchors.some(x => x.speech === 'script' && chosen.get(x.id) === 'keep' && x.info.body))
        throw Error('讲稿或开场片段需要明确保留一份可读的完整 Word 讲稿')
      checkRemoval(file, anchors, facts.rows[file.id-1], data.lang)
      selected.push(file)
    }
  }
  return {groups,selected}
}

const safe = s => String(s).replace(/[\r\n\u0000-\u001f]/g,' ').replace(/[\\<>\[\]\x60*_]/g,'\\$&')
export async function propose(reviewFile, choicesFile, config) {
  const data = await load(reviewFile)
  const choices = await load(choicesFile)
  const {lang} = data
  const en = lang === 'en'
  const live = await snapshot(data.root, config, lang)
  if (fingerprint(data) !== fingerprint(live)) throw Error('项目已变化，请重新核对')
  const {groups,selected} = decide(live,choices)
  for (const f of selected) await verifyGit(path.join(data.root, f.path))
  const batch = {format:'work-pantry-batch-v1',root:data.root,choices,...(en ? {lang} : {})}
  const dir = await privateDir(data.root)
  const file = path.join(dir,'batch.json')
  const report = path.join(dir,reportName(lang))
  const label = en ? {keep:'Keep',hold:'Hold',trash:'Proposed for Trash'} : {keep:'保留',hold:'存疑保留',trash:'建议回收'}
  const summary = groups.map(g=>label[g.action]+' · '+fileCount(lang,g.files.length)+' · '+bytes(sum(g.files))+' · '+safe(g.reason))
  const total = live.files.length
  const keep = total-selected.length
  const stats = en
    ? 'Reviewed '+total+' · Keeping '+keep+' · Proposed for Trash '+selected.length+' ('+
      bytes(sum(selected))+'). Moving to the Trash frees 0 B immediately.'
    : '共核对 '+total+' 份，保留 '+keep+' 份，建议移入本机废纸篓 '+selected.length+' 份（'+bytes(sum(selected))+'）。移入时释放 0 B。'
  const lines = [en ? '# Project closeout · Awaiting approval' : '# 项目收尾 · 待确认', '',safe(data.root),'',
    ...summary.map(s=>'- '+s),'',stats,'']
  for (const g of groups) {
    lines.push('## '+label[g.action]+' · '+safe(g.reason),'')
    if (g.action==='trash') lines.push((en ? 'Retained references ' : '保留依据 ')+g.against.map(i=>'#'+i).join(en ? ', ' : '、'),'')
    for(const f of g.files) lines.push('- #'+f.id+' '+safe(f.path)+' · '+bytes(f.logicalBytes))
    lines.push('')
  }
  const listed = new Set(groups.flatMap(g=>g.files.map(f=>f.id)))
  lines.push(en ? '## Other retained files' : '## 其他保留文件','')
  for(const f of live.files) if (!listed.has(f.id)) lines.push('- #'+f.id+' '+safe(f.path)+' · '+f.kind)
  const text = lines.join('\n')+'\n'
  batch.reportHash = fingerprint(text)
  const id = idOf(batch)
  await save(report, text)
  await save(file,encode(batch))
  return {id,file,report,summary,keep:live.files.length-selected.length,trash:selected.length,
    logicalBytes:sum(selected),moved:0}
}

export async function applyBatch(file, confirmation, {config,trash}={}) {
  const batch = await load(file)
  if (batch.format!=='work-pantry-batch-v1' || confirmation !== idOf(batch))
    throw Error('缺少本批确认或方案被修改')
  const report = path.join(path.dirname(file),reportName(batch.lang))
  if (fingerprint(await readFile(report,'utf8')) !== batch.reportHash) throw Error('取舍清单已变化，请重新生成')
  if (await realpath(batch.root)!==batch.root) throw Error('项目路径已变化')
  const data = await snapshot(batch.root,config,batch.lang)
  if (fingerprint(data)!==batch.choices.reviewId)
    throw Error('文件或保留依据已变化，确认失效，请重新核对')
  const {selected} = decide(data,batch.choices)
  const names = new Set(selected.map(f=>f.path))
  const kept = data.files.filter(f=>!names.has(f.path))
  const plan = {rootPath:data.root,assets:{reviewFiles:selected,reviewFolders:[]}}
  if (!selected.length) throw Error('没有回收项')
  // Exclusive claim also prevents a second invocation while the first one is running.
  await save(file+'.started',confirmation).catch(e=>{
    if (e.code==='EEXIST') throw Error('这批已执行或已开始，请核查原清单')
    throw e
  })
  const manifest = await moveChecked(plan,[...names],{config,trash,batchId:confirmation,lang:batch.lang})
  try {
    await save(file+'.receipt',manifest+'\n')
    for (const f of kept) {
      const p = path.join(data.root,f.path)
      if (await realpath(p)!==p || !(await lstat(p)).isFile() || await fileHash(p)!==f.sha256)
        throw Error('保留稿校验失败')
    }
    for (const f of selected) {
      const stillThere = await lstat(path.join(data.root,f.path)).catch(e=>{
        if(e.code!=='ENOENT') throw e
        return false
      })
      if (stillThere) throw Error('原路径出现文件，请核查')
    }
  } catch(e) { throw Error(localize(batch.lang,e.message)+(batch.lang === 'en' ? ' Files moved. Check ' : '。已移动，请核查 ')+manifest) }
  return {manifest,moved:selected.length,verifiedKept:kept.length,logicalBytes:sum(selected),freedBytes:0}
}
