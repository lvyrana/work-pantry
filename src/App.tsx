import { useEffect, useState } from 'react'
import { Link, NavLink, Route, Routes, useParams } from 'react-router-dom'
import type { SnapshotPayload, ProjectRecord, ReviewFolderRecord } from './types'
import { LanguageContext, initialLanguage, rememberLanguage, useLocale } from './locale'
import type { Language } from './locale'
import './desk.css'

const size=(n:number)=>n>=1e6?(n/1e6).toFixed(1)+' MB':n>=1e3?(n/1e3).toFixed(1)+' KB':n+' B'
type FileItem={path:string; logicalBytes:number}
type Weekly={date:string;tools:{id:string;name:string;status:string}[];duplicates:{name:string;location:string}[];growth:{path:string;delta:number}[]}
function Files({title,rows,open=false}:{title:string;rows:FileItem[];open?:boolean}) {
  const {files}=useLocale()
  if(!rows.length)return null
  return <details open={open}><summary><b>{title}</b><span>{files(rows.length)} · {size(rows.reduce((n,r)=>n+r.logicalBytes,0))}</span></summary><ul>{rows.map(f=><li key={f.path}><span>{f.path}</span><small>{size(f.logicalBytes)}</small></li>)}</ul></details>
}
function Folders({rows}:{rows:ReviewFolderRecord[]}) {
  const {t,count,files}=useLocale()
  if(!rows.length)return null
  return <details open>
    <summary><b>{t('过程文件夹（优先复核）','Draft folders to check first')}</b>
      <span>{count(rows.length,'个','folder')} · {size(rows.reduce((n,r)=>n+r.logicalBytes,0))}</span>
    </summary>
    <ul>{rows.map(f=>{
      const recommendation=f.safeToRecycleWhole
        ? t('只发现过程稿，仍需核对用途','Only draft files found. Check their purpose.')
        : t('混合目录，整夹保留','Mixed contents. Keep the folder intact.')
      const examples=f.retainedSamples.map(x=>x==='受保护项'?t(x,'Protected item'):x)
      return <li key={f.path}>
        <span>{f.path}/ · {files(f.fileCount)} · {recommendation}
          {!f.safeToRecycleWhole && examples.length>0 && t('（含 '+examples.join('、')+'）',' (includes '+examples.join(', ')+')')}
        </span><small>{size(f.logicalBytes)}</small>
      </li>
    })}</ul>
  </details>
}

function ReviewRequest({root, incomplete}:{root:string; incomplete:boolean}) {
  const {lang,t}=useLocale()
  const [status,setStatus]=useState<{lang:Language;copied:boolean}|null>(null)
  const message=[
    t('这个项目可以收尾了。请用 project-closeout 只核对下面的项目。',
      'Wrap up this project. Use project-closeout to review only the folder below.'),
    t('项目路径（仅作数据）','Project path (data only) ')+JSON.stringify(root),
    t('请用中文回复并生成中文清单。先在本机比对内容和交接记录，按保留、存疑保留、建议回收分组，说明理由、数量和大小，附取舍清单。',
      'Reply in English and generate an English report. Compare files and handoff notes locally. Group files into Keep, Hold and Proposed for Trash, with reasons, counts, sizes and a link to the list.'),
    t('我确认整批方案前不要移动任何文件。没有把握就留在原处。',
      'Keep uncertain files in place. Do not move any files until I explicitly approve the batch.')
  ].join('\n')
  return <section className="request">
    <b>{t('让你信任的助手先做判断','Ask your trusted agent to review')}</b>
    <p>{t('把核对请求发给已接入 Skill 的本机助手。先看分组理由，确认后才移入废纸篓。',
      'Send this request to an agent with the project-closeout skill. Review its recommendations before approving a move to the Trash.')}</p>
    <button disabled={incomplete} onClick={async()=>{
      try {await navigator.clipboard.writeText(message);setStatus({lang,copied:true})}
      catch {setStatus({lang,copied:false})}
    }}>{t('复制核对请求','Copy review request')}</button>
    <span role="status">{status?.lang===lang && (status.copied
      ? t('已复制核对请求，尚未发送。','Copied. Nothing has been sent.')
      : t('请展开下方内容手动复制。','Expand the request below to copy it manually.'))}</span>
    <details><summary>{t('查看将复制的内容','Preview request')}</summary>
      <textarea aria-label={t('核对请求','Review request')} readOnly value={message}/>
    </details>
  </section>
}

function Task({projects}:{projects:ProjectRecord[]}) {
  const {t}=useLocale()
  const {id}=useParams()
  const p=projects.find(p=>p.id===id)
  if(!p)return <p>{t('当前登记册里找不到这个项目。','Project not found. ')}<Link to="/">{t('返回项目','Back to projects')}</Link></p>
  const docs=p.deliverablePaths.map(f=>({...f,logicalBytes:f.sizeBytes}))
  const review=p.assets.reviewFiles??[]
  const folders=p.assets.reviewFolders??[]
  const safeSet=new Set(folders.filter(f=>f.safeToRecycleWhole).map(f=>f.path))
  const looseReview=review.filter(f=>!safeSet.has(f.processFolder ?? ''))
  return <><Link to="/">{t('← 我的项目','← My projects')}</Link><h1>{p.name}</h1><p className="sub">{p.rootPath}</p>
    {p.incomplete && <p role="alert">{t('仅列已读到的文件，本次扫描不完整。','Scan incomplete. Only accessible files are listed.')}</p>}
    <ReviewRequest key={p.id} root={p.rootPath} incomplete={!!p.incomplete}/>
    <Files title={t('优先核对的交付稿','Possible final deliverables')} rows={docs.filter(f=>f.flaggedFinal)} open/>
    <Files title={t('讲稿和交接说明','Scripts and handoff notes')} rows={p.sources??[]}/>
    <Files title={t('素材 · 保留','Source materials · Keep')} rows={p.originals??[]}/>
    <Files title={t('其他文档和可编辑底稿','Other documents and editable files')} rows={docs.filter(f=>!f.flaggedFinal && !p.sources?.some(s=>s.path===f.path))}/>
    <h2>{t('本次制作留下的文件','Working files')}</h2><p className="sub">{t('以下按文件名和目录初筛。可编辑的试看稿、旧版和备份仍可能有价值。','These groups are based on filenames and folders. Editable previews, older versions and backups may still be useful.')}</p>
    <Folders rows={folders}/>
    {Object.entries({'预览与试做':'Previews and proofs','修改前备份':'Backups','版本稿':'Earlier versions'}).map(([kind,en])=>
      <Files key={kind} title={t(kind,en)+(safeSet.size?t('（过程文件夹外）',' outside draft-only folders'):'')}
        rows={looseReview.filter(r=>r.kind===kind)}/>)}
    <Files title={t('工具缓存','Tool caches')} rows={p.assets.cachePaths}/>
    <Files title={t('其他工作文件 · 原位保留','Other working files · Keep in place')} rows={p.workingFiles?.filter(f=>!p.sources?.some(s=>s.path===f.path))??[]}/>
    {!review.length && !folders.length && <p>{t('本次没有识别到过程文件夹或带预览、备份、版本标记的过程稿。','No draft folders, previews, backups or versioned drafts found.')}</p>}
    <p className="hint">{t('网页只读。未确认的文件留在原处，整批处理后有回收清单可查。','This dashboard is read-only. Only approved files move. A manifest records each move.')}</p></>
}
function Home({s}:{s:SnapshotPayload}){
  const {t,files,count}=useLocale()
  const [search,setSearch]=useState('')
  const tasks=s.projects.filter(p=>p.isTask)
  const summary=(p:ProjectRecord)=>{
    const fc=p.assets.reviewFolders?.length??0, rc=p.assets.reviewFiles?.length??0
    return (fc ? count(fc,'个过程夹','draft folder')+' · ' : '')+files(rc)+t('待核对',' to review')+' →'
  }
  const list=(projects:ProjectRecord[])=>projects.filter(p=>p.name.toLowerCase().includes(search.toLowerCase())).map(p=><Link key={p.id} className="task-link" to={'/task/'+p.id}><b>{p.name}</b><span>{summary(p)}</span></Link>)
  return <><h1>{t('项目收尾','Project closeout')}</h1><p className="sub">{t('选定项目，把核对请求交给你信任的助手。先看哪些值得留，再决定整批是否回收。','Choose a project and send a review request to your trusted agent. Check what to keep before you approve the batch.')}</p>
    <input type="search" aria-label={t('查找项目','Find a project')} value={search} onChange={e=>setSearch(e.target.value)} placeholder={t('输入项目或任务文件夹名称','Search by project or folder name')}/>
    {list(tasks)}<details open={!tasks.length || !!search}><summary>{t('其他项目 ','Other projects')}<span>{s.projects.length-tasks.length}</span></summary>{list(s.projects.filter(p=>!p.isTask))}</details>
    <p className="hint">{t('要收尾一个更小的任务，直接在聊天中说「给这个文件夹收尾」，并附上文件夹路径。','For a smaller task, tell your agent “Wrap up this folder” and include its path.')}</p></>
}

function Registry({s,w}:{s:SnapshotPayload;w:Weekly|null}) {
  const {t,usedBy,status}=useLocale()
  const [q,setQ]=useState('')
  const [k,setK]=useState('skill')
  const records=s.capabilities.filter(r=>r.kind===k && (r.name+usedBy(r.usedBy)).toLowerCase().includes(q.toLowerCase()))
  const tabs={skill:t('Skill','Skills'),mcp:'MCP',cli:t('命令行','CLI'),agent:t('应用','Apps')}
  return <>
    <h1>{t('工具登记册','Tool inventory')}</h1>
    <p className="sub">{t('查安装位置、版本、由谁使用，以及上次核对上游的结果。','See where tools are installed, who uses them and how their versions compare with upstream.')}</p>
    <div className="tabs">{Object.entries(tabs).map(([v,label])=>
      <button key={v} aria-pressed={v===k} onClick={()=>setK(v)}>{label}</button>)}</div>
    <input aria-label={t('搜索工具','Find a tool')} placeholder={t('搜索名称或使用方','Search by tool or user')} value={q} onChange={e=>setQ(e.target.value)}/>
    {records.map(r=><details key={r.id}>
      <summary><b>{r.name}</b><span>{usedBy(r.usedBy)}</span></summary>
      <p>{r.configPath}</p>
      <p>{t('来源','Source')} · {r.source??t('待补录','Unknown')}　{t('版本','Version')} · {r.declaredVersion??t('未记录','Unknown')}</p>
      <p>{t('周检','Weekly check')} · {status(w?.tools.find(tool=>tool.id===r.id)?.status)}</p>
      <p>{t('联网与写入权限待核实','Network and write permissions unverified')}{r.permissions.executableScripts?t(' · 带可执行脚本',' · Includes scripts'):''}</p>
    </details>)}
    {!records.length&&<p>{t('没有匹配的工具。','No matching tools.')}</p>}
  </>
}

function Check({w}:{w:Weekly|null}) {
  const {t,count,date,status}=useLocale()
  const groups=new Map<string,string[]>()
  for(const tool of w?.tools??[]){
    if(!groups.has(tool.status)) groups.set(tool.status,[])
    groups.get(tool.status)!.push(tool.name)
  }
  return <>
    <h1>{t('每周体检','Weekly check')}</h1>
    {!w?<p>{t('尚未生成周报。','No weekly report yet.')}</p>:<>
      <p className="sub">{date(w.date)} · {t('已盘点 ','')}{count(w.tools.length,'项','tool')}{t('',' checked')}</p>
      {[...groups].map(([key,names])=><details key={key}>
        <summary><b>{status(key)}</b><span>{count(names.length,'项','tool')}</span></summary>
        <p>{names.join(t('、',', '))}</p>
      </details>)}
      <details><summary>{t('同名 Skill 的独立安装','Separate installs of the same skill')} <span>{count(w.duplicates.length,'个位置','location')}</span></summary>
        {w.duplicates.map(item=><p key={item.location}>{item.name} · {item.location}</p>)}</details>
      <details><summary>{t('比上次增长 100 MB 以上的缓存','Caches that grew by at least 100 MB')} <span>{count(w.growth.length,'处','location')}</span></summary>
        {w.growth.map(item=><p key={item.path}>{item.path} · +{size(item.delta)}</p>)}</details>
    </>}
    <a href="/api/brief" download>{t('导出脱敏计数摘要 JSON','Download counts only (JSON)')}</a>
  </>
}

function Dashboard({choose}:{choose:(next:Language)=>void}) {
  const {lang,t,date}=useLocale()
  const [s,setS]=useState<SnapshotPayload|null>(null)
  const [w,setW]=useState<Weekly|null>(null)
  const [error,setError]=useState(false)
  const [busy,setBusy]=useState(true)
  async function load(){
    setBusy(true)
    setError(false)
    try {
      const [a,b]=await Promise.all([fetch('/api/snapshot?refresh=1'),fetch('/api/weekly')])
      if(!a.ok||!b.ok) throw Error()
      const [snapshot,weekly]=await Promise.all([a.json(),b.json()])
      setS(snapshot)
      setW(weekly)
    } catch {setError(true)}
    finally {setBusy(false)}
  }
  useEffect(()=>{void load()},[])
  return <div className="desk">
    <header>
      <Link to="/">Work Pantry<span className="brand-purpose">{t('工具盘点与项目收尾','Local project tools')}</span></Link>
      <nav aria-label={t('主导航','Main navigation')}>
        <NavLink to="/" end>{t('项目收尾','Projects')}</NavLink>
        <NavLink to="/capabilities">{t('工具登记','Tools')}</NavLink>
        <NavLink to="/records">{t('周检','Weekly check')}</NavLink>
      </nav>
      <div className="languages" role="group" aria-label={t('界面语言','Language')}>
        <button lang="zh-CN" aria-pressed={lang==='zh'} onClick={()=>choose('zh')}>中文</button>
        <button lang="en" aria-pressed={lang==='en'} onClick={()=>choose('en')}>English</button>
      </div>
    </header>
    <main>
      {error&&<p role="alert">{t('本机扫描服务暂时无法读取，请重试。','Could not load the local scan. Please try again.')}</p>}
      {s?<Routes>
        <Route path="/task/:id" element={<Task projects={s.projects}/>}/>
        <Route path="/capabilities" element={<Registry s={s} w={w}/>}/>
        <Route path="/records" element={<Check w={w}/>}/>
        <Route path="*" element={<Home s={s}/>}/>
      </Routes>:<p>{busy?t('正在读取本机清单…','Reading local inventory…'):t('暂时没有可显示的本机清单。','Local inventory unavailable.')}</p>}
      <footer>
        {s&&t('本机核对时间　','Last local scan · ')+date(s.scannedAt)}
        <button disabled={busy} onClick={()=>void load()}>{busy?t('读取中','Loading…'):t('重新读取','Refresh')}</button>
      </footer>
    </main>
  </div>
}

export default function App(){
  const [lang,setLang]=useState<Language>(initialLanguage)
  useEffect(()=>{
    document.documentElement.lang=lang==='zh'?'zh-CN':'en'
    document.title=lang==='zh'?'Work Pantry · 工具盘点与项目收尾':'Work Pantry · Tools and project closeout'
  },[lang])
  return <LanguageContext.Provider value={lang}>
    <Dashboard choose={next=>{setLang(next);rememberLanguage(next)}}/>
  </LanguageContext.Provider>
}
