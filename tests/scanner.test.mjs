import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { createSnapshot } from '../server/scanner.mjs'

test('scanner identifies cache without exposing excluded contents', async () => {
  const fixture = await mkdtemp(path.join(tmpdir(), 'keepstate-fixture-'))
  try {
    const project = path.join(fixture, 'demo-project')
    await mkdir(path.join(project, 'node_modules', 'pkg'), { recursive: true })
    await mkdir(path.join(fixture, 'private-vault', '.obsidian'), { recursive: true })
    await writeFile(path.join(project, 'package.json'), '{"name":"demo"}')
    await writeFile(path.join(project, 'package-lock.json'), '{}')
    await writeFile(path.join(project, '.env'), 'TOP_SECRET=never-return-this')
    await writeFile(path.join(project, 'node_modules', 'pkg', 'index.js'), 'export default 1')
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
    assert.equal(serialized.includes('TOP_SECRET'), false)
    assert.equal(serialized.includes('secret-note.md'), false)
    assert.equal(snapshot.spaceLedger.trashedBytes, 0)
  } finally {
    await rm(fixture, { recursive: true, force: true })
  }
})
