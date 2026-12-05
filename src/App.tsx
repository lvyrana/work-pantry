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
function PickReview({rows,folders,root}:{rows:FileItem[];folders:ReviewFolderRecord[];root:string}) {
  const safeFolders=folders.filter(f=>f.safeToRecycleWhole)
  const safeSet=new Set(safeFolders.map(f=>f.path))
  const choices=[
    ...safeFolders.map(f=>({id:f.path,label:`${f.path}/（整夹 · ${f.fileCount} 份）`,logicalBytes:f.logicalBytes})),
    ...rows.filter(f=>!safeSet.has((f as FileItem & {processFolder?:string|null}).processFolder ?? '')).map(f=>({id:f.path,label:f.path,logicalBytes:f.logicalBytes})),
  ]
  const [chosen,setChosen]=useState<string[]>([]),[accepted,setAccepted]=useState(false),[message,setMessage]=useState('')
  if(!choices.length)return null
  const instruction=['给这个任务收尾：'+root,'我已确认交付版本。请核对下面这些过程文件夹/文件与当前成品的引用关系，仅把核对通过的所选项移入系统废纸篓，并给我回收清单。',...chosen.map(p=>'• '+p)].join('\n')
  return <details><summary><b>选择本次要回收的过程文件夹或过程稿</b><span>{chosen.length} 项已选</span></summary>
    {choices.map(f=><label className="choice" key={f.id}><input type="checkbox" checked={chosen.includes(f.id)} onChange={e=>{setChosen(e.target.checked?[...chosen,f.id]:chosen.filter(i=>i!==f.id));setMessage('')}}/>{f.label} · {size(f.logicalBytes)}</label>)}
    <label className="choice"><input type="checkbox" checked={accepted} onChange={e=>setAccepted(e.target.checked)}/>我已核对交付版本和要保留的底稿</label>
    {accepted&&chosen.length>0&&<><textarea aria-label="交给本机助手的回收指令" readOnly value={instruction}/><button onClick={async()=>{try{await navigator.clipboard.writeText(instruction);setMessage('已复制，可交给本机助手执行。')}catch{setMessage('请从上方文本框复制。')}}}>复制所选项的回收指令</button></>}
    <p role="status">{message}</p></details>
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
    <Files title="优先核对的交付稿" rows={docs.filter(f=>f.flaggedFinal)} open/>
    <Files title="讲稿和交接说明" rows={p.sources??[]}/>
    <Files title="素材 · 保留" rows={p.originals??[]}/>
    <Files title="其他文档和可编辑底稿" rows={docs.filter(f=>!f.flaggedFinal && !p.sources?.some(s=>s.path===f.path))}/>
    <h2>本次制作留下的文件</h2><p className="sub">表中是文件大小。确认交付版本后，再选择要移入废纸篓的过程文件夹或文件。</p>
    <Folders rows={folders}/>
    {['预览与试做','修改前备份','版本稿'].map(kind=><Files key={kind} title={safeSet.size ? `${kind}（过程文件夹外）` : kind} rows={looseReview.filter(r=>r.kind===kind)}/>)}
    <Files title="工具缓存" rows={p.assets.cachePaths}/>
    <Files title="其他工作文件 · 原位保留" rows={p.workingFiles?.filter(f=>!p.sources?.some(s=>s.path===f.path))??[]}/>
    {!review.length && !folders.length && <p>本次没有识别到过程文件夹或带预览、备份、版本标记的过程稿。</p>}
    <PickReview key={p.id} root={p.rootPath} rows={review} folders={folders}/><p className="hint">在支持 Skill 的本机 AI 助手中说「给 {p.name} 收尾」，即可在当前窗口逐项核对。</p></>
}
function Home({s}:{s:SnapshotPayload}){
  const [search,setSearch]=useState('')
  const tasks=s.projects.filter(p=>p.isTask)
  const summary=(p:ProjectRecord)=>{
    const fc=p.assets.reviewFolders?.length??0, rc=p.assets.reviewFiles?.length??0
    return fc ? `${fc} 个过程夹 · ${rc} 份过程稿　→` : `${rc} 份过程稿　→`
  }
  const list=(projects:ProjectRecord[])=>projects.filter(p=>p.name.toLowerCase().includes(search.toLowerCase())).map(p=><Link key={p.id} className="task-link" to={'/task/'+p.id}><b>{p.name}</b><span>{summary(p)}</span></Link>)
  return <><h1>项目收尾</h1><p className="sub">打开这次做的那份工作，核对交付稿、源文件和过程文件夹。</p>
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
