import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { cp, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { review, propose, applyBatch } from '../server/batch.mjs'
import { localize } from '../server/language.mjs'

const read = async file => JSON.parse(await readFile(file,'utf8'))
const write = (file,value) => writeFile(file,JSON.stringify(value))

async function fixture(t) {
  const home = await mkdtemp(path.join(await realpath(tmpdir()),'pantry-lang-test-'))
  t.after(()=>rm(home,{force:true,recursive:true}))
  const project=path.join(home,'Desktop','Sample deck')
  const trash=path.join(home,'.Trash')
  await mkdir(path.join(project,'drafts'),{recursive:true})
  await mkdir(trash)
  for(const name of ['Deck_final.pdf','Deck_v1.pdf','drafts/test.png','Deck_speech_v1.pptx'])
    await writeFile(path.join(project,name),'identical test data')
  const config={scanRoots:[path.join(home,'Desktop')],tasks:[],explicitExcludedRoots:[],maxFilesPerProject:100}
  // Isolate the CLI from the developer's machine-specific configuration and Trash.
  await cp(new URL('../server',import.meta.url),path.join(home,'server'),{recursive:true})
  const run=(...args)=>spawnSync(process.execPath,args,{
    env:{...process.env,HOME:home,TMPDIR:home},cwd:home,encoding:'utf8',timeout:15000
  })
  assert.equal(run('-p','require("os").homedir()').stdout.trim(),home)
  function cli(...args) {
    const result=run('server/cli.mjs',...args)
    assert.equal(result.status,0,result.stderr)
    return result.stdout
  }
  function fail(...args) {
    const result=run('server/cli.mjs','--lang','en',...args)
    assert.equal(result.status,1)
    assert.doesNotMatch(result.stderr,/\p{Script=Han}/u)
    return result.stderr
  }
  return {cli,fail,project,config,trash,home}
}

test('English review, approval and restore use the same filenames and checks as Chinese',async t=>{
  const {cli,fail,project,home,trash}=await fixture(t)
  const en=(...args)=>cli('--lang','en',...args)
  assert.doesNotMatch(en('project',project),/\p{Script=Han}/u)
  assert.match(fail('review',home),/configured scan root/)
  assert.match(fail('apply','file'),/Usage/)
  const result=JSON.parse(en('review',project))
  assert(result.dir.startsWith(home+path.sep))
  const brief=await read(path.join(result.dir,'brief.json'))
  const id=name=>brief.rows.find(r=>r.path===name).id
  const selected=id('Deck_v1.pdf'), retained=id('Deck_final.pdf')
  const draft=path.join(result.dir,'review.json'), choices=path.join(result.dir,'choices.json')
  assert.doesNotMatch(JSON.stringify([result,brief,await read(draft)]),/\p{Script=Han}/u)
  assert(brief.rows.find(r=>r.path==='Deck_speech_v1.pptx').protected)
  const zh=JSON.parse(cli('review',project))
  const chinese=await read(path.join(zh.dir,'brief.json'))
  const identity=rows=>rows.map(({id,path,protected:keep})=>[id,path,keep])
  assert.deepEqual(identity(brief.rows),identity(chinese.rows))
  const choice=await read(choices)
  choice.groups=[{action:'trash',ids:[retained],against:[selected],reason:'Invalid selection'}]
  await write(choices,choice)
  assert.match(fail('propose',draft,choices),/Protected/)
  choice.groups=[{action:'trash',ids:[selected],against:[retained],reason:'Identical copy'}]
  await write(choices,choice)
  const plan=JSON.parse(en('propose',draft,choices))
  assert.equal(path.basename(plan.report),'closeout-plan.md')
  const report=await readFile(plan.report,'utf8')
  assert.match(report,/Hold/)
  assert.match(report,/Identical copy/)
  assert.doesNotMatch(report+JSON.stringify(plan),/\p{Script=Han}/u)
  assert.match(fail('apply',plan.file,'--confirmed','incorrect'),/confirmation/)
  await writeFile(plan.report,report+'edited')
  assert.match(fail('apply',plan.file,'--confirmed',plan.id),/report changed/)
  await writeFile(plan.report,report)
  const batch=await read(plan.file)
  await write(plan.file,{...batch,lang:'zh'})
  assert.match(fail('apply',plan.file,'--confirmed',plan.id),/confirmation/)
  await write(plan.file,batch)
  assert.deepEqual(await readdir(trash),[])
  const resultAfter=JSON.parse(en('apply',plan.file,'--confirmed',plan.id))
  assert.equal(resultAfter.moved,1)
  assert.equal(resultAfter.verifiedKept,3)
  assert(resultAfter.manifest.startsWith(trash+path.sep))
  assert.equal(path.basename(resultAfter.manifest),'manifest.json')
  const log=await read(resultAfter.manifest)
  assert.doesNotMatch(JSON.stringify(log),/\p{Script=Han}/u)
  const first=log.files[0]
  assert.equal(first.status,'moved')
  assert.equal(first.original,path.join(project,'Deck_v1.pdf'))
  assert(first.destination.startsWith(trash+path.sep))
  assert.equal(await readFile(path.join(project,'Deck_final.pdf'),'utf8'),'identical test data')
  await rename(first.destination,first.original)
  assert.equal(await readFile(first.original,'utf8'),'identical test data')
})

test('Chinese paths and user-written reasons survive an English report and a stale approval fails',async t=>{
  const {project,config,trash}=await fixture(t)
  await writeFile(path.join(project,'文件内容已变化.pdf'),'test')
  const {dir}=await review(project,config,'en')
  t.after(()=>rm(dir,{force:true,recursive:true}))
  const choices=path.join(dir,'choices.json')
  const brief=await read(path.join(dir,'brief.json'))
  const id=name=>brief.rows.find(r=>r.path===name).id
  assert.equal(typeof id('文件内容已变化.pdf'),'number')
  const reason='核实过 · Original retained'
  await write(choices,{reviewId:brief.reviewId,groups:[
    {action:'trash',ids:[id('Deck_v1.pdf')],against:[id('Deck_final.pdf')],reason}
  ]})
  const plan=await propose(path.join(dir,'review.json'),choices,config)
  t.after(()=>rm(path.dirname(plan.file),{force:true,recursive:true}))
  const report=await readFile(plan.report,'utf8')
  assert(report.includes('文件内容已变化.pdf') && report.includes(reason))
  await writeFile(path.join(project,'Deck_final.pdf'),'changed')
  await assert.rejects(applyBatch(plan.file,plan.id,{config,trash}),err=>
    localize('en',err.message).includes('Approval expired'))
  assert.deepEqual(await readdir(trash),[])
})
