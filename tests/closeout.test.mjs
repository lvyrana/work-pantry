import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,mkdir,writeFile,symlink,rm} from 'node:fs/promises'
import path from 'node:path'
import {tmpdir} from 'node:os'
import {createSnapshot, taskReport} from '../server/scanner.mjs'
import {publicBrief} from '../server/brief.mjs'
import {markdown, recycle} from '../server/closeout.mjs'
import {compareVersion} from '../server/weekly.mjs'
test('task boundaries, kept version and protected originals survive independently of project discovery',async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),'closeout-'))
  try {
    const parent=path.join(dir,'study'),root=path.join(parent,'talk'),vault=path.join(parent,'private')
    for(const d of [path.join(root,'素材'),path.join(root,'草稿'),path.join(vault,'.obsidian')])await mkdir(d,{recursive:true})
    for(const p of ['talk/报告_V3.5.pptx','talk/报告_终稿.pptx','talk/报告_预览.pdf','talk/素材/原始预览.pdf','talk/草稿/渲染.png','talk/讲稿.docx','旁边.pdf','AGENTS.md'])await writeFile(path.join(parent,p),'12345')
    await symlink(vault,path.join(root,'outside'))
    const cfg={scanRoots:[dir],tasks:[{root,keep:['报告_V3.5.pptx']}],capabilityRoots:[],explicitExcludedRoots:[],maxProjectDepth:3,maxProjects:10,maxFilesPerProject:100}
    const s=await createSnapshot(cfg),task=s.projects.find(p=>p.isTask), rest=s.projects.find(p=>!p.isTask)
    assert.deepEqual(new Set(task.deliverablePaths.filter(f=>f.flaggedFinal).map(f=>f.path)),new Set(['报告_V3.5.pptx','报告_终稿.pptx']))
    assert.equal(task.assets.reviewBytes,10); assert.equal(task.originals[0].path,'素材/原始预览.pdf')
    assert.equal(task.sources[0].path,'讲稿.docx');assert.equal(rest.assets.reviewBytes,0)
    assert.equal(rest.deliverablePaths[0].path,'旁边.pdf')
    assert.doesNotMatch(JSON.stringify(publicBrief(s,null)),/study|talk|讲稿|旁边|tmp|素材/)
    await assert.rejects(taskReport(path.join(root,'outside'),cfg),/保护/)
    await assert.rejects(recycle('unused',[],false),/确认/)
    assert.equal(compareVersion('2.10','2.9'),'本机版本领先')
  } finally {await rm(dir,{recursive:true,force:true})}
})

test('confirmation uses frozen file identity, protects retained files, and records the reversible move',async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),'closeout-move-'))
  try {
    const root=path.join(dir,'交付'),trash=path.join(dir,'模拟废纸篓'),plan=path.join(dir,'plan.json')
    await mkdir(root);await mkdir(trash)
    const preview='逐页试看.pdf',final='最终版.pptx'
    await writeFile(path.join(root,preview),'draft')
    await writeFile(path.join(root,final),'keep')
    const config={scanRoots:[dir],tasks:[],explicitExcludedRoots:[],maxFilesPerProject:100}
    const options={config,trash}
    await writeFile(plan,JSON.stringify(await taskReport(root,config)))
    await assert.rejects(recycle(plan,[preview],false,options),/确认/)
    await assert.rejects(recycle(plan,[final],true,options),/不属于/)
    await writeFile(path.join(root,preview),'changed')
    await assert.rejects(recycle(plan,[preview],true,options),/变化/)
    await writeFile(plan,JSON.stringify(await taskReport(root,config)))
    const manifest=await recycle(plan,[preview],true,options)
    const {readFile}=await import('node:fs/promises')
    const {files}=JSON.parse(await readFile(manifest,'utf8'))
    assert.equal(files[0].status,'已移入')
    assert.equal(await readFile(files[0].destination,'utf8'),'changed')
    assert.equal(await readFile(path.join(root,final),'utf8'),'keep')
    await assert.rejects(readFile(path.join(root,preview)),{code:'ENOENT'})
  } finally {await rm(dir,{recursive:true,force:true})}
})

test('process folders summarize cleanly, block mixed/protected folders, and recycle pure folders safely',async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),'closeout-folder-'))
  try {
    const root=path.join(dir,'汇报任务'),trash=path.join(dir,'模拟废纸篓'),plan=path.join(dir,'plan.json')
    await mkdir(path.join(root,'渲染预览','sub'),{recursive:true})
    await mkdir(path.join(root,'草稿'),{recursive:true})
    await mkdir(path.join(root,'临时'),{recursive:true})
    await mkdir(trash,{recursive:true})
    await writeFile(path.join(root,'汇报_最终版.pptx'),'final')
    await writeFile(path.join(root,'渲染预览','p1.png'),'1111')
    await writeFile(path.join(root,'渲染预览','sub','p2.pdf'),'22222')
    await writeFile(path.join(root,'渲染预览','render.log'),'333')
    await writeFile(path.join(root,'草稿','试排.png'),'444')
    await writeFile(path.join(root,'草稿','汇报_终稿.pptx'),'keep-me')
    await writeFile(path.join(root,'临时','preview.png'),'555')
    await writeFile(path.join(root,'临时','.env'),'SECRET=1')

    const config={scanRoots:[dir],tasks:[],explicitExcludedRoots:[],maxFilesPerProject:100}
    const report=await taskReport(root,config)
    const pure=report.assets.reviewFolders.find(f=>f.path==='渲染预览')
    const mixed=report.assets.reviewFolders.find(f=>f.path==='草稿')
    const guarded=report.assets.reviewFolders.find(f=>f.path==='临时')
    assert.equal(pure.safeToRecycleWhole,true)
    assert.equal(pure.fileCount,3)
    assert.equal(mixed.safeToRecycleWhole,false)
    assert.equal(mixed.retainedCount,1)
    assert.equal(guarded.safeToRecycleWhole,false)
    assert.equal(guarded.retainedCount,1)

    const md=markdown(report)
    assert.match(md,/## 过程文件夹（优先复核）/)
    assert.match(md,/- 渲染预览\/ · 3 份/)
    assert.match(md,/- 草稿\/ · 1 份过程稿.*另含 1 份保留\/工作文件/)
    assert.doesNotMatch(md,/- 渲染预览\/p1\.png/)

    await writeFile(plan,JSON.stringify(report))
    const options={config,trash}
    await assert.rejects(recycle(plan,['草稿'],true,options),/禁止整夹回收/)
    await assert.rejects(recycle(plan,['临时'],true,options),/禁止整夹回收/)

    const manifest=await recycle(plan,['渲染预览/','草稿/试排.png'],true,options)
    const {readFile,stat}=await import('node:fs/promises')
    const journal=JSON.parse(await readFile(manifest,'utf8'))
    assert.equal(journal.files.length,4)
    assert.deepEqual(journal.folders,['渲染预览'])
    await assert.rejects(stat(path.join(root,'渲染预览')),{code:'ENOENT'})
    assert.equal(await readFile(path.join(root,'草稿','汇报_终稿.pptx'),'utf8'),'keep-me')
    assert.equal(await readFile(path.join(root,'临时','.env'),'utf8'),'SECRET=1')
  } finally {await rm(dir,{recursive:true,force:true})}
})

test('speech notes and annotated slides are never ordinary version or preview candidates',async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),'closeout-speech-'))
  try {
    const root=path.join(dir,'task')
    await mkdir(path.join(root,'草稿'),{recursive:true})
    const protectedNames=['汇报_V3.6 演讲稿版.pptx','开场_V2.docx','交接说明_备份.docx','逐页演讲稿_预览.pdf','草稿/开场_V1.docx']
    for (const rel of [...protectedNames,'草稿/p1.png','报告_预览.pdf','汇报_终版.pptx']) {
      await writeFile(path.join(root,rel),'mock')
    }
    const config={scanRoots:[dir],tasks:[],explicitExcludedRoots:[],maxFilesPerProject:100}
    const r=await taskReport(root,config)
    assert.deepEqual(new Set(r.assets.reviewFiles.map(x=>x.path)),new Set(['草稿/p1.png','报告_预览.pdf']))
    assert.equal(r.assets.reviewFolders[0].safeToRecycleWhole,false)
    assert.equal(r.deliverablePaths.find(x=>x.path===protectedNames[0])?.flaggedFinal,false)
    assert.deepEqual(new Set(r.sources.map(f=>f.path)),new Set(protectedNames))
    const plan=path.join(dir,'plan.json')
    await writeFile(plan, JSON.stringify(r))
    await assert.rejects(recycle(plan,[protectedNames[0]],true,{config,trash:dir}),/不属于/)
    await assert.rejects(recycle(plan,['草稿'],true,{config,trash:dir}),/禁止整夹回收/)
  } finally {await rm(dir,{recursive:true,force:true})}
})
