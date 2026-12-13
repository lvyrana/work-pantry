import path from 'node:path'
import { taskReport, createSnapshot, loadConfig } from './scanner.mjs'
import { weekly, weeklyFile, savePrivate } from './weekly.mjs'
import { markdown, recycle } from './closeout.mjs'
import { review, propose, applyBatch } from './batch.mjs'
import { localize, weeklyStatus } from './language.mjs'

// Parse only the prefix so a literal filename cannot change the language or selection.
const input = process.argv.slice(2)
const explicit = input[0] === '--lang'
const lang = explicit ? input[1] : 'zh'
const [action,...args] = input.slice(explicit ? 2 : 0)
try {
  if (lang !== 'zh' && lang !== 'en') throw Error('Use --lang en or --lang zh before the command.')
  if (action==='review' && args.length===1) {
    console.log(JSON.stringify(await review(args[0],undefined,lang)))
  } else if (action==='propose' && args.length===2) {
    console.log(JSON.stringify(await propose(args[0],args[1])))
  } else if (action==='apply' && args.length===3 && args[1]==='--confirmed') {
    console.log(JSON.stringify(await applyBatch(args[0],args[2])))
  } else if(action==='project' && args[0]) {
    const report=await taskReport(args[0])
    if(args[1]==='--plan' && args[2]) await savePrivate(path.resolve(args[2]),JSON.stringify(report,null,2))
    process.stdout.write(markdown(report,lang))
  } else if(action==='weekly') {
    const data=await weekly()
    console.log(JSON.stringify({report:weeklyFile,tools:data.tools.length,attention:data.attention.map(t=>[t.name,weeklyStatus(lang,t.status)]),copies:data.duplicates.length,growth:data.growth},null,2))
  } else if(action==='inventory') {
    const config=await loadConfig()
    const {capabilities}=await createSnapshot({...config,scanRoots:[],tasks:[]})
    const tools=capabilities.map(tool=>({
      ...tool, usedBy:tool.usedBy.map(name=>localize(lang,name)),
      permissions:{...tool.permissions,dataScopeNote:localize(lang,tool.permissions.dataScopeNote)}
    }))
    console.log(JSON.stringify(tools,null,2))
  } else if(action==='recycle' && args[0] && args[1]==='--confirmed') {
    console.log(await recycle(args[0],args.slice(2),true,{lang}))
  } else throw Error(lang === 'en'
    ? 'Usage: [--lang en|zh] review <folder> | propose <review.json> <choices.json> | apply <batch.json> --confirmed <id> | project <folder> [--plan <file>] | inventory | weekly | recycle <manual-plan> --confirmed <relative-paths...>'
    : '用法：[--lang zh|en] review <任务目录> | propose <review.json> <choices.json> | apply <batch.json> --confirmed <批次号> | project <任务目录> [--plan <核对单.json>] | inventory | weekly | recycle <核对单.json> --confirmed <选中的相对路径…>')
} catch(error) {console.error(localize(lang,error.message));process.exitCode=1}
