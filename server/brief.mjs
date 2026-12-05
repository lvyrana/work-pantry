// Only counts and the timestamp are suitable for a hosted private summary.
export function publicBrief(snapshot, weekly) {
  const tasks=snapshot.projects.filter(p=>p.isTask)
  const count=kind=>tasks.reduce((n,p)=>n+p.assets.reviewFiles.filter(f=>f.kind===kind).length,0)
  return {format:'work-pantry-brief-v1',asOf:snapshot.scannedAt, tasks:tasks.length,
    finalFiles:tasks.reduce((n,p)=>n+p.deliverablePaths.filter(f=>f.flaggedFinal).length,0),
    previews:count('预览与试做'),backups:count('修改前备份'),versions:count('版本稿'),
    skills:snapshot.capabilities.filter(r=>r.kind==='skill').length,mcp:snapshot.capabilities.filter(r=>r.kind==='mcp').length,
    checkedAt:weekly?.date??null,updates:weekly?.attention.filter(t=>/有新版/.test(t.status)).length??null,
    differences:weekly?.attention.filter(t=>/差异|版本不同/.test(t.status)).length??null, failed:weekly?.attention.filter(t=>t.status==='查询失败').length??null,
    unknown:weekly?.tools.filter(t=>t.status==='缺少可核对的版本来源').length??null}
}
