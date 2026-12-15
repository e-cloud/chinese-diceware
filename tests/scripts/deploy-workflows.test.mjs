import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import { WORKSPACE_ROOT } from './test-helpers.mjs'

function readProjectFile(relativePath) {
  return readFileSync(resolve(WORKSPACE_ROOT, ...relativePath.split('/')), 'utf8')
}

function jobBlock(workflow, jobName) {
  const marker = `\n  ${jobName}:\n`
  const start = workflow.indexOf(marker)
  if (start === -1) throw new Error(`工作流中找不到 job：${jobName}`)
  const rest = workflow.slice(start + marker.length)
  const nextJob = rest.search(/\n {2}[a-z0-9_-]+:\n/)
  return nextJob === -1 ? rest : rest.slice(0, nextJob)
}

const ci = readProjectFile('.github/workflows/ci.yml')
const deploy = readProjectFile('.github/workflows/deploy.yml')
const packageJson = JSON.parse(readProjectFile('package.json'))
const lockfile = readProjectFile('pnpm-lock.yaml')
const playwrightConfig = readProjectFile('playwright.config.ts')

describe('GitHub Pages 部署工作流契约', () => {
  it('移除 gh-pages 工具，不保留旧发布分支方案', () => {
    expect(packageJson.devDependencies).not.toHaveProperty('gh-pages')
    expect(lockfile).not.toContain('gh-pages')
    expect(ci).not.toContain('gh-pages')
    expect(deploy).not.toContain('gh-pages')
  })

  it('CI 只构建一次，并由浏览器验收作业下载同一 artifact', () => {
    expect(ci).toMatch(/^name: CI$/m)
    expect(ci).toMatch(/push:\s*\n\s+branches: \[main\]/)
    expect(ci).toContain('pull_request:')
    expect((ci.match(/pnpm build/g) ?? []).length).toBe(1)
    expect(ci).toContain('node scripts/verify-built-artifact.mjs')
    expect(ci).toContain('name: release-${{ github.run_id }}')
    expect(ci).toContain('overwrite: true')
    expect(ci).toMatch(/path: \|\n\s+dist\n\s+reports\/release-candidate\.json/)
    expect(ci).toContain('artifact-ids: ${{ needs.build.outputs.artifact-id }}')
    expect(ci).toContain('pnpm test:e2e')

    const e2eJob = jobBlock(ci, 'e2e')
    expect(e2eJob).toContain('pnpm test:e2e')
    expect(e2eJob).not.toContain('pnpm build')
    expect(e2eJob).toContain('actions/download-artifact@')
  })

  it('Deploy 只接受 main 上成功的 CI push 运行，部署同一产物而非重建', () => {
    expect(deploy).toMatch(/^name: Deploy$/m)
    expect(deploy).toContain("workflows: ['CI']")
    expect(deploy).toContain('types: [completed]')
    expect(deploy).toContain("github.event.workflow_run.conclusion == 'success'")
    expect(deploy).toContain("github.event.workflow_run.event == 'push'")
    expect(deploy).toContain("github.event.workflow_run.head_branch == 'main'")
    expect(deploy).toContain('name: release-${{ github.event.workflow_run.id }}')
    expect(deploy).toContain('run-id: ${{ github.event.workflow_run.id }}')
    expect(deploy).toContain('run-id: ${{ github.event.workflow_run.id }}')
    expect(deploy).toContain('node scripts/verify-built-artifact.mjs')
    expect(deploy).toContain('actions/upload-pages-artifact@')
    expect(deploy).toContain('path: deploy/dist')
    expect(deploy).toContain('actions/deploy-pages@')
    expect(deploy).toContain('node scripts/verify-deploy.mjs')
    expect(deploy).not.toContain('pnpm build')
    expect(deploy).not.toContain('pnpm verify:fast')
    expect(deploy).not.toContain('git checkout')
    expect(deploy).toContain('name: github-pages')
    expect(deploy).toContain('pages: write')
    expect(deploy).toContain('id-token: write')
  })

  it('所有 action 固定到 40 位提交，CI 的 Playwright 仅保留 Chrome', () => {
    for (const workflow of [ci, deploy]) {
      const references = [...workflow.matchAll(/^\s+uses:\s+(\S+)/gm)].map((match) => match[1])
      expect(references.length).toBeGreaterThan(0)
      for (const reference of references) {
        expect(reference).toMatch(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+@[0-9a-f]{40}$/)
      }
    }
    expect(playwrightConfig).toContain('process.env.CI')
    expect(playwrightConfig).toContain("name: 'chrome'")
    expect(playwrightConfig).toContain("name: 'msedge'")
  })
})
