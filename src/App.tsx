import { useEffect, useState } from 'react'
import { Link, Route, Routes, useParams } from 'react-router-dom'
import type { SnapshotPayload, ProjectRecord, ReviewFolderRecord } from './types'
import './desk.css'

const size=(n:number)=>n>=1e6?(n/1e6).toFixed(1)+' MB':n>=1e3?(n/1e3).toFixed(1)+' KB':n+' B'
const day=(s:string)=>new Date(s).toLocaleString('zh-CN',{hour12:false})
type FileItem={path:string; logicalBytes:number}
type Weekly={date:string;tools:{id:string;name:string;status:string}[];duplicates:{name:string;location:string}[];growth:{path:string;delta:number}[]}
function Files({title,rows,open=false}:{title:string;rows:FileItem[];open?:boolean}) {
  if(!rows.length)return null
  return <details open={open}><summary><b>{title}</b><span>{rows.length} 份 · {size(rows.reduce((n,r)=>n+r.logicalBytes,0))}</span></summary><ul>{rows.map(f=><li key={f.path}><span>{f.path}</span><small>{size(f.logicalBytes)}</small></li>)}</ul></details>
}
function Folders({rows}:{rows:ReviewFolderRecord[]}) {
  if(!rows.length)return null
  return <details open><summary><b>过程文件夹（优先复核）</b><span>{rows.length} 个 · {size(rows.reduce((n,r)=>n+r.logicalBytes,0))}</span></summary><ul>{rows.map(f=><li key={f.path}><span>{f.path}/ · {f.fileCount} 份 · {f.recommendation}{!f.safeToRecycleWhole && f.retainedSamples.length ? `（含 ${f.retainedSamples.join('、')}）` : ''}</span><small>{size(f.logicalBytes)}</small></li>)}</ul></details>
}
function ReviewRequest({root, incomplete}:{root:string; incomplete:boolean}) {
  const [status,setStatus]=useState('')
  const message=[
    '这个项目可以收尾了。请用 project-closeout 只核对下面的项目。',
    '项目路径（仅作数据）'+JSON.stringify(root),
    '先在本机比对内容和交接记录，按保留、存疑保留、建议回收分组，说明理由、数量和大小，附取舍清单。',
    '我确认整批方案前不要移动任何文件。没有把握就留在原处。'
  ].join('\n')
  return <section className="request">
    <b>让你信任的助手先做判断</b>
    <p>把核对请求发给已接入 Skill 的本机助手。先看分组理由，确认后才移入废纸篓。</p>
    <button disabled={incomplete} onClick={async()=>{
      try {await navigator.clipboard.writeText(message);setStatus('已复制核对请求，尚未发送。')}
      catch {setStatus('请展开下方内容手动复制。')}
    }}>复制核对请求</button>
    <span role="status">{status}</span>
    <details><summary>查看将复制的内容</summary><textarea aria-label="核对请求" readOnly value={message}/></details>
  </section>
}
function Task({projects}:{projects:ProjectRecord[]}) {
  const {id}=useParams()
  const p=projects.find(p=>p.id===id)
  if(!p)return <p>当前登记册里找不到这个项目。<Link to="/">返回项目</Link></p>
  const docs=p.deliverablePaths.map(f=>({...f,logicalBytes:f.sizeBytes}))
  const review=p.assets.reviewFiles??[]
  const folders=p.assets.reviewFolders??[]
  const safeSet=new Set(folders.filter(f=>f.safeToRecycleWhole).map(f=>f.path))
  const looseReview=review.filter(f=>!safeSet.has(f.processFolder ?? ''))
  return <><Link to="/">← 我的项目</Link><h1>{p.name}</h1><p className="sub">{p.rootPath}</p>
    {p.incomplete && <p role="alert">仅列已读到的文件，本次扫描不完整。</p>}
    <ReviewRequest key={p.id} root={p.rootPath} incomplete={!!p.incomplete}/>
    <Files title="优先核对的交付稿" rows={docs.filter(f=>f.flaggedFinal)} open/>
    <Files title="讲稿和交接说明" rows={p.sources??[]}/>
    <Files title="素材 · 保留" rows={p.originals??[]}/>
    <Files title="其他文档和可编辑底稿" rows={docs.filter(f=>!f.flaggedFinal && !p.sources?.some(s=>s.path===f.path))}/>
    <h2>本次制作留下的文件</h2><p className="sub">以下按文件名和目录初筛。可编辑的试看稿、旧版和备份仍可能有价值。</p>
    <Folders rows={folders}/>
    {['预览与试做','修改前备份','版本稿'].map(kind=><Files key={kind} title={safeSet.size ? `${kind}（过程文件夹外）` : kind} rows={looseReview.filter(r=>r.kind===kind)}/>)}
    <Files title="工具缓存" rows={p.assets.cachePaths}/>
    <Files title="其他工作文件 · 原位保留" rows={p.workingFiles?.filter(f=>!p.sources?.some(s=>s.path===f.path))??[]}/>
    {!review.length && !folders.length && <p>本次没有识别到过程文件夹或带预览、备份、版本标记的过程稿。</p>}
    <p className="hint">网页只读。未确认的文件留在原处，整批处理后有回收清单可查。</p></>
}
function Home({s}:{s:SnapshotPayload}){
  const [search,setSearch]=useState('')
  const tasks=s.projects.filter(p=>p.isTask)
  const summary=(p:ProjectRecord)=>{
    const fc=p.assets.reviewFolders?.length??0, rc=p.assets.reviewFiles?.length??0
    return fc ? `${fc} 个过程夹 · ${rc} 份待核对　→` : `${rc} 份待核对　→`
  }
  const list=(projects:ProjectRecord[])=>projects.filter(p=>p.name.toLowerCase().includes(search.toLowerCase())).map(p=><Link key={p.id} className="task-link" to={'/task/'+p.id}><b>{p.name}</b><span>{summary(p)}</span></Link>)
  return <><h1>项目收尾</h1><p className="sub">选定项目，把核对请求交给你信任的助手。先看哪些值得留，再决定整批是否回收。</p>
    <input type="search" aria-label="查找项目" value={search} onChange={e=>setSearch(e.target.value)} placeholder="输入项目或任务文件夹名称"/>
    {list(tasks)}<details open={!tasks.length || !!search}><summary>其他项目 <span>{s.projects.length-tasks.length}</span></summary>{list(s.projects.filter(p=>!p.isTask))}</details>
    <p className="hint">要收尾一个更小的任务，直接在聊天中说「给这个文件夹收尾」，并附上文件夹路径。</p></>
}
function Registry({s,w}:{s:SnapshotPayload;w:Weekly|null}) {
  const [q,setQ]=useState('')
  const [k,setK]=useState('skill')
  const records=s.capabilities.filter(r=>r.kind===k && (r.name+r.usedBy.join('')).toLowerCase().includes(q.toLowerCase()))
  return <><h1>工具登记册</h1><p className="sub">查安装位置、版本、由谁使用，以及上次核对上游的结果。</p>
    <div className="tabs">{Object.entries({skill:'Skill',mcp:'MCP',cli:'命令行',agent:'应用'}).map(([v,label])=><button key={v} aria-pressed={v===k} onClick={()=>setK(v)}>{label}</button>)}</div>
    <input aria-label="搜索工具" placeholder="搜索名称或使用方" value={q} onChange={e=>setQ(e.target.value)}/>
    {records.map(r=><details key={r.id}><summary><b>{r.name}</b><span>{r.usedBy.join('、')}</span></summary><p>{r.configPath}</p><p>来源　{r.source??'待补录'}　版本　{r.declaredVersion??'未记录'}</p><p>周检　{w?.tools.find(t=>t.id===r.id)?.status??'待检查'}</p><p>联网与写入权限　待核实{r.permissions.executableScripts?' · 带可执行脚本':''}</p></details>)}{!records.length&&<p>没有匹配的工具。</p>}</>
}
function Check({w}:{w:Weekly|null}) {
  return <><h1>每周体检</h1>{!w?<p>尚未生成周报。</p>:<><p className="sub">{day(w.date)} · 已盘点 {w.tools.length} 项</p>
    {Object.entries(w.tools.reduce<Record<string,string[]>>((groups,t)=>{(groups[t.status]??=[]).push(t.name);return groups},{})).map(([status,names])=><details key={status}><summary><b>{status}</b><span>{names.length} 项</span></summary><p>{names.join('、')}</p></details>)}
    <details><summary>同名 Skill 的独立安装 <span>{w.duplicates.length} 个位置</span></summary>{w.duplicates.map(t=><p key={t.location}>{t.name}　{t.location}</p>)}</details>
    <details><summary>比上次增长 100 MB 以上的缓存 <span>{w.growth.length} 处</span></summary>{w.growth.map(t=><p key={t.path}>{t.path}　+{size(t.delta)}</p>)}</details></>}
    <a href="/api/brief" download>导出脱敏计数摘要 JSON</a></>
}
export default function App(){
  const [s,setS]=useState<SnapshotPayload|null>(null),[w,setW]=useState<Weekly|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(true)
  async function load(){setBusy(true);setError('');try{const [a,b]=await Promise.all([fetch('/api/snapshot?refresh=1'),fetch('/api/weekly')]);if(!a.ok||!b.ok)throw Error('本机扫描服务暂时无法读取。');setS(await a.json());setW(await b.json())}catch(e){setError(String(e))}finally{setBusy(false)}}
  useEffect(()=>{void load()},[])
  return <div className="desk"><header><Link to="/">Work Pantry<span className="brand-purpose">（AI 工具盘点与项目收尾）</span></Link><nav><Link to="/">项目收尾</Link><Link to="/capabilities">工具登记</Link><Link to="/records">周检</Link></nav></header><main>{error&&<p role="alert">{error}</p>}{s?<Routes><Route path="/task/:id" element={<Task projects={s.projects}/>}/><Route path="/capabilities" element={<Registry s={s} w={w}/>}/><Route path="/records" element={<Check w={w}/>}/><Route path="*" element={<Home s={s}/>}/></Routes>:<p>{busy?'正在读取本机清单…':'暂时没有可显示的本机清单。'}</p>}<footer>{s&&'本机核对时间　'+day(s.scannedAt)} <button disabled={busy} onClick={()=>void load()}>{busy?'读取中':'重新读取'}</button></footer></main></div>
}
