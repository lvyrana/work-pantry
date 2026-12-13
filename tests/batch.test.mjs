import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, writeFile, rm, link, symlink, rename, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { review, propose, applyBatch, decide } from '../server/batch.mjs'
import { brief, fingerprint } from '../server/evidence.mjs'
import { recycle } from '../server/closeout.mjs'

const read = async p => JSON.parse(await readFile(p,'utf8'))
const put = (p,x) => writeFile(p,JSON.stringify(x))
const move = (ids,against) => ({action:'trash',reason:'原始交付稿已保留，内容相同',ids,against})
async function fixture(t) {
  const dir = await mkdtemp(path.join(tmpdir(),'batch-test-'))
  const root = path.join(dir,'年度 汇报'), trash = path.join(dir,'模拟回收')
  const clean = [dir]
  t.after(async()=>{for(const d of clean)await rm(d,{recursive:true,force:true})})
  await mkdir(root)
  await mkdir(trash)
  const config={scanRoots:[dir],tasks:[],explicitExcludedRoots:[],maxFilesPerProject:200}
  const file = name => path.join(root,name)
  await mkdir(file('素材'))
  await mkdir(file('草稿'))
  await mkdir(file('预览'))
  for (const name of ['报告_终稿.pdf','报告_预览.pdf','报告_V1.pdf','报告_手改_V2.pptx',
    '报告_演讲稿_V1.pptx','报告_终稿_备份.pdf','素材/截图_预览.pdf','预览/p1.png','草稿/未核对.log']) {
    await writeFile(file(name),'fixture-only')
  }
  await symlink(file('报告_终稿.pdf'),file('链接_预览.pdf'))
  const result=await review(root,config)
  clean.push(result.dir)
  const draft=path.join(result.dir,'review.json'), choice=path.join(result.dir,'choices.json')
  const data=await read(draft)
  const id=name=>data.files.find(f=>f.path===name)?.id
  const base=id('报告_终稿.pdf'), first=id('报告_预览.pdf'), second=id('报告_V1.pdf')
  const proposeGroups=async(groups=[move([first,second],[base])])=>{
    await put(choice,{reviewId:fingerprint(data),groups})
    const out=await propose(draft,choice,config)
    clean.push(path.dirname(out.file))
    return out
  }
  return {root,trash,file,config,data,base,first,second,proposeGroups,id}
}

test('one confirmation applies exactly the proposed subset and verifies the survivors',async t=>{
  const f=await fixture(t)
  const {root,trash,file,data,first,second,id}=f
  assert.equal(id('素材/截图_预览.pdf'),undefined)
  assert.equal(id('链接_预览.pdf'),undefined)
  assert(!JSON.stringify(data).includes('fixture-only'))
  assert.equal(data.files.filter(x=>x.candidate).length,4)
  const batch=await f.proposeGroups()
  assert.equal(batch.trash,2)
  assert.equal(batch.moved,0)
  assert.match(await readFile(batch.report,'utf8'),/存疑保留/)
  assert.deepEqual(await readdir(trash),[])
  await assert.rejects(applyBatch(batch.file,undefined,f),/确认/)
  await assert.rejects(applyBatch(batch.file,'wrong',f),/确认/)
  await assert.rejects(recycle(batch.file,['报告_V1.pdf'],true,f),/手工/)
  const prev=await readdir(root)
  const receipt=await applyBatch(batch.file,batch.id,f)
  assert.equal(receipt.moved,2)
  assert.equal(receipt.verifiedKept,data.files.length-2)
  assert.equal(receipt.freedBytes,0)
  const log=await read(receipt.manifest)
  assert.equal(log.batchId,batch.id)
  assert.deepEqual(log.files.map(x=>id(x.path)),[first,second])
  assert.equal((await readdir(root)).length,prev.length-2)
  assert.equal(await readFile(file('草稿/未核对.log'),'utf8'),'fixture-only')
  await assert.rejects(applyBatch(batch.file,batch.id,f),/变化/)
  for(const item of log.files) {
    assert.equal(item.status,'已移入')
    assert.equal(await readFile(item.destination,'utf8'),'fixture-only')
    await rename(item.destination,item.original)
    assert.equal(await readFile(item.original,'utf8'),'fixture-only')
  }
  await assert.rejects(applyBatch(batch.file,batch.id,f),/已执行|变化/)
})

test('changes to an anchor, a selected file, or an unclassified item invalidate the whole batch',async t=>{
  for(const name of ['报告_终稿.pdf','报告_V1.pdf','草稿/未核对.log']) {
    const f=await fixture(t)
    const batch=await f.proposeGroups()
    await writeFile(f.file(name),'other-content')
    await assert.rejects(applyBatch(batch.file,batch.id,f),/变化/)
    assert.deepEqual(await readdir(f.trash),[])
    assert.equal(await readFile(f.file('报告_预览.pdf'),'utf8'),'fixture-only')
  }
})

test('scope, decisions, confirmation and hard links fail closed',async t=>{
  const f=await fixture(t)
  const {base,first,second,proposeGroups,id}=f
  await assert.rejects(proposeGroups([move([first,first],[base])]),/重复/)
  await assert.rejects(proposeGroups([move([first],[second])]),/确定保留/)
  await assert.rejects(proposeGroups([move([first,second],[first])]),/对照/)
  for (const name of ['报告_终稿.pdf','报告_手改_V2.pptx','报告_演讲稿_V1.pptx','报告_终稿_备份.pdf']) {
    await assert.rejects(proposeGroups([move([id(name)],[base])]),/受保护/)
  }
  const batch=await proposeGroups()
  const original=await readFile(batch.report)
  await writeFile(batch.report,'篡改后的方案')
  await assert.rejects(applyBatch(batch.file,batch.id,f),/清单已变化/)
  await writeFile(batch.report,original)
  const changed=await read(batch.file)
  changed.choices.groups[0].ids.pop()
  await put(batch.file,changed)
  await assert.rejects(applyBatch(batch.file,batch.id,f),/修改/)
  await link(f.file('报告_V1.pdf'),f.file('hardlink.pdf'))
  await assert.rejects(proposeGroups(),/变化/)
  assert.deepEqual(await readdir(f.trash),[])
})

test('incomplete reports and dirty repositories never proceed to confirmation',async t=>{
  const f=await fixture(t)
  await assert.rejects(review(f.root,{...f.config,maxFilesPerProject:1}),/不完整/)
  execFileSync('git',['init','-q',f.root])
  await assert.rejects(f.proposeGroups(),/未提交/)
  assert.deepEqual(await readdir(f.trash),[])
})

test('page count, source format, notes, and embedded data are independent checks',()=>{
  function run(a,b,ext='pptx',anchorExt='pptx'){
    const data={root:'/example',files:[
      {id:1,path:'报告_预览.'+ext,candidate:true,links:1,sha256:'a',info:a},
      {id:2,path:'报告.'+anchorExt,candidate:false,links:1,sha256:'b',info:b}
    ]}
    return decide(data,{reviewId:brief(data).reviewId,groups:[move([1],[2])]})
  }
  assert.throws(()=>run({pages:6},{pages:2},'pdf'),/页数/)
  assert.throws(()=>run({unavailable:true},{}),/无法核对/)
  assert.throws(()=>run({},{},'pptx','pdf'),/可编辑/)
  assert.throws(()=>run({notes:[[3,'note']]},{}),/演讲备注/)
  assert.throws(()=>run({embeddings:['table']},{}),/嵌入/)
  assert.equal(run({notes:[[3,'note']]},{notes:[[1,'note']]}).selected.length,1)
})

test('a new file or changed comparison invalidates the draft before proposal',async t=>{
  const f=await fixture(t)
  await writeFile(f.file('新增_终版.pptx'),'more')
  await assert.rejects(f.proposeGroups(),/变化/)
  assert.deepEqual(await readdir(f.trash),[])
})

test('empty decision keeps all candidates and has no execution path',async t=>{
  const f=await fixture(t)
  const out=await f.proposeGroups([])
  assert.equal(out.trash,0)
  assert.equal(out.keep,f.data.files.length)
  await assert.rejects(applyBatch(out.file,out.id,f),/没有回收项/)
  assert.deepEqual(await readdir(f.trash),[])
})

test('pins remain protected when the enclosing project is reviewed',async t=>{
  const f=await fixture(t)
  const {taskReport}=await import('../server/scanner.mjs')
  const task={root:f.file('预览'),keep:['p1.png']}
  const report=await taskReport(f.root,{...f.config,tasks:[task]})
  assert.equal(report.assets.reviewFiles.some(x=>x.path==='预览/p1.png'),false)
  assert(report.deliverablePaths.some(x=>x.path==='预览/p1.png' && x.pinned))
})

test('optional Office reader reports changed slides, notes and missing media without sharing text',async t=>{
  try {execFileSync('python3',['-V'])} catch {return t.skip('optional python3 unavailable')}
  const f=await fixture(t)
  execFileSync('python3',['-I','-B','-c',`
import zipfile
for name, version in [('Deck_V1.pptx','old'), ('Deck_final.pptx','new')]:
    with zipfile.ZipFile(name,'w') as z:
        z.writestr('ppt/presentation.xml','<p xmlns:r="r"><sldId r:id="a"/><sldId r:id="b"/></p>')
        z.writestr('ppt/_rels/presentation.xml.rels','<r><i Id="a" Type="slide" Target="slides/slide1.xml"/><i Id="b" Type="slide" Target="slides/slide2.xml"/></r>')
        z.writestr('ppt/slides/slide1.xml','<s><t>same body</t></s>')
        z.writestr('ppt/slides/slide2.xml','<s><t>'+version+'</t></s>')
        if version=='old':
            z.writestr('ppt/slides/_rels/slide1.xml.rels','<r><i Id="n" Type="notesSlide" Target="../notesSlides/notesSlide1.xml"/><i Id="x" Type="image" Target="../media/empty.png"/></r>')
            z.writestr('ppt/notesSlides/notesSlide1.xml','<n><sp><t>unique speaker text</t></sp></n>')
            z.writestr('ppt/media/empty.png',b'')
`],{cwd:f.root})
  const {snapshot}=await import('../server/evidence.mjs')
  const data=await snapshot(f.root,f.config)
  const row=brief(data).rows.find(x=>x.path==='Deck_V1.pptx')
  assert.deepEqual(row.checkPages,[2])
  assert.deepEqual(row.uniqueNotePages,[1])
  assert.deepEqual(row.missingMediaPages,[1])
  assert.doesNotMatch(JSON.stringify(data),/unique speaker text|same body/)
})

test('speech drafts need an explicitly kept readable script and cannot go through manual cleanup',async t=>{
  try {execFileSync('python3',['-V'])} catch {return t.skip('optional python3 unavailable')}
  const f=await fixture(t)
  const {root,trash,config}=f
  execFileSync('python3',['-I','-B','-c',`
import zipfile
for name in ['讲稿_V1', '开场片段', '讲稿_定稿', '讲稿_手改_V2', '报告_终稿']:
    with zipfile.ZipFile(name+'.docx','w') as z:
        z.writestr('word/document.xml','<d><t>'+name+'</t></d>')
`],{cwd:root})
  const {taskReport}=await import('../server/scanner.mjs')
  const plan=path.join(f.trash,'manual.json')
  await put(plan,await taskReport(root,config))
  await assert.rejects(recycle(plan,['讲稿_V1.docx'],true,f),/不属于/)
  const r=await review(root,config)
  t.after(()=>rm(r.dir,{recursive:true,force:true}))
  const draft=path.join(r.dir,'review.json'), choices=path.join(r.dir,'choices.json')
  const data=await read(draft)
  const entry=n=>data.files.find(x=>x.path===n+'.docx')
  const old=entry('讲稿_V1').id, start=entry('开场片段').id, kept=entry('讲稿_定稿').id
  assert.equal(entry('讲稿_手改_V2').candidate,false)
  assert.equal(entry('讲稿_定稿').candidate,false)
  const pick=groups=>({reviewId:fingerprint(data),groups})
  const keep=id=>({action:'keep',ids:[id],reason:'交付记录已核对'})
  assert.throws(()=>decide(data,pick([move([old],[kept])])),/完整 Word/)
  for (const id of [entry('报告_终稿').id,start]) {
    assert.throws(()=>decide(data,pick([keep(id),move([old],[id])])),/完整 Word/)
  }
  await put(choices,pick([keep(kept),{action:'trash',ids:[old,start],against:[kept],reason:'同场讲稿已合并'}]))
  const p=await propose(draft,choices,config)
  t.after(()=>rm(path.dirname(p.file),{recursive:true,force:true}))
  const result=await applyBatch(p.file,p.id,{trash,config})
  assert.equal(result.moved,2)
  assert((await readdir(root)).includes('讲稿_定稿.docx'))
})
