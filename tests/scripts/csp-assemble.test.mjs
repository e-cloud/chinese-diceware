import { execFile } from 'node:child_process'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'

import { describe, expect, it } from 'vitest'

import {
  CANDIDATE_FILE_NAMES,
  assembleCandidate,
  formatSha256Sums,
  parseSha256Sums,
  sha256Hex,
} from '../../scripts/assemble.mjs'
import {
  assembleHtml,
  buildCspContent,
  hashInlineText,
  hashInlineTexts,
  validateCspContent,
  verifyArtifactHtml,
} from '../../scripts/lib/csp.mjs'
import { WORKSPACE_ROOT, withWorkspaceTempDir } from './test-helpers.mjs'

const execFileAsync = promisify(execFile)

function makeHtml({
  headPrefix = '',
  headExtra = '',
  bodyExtra = '',
  style = 'body { color: red; }',
  script = "console.log('ok')",
  scriptAttr = ' type="module"',
} = {}) {
  return `<!doctype html>
<html lang="zh-CN">
  <head>
    ${headPrefix}
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>测试</title>
    <style>${style}</style>
    <script${scriptAttr}>${script}</script>
    ${headExtra}
  </head>
  <body>
    <div id="app">中文</div>
    ${bodyExtra}
  </body>
</html>
`
}

const BASE_HTML = makeHtml()

function violationCodes(violations) {
  return violations.map((violation) => violation.code)
}

describe('CSP 哈希与固定策略', () => {
  it('按 SHA-256 base64 计算已知文本哈希', () => {
    expect(hashInlineText('abc')).toBe("'sha256-ungWv48Bz+pBQUDeXa4iI7ADYaOWF3qctBD/YfIAFa0='")
    expect(hashInlineText('')).toBe("'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='")
  })

  it('按出现顺序计算并去重', () => {
    const hashes = hashInlineTexts(['abc', '中文', 'abc', '中文', 'x'])
    expect(hashes).toEqual([hashInlineText('abc'), hashInlineText('中文'), hashInlineText('x')])
  })

  it('生成固定顺序的严格 CSP，且不含任何放宽关键字', () => {
    const scriptHash = hashInlineText("console.log('ok')")
    const styleHash = hashInlineText('body { color: red; }')
    const content = buildCspContent({ scriptHashes: [scriptHash], styleHashes: [styleHash] })
    const expected = [
      "default-src 'none'",
      `script-src ${scriptHash}`,
      `style-src ${styleHash}`,
      "connect-src 'none'",
      "object-src 'none'",
      "base-uri 'none'",
      "form-action 'none'",
      'img-src data:',
      "font-src 'none'",
      "media-src 'none'",
      "frame-src 'none'",
      "worker-src 'none'",
      "manifest-src 'none'",
      "script-src-attr 'none'",
      "style-src-attr 'none'",
    ]
    expect(content).toBe(expected.join('; '))
    for (const forbidden of [
      "'unsafe-inline'",
      "'unsafe-eval'",
      'wasm-unsafe-eval',
      "'strict-dynamic'",
      'http:',
      'https:',
      '*',
      'frame-ancestors',
      'report-uri',
    ]) {
      expect(content).not.toContain(forbidden)
    }
    const validated = validateCspContent(content)
    expect(validated.ok).toBe(true)
    expect(validated.scriptHashes).toEqual([scriptHash])
    expect(validated.styleHashes).toEqual([styleHash])
  })

  it('CSP hash-source 必须带单引号，裸哈希必须被拒绝', () => {
    const scriptHash = hashInlineText('x')
    const styleHash = hashInlineText('y')
    const content = buildCspContent({ scriptHashes: [scriptHash], styleHashes: [styleHash] })
    expect(content).toContain(`script-src ${scriptHash}`)
    expect(content).toContain(`style-src ${styleHash}`)
    const bare = content.replace(scriptHash, scriptHash.slice(1, -1))
    const validated = validateCspContent(bare)
    expect(validated.ok).toBe(false)
    expect(violationCodes(validated.violations)).toContain('csp-source-token')
  })

  it('校验器拒绝缺失指令、未知指令与放宽关键字', () => {
    const scriptHash = hashInlineText('x')
    const styleHash = hashInlineText('y')
    const content = buildCspContent({ scriptHashes: [scriptHash], styleHashes: [styleHash] })
    const relaxed = content.replace('script-src ', "script-src 'unsafe-inline' ")
    expect(validateCspContent(relaxed).ok).toBe(false)
    expect(violationCodes(validateCspContent(relaxed).violations)).toContain('csp-forbidden-token')
    const wildcard = content.replace("default-src 'none'", 'default-src *')
    expect(validateCspContent(wildcard).ok).toBe(false)
    const unknown = `${content}; frame-ancestors 'none'`
    expect(validateCspContent(unknown).ok).toBe(false)
    const duplicated = `${content}; default-src 'none'`
    expect(validateCspContent(duplicated).ok).toBe(false)
    const missing = content.replace("connect-src 'none'; ", '')
    expect(validateCspContent(missing).ok).toBe(false)
  })
})

describe('CSP 注入与结构校验', () => {
  it('注入唯一 CSP meta 到 charset 之后、脚本/样式/链接之前', () => {
    const result = assembleHtml(BASE_HTML)
    const analysis = verifyArtifactHtml(result.html).analysis
    expect(analysis.ok).toBe(true)
    expect(analysis.csp.valid).toBe(true)
    expect(analysis.csp.content).toBe(result.csp.content)
    expect(analysis.csp.scriptHashes).toEqual(result.csp.scriptHashes)
    expect(analysis.csp.styleHashes).toEqual(result.csp.styleHashes)
    expect(analysis.charsetByteOffset).toBeLessThan(1024)
    expect(result.html.split('Content-Security-Policy').length - 1).toBe(1)
    const charsetIndex = result.html.indexOf('<meta charset')
    const cspIndex = result.html.indexOf('Content-Security-Policy')
    const scriptIndex = result.html.indexOf('<script')
    const styleIndex = result.html.indexOf('<style')
    expect(charsetIndex).toBeGreaterThanOrEqual(0)
    expect(cspIndex).toBeGreaterThan(charsetIndex)
    expect(cspIndex).toBeLessThan(scriptIndex)
    expect(cspIndex).toBeLessThan(styleIndex)
    expect(result.verification.ok).toBe(true)
  })

  it('两次组装同一输入得到字节一致的结果', () => {
    const first = assembleHtml(BASE_HTML)
    const second = assembleHtml(BASE_HTML)
    expect(second.html).toBe(first.html)
    expect(second.csp).toEqual(first.csp)
    expect(Buffer.from(first.html).equals(Buffer.from(second.html))).toBe(true)
  })

  it('不改写含中文、特殊字符与安全转义 </script> 的脚本文本，哈希按最终文本计算', () => {
    const trickyScript = `const text = "中文 < > & ' \\" 反斜杠 \\\\ <\\/script>\\n第二行"\nconsole.log(text)\n`
    const trickyStyle = `/* 注释 */ body::after { content: "中文 > & ' \\\\ "; }\n`
    const result = assembleHtml(makeHtml({ script: trickyScript, style: trickyStyle }))
    const analysis = verifyArtifactHtml(result.html).analysis
    expect(analysis.ok).toBe(true)
    expect(analysis.scriptTexts).toEqual([trickyScript])
    expect(analysis.styleTexts).toEqual([trickyStyle])
    expect(analysis.scriptHashes).toEqual([hashInlineText(trickyScript)])
    expect(analysis.styleHashes).toEqual([hashInlineText(trickyStyle)])
    expect(result.csp.scriptHashes).toEqual([hashInlineText(trickyScript)])
    expect(result.csp.styleHashes).toEqual([hashInlineText(trickyStyle)])
    expect(result.html).toContain(trickyScript)
  })

  const structureCases = [
    {
      name: '外链脚本',
      html: makeHtml({ headExtra: '<script src="https://cdn.example.com/app.js"></script>' }),
      code: 'script-src-attr',
    },
    {
      name: '外部样式表 link',
      html: makeHtml({ headExtra: '<link rel="stylesheet" href="https://cdn.example.com/a.css">' }),
      code: 'link-rel',
    },
    {
      name: 'preload link',
      html: makeHtml({
        headExtra: '<link rel="preload" href="https://cdn.example.com/a.js" as="script">',
      }),
      code: 'link-rel',
    },
    {
      name: '远程 favicon',
      html: makeHtml({ headExtra: '<link rel="icon" href="https://cdn.example.com/favicon.ico">' }),
      code: 'link-href',
    },
    {
      name: 'style 属性',
      html: makeHtml({ bodyExtra: '<div style="color: red">x</div>' }),
      code: 'style-attr',
    },
    {
      name: '内联事件属性',
      html: makeHtml({ bodyExtra: '<div onclick="alert(1)">x</div>' }),
      code: 'event-handler-attr',
    },
    {
      name: 'javascript: URL',
      html: makeHtml({ bodyExtra: '<a href="javascript:alert(1)">x</a>' }),
      code: 'javascript-url',
    },
    {
      name: 'iframe',
      html: makeHtml({ bodyExtra: '<iframe src="https://example.com"></iframe>' }),
      code: 'tag-not-allowed',
    },
    {
      name: 'form',
      html: makeHtml({ bodyExtra: '<form action="https://example.com"></form>' }),
      code: 'tag-not-allowed',
    },
    {
      name: 'base',
      html: makeHtml({ headExtra: '<base href="https://example.com/">' }),
      code: 'tag-not-allowed',
    },
    {
      name: 'meta refresh',
      html: makeHtml({
        headExtra: '<meta http-equiv="refresh" content="0;url=https://example.com/">',
      }),
      code: 'meta-http-equiv',
    },
    {
      name: 'CSS @import',
      html: makeHtml({ style: '@import url("https://example.com/a.css");\nbody{color:red}' }),
      code: 'css-import',
    },
    {
      name: 'CSS 远程 url()',
      html: makeHtml({ style: 'body{background:url(https://example.com/a.png)}' }),
      code: 'css-url',
    },
    {
      name: 'CSS 字符串中的注释起止符不吞掉后续远程 url()',
      html: makeHtml({
        style:
          'body::after{content:"/*"} .x{background:url(https://example.com/a.png)} .y{content:"*/"}',
      }),
      code: 'css-url',
    },
    {
      name: 'About 之外的外链',
      html: makeHtml({
        bodyExtra: '<p><a href="https://example.com/page" rel="noopener noreferrer">外链</a></p>',
      }),
      code: 'anchor-location',
    },
    {
      name: 'About 内缺少 rel',
      html: makeHtml({
        bodyExtra:
          '<section aria-labelledby="about-heading"><a href="https://example.com/page">外链</a></section>',
      }),
      code: 'anchor-rel',
    },
    {
      name: 'About 内 rel 不完整',
      html: makeHtml({
        bodyExtra:
          '<section aria-labelledby="about-heading"><a href="https://example.com/page" rel="noreferrer">外链</a></section>',
      }),
      code: 'anchor-rel',
    },
    {
      name: '脚本内字面 </script> 导致截断',
      html: makeHtml({ script: 'const x = "</script>";\nconsole.log(x)' }),
      code: 'script-boundary',
    },
    {
      name: '缺少 module 脚本',
      html: makeHtml({ scriptAttr: ' type="text/javascript"' }),
      code: 'module-script-count',
    },
    {
      name: '两个 module 脚本',
      html: makeHtml({ headExtra: '<script type="module">console.log("second")</script>' }),
      code: 'module-script-count',
    },
  ]

  it.each(structureCases)('结构负向：$name', ({ html, code }) => {
    const analysis = verifyArtifactHtml(html)
    expect(analysis.ok).toBe(false)
    expect(violationCodes(analysis.violations)).toContain(code)
  })

  it('About 内带完整 rel 的外链允许通过', () => {
    const html = makeHtml({
      bodyExtra:
        '<section aria-labelledby="about-heading"><a href="https://example.com/page" rel="noopener noreferrer">外链</a></section>',
    })
    expect(verifyArtifactHtml(assembleHtml(html).html).ok).toBe(true)
  })

  it('CSS 字符串中的注释起止符不误报，真实注释中的 url() 被忽略', () => {
    const style =
      'body::after{content:"/*"} /* url(https://example.com/fake.png) @import "x" */ .y{content:"*/"}'
    const result = assembleHtml(makeHtml({ style }))
    expect(verifyArtifactHtml(result.html).ok).toBe(true)
  })

  it('charset 前注释中的伪 meta 不影响位置判定；真实声明超过 1024 字节时失败', () => {
    const shortComment = assembleHtml(
      makeHtml({ headPrefix: '<!-- <meta charset="utf-8"> 短注释 -->' }),
    )
    expect(verifyArtifactHtml(shortComment.html).ok).toBe(true)
    expect(shortComment.verification.charsetByteOffset).toBeLessThan(1024)

    const longComment = `<!-- <meta charset="utf-8"> ${'x'.repeat(1100)} -->`
    const longInput = makeHtml({ headPrefix: longComment })
    expect(() => assembleHtml(longInput)).toThrow(/charset-position/)

    const assembled = assembleHtml(BASE_HTML)
    const withLongComment = assembled.html.replace(
      '<meta charset="UTF-8">',
      () => `${longComment}<meta charset="UTF-8">`,
    )
    const verification = verifyArtifactHtml(withLongComment)
    expect(verification.ok).toBe(false)
    expect(violationCodes(verification.violations)).toContain('charset-position')
  })

  it('输入或最终 HTML 含 CR 时失败（必须为 LF）', () => {
    const crInput = BASE_HTML.replace('<div id="app">中文</div>', '<div id="app">中\r\n文</div>')
    expect(() => assembleHtml(crInput)).toThrow(/carriage-return/)

    const assembled = assembleHtml(BASE_HTML)
    const crFinal = assembled.html.replace('<div id="app">中文</div>', '<div id="app">中\r文</div>')
    const verification = verifyArtifactHtml(crFinal)
    expect(verification.ok).toBe(false)
    expect(violationCodes(verification.violations)).toContain('carriage-return')
  })

  it('拒绝再次组装已含 CSP 的 HTML', () => {
    const assembled = assembleHtml(BASE_HTML)
    expect(() => assembleHtml(assembled.html)).toThrow(/csp-already-present|已包含 CSP/)
    try {
      assembleHtml(assembled.html)
    } catch (error) {
      expect(error.code).toBe('csp-already-present')
    }
  })

  it('拒绝重复 CSP meta', () => {
    const assembled = assembleHtml(BASE_HTML)
    const duplicated = assembled.html.replace(
      '</head>',
      `<meta http-equiv="Content-Security-Policy" content="default-src 'none'">\n</head>`,
    )
    const verification = verifyArtifactHtml(duplicated)
    expect(violationCodes(verification.violations)).toContain('csp-meta-duplicate')
  })

  it('检测 CSP 哈希与脚本内容不一致', () => {
    const assembled = assembleHtml(BASE_HTML)
    const mutated = assembled.html.replace("console.log('ok')", "console.log('changed')")
    const verification = verifyArtifactHtml(mutated)
    expect(verification.ok).toBe(false)
    expect(violationCodes(verification.violations)).toContain('csp-script-hashes-mismatch')
  })

  it('检测 CSP 中的放宽关键字', () => {
    const assembled = assembleHtml(BASE_HTML)
    const relaxed = assembled.html.replace('script-src ', "script-src 'unsafe-inline' ")
    const verification = verifyArtifactHtml(relaxed)
    expect(verification.ok).toBe(false)
    expect(violationCodes(verification.violations)).toContain('csp-forbidden-token')
  })

  it('缺少 CSP 时 verifyArtifactHtml 失败', () => {
    const verification = verifyArtifactHtml(BASE_HTML)
    expect(verification.ok).toBe(false)
    expect(violationCodes(verification.violations)).toContain('csp-meta-missing')
  })
})

describe('SHA256SUMS 与候选目录组装', () => {
  it('SHA256SUMS 稳定排序、LF 换行、拒绝列出自身', () => {
    const entries = [
      { name: CANDIDATE_FILE_NAMES.notices, sha256: 'c'.repeat(64) },
      { name: CANDIDATE_FILE_NAMES.index, sha256: 'b'.repeat(64) },
      { name: CANDIDATE_FILE_NAMES.html, sha256: 'a'.repeat(64) },
    ]
    const text = formatSha256Sums(entries)
    expect(text).toBe(
      `${'a'.repeat(64)}  chinese-diceware.html\n${'b'.repeat(64)}  index.html\n${'c'.repeat(64)}  THIRD_PARTY_NOTICES.md\n`,
    )
    const parsed = parseSha256Sums(text)
    expect(parsed.ok).toBe(true)
    expect(parsed.entries).toEqual([
      { name: CANDIDATE_FILE_NAMES.html, sha256: 'a'.repeat(64) },
      { name: CANDIDATE_FILE_NAMES.index, sha256: 'b'.repeat(64) },
      { name: CANDIDATE_FILE_NAMES.notices, sha256: 'c'.repeat(64) },
    ])
    expect(() =>
      formatSha256Sums([{ name: CANDIDATE_FILE_NAMES.sums, sha256: 'a'.repeat(64) }]),
    ).toThrow()
    const crlf = parseSha256Sums(text.replace(/\n/g, '\r\n'))
    expect(crlf.ok).toBe(false)
    expect(violationCodes(crlf.violations)).toContain('sums-line-ending')
  })

  it('组装候选四文件、字节复制与清单一致，两次组装字节相同', async () => {
    await withWorkspaceTempDir('csp-assemble-', async (rootDir) => {
      const noticesText = await readFile(resolve(WORKSPACE_ROOT, 'THIRD_PARTY_NOTICES.md'), 'utf8')
      await writeFile(join(rootDir, 'THIRD_PARTY_NOTICES.md'), noticesText, 'utf8')
      await mkdir(join(rootDir, '.build', 'web'), { recursive: true })
      await writeFile(join(rootDir, '.build', 'web', 'index.html'), BASE_HTML, 'utf8')

      const first = await assembleCandidate({
        rootDir,
        id: 'fixture',
        outputDir: join('.build', 'candidate-fixture'),
      })
      expect(first.id).toBe('fixture')
      expect((await readdir(first.outputDir)).sort()).toEqual(
        Object.values(CANDIDATE_FILE_NAMES).sort(),
      )

      const htmlBytes = await readFile(join(first.outputDir, CANDIDATE_FILE_NAMES.html))
      const indexBytes = await readFile(join(first.outputDir, CANDIDATE_FILE_NAMES.index))
      const noticesBytes = await readFile(join(first.outputDir, CANDIDATE_FILE_NAMES.notices))
      const sumsBytes = await readFile(join(first.outputDir, CANDIDATE_FILE_NAMES.sums))
      expect(htmlBytes.equals(indexBytes)).toBe(true)
      expect(noticesBytes.equals(Buffer.from(noticesText, 'utf8'))).toBe(true)
      expect(Buffer.from(first.htmlSha256, 'hex')).toHaveLength(32)
      expect(first.htmlSha256).toBe(sha256Hex(htmlBytes))
      expect(first.indexSha256).toBe(first.htmlSha256)
      expect(first.noticesSha256).toBe(sha256Hex(noticesBytes))
      expect(first.sha256sumsSha256).toBe(sha256Hex(sumsBytes))

      const sumsText = sumsBytes.toString('utf8')
      const parsed = parseSha256Sums(sumsText)
      expect(parsed.ok).toBe(true)
      expect(parsed.entries).toHaveLength(3)
      expect(parsed.entries.find((entry) => entry.name === CANDIDATE_FILE_NAMES.html).sha256).toBe(
        first.htmlSha256,
      )
      const verification = verifyArtifactHtml(htmlBytes.toString('utf8'))
      expect(verification.ok).toBe(true)
      expect(verification.analysis.csp.content).toBe(first.csp.content)

      const second = await assembleCandidate({
        rootDir,
        id: 'fixture',
        outputDir: join('.build', 'candidate-fixture-2'),
      })
      expect(second.htmlSha256).toBe(first.htmlSha256)
      expect(second.csp).toEqual(first.csp)
      const secondHtml = await readFile(join(second.outputDir, CANDIDATE_FILE_NAMES.html))
      expect(secondHtml.equals(htmlBytes)).toBe(true)
    })
  })

  it('组装失败时清理自己创建的输出目录', async () => {
    await withWorkspaceTempDir('csp-assemble-fail-', async (rootDir) => {
      await writeFile(join(rootDir, 'THIRD_PARTY_NOTICES.md'), 'notices\n', 'utf8')
      await mkdir(join(rootDir, '.build', 'web'), { recursive: true })
      const badHtml = makeHtml({
        headExtra: '<script src="https://cdn.example.com/x.js"></script>',
      })
      await writeFile(join(rootDir, '.build', 'web', 'index.html'), badHtml, 'utf8')
      await expect(
        assembleCandidate({
          rootDir,
          id: 'bad',
          outputDir: join('.build', 'candidate-bad'),
        }),
      ).rejects.toThrow()
      const entriesInBuild = await readdir(join(rootDir, '.build'))
      expect(entriesInBuild).not.toContain('candidate-bad')
    })
  })

  it('CLI 不依赖当前目录；失败时以非零退出', async () => {
    await withWorkspaceTempDir('csp-assemble-cli-', async (rootDir) => {
      await writeFile(join(rootDir, 'THIRD_PARTY_NOTICES.md'), 'notices\n', 'utf8')
      await mkdir(join(rootDir, '.build', 'web'), { recursive: true })
      await writeFile(join(rootDir, '.build', 'web', 'index.html'), BASE_HTML, 'utf8')
      const scriptPath = resolve(WORKSPACE_ROOT, 'scripts', 'assemble.mjs')
      const { stdout } = await execFileAsync(
        process.execPath,
        [
          scriptPath,
          '--root',
          rootDir,
          '--input',
          '.build/web/index.html',
          '--output',
          '.build/candidate-cli',
          '--notices',
          'THIRD_PARTY_NOTICES.md',
          '--id',
          'cli',
        ],
        { cwd: rootDir, encoding: 'utf8' },
      )
      expect(stdout).toContain('HTML SHA-256')
      const outputEntries = await readdir(join(rootDir, '.build', 'candidate-cli'))
      expect(outputEntries.sort()).toEqual(Object.values(CANDIDATE_FILE_NAMES).sort())

      await expect(
        execFileAsync(
          process.execPath,
          [
            scriptPath,
            '--root',
            rootDir,
            '--input',
            '.build/web/missing.html',
            '--output',
            '.build/candidate-missing',
            '--notices',
            'THIRD_PARTY_NOTICES.md',
            '--id',
            'missing',
          ],
          { cwd: rootDir, encoding: 'utf8' },
        ),
      ).rejects.toMatchObject({ code: 1 })
    })
  })
})
