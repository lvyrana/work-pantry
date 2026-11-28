import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,mkdir,writeFile,symlink,rm} from 'node:fs/promises'
import path from 'node:path'
import {tmpdir} from 'node:os'
import {createSnapshot, taskReport} from '../server/scanner.mjs'
import {publicBrief} from '../server/brief.mjs'
import {recycle} from '../server/closeout.mjs'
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
