import { useEffect, useMemo, useState } from 'react'
import { NavLink, Route, Routes, useLocation } from 'react-router-dom'
import { mockSnapshot } from './data/mock'
import type { CapabilityRecord, ProjectRecord, SnapshotPayload } from './types'

const nav = [
  ['/', '总览', '总'],
  ['/projects', '项目', '项'],
  ['/space', '空间', '空'],
  ['/capabilities', '能力', '能'],
  ['/records', '记录', '录'],
]

const fmtBytes = (bytes: number) => {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
  const value = bytes / 1024 ** i
  return `${value >= 10 || i === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[i]}`
}

const fmtDate = (iso: string) => new Intl.DateTimeFormat('zh-CN', {
  month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
}).format(new Date(iso))

const ageDays = (iso: string) => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 864e5))

const reconstructLabel = (project: ProjectRecord) => ({
  verified: '已验证可重建',
  theoretical_unverified: '理论可重建 · 未验证',
  not_reconstructible: '不可自动重建',
}[project.reconstructTier])

const gitLabel = (project: ProjectRecord) => {
  if (!project.git.isRepo) return '非 Git 项目'
  if (project.git.workingTree === 'dirty') return `工作区有修改${project.git.dirtyFileCount ? ` · ${project.git.dirtyFileCount} 项` : ''}`
  if (project.git.workingTree === 'clean') return '工作区干净'
  return '工作区未验证'
}

function App() {
  const [snapshot, setSnapshot] = useState<SnapshotPayload>(mockSnapshot)
  const [status, setStatus] = useState<'idle' | 'scanning' | 'error'>('scanning')
  const [error, setError] = useState('')
  const [drawerProject, setDrawerProject] = useState<ProjectRecord | null>(null)

  const load = async () => {
    setStatus('scanning')
    setError('')
    try {
      const response = await fetch('/api/snapshot', { cache: 'no-store' })
      if (!response.ok) throw new Error(`本地扫描服务返回 ${response.status}`)
      const payload = await response.json() as SnapshotPayload
      setSnapshot(payload)
      setStatus('idle')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '本地扫描服务未启动')
      setStatus('error')
    }
  }

  useEffect(() => { void load() }, [])

  return (
    <div className="app-shell">
      <Header snapshot={snapshot} scanning={status === 'scanning'} onScan={load} />
      {status === 'scanning' && <SystemBanner kind="scanning">正在执行本地只读扫描…仅读取目录结构与静态元数据，不启动任何外部工具。</SystemBanner>}
      {status === 'error' && <SystemBanner kind="warning">本次只读扫描未能完成：{error}。当前显示演示快照。<button onClick={load}>重试扫描</button></SystemBanner>}
      {snapshot.dataSource === 'mock_demo' && status !== 'scanning' && <SystemBanner kind="demo"><strong>演示数据</strong> 当前为静态样本，未读取本机真实目录。</SystemBanner>}

      <main className="page-frame">
        <Routes>
          <Route path="/" element={<Overview snapshot={snapshot} onPlan={setDrawerProject} />} />
          <Route path="/projects" element={<Projects snapshot={snapshot} onPlan={setDrawerProject} />} />
          <Route path="/space" element={<Space snapshot={snapshot} onPlan={setDrawerProject} />} />
          <Route path="/capabilities" element={<Capabilities snapshot={snapshot} />} />
          <Route path="/records" element={<Records snapshot={snapshot} />} />
        </Routes>
      </main>
      <MobileNav />
      {drawerProject && <DryRunDrawer project={drawerProject} onClose={() => setDrawerProject(null)} />}
    </div>
  )
}

function Header({ snapshot, scanning, onScan }: { snapshot: SnapshotPayload; scanning: boolean; onScan: () => void }) {
  return <>
    <header className="topbar">
      <NavLink to="/" className="brand" aria-label="留态首页"><span className="brand-dot" />{snapshot.profile?.displayName ?? '留态'} <b>Keepstate</b></NavLink>
      <span className="local-seal">{snapshot.profile?.workspaceLabel ?? snapshot.hostName} · 本地只读 V0.1</span>
      <nav className="desktop-nav" aria-label="主导航">
        {nav.map(([to, label]) => <NavLink key={to} to={to} end={to === '/'}>{label}</NavLink>)}
      </nav>
      <div className="topbar-actions">
        <span className="snapshot-time">快照 {fmtDate(snapshot.scannedAt)}</span>
        <button className="primary-button" onClick={onScan} disabled={scanning}>{scanning ? '扫描中…' : '重新扫描'}</button>
      </div>
    </header>
  </>
}

function MobileNav() {
  return <nav className="mobile-nav" aria-label="手机导航">
    {nav.map(([to, label, short]) => <NavLink key={to} to={to} end={to === '/'}><span>{short}</span>{label}</NavLink>)}
  </nav>
}

function SystemBanner({ children, kind }: { children: React.ReactNode; kind: 'scanning' | 'warning' | 'demo' }) {
  return <div className={`system-banner ${kind}`}>{children}</div>
}

function Overview({ snapshot, onPlan }: { snapshot: SnapshotPayload; onPlan: (project: ProjectRecord) => void }) {
  const candidates = snapshot.projects.filter(project => project.lifecycleStatus === 'idle_wrap_candidate' || project.lifecycleStatus === 'blocked').slice(0, 3)
  const latest = [...snapshot.projects].sort((a, b) => b.lastActiveAt.localeCompare(a.lastActiveAt))[0]
  const needsReview = candidates.filter(project => project.lifecycleStatus === 'idle_wrap_candidate').length
  return <>
    <section className="summary-header">
      <div>
        <p className="eyebrow">本机工作区 · 只读快照</p>
        <h1>{needsReview ? `今天有 ${needsReview} 个项目可生成收尾预案，其余工作区状态平稳。` : '当前没有必须处理的收尾事项。'}</h1>
        <p className="summary-copy">6 类排除规则已生效：Obsidian、iCloud、照片库、Time Machine、Codex 缓存和密钥文件均不列目录、不读内容。</p>
      </div>
      <div className="snapshot-stamp"><span>快照编号</span><strong>{snapshot.scannedAt.slice(0, 10).replaceAll('-', '')}</strong><small>{snapshot.scanDurationMs} ms 完成</small></div>
    </section>

    <section aria-labelledby="queue-title" className="section-block queue-section">
      <SectionHeading id="queue-title" title="待你过目" meta={`${candidates.length} 项`} />
      {candidates.length ? <div className="queue-list">{candidates.map(project => <ActionRow key={project.id} project={project} onPlan={onPlan} />)}</div> : <EmptyLine text="当前所有已识别工作区均无需收尾。" />}
    </section>

    <SpaceLedger snapshot={snapshot} />

    <section className="section-block recent-section">
      <SectionHeading title="最近活跃项目" link="/projects" linkLabel={`查看全部 ${snapshot.projects.length} 个项目`} />
      {latest ? <RecentProject project={latest} /> : <EmptyLine text="尚未在扫描路径下识别到 AI 项目工作区。" />}
    </section>

    <section className="below-fold">
      <Digest title="能力登记摘要" metric={`${snapshot.capabilities.filter(x => x.kind === 'skill').length} Skills · ${snapshot.capabilities.filter(x => x.kind === 'mcp').length} MCP · ${snapshot.capabilities.filter(x => x.kind === 'cli').length} CLI · ${snapshot.capabilities.filter(x => x.kind === 'agent').length} Agent`} copy={`${snapshot.capabilities.filter(x => x.hasLocalModifications).length} 项带本地修改痕迹`} to="/capabilities" />
      <Digest title="扫描与预案记录" metric={`上次扫描 ${snapshot.scanDurationMs} ms`} copy="0 项越界读取 · Dry-run 只在当前会话生成" to="/records" />
    </section>
  </>
}

function SectionHeading({ id, title, meta, link, linkLabel }: { id?: string; title: string; meta?: string; link?: string; linkLabel?: string }) {
  return <div className="section-heading"><h2 id={id}>{title}</h2>{meta && <span>{meta}</span>}{link && <NavLink to={link}>{linkLabel} →</NavLink>}</div>
}

function ActionRow({ project, onPlan }: { project: ProjectRecord; onPlan: (project: ProjectRecord) => void }) {
  const blocked = project.lifecycleStatus === 'blocked'
  const estimate = project.assets.reconstructibleCacheFreeable
  return <article className={`action-row ${blocked ? 'blocked' : 'review'}`}>
    <div className={`status-plate ${blocked ? 'status-blocked' : 'status-ready'}`}>{blocked ? '已阻止' : '可收尾'}</div>
    <div className="action-copy">
      <h3>{project.name}</h3>
      <p>{blocked ? project.blockReasons[0] : `已闲置 ${ageDays(project.lastActiveAt)} 天 · 成品${project.deliverablePaths.length ? '已定位' : '尚未指定'}，可重建缓存估算 ${fmtBytes(estimate.minBytes)}–${fmtBytes(estimate.maxBytes)}`}</p>
      <small>{reconstructLabel(project)} · {gitLabel(project)} · 远端未验证</small>
    </div>
    <button className="secondary-button" onClick={() => onPlan(project)}>{blocked ? '查看阻塞详情' : '生成收尾预案'}</button>
  </article>
}

function SpaceLedger({ snapshot }: { snapshot: SnapshotPayload }) {
  const estimate = snapshot.spaceLedger.estimatedFreeable
  const metrics = [
    ['逻辑大小', fmtBytes(snapshot.spaceLedger.logicalTotalBytes), '已识别项目与缓存表面合计'],
    ['预计可释放', `${fmtBytes(estimate.minBytes)}–${fmtBytes(estimate.maxBytes)}`, `置信度：${{ high: '高', medium: '中', low: '低' }[estimate.confidence]}`],
    ['已移入废纸篓', '0 B', 'V0.1 只读模式不移动文件'],
    ['已真正释放', '0 B', '后续按磁盘差值核验'],
  ]
  return <section className="section-block ledger-section">
    <SectionHeading title="空间账本" link="/space" linkLabel="查看空间明细" />
    <div className="ledger-grid">{metrics.map(([label, value, note], index) => <div className={`metric-cell ${index === 1 ? 'review-metric' : ''}`} key={label}><span>{label}</span><strong>{value}</strong><small>{note}</small></div>)}</div>
  </section>
}

function RecentProject({ project }: { project: ProjectRecord }) {
  return <NavLink to="/projects" className="recent-project">
    <div><span className="status-dot" /><strong>{project.name}</strong></div>
    <span className="project-status">{{ active: '进行中', idle_wrap_candidate: '可收尾', blocked: '已阻止', archived: '已归档' }[project.lifecycleStatus]}</span>
    <span>成品：{project.deliverablePaths.length ? `${project.deliverablePaths.length} 项` : '尚未指定'}</span>
    <span>{reconstructLabel(project)}</span>
    <time>{fmtDate(project.lastActiveAt)}</time>
    <b>查看身份证 →</b>
  </NavLink>
}

function Digest({ title, metric, copy, to }: { title: string; metric: string; copy: string; to: string }) {
  return <NavLink to={to} className="digest-card"><span>{title}</span><strong>{metric}</strong><p>{copy}</p><b>进入查看 →</b></NavLink>
}

function Projects({ snapshot, onPlan }: { snapshot: SnapshotPayload; onPlan: (project: ProjectRecord) => void }) {
  const [filter, setFilter] = useState('all')
  const projects = snapshot.projects.filter(project => filter === 'all' || project.lifecycleStatus === filter)
  return <Page title="项目身份证" copy="只看项目落盘后的状态：成品在哪里、缓存能否重建、什么会阻止收尾。">
    <div className="filter-bar">{[['all', '全部'], ['active', '进行中'], ['idle_wrap_candidate', '可收尾'], ['blocked', '已阻止']].map(([value, label]) => <button key={value} className={filter === value ? 'active' : ''} onClick={() => setFilter(value)}>{label}</button>)}</div>
    <div className="project-list">{projects.map(project => <ProjectCard key={project.id} project={project} onPlan={onPlan} />)}</div>
  </Page>
}

function ProjectCard({ project, onPlan }: { project: ProjectRecord; onPlan: (project: ProjectRecord) => void }) {
  const total = project.assets.rawMaterialsBytes + project.assets.deliverablesBytes + project.assets.workspaceCodeBytes + project.assets.reconstructibleCacheLogicalBytes || 1
  const items = [
    ['原始材料', project.assets.rawMaterialsBytes, 'raw'],
    ['成品', project.assets.deliverablesBytes, 'deliverable'],
    ['工程文件', project.assets.workspaceCodeBytes, 'workspace'],
    ['可重建缓存', project.assets.reconstructibleCacheLogicalBytes, 'cache'],
  ] as const
  return <article className="project-card ledger-rule">
    <div className="project-identity">
      <div className="project-title-line"><h2>{project.name}</h2><span className={`status-plate ${project.lifecycleStatus === 'blocked' ? 'status-blocked' : project.lifecycleStatus === 'active' ? 'status-neutral' : 'status-ready'}`}>{{ active: '进行中', idle_wrap_candidate: '可收尾', blocked: '已阻止', archived: '已归档' }[project.lifecycleStatus]}</span></div>
      <code title={project.rootPath}>{project.rootPath}</code>
      <dl>
        <div><dt>最后活动</dt><dd>{fmtDate(project.lastActiveAt)}</dd></div>
        <div><dt>可重建性</dt><dd>{reconstructLabel(project)}</dd></div>
        <div><dt>锁文件</dt><dd>{project.lockfiles.join(' · ') || '未发现'}</dd></div>
        <div><dt>关联 Agent</dt><dd>{project.detectedAgents.join(' · ') || '未识别'}</dd></div>
      </dl>
      <div className="git-triplet"><span>{gitLabel(project)}</span><span>{project.git.unpushedCommits === null ? '待推送未验证' : `${project.git.unpushedCommits} 个待推送`}</span><span>远端未验证</span></div>
    </div>
    <div className="asset-ledger">
      <h3>四分资产</h3>
      {items.map(([label, value, kind]) => <div className="asset-row" key={label}><span>{label}</span><div><i className={kind} style={{ width: `${Math.max(2, value / total * 100)}%` }} /></div><b>{fmtBytes(value)}</b></div>)}
      <button className="secondary-button" onClick={() => onPlan(project)}>{project.lifecycleStatus === 'blocked' ? '查看阻塞详情' : '生成 Dry-run 预案'}</button>
    </div>
  </article>
}

function Space({ snapshot, onPlan }: { snapshot: SnapshotPayload; onPlan: (project: ProjectRecord) => void }) {
  const caches = snapshot.projects.flatMap(project => project.assets.cachePaths.map(cache => ({ ...cache, project })))
  return <Page title="空间账本" copy="这里的数字是估算区间，不把 APFS 共享块和逻辑体积伪装成真正释放。">
    <SpaceLedger snapshot={snapshot} />
    <ExclusionSeal snapshot={snapshot} />
    <section className="section-block"><SectionHeading title="可重建缓存候选" meta={`${caches.length} 处`} />
      <div className="data-table cache-table"><div className="table-head"><span>项目 / 路径</span><span>类别</span><span>逻辑大小</span><span>动作</span></div>
        {caches.map(cache => <div className="table-row" key={`${cache.project.id}-${cache.path}`}><span><strong>{cache.project.name}</strong><code>{cache.path}</code></span><span>{cache.kind}</span><span>{fmtBytes(cache.logicalBytes)}</span><span><button className="text-button" onClick={() => onPlan(cache.project)}>生成预案</button></span></div>)}
      </div>
    </section>
  </Page>
}

function ExclusionSeal({ snapshot }: { snapshot: SnapshotPayload }) {
  return <section className="exclusion-seal"><div><strong>排除规则封条</strong><span>{snapshot.exclusionRules.length} 类规则生效 · 校验于 {fmtDate(snapshot.exclusionVerifiedAt)}</span></div><p>{snapshot.exclusionRules.map(rule => rule.label).join('、')}。命中后立即跳过，不列目录、不读内容。</p></section>
}

function Capabilities({ snapshot }: { snapshot: SnapshotPayload }) {
  const [kind, setKind] = useState<CapabilityRecord['kind']>('skill')
  const records = snapshot.capabilities.filter(item => item.kind === kind)
  return <Page title="能力登记册" copy="只从静态文件和安装位置登记，不运行 --version，不启动 MCP。">
    <div className="filter-bar capability-tabs">{([['skill', 'Skills'], ['mcp', 'MCP'], ['cli', 'CLI'], ['agent', 'Agent']] as const).map(([value, label]) => <button key={value} className={kind === value ? 'active' : ''} onClick={() => setKind(value)}>{label}<span>{snapshot.capabilities.filter(item => item.kind === value).length}</span></button>)}</div>
    <div className="data-table capability-table"><div className="table-head"><span>能力 / 静态路径</span><span>版本</span><span>归属</span><span>静态权限</span><span>状态</span></div>
      {records.map(item => <CapabilityRow key={item.id} item={item} />)}
      {!records.length && <EmptyLine text="当前扫描范围内没有识别到这一类能力。" />}
    </div>
  </Page>
}

function CapabilityRow({ item }: { item: CapabilityRecord }) {
  return <div className="table-row"><span><strong>{item.name}</strong><code title={item.configPath}>{item.configPath}</code></span><span>{item.declaredVersion ?? '静态未知'}</span><span>{item.usedBy.join(' · ') || '未识别'}</span><span className="permission-tags"><i>{item.permissions.network === 'unknown_static' ? '网络未知' : item.permissions.network}</i><i>{item.permissions.fileWrite === 'unknown_static' ? '写入未知' : item.permissions.fileWrite}</i>{item.permissions.executableScripts && <i>含脚本</i>}</span><span>{item.hasLocalModifications ? <b className="modified-mark">本地修改</b> : '未见修改'}</span></div>
}

function Records({ snapshot }: { snapshot: SnapshotPayload }) {
  return <Page title="扫描与规则记录" copy="V0.1 不写用户项目；这里只呈现当前会话快照与排除规则校验结果。">
    <ExclusionSeal snapshot={snapshot} />
    <section className="section-block"><SectionHeading title="本次扫描" />
      <div className="record-strip ledger-rule"><span><small>扫描时间</small><strong>{fmtDate(snapshot.scannedAt)}</strong></span><span><small>耗时</small><strong>{snapshot.scanDurationMs} ms</strong></span><span><small>数据源</small><strong>{snapshot.dataSource === 'live_scan' ? '本机只读扫描' : '演示快照'}</strong></span><span><small>越界读取</small><strong>0 项</strong></span></div>
    </section>
    <section className="section-block"><SectionHeading title="排除规则明细" meta={`${snapshot.exclusionRules.length} 条`} />
      <div className="data-table rules-table"><div className="table-head"><span>规则</span><span>路径模式</span><span>命中状态</span></div>{snapshot.exclusionRules.map(rule => <div className="table-row" key={rule.ruleId}><span><strong>{rule.label}</strong></span><span><code>{rule.patterns.join(' · ')}</code></span><span>{rule.matchedEntrySkipped ? '已命中并跳过' : '生效 · 本次未命中'}</span></div>)}</div>
    </section>
  </Page>
}

function Page({ title, copy, children }: { title: string; copy: string; children: React.ReactNode }) {
  return <><header className="page-header"><p className="eyebrow">留态 · 本地只读</p><h1>{title}</h1><p>{copy}</p></header>{children}</>
}

function EmptyLine({ text }: { text: string }) { return <div className="empty-line"><span />{text}</div> }

function DryRunDrawer({ project, onClose }: { project: ProjectRecord; onClose: () => void }) {
  const plan = useMemo(() => ({
    generatedAt: new Date().toISOString(), projectId: project.id, projectName: project.name,
    targets: project.assets.cachePaths.map(cache => ({ path: cache.path, kind: cache.kind, logicalBytes: cache.logicalBytes })),
    estimatedFreeable: project.assets.reconstructibleCacheFreeable,
    blockReasons: project.blockReasons,
    execution: 'locked_before_confirmation',
  }), [project])
  const download = () => {
    const blob = new Blob([JSON.stringify(plan, null, 2)], { type: 'application/json' })
    const href = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = href
    link.download = `keepstate-dry-run-${project.id}.json`
    link.click()
    URL.revokeObjectURL(href)
  }
  return <div className="drawer-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}>
    <aside className="dry-run-drawer ledger-rule" role="dialog" aria-modal="true" aria-labelledby="drawer-title">
      <button className="close-button" onClick={onClose} aria-label="关闭">×</button>
      <p className="eyebrow">Dry-run · 只读预案</p><h2 id="drawer-title">{project.name}</h2>
      <p className="drawer-intro">这份核对单不会移动、删除或改写任何文件。</p>
      <div className="drawer-summary"><span><small>候选路径</small><strong>{project.assets.cachePaths.length}</strong></span><span><small>预计可释放</small><strong>{fmtBytes(project.assets.reconstructibleCacheFreeable.minBytes)}–{fmtBytes(project.assets.reconstructibleCacheFreeable.maxBytes)}</strong></span></div>
      {project.blockReasons.length > 0 && <div className="block-box"><strong>当前阻止执行</strong>{project.blockReasons.map(reason => <p key={reason}>{reason}</p>)}</div>}
      <h3>拟处理路径</h3>
      <ul className="target-list">{project.assets.cachePaths.map(cache => <li key={cache.path}><code>{cache.path}</code><span>{cache.kind} · {fmtBytes(cache.logicalBytes)}</span></li>)}{!project.assets.cachePaths.length && <li>尚未识别到缓存路径。</li>}</ul>
      <div className="drawer-actions"><button className="secondary-button" onClick={download}>导出 JSON</button><button className="locked-button" disabled>V0.1 停在确认前</button></div>
    </aside>
  </div>
}

export default App
