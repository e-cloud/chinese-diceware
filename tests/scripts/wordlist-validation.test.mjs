import { Buffer } from 'node:buffer'
import { beforeAll, describe, expect, it } from 'vitest'
import { readExpectedManifest, readExpectedSourceFiles } from '../../scripts/lib/data-files.mjs'
import {
  WordlistValidationError,
  assertExpectedFileBytes,
  buildWordlistArtifacts,
  hasUtf8Bom,
  parseWordlistText,
  validateExpectedManifest,
  validateWordlistBytes,
} from '../../scripts/lib/wordlists.mjs'
import {
  WORKSPACE_ROOT,
  makeSyntheticEntries,
  makeValidWordlist,
  serializeEntries,
} from './test-helpers.mjs'

const validPinyinText = makeValidWordlist('pinyin')
const validWubiText = makeValidWordlist('wubi')

function expectValidationError(callback, expected) {
  let captured
  try {
    callback()
  } catch (error) {
    captured = error
  }
  expect(captured).toBeInstanceOf(WordlistValidationError)
  // 结构化定位/统计信息保存在 error.details 中。
  expect(captured.details).toMatchObject(expected)
  return captured
}

function parseMutated(mode, mutate) {
  const entries = makeSyntheticEntries(mode)
  mutate(entries)
  return parseWordlistText(serializeEntries(entries), mode, 'fixture')
}

function replaceFirstLineHint(text, hint) {
  const firstNewline = text.indexOf('\n')
  const firstLine = text.slice(0, firstNewline)
  const [code] = firstLine.split('\t')
  return `${code}\t${hint}${text.slice(firstNewline)}`
}

function codePointLabel(character) {
  return `U+${character.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`
}

describe('合成合法词表基线', () => {
  it('有效字节与文本可通过，并严格保持输入顺序', () => {
    expect(hasUtf8Bom(Buffer.from(validPinyinText, 'utf8'))).toBe(false)
    expect(
      validateWordlistBytes(Buffer.from(validPinyinText, 'utf8'), 'pinyin', 'fixture').entries,
    ).toHaveLength(8192)
    expect(
      validateWordlistBytes(Buffer.from(validWubiText, 'utf8'), 'wubi', 'fixture').entries,
    ).toHaveLength(8192)

    for (const mode of ['pinyin', 'wubi']) {
      const entries = makeSyntheticEntries(mode)
      const parsed = parseWordlistText(serializeEntries(entries), mode, 'fixture')
      expect(parsed.entries).toEqual(entries)
      expect(parsed.analysis.count).toBe(8192)

      // 打乱前两条顺序，确认解析器不排序、不重排、不改写。
      const reordered = [entries[1], entries[0], ...entries.slice(2)]
      const reparsed = parseWordlistText(serializeEntries(reordered), mode, 'fixture')
      expect(reparsed.entries).toEqual(reordered)
      expect(reparsed.entries.slice(0, 2)).toEqual([entries[1], entries[0]])
    }
  })

  it('允许汉字与全角字母/数字混合，包含 阿Ｑ 的全角大写 Q', () => {
    const parsed = parseMutated('pinyin', (entries) => {
      entries[0][1] = '甲ＱＡａ０９'
    })
    expect(parsed.entries[0][1]).toBe('甲ＱＡａ０９')
    expect(parsed.analysis.nonHanHints).toEqual([
      {
        line: 1,
        code: 'paaaaa',
        hint: '甲ＱＡａ０９',
        nonHanCharacters: [
          { character: 'Ｑ', codePoint: 'U+FF31' },
          { character: 'Ａ', codePoint: 'U+FF21' },
          { character: 'ａ', codePoint: 'U+FF41' },
          { character: '０', codePoint: 'U+FF10' },
          { character: '９', codePoint: 'U+FF19' },
        ],
      },
    ])
  })
})

describe('字节层与行结构负向校验', () => {
  it('原始字节前 3 字节为 EF BB BF 的 BOM 被拒绝，而 TextDecoder 本身会吞掉 BOM', () => {
    const bomBytes = Buffer.concat([
      Buffer.from([0xef, 0xbb, 0xbf]),
      Buffer.from(validPinyinText, 'utf8'),
    ])
    expect(hasUtf8Bom(bomBytes)).toBe(true)
    const lenientDecoded = new TextDecoder('utf-8').decode(bomBytes)
    expect(lenientDecoded.charCodeAt(0)).not.toBe(0xfeff)
    expect(lenientDecoded).toBe(validPinyinText)

    const error = expectValidationError(
      () => validateWordlistBytes(bomBytes, 'pinyin', 'fixture'),
      { code: 'UTF8_BOM', field: 'bytes' },
    )
    expect(error.message).toContain('EF BB BF')
  })

  it('非法 UTF-8 字节序列被 fatal TextDecoder 拒绝', () => {
    expectValidationError(
      () => validateWordlistBytes(Buffer.from([0xff, 0xfe, 0x0a]), 'pinyin', 'fixture'),
      { code: 'UTF8_INVALID', field: 'bytes' },
    )
  })

  it('CRLF、单独 CR、缺失末尾 LF、末尾多余空行、中间空行均被拒绝', () => {
    expectValidationError(
      () => parseWordlistText(validPinyinText.replace('\n', '\r\n'), 'pinyin', 'fixture'),
      { code: 'CRLF', line: 1, field: 'line-ending' },
    )
    expectValidationError(
      () => parseWordlistText(validPinyinText.replace('\n', '\r'), 'pinyin', 'fixture'),
      { code: 'CRLF', line: 1, field: 'line-ending' },
    )
    expectValidationError(
      () => parseWordlistText(validPinyinText.slice(0, -1), 'pinyin', 'fixture'),
      { code: 'FINAL_NEWLINE', field: 'line-ending' },
    )
    expectValidationError(() => parseWordlistText(`${validPinyinText}\n`, 'pinyin', 'fixture'), {
      code: 'EXTRA_TRAILING_NEWLINE',
      field: 'line-ending',
    })
    expectValidationError(
      () => parseWordlistText(validPinyinText.replace('\n', '\n\n'), 'pinyin', 'fixture'),
      { code: 'EMPTY_LINE', line: 2, field: 'line' },
    )
    expectValidationError(() => parseWordlistText('', 'pinyin', 'fixture'), {
      code: 'ENTRY_COUNT',
      expected: 8192,
      actual: 0,
    })
  })

  it('字段数不为 2（缺少 TAB、额外 TAB、提示内嵌 TAB）被拒绝并定位行号', () => {
    const lines = validPinyinText.slice(0, -1).split('\n')
    lines[2] = `${lines[2]}\textra`
    expectValidationError(() => parseWordlistText(`${lines.join('\n')}\n`, 'pinyin', 'fixture'), {
      code: 'FIELD_COUNT',
      line: 3,
      actual: 3,
    })

    const missingTabLines = validPinyinText.slice(0, -1).split('\n')
    missingTabLines[3] = missingTabLines[3].replace('\t', ' ')
    expectValidationError(
      () => parseWordlistText(`${missingTabLines.join('\n')}\n`, 'pinyin', 'fixture'),
      { code: 'FIELD_COUNT', line: 4, actual: 1 },
    )

    expectValidationError(
      () =>
        parseMutated('pinyin', (entries) => {
          entries[4][1] = `${entries[4][1]}\t`
        }),
      { code: 'FIELD_COUNT', line: 5, actual: 3 },
    )
  })
})

describe('编码负向校验', () => {
  it.each([
    ['大写字母', 'PAAAAA'],
    ['大小写混合', 'paAAAa'],
    ['包含数字', 'pa1aaa'],
    ['全角字母', 'ｐａａａａａ'],
    ['含空格', ' paaaaa'],
    ['为空', ''],
  ])('编码格式非法（%s）被拒绝', (_name, code) => {
    const error = expectValidationError(
      () =>
        parseMutated('pinyin', (entries) => {
          entries[0][0] = code
        }),
      { code: 'CODE_FORMAT', line: 1, field: 'code' },
    )
    expect(error.message).toContain('小写 ASCII 字母')
  })

  it('拼音编码长度必须为 3–6，五笔必须恰为 4', () => {
    expectValidationError(
      () =>
        parseMutated('pinyin', (entries) => {
          entries[0][0] = 'pa'
        }),
      { code: 'CODE_LENGTH', line: 1, expected: { min: 3, max: 6 }, actual: 2 },
    )
    expectValidationError(
      () =>
        parseMutated('pinyin', (entries) => {
          entries[0][0] = 'paaaaaa'
        }),
      { code: 'CODE_LENGTH', line: 1, expected: { min: 3, max: 6 }, actual: 7 },
    )
    expectValidationError(
      () =>
        parseMutated('wubi', (entries) => {
          entries[0][0] = 'aaa'
        }),
      { code: 'CODE_LENGTH', line: 1, expected: { min: 4, max: 4 }, actual: 3 },
    )
    expectValidationError(
      () =>
        parseMutated('wubi', (entries) => {
          entries[0][0] = 'aaaaa'
        }),
      { code: 'CODE_LENGTH', line: 1, expected: { min: 4, max: 4 }, actual: 5 },
    )
  })

  it('条目数必须恰为 8192（少一条与多一条均失败）', () => {
    const entries = makeSyntheticEntries('pinyin')
    const fewer = entries.slice(0, -1)
    expectValidationError(() => parseWordlistText(serializeEntries(fewer), 'pinyin', 'fixture'), {
      code: 'ENTRY_COUNT',
      expected: 8192,
      actual: 8191,
    })

    const more = [...entries, ['qzzzzz', String.fromCodePoint(0x4e00 + entries.length)]]
    expectValidationError(() => parseWordlistText(serializeEntries(more), 'pinyin', 'fixture'), {
      code: 'ENTRY_COUNT',
      expected: 8192,
      actual: 8193,
    })
  })

  it('重复编码阻断并报告组数、行号与样例', () => {
    const error = expectValidationError(
      () =>
        parseMutated('pinyin', (entries) => {
          entries[1][0] = entries[0][0]
          entries[3][0] = entries[2][0]
        }),
      { code: 'DUPLICATE_CODE', field: 'code', count: 2 },
    )
    expect(error.details.items).toEqual([
      { code: 'paaaaa', lines: [1, 2] },
      { code: 'paaaac', lines: [3, 4] },
    ])
    expect(error.message).toContain('存在 2 组重复编码')
    expect(error.message).toContain('paaaaa')
    expect(error.message).toContain('paaaac')
    expect(error.message).toContain('行 1、2')
  })

  it('排序后的相邻前缀冲突阻断并报告总数与冲突对', () => {
    const error = expectValidationError(
      () =>
        parseMutated('pinyin', (entries) => {
          entries[0][0] = 'aaaa'
          entries[1][0] = 'aaaaa'
        }),
      { code: 'PREFIX_CONFLICT', field: 'code', count: 1 },
    )
    expect(error.details.items).toEqual([{ previous: 'aaaa', next: 'aaaaa' }])
    expect(error.message).toContain('存在 1 对前缀冲突编码')
    expect(error.message).toContain('aaaa < aaaaa')
  })

  it('重复提示（不同编码映射到相同提示）阻断并报告组数', () => {
    const error = expectValidationError(
      () =>
        parseMutated('pinyin', (entries) => {
          entries[1][1] = entries[0][1]
        }),
      { code: 'DUPLICATE_HINT', field: 'hint', count: 1 },
    )
    expect(error.details.items).toEqual([
      {
        hint: String.fromCodePoint(0x4e00),
        refs: [
          { code: 'paaaaa', line: 1 },
          { code: 'paaaab', line: 2 },
        ],
      },
    ])
    expect(error.message).toContain('存在 1 组重复提示')
  })
})

describe('提示负向校验', () => {
  it('空提示被拒绝', () => {
    expectValidationError(
      () =>
        parseMutated('pinyin', (entries) => {
          entries[0][1] = ''
        }),
      { code: 'HINT_EMPTY', line: 1, field: 'hint' },
    )
  })

  it.each([
    ['HTML 小于号', '<'],
    ['HTML 大于号', '>'],
    ['HTML 与号', '&'],
    ['HTML 双引号', '"'],
    ['HTML 单引号', "'"],
    ['反引号', '`'],
    ['反斜杠', '\\'],
    ['ASCII 问号', '?'],
    ['ASCII 竖线', '|'],
    ['ASCII 分号', ';'],
    ['ASCII 字母', 'Q'],
    ['普通空格', ' '],
    ['不换行空格', '\u00a0'],
    ['全角空格', '\u3000'],
    ['NUL 控制字符', '\u0000'],
    ['SOH 控制字符', '\u0001'],
    ['US 控制字符', '\u001f'],
    ['DEL 控制字符', '\u007f'],
    ['NEL 控制字符', '\u0085'],
    ['零宽空格', '\u200b'],
    ['零宽非连接符', '\u200c'],
    ['零宽连接符', '\u200d'],
    ['词连接符', '\u2060'],
    ['从左到右标记', '\u200e'],
    ['从右到左覆盖', '\u202e'],
    ['U+FEFF 零宽不换行空格', '\ufeff'],
    ['全角感叹号', '\uff01'],
    ['全角逗号', '\uff0c'],
    ['全角加号', '\uff0b'],
    ['全角下划线', '\uff3f'],
    ['日文平假名', 'あ'],
    ['韩文音节', '한'],
    ['带重音拉丁字母', 'é'],
    ['组合用变音符', '\u0301'],
    ['表情符号', '😀'],
  ])('提示包含非法字符被拒绝（%s）', (_name, character) => {
    const text = replaceFirstLineHint(validPinyinText, character)
    const error = expectValidationError(() => parseWordlistText(text, 'pinyin', 'fixture'), {
      code: 'HINT_CHAR',
      line: 1,
      field: 'hint',
      characterCodePoint: codePointLabel(character),
    })
    expect(error.message).toContain('仅允许汉字与全角字母/数字')
    expect(error.message).toContain(codePointLabel(character))
  })
})

describe('期望清单、期望统计与原始字节核对', () => {
  let manifest
  let manifestBytes
  let files

  beforeAll(async () => {
    const loaded = await readExpectedManifest(WORKSPACE_ROOT)
    manifest = loaded.manifest
    manifestBytes = loaded.manifestBytes
    files = await readExpectedSourceFiles(WORKSPACE_ROOT, manifest)
  })

  it('真实期望清单通过结构与内部一致性校验', () => {
    expect(() => validateExpectedManifest(manifest)).not.toThrow()
  })

  it.each([
    [
      'entries 为字符串',
      (modified) => {
        modified.files[0].expectations.entries = '8192'
      },
      'files[0].expectations.entries',
    ],
    [
      'entries 数量不符',
      (modified) => {
        modified.files[0].expectations.entries = 8191
      },
      'files[0].expectations.entries',
    ],
    [
      '长度分布数量为字符串',
      (modified) => {
        modified.files[0].expectations.codeLengthDistribution['4'] = '577'
      },
      'files[0].expectations.codeLengthDistribution',
    ],
    [
      '长度分布合计与条目数不符',
      (modified) => {
        modified.files[0].expectations.codeLengthDistribution['6'] = 5048
      },
      'files[0].expectations.codeLengthDistribution',
    ],
    [
      '平均编码长度为字符串',
      (modified) => {
        modified.files[0].expectations.averageCodeLength = '5.5427'
      },
      'files[0].expectations.averageCodeLength',
    ],
    [
      '平均编码长度与分布计算值不一致',
      (modified) => {
        modified.files[0].expectations.averageCodeLength = 4
      },
      'files[0].expectations.averageCodeLength',
    ],
    [
      '使用 main 分支回退 URL',
      (modified) => {
        modified.files[0].sourceUrl = `https://raw.githubusercontent.com/cfbao/chinese-diceware/main/pinyin8k.wordlist`
      },
      'files[0].sourceUrl',
    ],
    [
      'sourceCommit 与仓库 commit 不一致',
      (modified) => {
        modified.files[0].sourceCommit = 'main'
      },
      'files[0].sourceCommit',
    ],
    [
      'CC 许可文本使用非官方来源',
      (modified) => {
        const ccFile = modified.files.find((file) => file.kind === 'license-text')
        ccFile.sourceUrl = 'https://example.com/CC-BY-4.0.txt'
      },
      'files[4].sourceUrl',
    ],
    [
      'CC 许可文本带有 sourceCommit',
      (modified) => {
        const ccFile = modified.files.find((file) => file.kind === 'license-text')
        ccFile.sourceCommit = modified.repository.commit
      },
      'files[4].sourceCommit',
    ],
    [
      '许可标识不是 CC-BY-4.0',
      (modified) => {
        modified.licenses.wordlists.identifier = 'CC-BY-3.0'
      },
      'licenses.wordlists.identifier',
    ],
    [
      'knownEntries 的提示含 ASCII Q',
      (modified) => {
        modified.knownEntries[0].hint = '阿Q'
      },
      'knownEntries[0].hint',
    ],
    [
      '缺少五笔词表文件',
      (modified) => {
        modified.files = modified.files.filter((file) => file.mode !== 'wubi')
      },
      'files',
    ],
  ])('拒绝非法期望清单：%s', (_name, mutate, field) => {
    const modified = structuredClone(manifest)
    mutate(modified)
    expectValidationError(() => validateExpectedManifest(modified), {
      code: 'MANIFEST_INVALID',
      field,
    })
  })

  it('内部合法但与实际数据不符的统计期望阻断并报告真实差异', () => {
    const modified = structuredClone(manifest)
    const pinyinFile = modified.files.find((file) => file.mode === 'pinyin')
    // 内部自洽（合计 8192，平均 5.5426），但与真实词表的分布/平均不一致。
    pinyinFile.expectations.codeLengthDistribution = { 3: 13, 4: 578, 5: 2552, 6: 5049 }
    pinyinFile.expectations.averageCodeLength = 5.5426
    expect(() => validateExpectedManifest(modified)).not.toThrow()

    const error = expectValidationError(
      () => buildWordlistArtifacts({ manifest: modified, manifestBytes, files }),
      { code: 'EXPECTED_STATS_MISMATCH', field: 'statistics' },
    )
    const issues = error.details.issues.join('；')
    expect(issues).toContain('编码长度分布期望')
    expect(issues).toContain('"4":577')
    expect(issues).toContain('"5":2553')
    expect(issues).toContain('平均编码长度（4 位小数）期望 5.5426，实际 5.5427')
  })

  it('原始文件哈希/字节损坏时阻断（同长度 SHA 不一致、长度不一致）', () => {
    const pinyinFile = manifest.files.find((file) => file.id === 'pinyin8k')
    const corrupted = Buffer.from(files.pinyin8k)
    corrupted[0] ^= 0x20
    const hashError = expectValidationError(
      () => assertExpectedFileBytes(corrupted, pinyinFile, 'pinyin8k'),
      {
        code: 'SHA256_MISMATCH',
        expectedSha256: pinyinFile.sha256,
        expectedBytes: pinyinFile.bytes,
        actualBytes: pinyinFile.bytes,
      },
    )
    expect(hashError.details.actualSha256).not.toBe(pinyinFile.sha256)

    const truncated = files.pinyin8k.subarray(0, files.pinyin8k.length - 1)
    expectValidationError(() => assertExpectedFileBytes(truncated, pinyinFile, 'pinyin8k'), {
      code: 'BYTES_MISMATCH',
      expectedBytes: pinyinFile.bytes,
      actualBytes: pinyinFile.bytes - 1,
    })
  })
})
