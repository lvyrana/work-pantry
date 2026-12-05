import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { createSnapshot } from '../server/scanner.mjs'

test('scanner identifies cache without exposing excluded contents', async () => {
  const fixture = await mkdtemp(path.join(tmpdir(), 'work-pantry-fixture-'))
  try {
    const project = path.join(fixture, 'demo-project')
    await mkdir(path.join(project, 'node_modules', 'pkg'), { recursive: true })
    await mkdir(path.join(fixture, 'private-vault', '.obsidian'), { recursive: true })
    await writeFile(path.join(project, 'package.json'), '{"name":"demo"}')
    await writeFile(path.join(project, 'package-lock.json'), '{}')
    await writeFile(path.join(project, '.env'), 'TOP_SECRET=never-return-this')
    await writeFile(path.join(project, 'node_modules', 'pkg', 'index.js'), 'export default 1')
    await mkdir(path.join(project, '素材'))
    for (const file of ['CQI_终稿.pptx', 'CQI_V3.5.pptx', 'CQI_V3.5_定稿前备份.pptx', 'CQI_V3.5_预览.pdf', '素材/预览.pdf']) {
      await writeFile(path.join(project, file), '12345')
    }
    await writeFile(path.join(fixture, 'private-vault', 'secret-note.md'), 'must-never-appear')

    const snapshot = await createSnapshot({
      scanRoots: [fixture], capabilityRoots: [], explicitExcludedRoots: [path.join(fixture, 'private-vault')],
      maxProjectDepth: 3, maxProjects: 10, maxFilesPerProject: 1000,
    })
    const serialized = JSON.stringify(snapshot)
    assert.equal(snapshot.dataSource, 'live_scan')
    assert.equal(snapshot.projects.length, 1)
    assert.equal(snapshot.projects[0].lockfiles[0], 'package-lock.json')
    assert.ok(snapshot.projects[0].assets.reconstructibleCacheLogicalBytes > 0)
    const [record] = snapshot.projects
    assert.deepEqual(record.assets.reviewFiles.map(x => x.kind).sort(), ['版本稿', '修改前备份', '预览与试做'].sort())
    assert.equal(record.assets.reviewBytes, 15)
    assert.equal(record.assets.rawMaterialsBytes, 5)
    assert.equal(record.assets.deliverablesBytes, 5)
    assert.equal(record.deliverablePaths[0].path, 'CQI_终稿.pptx')
    assert.equal(record.assets.reconstructibleCacheFreeable.minBytes, 0)
    assert.equal(snapshot.spaceLedger.logicalTotalBytes, 25 + 16 + '{"name":"demo"}'.length + 2)
    assert.equal(serialized.includes('TOP_SECRET'), false)
    assert.equal(serialized.includes('secret-note.md'), false)
    assert.equal(snapshot.spaceLedger.trashedBytes, 0)
  } finally {
    await rm(fixture, { recursive: true, force: true })
  }
})
