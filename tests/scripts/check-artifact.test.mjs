import { execFile } from 'node:child_process'
import { lstat, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'

import { describe, expect, it } from 'vitest'

import { CANDIDATE_FILE_NAMES, formatSha256Sums, sha256Hex } from '../../scripts/assemble.mjs'
import { checkArtifact } from '../../scripts/check-artifact.mjs'
import { WORKSPACE_ROOT, snapshotFiles, withWorkspaceTempDir } from './test-helpers.mjs'
import {
  DEFAULT_FIXTURE_SCRIPT,
  FIXTURE_SOURCE_COMMIT,
  createCheckFixture,
} from './support/artifact-fixtures.mjs'

const execFileAsync = promisify(execFile)
const CHECK_JSON = 'reports/artifact-check.json'
const SNAPSHOT_PATHS = [
  ...Object.values(CANDIDATE_FILE_NAMES).map((name) => `dist/${name}`),
  'reports/release-candidate.json',
]

function runCheck(rootDir) {
  return checkArtifact({ rootDir, jsonPath: join(rootDir, 'reports', 'artifact-check.json') })
}

async function editReport(rootDir, edit) {
  const reportPath = join(rootDir, 'reports', 'release-candidate.json')
  const report = JSON.parse(await readFile(reportPath, 'utf8'))
  edit(report)
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
}

async function rewriteHtmlCopies(rootDir, transform) {
  const htmlPath = join(rootDir, 'dist', CANDIDATE_FILE_NAMES.html)
  const text = await readFile(htmlPath, 'utf8')
  const bytes = Buffer.from(transform(text), 'utf8')
  await writeFile(htmlPath, bytes)
  await writeFile(join(rootDir, 'dist', CANDIDATE_FILE_NAMES.index), bytes)
}

/**
 * 重写两份 HTML 并同步更新 SHA256SUMS 与候选报告，用于隔离单一失败原因。
 */
async function rewriteHtmlCopiesAndSyncIntegrity(rootDir, transform) {
  const htmlPath = join(rootDir, 'dist', CANDIDATE_FILE_NAMES.html)
  const htmlBytes = Buffer.from(transform(await readFile(htmlPath, 'utf8')), 'utf8')
  await writeFile(htmlPath, htmlBytes)
  await writeFile(join(rootDir, 'dist', CANDIDATE_FILE_NAMES.index), htmlBytes)
  const noticesBytes = await readFile(join(rootDir, 'dist', CANDIDATE_FILE_NAMES.notices))
  const sumsBytes = Buffer.from(
    formatSha256Sums([
      { name: CANDIDATE_FILE_NAMES.html, sha256: sha256Hex(htmlBytes) },
      { name: CANDIDATE_FILE_NAMES.index, sha256: sha256Hex(htmlBytes) },
      { name: CANDIDATE_FILE_NAMES.notices, sha256: sha256Hex(noticesBytes) },
    ]),
    'utf8',
  )
  await writeFile(join(rootDir, 'dist', CANDIDATE_FILE_NAMES.sums), sumsBytes)
  await editReport(rootDir, (report) => {
    const htmlSha256 = sha256Hex(htmlBytes)
    const sumsSha256 = sha256Hex(sumsBytes)
    report.htmlSha256 = htmlSha256
    report.htmlBytes = htmlBytes.length
    report.indexSha256 = htmlSha256
    report.sha256sumsSha256 = sumsSha256
    report.files[CANDIDATE_FILE_NAMES.html] = { bytes: htmlBytes.length, sha256: htmlSha256 }
    report.files[CANDIDATE_FILE_NAMES.index] = { bytes: htmlBytes.length, sha256: htmlSha256 }
    report.files[CANDIDATE_FILE_NAMES.sums] = { bytes: sumsBytes.length, sha256: sumsSha256 }
  })
}

function failureCodes(result) {
  return result.failures.map((failure) => failure.code)
}

async function snapshotExisting(rootDir) {
  const existing = []
  for (const relativePath of SNAPSHOT_PATHS) {
    try {
      await lstat(join(rootDir, relativePath))
      existing.push(relativePath)
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error
    }
  }
  return snapshotFiles(rootDir, existing)
}

describe('check-artifact 通过路径', () => {
  it('完整夹具 PASS，输出报告、扫描范围/检索式/命中数与只读保证', async () => {
    await withWorkspaceTempDir('check-pass-', async (rootDir) => {
      const fixture = await createCheckFixture(rootDir)
      const before = await snapshotExisting(rootDir)
      const result = await runCheck(rootDir)
      expect(result.ok).toBe(true)
      expect(result.result).toBe('PASS')
      expect(result.failures).toEqual([])
      expect(result.checks.length).toBeGreaterThan(60)
      expect(result.artifact.htmlSha256).toBe(fixture.files[CANDIDATE_FILE_NAMES.html].sha256)
      expect(result.report.sourceCommit).toBe(FIXTURE_SOURCE_COMMIT)
      expect(result.report.sourceClean).toBe(true)
      expect(result.externalLinks).toEqual(['https://github.com/cfbao/chinese-diceware'])

      // 扫描说明：源码规则、HTML 调试规则、许可核对都带检索式与命中数。
      expect(result.scan.source.totalHits).toBe(0)
      const mathRandomRule = result.scan.source.rules.find((rule) => rule.id === 'no-math-random')
      expect(mathRandomRule.pattern).toContain('Math')
      expect(mathRandomRule.flags).toContain('g')
      expect(mathRandomRule.hits).toBe(0)
      expect(result.scan.source.files.length).toBeGreaterThan(5)
      expect(result.scan.source.files.some((file) => file.path === 'src/App.vue')).toBe(true)
      expect(result.scan.source.notes).toContain('注释')
      expect(result.scan.htmlDebug.length).toBeGreaterThan(0)
      for (const item of result.scan.htmlDebug) {
        expect(typeof item.pattern).toBe('string')
        expect(typeof item.count).toBe('number')
      }
      expect(result.scan.htmlDebug.every((item) => item.count === 0)).toBe(true)
      const licenseCheckIds = result.scan.licenses.checks.map((check) => check.id)
      expect(licenseCheckIds).toContain('license-html-repository')
      expect(licenseCheckIds).toContain('license-html-wordlist-license')
      expect(licenseCheckIds).toContain('license-html-vue-mit')
      expect(licenseCheckIds).toContain('license-html-tailwind-mit')
      expect(licenseCheckIds).toContain('license-notices-project-mit')
      expect(result.scan.licenses.provenance.repository).toBe('cfbao/chinese-diceware')

      const written = JSON.parse(await readFile(join(rootDir, CHECK_JSON), 'utf8'))
      expect(written.ok).toBe(true)
      expect(written.result).toBe('PASS')
      expect(written.scan.source.rules.length).toBe(result.scan.source.rules.length)

      const after = await snapshotExisting(rootDir)
      expect(after).toEqual(before)
    })
  })

  it('sourceClean=false 只记为警告，不视为产物完整性失败', async () => {
    await withWorkspaceTempDir('check-clean-false-', async (rootDir) => {
      await createCheckFixture(rootDir, { sourceClean: false })
      const result = await runCheck(rootDir)
      expect(result.ok).toBe(true)
      expect(result.result).toBe('PASS')
      expect(result.report.sourceClean).toBe(false)
      expect(result.failures).toEqual([])
      expect(result.warnings.map((warning) => warning.code)).toContain('source-clean-false')
      const written = JSON.parse(await readFile(join(rootDir, CHECK_JSON), 'utf8'))
      expect(written.report.sourceClean).toBe(false)
      expect(written.warnings.map((warning) => warning.code)).toContain('source-clean-false')
    })
  })

  it('源码注释中的禁止标识不误报，模板类规则不扫描普通脚本注释', async () => {
    await withWorkspaceTempDir('check-comment-', async (rootDir) => {
      await createCheckFixture(rootDir)
      await writeFile(
        join(rootDir, 'src', 'core', 'comment-only.ts'),
        [
          '// Math.random() localStorage fetch( eval( new Function innerHTML v-show v-html style=',
          '/* document.cookie XMLHttpRequest WebSocket navigator.clipboard.read execCommand */',
          'export const cleanValue = 1',
          '',
        ].join('\n'),
        'utf8',
      )
      const result = await runCheck(rootDir)
      expect(result.failures).toEqual([])
      expect(result.ok).toBe(true)
      expect(result.scan.source.totalHits).toBe(0)
    })
  })

  it('源码禁止模式命中时阻断并记录文件、行号与检索式', async () => {
    await withWorkspaceTempDir('check-source-hit-', async (rootDir) => {
      await createCheckFixture(rootDir)
      await writeFile(
        join(rootDir, 'src', 'core', 'forbidden.ts'),
        'export function unsafe() {\n  return Math.random()\n}\n',
        'utf8',
      )
      const result = await runCheck(rootDir)
      expect(result.ok).toBe(false)
      expect(failureCodes(result)).toContain('source-forbidden')
      expect(failureCodes(result)).toContain('source-scan:no-math-random')
      const rule = result.scan.source.rules.find((entry) => entry.id === 'no-math-random')
      expect(rule.hits).toBe(1)
      expect(rule.locations[0]).toMatchObject({ file: 'src/core/forbidden.ts', line: 2 })
      expect(result.scan.source.totalHits).toBe(1)
      const written = JSON.parse(await readFile(join(rootDir, CHECK_JSON), 'utf8'))
      expect(written.ok).toBe(false)
      expect(written.scan.source.rules.find((entry) => entry.id === 'no-math-random').hits).toBe(1)
    })
  })
})

const mutations = [
  {
    name: '缺少产物文件',
    code: 'dist-exact-files',
    mutate: async ({ rootDir }) => {
      await rm(join(rootDir, 'dist', CANDIDATE_FILE_NAMES.html))
    },
  },
  {
    name: '额外的 dist 文件',
    code: 'dist-exact-files',
    mutate: async ({ rootDir }) => {
      await writeFile(join(rootDir, 'dist', 'extra.txt'), 'extra\n', 'utf8')
    },
  },
  {
    name: 'index.html 与主 HTML 字节不同',
    code: 'index:byte-identical',
    mutate: async ({ rootDir }) => {
      const indexBytes = await readFile(join(rootDir, 'dist', CANDIDATE_FILE_NAMES.index))
      await writeFile(
        join(rootDir, 'dist', CANDIDATE_FILE_NAMES.index),
        Buffer.concat([indexBytes, Buffer.from('\n', 'utf8')]),
      )
    },
  },
  {
    name: 'HTML 字节变化导致报告哈希失配',
    code: 'report-htmlSha256',
    mutate: async ({ rootDir }) => {
      await rewriteHtmlCopies(rootDir, (text) => `${text}\n`)
    },
  },
  {
    name: 'SHA256SUMS 哈希被改动',
    code: 'sums:hash-mismatch',
    mutate: async ({ rootDir }) => {
      const sumsPath = join(rootDir, 'dist', CANDIDATE_FILE_NAMES.sums)
      const text = await readFile(sumsPath, 'utf8')
      await writeFile(sumsPath, text.replace(/^[0-9a-f]{64}/, '0'.repeat(64)), 'utf8')
    },
  },
  {
    name: 'SHA256SUMS 使用 CRLF',
    code: 'sums-line-ending',
    mutate: async ({ rootDir }) => {
      const sumsPath = join(rootDir, 'dist', CANDIDATE_FILE_NAMES.sums)
      const text = await readFile(sumsPath, 'utf8')
      await writeFile(sumsPath, text.replace(/\n/g, '\r\n'), 'utf8')
    },
  },
  {
    name: '未注入 CSP',
    code: 'csp-meta-missing',
    mutate: async ({ rootDir }) => {
      await rewriteHtmlCopies(rootDir, (text) =>
        text.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>\n?/u, ''),
      )
    },
  },
  {
    name: 'CSP 注入放宽关键字',
    code: 'csp-forbidden-token',
    mutate: async ({ rootDir }) => {
      await rewriteHtmlCopies(rootDir, (text) =>
        text.replace('script-src ', "script-src 'unsafe-inline' "),
      )
    },
  },
  {
    name: 'CSP 哈希与脚本内容不一致',
    code: 'csp-script-hashes-mismatch',
    mutate: async ({ rootDir }) => {
      await rewriteHtmlCopies(rootDir, (text) =>
        text.replace('console.log(value)', "console.log('changed')"),
      )
    },
  },
  {
    name: 'HTML 含外链脚本标签',
    code: 'script-src-attr',
    mutate: async ({ rootDir }) => {
      await rewriteHtmlCopies(rootDir, (text) =>
        text.replace('</head>', '<script src="https://cdn.example.com/x.js"></script>\n</head>'),
      )
    },
  },
  {
    name: 'About 区域之外出现外链',
    code: 'anchor-location',
    mutate: async ({ rootDir }) => {
      await rewriteHtmlCopies(rootDir, (text) =>
        text.replace(
          '<div id="app"></div>',
          '<div id="app"><a href="https://example.com/x" rel="noopener noreferrer">x</a></div>',
        ),
      )
    },
  },
  {
    name: 'HTML 含测试标识',
    code: 'html-debug:debug-test-marker',
    mutate: async ({ rootDir }) => {
      await rewriteHtmlCopies(rootDir, (text) =>
        text.replace('<div id="app"></div>', '<div id="app">__TEST__</div>'),
      )
    },
  },
  {
    name: 'HTML 缺失上游仓库署名文本',
    code: 'license-html-repository',
    mutate: async ({ rootDir }) => {
      await rewriteHtmlCopies(rootDir, (text) =>
        text.split('cfbao/chinese-diceware').join('example.org'),
      )
    },
  },
  {
    name: '产物 notices 与仓库源不同',
    code: 'notices:copy',
    mutate: async ({ rootDir }) => {
      const noticesPath = join(rootDir, 'dist', CANDIDATE_FILE_NAMES.notices)
      const text = await readFile(noticesPath, 'utf8')
      await writeFile(noticesPath, `${text}\n附加内容\n`, 'utf8')
    },
  },
  {
    name: '报告缺失',
    code: 'report-present',
    mutate: async ({ rootDir }) => {
      await rm(join(rootDir, 'reports', 'release-candidate.json'))
    },
  },
  {
    name: '报告不是合法 JSON',
    code: 'report-present',
    mutate: async ({ rootDir }) => {
      await writeFile(join(rootDir, 'reports', 'release-candidate.json'), '{not json', 'utf8')
    },
  },
  {
    name: '报告不是对象',
    code: 'report-object',
    mutate: async ({ rootDir }) => {
      await writeFile(join(rootDir, 'reports', 'release-candidate.json'), '[]\n', 'utf8')
    },
  },
  {
    name: '报告 schemaVersion 失配',
    code: 'report-schemaVersion',
    mutate: async ({ rootDir }) => {
      await editReport(rootDir, (report) => {
        report.schemaVersion = 99
      })
    },
  },
  {
    name: '报告 result 非 PASS',
    code: 'report-result',
    mutate: async ({ rootDir }) => {
      await editReport(rootDir, (report) => {
        report.result = 'FAIL'
      })
    },
  },
  {
    name: '报告 sourceCommit 非 40 位小写',
    code: 'report-sourceCommit',
    mutate: async ({ rootDir }) => {
      await editReport(rootDir, (report) => {
        report.sourceCommit = 'ABC'
      })
    },
  },
  {
    name: '报告 sourceClean 非布尔值',
    code: 'report-sourceClean',
    mutate: async ({ rootDir }) => {
      await editReport(rootDir, (report) => {
        report.sourceClean = 'false'
      })
    },
  },
  {
    name: '报告 htmlBytes 失配',
    code: 'report-htmlBytes',
    mutate: async ({ rootDir }) => {
      await editReport(rootDir, (report) => {
        report.htmlBytes += 1
      })
    },
  },
  {
    name: '报告 files 缺少文件',
    code: 'report-files',
    mutate: async ({ rootDir }) => {
      await editReport(rootDir, (report) => {
        delete report.files[CANDIDATE_FILE_NAMES.index]
      })
    },
  },
  {
    name: '报告 files 条目包含额外字段',
    code: 'report-files',
    mutate: async ({ rootDir }) => {
      await editReport(rootDir, (report) => {
        report.files[CANDIDATE_FILE_NAMES.html].extra = 1
      })
    },
  },
  {
    name: '报告 csp 内容失配',
    code: 'report-csp',
    mutate: async ({ rootDir }) => {
      await editReport(rootDir, (report) => {
        report.csp.content = report.csp.content.replace('connect-src', 'connect-src ')
      })
    },
  },
  {
    name: '报告 csp 含放宽关键字',
    code: 'report-csp',
    mutate: async ({ rootDir }) => {
      await editReport(rootDir, (report) => {
        report.csp.content = report.csp.content.replace(
          'script-src ',
          "script-src 'unsafe-inline' ",
        )
      })
    },
  },
  {
    name: '报告 generatedAt 非法',
    code: 'report-generatedAt',
    mutate: async ({ rootDir }) => {
      await editReport(rootDir, (report) => {
        report.generatedAt = '2026-12-15 00:00:00'
      })
    },
  },
  {
    name: '报告 lockfileSha256 失配',
    code: 'report-lockfileSha256',
    mutate: async ({ rootDir }) => {
      await editReport(rootDir, (report) => {
        report.lockfileSha256 = '0'.repeat(64)
      })
    },
  },
  {
    name: '报告 lockfileVersion 失配',
    code: 'report-lockfile',
    mutate: async ({ rootDir }) => {
      await editReport(rootDir, (report) => {
        report.lockfile.lockfileVersion = '0.0'
      })
    },
  },
  {
    name: '报告缺少 toolVersions 字段',
    code: 'report-toolVersions',
    mutate: async ({ rootDir }) => {
      await editReport(rootDir, (report) => {
        delete report.toolVersions.vite
      })
    },
  },
  {
    name: '报告工具版本与实际安装包不一致',
    code: 'report-toolVersions-vite',
    mutate: async ({ rootDir }) => {
      await mkdir(join(rootDir, 'node_modules', 'vite'), { recursive: true })
      await writeFile(
        join(rootDir, 'node_modules', 'vite', 'package.json'),
        JSON.stringify({ name: 'vite', version: '0.0.0' }),
        'utf8',
      )
    },
  },
]

describe('check-artifact 失败路径（fail-closed）', () => {
  it.each(mutations)('拒绝：$name', async ({ code, mutate }) => {
    await withWorkspaceTempDir('check-fail-', async (rootDir) => {
      const fixture = await createCheckFixture(rootDir)
      await mutate({ rootDir, fixture })
      const before = await snapshotExisting(rootDir)
      const result = await runCheck(rootDir)
      expect(result.ok).toBe(false)
      expect(result.result).toBe('FAIL')
      expect(failureCodes(result)).toContain(code)
      expect(result.failures.length).toBeGreaterThan(0)
      const after = await snapshotExisting(rootDir)
      expect(after).toEqual(before)
    })
  })
})

describe('check-artifact CLI', () => {
  it('通过时退出码 0 并输出中文摘要，失败时非零并写失败项', async () => {
    await withWorkspaceTempDir('check-cli-pass-', async (rootDir) => {
      await createCheckFixture(rootDir)
      const scriptPath = resolve(WORKSPACE_ROOT, 'scripts', 'check-artifact.mjs')
      const { stdout } = await execFileAsync(process.execPath, [scriptPath, '--root', rootDir], {
        cwd: rootDir,
        encoding: 'utf8',
      })
      expect(stdout).toContain('产物检查：PASS')
      const written = JSON.parse(await readFile(join(rootDir, CHECK_JSON), 'utf8'))
      expect(written.ok).toBe(true)
    })

    await withWorkspaceTempDir('check-cli-fail-', async (rootDir) => {
      await createCheckFixture(rootDir)
      await editReport(rootDir, (report) => {
        report.result = 'FAIL'
      })
      const scriptPath = resolve(WORKSPACE_ROOT, 'scripts', 'check-artifact.mjs')
      const failure = await execFileAsync(
        process.execPath,
        [scriptPath, '--root', rootDir, '--no-json'],
        { cwd: rootDir, encoding: 'utf8' },
      ).catch((error) => error)
      expect(failure.code).toBe(1)
      expect(failure.stdout).toContain('产物检查：FAIL')
      expect(failure.stderr).toContain('report-result')
      await expect(readFile(join(rootDir, CHECK_JSON), 'utf8')).rejects.toMatchObject({
        code: 'ENOENT',
      })
    })
  })
})

describe('check-artifact 源码与调试扫描边界', () => {
  it('Vue 运行时通用字面量只提示不阻断，且扫描覆盖模板规则', async () => {
    await withWorkspaceTempDir('check-runtime-info-', async (rootDir) => {
      await createCheckFixture(rootDir, {
        scriptText: `${DEFAULT_FIXTURE_SCRIPT}const sink = "innerHTML"\n`,
      })
      const result = await runCheck(rootDir)
      expect(result.ok).toBe(true)
      expect(result.warnings.map((warning) => warning.code)).toContain('html-runtime-literals')
      expect(result.scan.htmlRuntimeInfo.some((item) => item.count > 0)).toBe(true)
    })
  })

  it('Vue 模板中的 v-html / style 属性命中源码规则', async () => {
    await withWorkspaceTempDir('check-template-hit-', async (rootDir) => {
      await createCheckFixture(rootDir)
      await writeFile(
        join(rootDir, 'src', 'components', 'BadView.vue'),
        '<template><div v-html="html" :style="{ color: red }"></div></template>\n',
        'utf8',
      )
      const result = await runCheck(rootDir)
      expect(result.ok).toBe(false)
      expect(failureCodes(result)).toContain('source-forbidden')
      const rules = result.scan.source.rules
      expect(rules.find((rule) => rule.id === 'no-v-html').hits).toBe(1)
      expect(rules.find((rule) => rule.id === 'no-style-binding').hits).toBe(1)
    })
  })
})

describe('check-artifact provenance fail-closed 补充', () => {
  const invalidProvenanceCases = [
    { name: 'null', content: 'null\n' },
    { name: '数组', content: '[]\n' },
    { name: '数值标量', content: '42\n' },
    { name: '字符串标量', content: '"not-an-object"\n' },
  ]

  it.each(invalidProvenanceCases)(
    'provenance 为 $name 时阻断，且 provenance 与许可检查仍全部执行',
    async ({ content }) => {
      await withWorkspaceTempDir('check-provenance-', async (rootDir) => {
        await createCheckFixture(rootDir)
        await writeFile(join(rootDir, 'data', 'provenance.json'), content, 'utf8')
        const result = await runCheck(rootDir)
        expect(result.ok).toBe(false)
        expect(failureCodes(result)).toContain('provenance-object')
        expect(result.scan.licenses).not.toBeNull()
        expect(result.scan.licenses.checks.length).toBeGreaterThan(0)
        const checksById = new Map(result.scan.licenses.checks.map((check) => [check.id, check.ok]))
        for (const id of [
          'provenance-repository',
          'provenance-commit',
          'provenance-wordlists',
          'provenance-wordlist-licenses',
          'provenance-license-identifiers',
          'license-html-repository',
          'license-html-vue-mit',
          'license-html-tailwind-mit',
          'license-notices-repository',
          'license-notices-vue-mit',
          'license-notices-tailwind-mit',
          'license-cross-check-notices-embedded',
        ]) {
          expect(checksById.has(id)).toBe(true)
        }
        expect(checksById.get('provenance-repository')).toBe(false)
        expect(checksById.get('license-html-repository')).toBe(false)
        expect(checksById.get('license-notices-repository')).toBe(false)
        // notices 中的 Vue/Tailwind 许可文本仍应被独立核对并通过。
        expect(checksById.get('license-notices-vue-mit')).toBe(true)
        expect(checksById.get('license-cross-check-notices-embedded')).toBe(true)
        expect(result.scan.licenses.provenance.repository).toBeNull()
        expect(result.scan.licenses.provenance.commit).toBe('')
      })
    },
  )
})

describe('check-artifact 原始字节 LF 约束', () => {
  it('HTML 原始字节含 CR（CRLF）时阻断，即使哈希与报告已同步更新', async () => {
    await withWorkspaceTempDir('check-crlf-', async (rootDir) => {
      await createCheckFixture(rootDir)
      await rewriteHtmlCopiesAndSyncIntegrity(rootDir, (text) => text.replace(/\n/g, '\r\n'))
      const raw = await readFile(join(rootDir, 'dist', CANDIDATE_FILE_NAMES.html))
      expect(raw.includes(0x0d)).toBe(true)
      const result = await runCheck(rootDir)
      expect(result.ok).toBe(false)
      expect(failureCodes(result)).toContain('html:raw-lf')
      expect(failureCodes(result)).toContain('carriage-return')
    })
  })
})

describe('check-artifact 报告一致性补充', () => {
  it('报告 files 条目只允许 bytes/sha256，且 notices 源文件缺失会失败', async () => {
    await withWorkspaceTempDir('check-report-extra-', async (rootDir) => {
      await createCheckFixture(rootDir)
      await editReport(rootDir, (report) => {
        report.files[CANDIDATE_FILE_NAMES.notices].note = 'extra'
      })
      const result = await runCheck(rootDir)
      expect(result.ok).toBe(false)
      expect(failureCodes(result)).toContain('report-files')
    })

    await withWorkspaceTempDir('check-notices-source-', async (rootDir) => {
      await createCheckFixture(rootDir)
      await rm(join(rootDir, 'THIRD_PARTY_NOTICES.md'))
      const result = await runCheck(rootDir)
      expect(result.ok).toBe(false)
      expect(failureCodes(result)).toContain('notices-source')
    })
  })
})

describe('check-artifact 扫描边界补充', () => {
  it('HTML 中直接出现本机绝对路径与 localhost 均被阻断', async () => {
    await withWorkspaceTempDir('check-html-paths-', async (rootDir) => {
      await createCheckFixture(rootDir)
      await rewriteHtmlCopies(rootDir, (text) =>
        text.replace(
          '<div id="app"></div>',
          '<div id="app">C:\\Users\\cloud\\project localhost:5173</div>',
        ),
      )
      const result = await runCheck(rootDir)
      expect(result.ok).toBe(false)
      expect(failureCodes(result)).toContain('html-debug:debug-local-absolute-path')
      expect(failureCodes(result)).toContain('html-debug:debug-localhost')
    })
  })
})
