import { Buffer } from 'node:buffer'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { readExpectedManifest, readExpectedSourceFiles } from '../../scripts/lib/data-files.mjs'
import {
  EXPECTED_MANIFEST_PATH,
  GENERATED_WORDLISTS_PATH,
  PROVENANCE_PATH,
  VERIFICATION_REPORT_PATH,
  assertWordlistExpectations,
  buildWordlistArtifacts,
  decodeUtf8Strict,
  hasUtf8Bom,
  parseWordlistText,
  sha256Hex,
  validateWordlistBytes,
} from '../../scripts/lib/wordlists.mjs'
import { checkWordlists, writeWordlists } from '../../scripts/build-wordlists.mjs'
import {
  WORKSPACE_ROOT,
  copyWorkspaceData,
  readWorkspaceFile,
  silentLogger,
  snapshotFiles,
  withWorkspaceTempDir,
} from './test-helpers.mjs'

const COMMIT = '5a37230adedf91453d8f255e7826415b034b8562'
const EXPECTED_ARCHIVE_FILES = [
  {
    id: 'pinyin8k',
    kind: 'wordlist',
    mode: 'pinyin',
    path: 'data/upstream/pinyin8k.wordlist',
    sourceUrl: `https://raw.githubusercontent.com/cfbao/chinese-diceware/${COMMIT}/pinyin8k.wordlist`,
    sourceCommit: COMMIT,
    bytes: 111071,
    sha256: '0afdec57d3b3cf344cd119e6fa56be701a022d6acafc3607eae5d1e8b6174978',
  },
  {
    id: 'wubi8k',
    kind: 'wordlist',
    mode: 'wubi',
    path: 'data/upstream/wubi8k.wordlist',
    sourceUrl: `https://raw.githubusercontent.com/cfbao/chinese-diceware/${COMMIT}/wubi8k.wordlist`,
    sourceCommit: COMMIT,
    bytes: 98304,
    sha256: '32680dc7ea16e48e67c3e8f152c7cb2ddaf705b2b2630f3eea0ec863841533c6',
  },
  {
    id: 'upstreamReadme',
    kind: 'upstream-readme',
    path: 'data/upstream/README.upstream.md',
    sourceUrl: `https://raw.githubusercontent.com/cfbao/chinese-diceware/${COMMIT}/README.md`,
    sourceCommit: COMMIT,
    bytes: 3550,
    sha256: '5bd8f93315f9c42e40ca634ca9c7aa50143a6755f059415e707c70db8cbd6871',
  },
  {
    id: 'upstreamLicense',
    kind: 'upstream-license',
    path: 'data/upstream/LICENSE.upstream',
    sourceUrl: `https://raw.githubusercontent.com/cfbao/chinese-diceware/${COMMIT}/LICENSE`,
    sourceCommit: COMMIT,
    bytes: 35141,
    sha256: '589ed823e9a84c56feb95ac58e7cf384626b9cbf4fda2a907bc36e103de1bad2',
  },
  {
    id: 'ccBy4Legalcode',
    kind: 'license-text',
    path: 'data/licenses/CC-BY-4.0.txt',
    sourceUrl: 'https://creativecommons.org/licenses/by/4.0/legalcode.txt',
    bytes: 18657,
    sha256: '9ba9550ad48438d0836ddab3da480b3b69ffa0aac7b7878b5a0039e7ab429411',
  },
]

const ALLOWED_HINT_PATTERN = /^[\p{Script=Han}\uFF10-\uFF19\uFF21-\uFF3A\uFF41-\uFF5A]+$/u
const HAN_CHARACTER_PATTERN = /^\p{Script=Han}$/u
const CODE_PATTERN = /^[a-z]+$/

let fixture

beforeAll(async () => {
  const { manifest, manifestBytes } = await readExpectedManifest(WORKSPACE_ROOT)
  const files = await readExpectedSourceFiles(WORKSPACE_ROOT, manifest)
  const artifacts = buildWordlistArtifacts({ manifest, manifestBytes, files })
  fixture = { manifest, manifestBytes, files, artifacts }
})

describe('真实词表 A01/A02', () => {
  it('期望清单固定了仓库、commit、来源 URL、字节数与 SHA-256', () => {
    const { manifest } = fixture
    expect(manifest.schemaVersion).toBe(1)
    expect(manifest.repository).toEqual({
      url: 'https://github.com/cfbao/chinese-diceware',
      commit: COMMIT,
      commitDate: '2017-07-04T18:40:16Z',
    })
    expect(manifest.files.map((file) => file.id)).toEqual(
      EXPECTED_ARCHIVE_FILES.map((file) => file.id),
    )
    for (const expected of EXPECTED_ARCHIVE_FILES) {
      const actual = manifest.files.find((file) => file.id === expected.id)
      expect(actual).toMatchObject(expected)
    }
    const ccFile = manifest.files.find((file) => file.kind === 'license-text')
    expect(Object.hasOwn(ccFile, 'sourceCommit')).toBe(false)
    expect(manifest.licenses.wordlists).toEqual({
      identifier: 'CC-BY-4.0',
      name: 'Creative Commons Attribution 4.0 International',
      url: 'https://creativecommons.org/licenses/by/4.0/',
    })
    expect(manifest.licenses.upstreamCode).toEqual({
      identifier: 'GPL-3.0',
      name: 'GNU General Public License v3.0',
      url: 'https://www.gnu.org/licenses/gpl-3.0.html',
    })
    expect(manifest.knownEntries).toEqual([
      {
        mode: 'pinyin',
        line: 93,
        code: 'aqiu',
        hint: '阿Ｑ',
        note: '提示含全角大写字母 Q（U+FF31）；按上游原样保留，不替换为 ASCII Q',
      },
    ])
  })

  it('归档原始文件的实际字节数与 SHA-256 与期望一致，词表原始字节无 BOM', async () => {
    const { manifest, files } = fixture
    for (const expected of EXPECTED_ARCHIVE_FILES) {
      const bytes = files[expected.id]
      expect(bytes.length).toBe(expected.bytes)
      expect(sha256Hex(bytes)).toBe(expected.sha256)
      expect(hasUtf8Bom(bytes)).toBe(false)
      const diskBytes = await readWorkspaceFile(expected.path)
      expect(diskBytes.equals(Buffer.from(bytes))).toBe(true)
      expect(sha256Hex(diskBytes)).toBe(expected.sha256)
    }
    expect(manifest.files.map((file) => file.path)).toEqual(
      EXPECTED_ARCHIVE_FILES.map((file) => file.path),
    )
  })

  it('拼音词表 strict 解析通过，统计、唯一性与 阿Ｑ 例外符合固定事实', () => {
    const { manifest, files } = fixture
    const { entries, analysis } = validateWordlistBytes(
      files.pinyin8k,
      'pinyin',
      'pinyin8k.wordlist',
    )
    const pinyinFile = manifest.files.find((file) => file.mode === 'pinyin')

    expect(entries).toHaveLength(8192)
    expect(analysis).toMatchObject({
      count: 8192,
      uniqueCodeCount: 8192,
      minCodeLength: 3,
      maxCodeLength: 6,
      codeLengthDistribution: { 3: 13, 4: 577, 5: 2553, 6: 5049 },
      averageCodeLength: 5.542724609375,
      duplicateCodeGroupCount: 0,
      prefixConflictCount: 0,
      duplicateHintCount: 0,
    })
    expect(Number(analysis.averageCodeLength.toFixed(4))).toBe(5.5427)
    expect(() =>
      assertWordlistExpectations(analysis, pinyinFile.expectations, 'pinyin', 'pinyin8k.wordlist'),
    ).not.toThrow()

    expect(entries.every(([code]) => CODE_PATTERN.test(code))).toBe(true)
    expect(entries.every(([code]) => code.length >= 3 && code.length <= 6)).toBe(true)
    expect(entries.every(([, hint]) => ALLOWED_HINT_PATTERN.test(hint))).toBe(true)

    const codes = entries.map(([code]) => code)
    expect(new Set(codes).size).toBe(8192)
    const sortedCodes = [...codes].sort()
    const prefixConflicts = sortedCodes.filter(
      (code, index) => index > 0 && code.startsWith(sortedCodes[index - 1]),
    )
    expect(prefixConflicts).toEqual([])
    expect(new Set(entries.map(([, hint]) => hint)).size).toBe(8192)

    expect(entries[92]).toEqual(['aqiu', '阿Ｑ'])
    expect(entries[92][1].includes('Ｑ')).toBe(true)
    expect(entries[92][1].codePointAt(0)).toBe(0x963f)
    expect(entries[92][1].codePointAt(1)).toBe(0xff31)
    const nonPureHanHints = entries.filter(([, hint]) =>
      [...hint].some((character) => !HAN_CHARACTER_PATTERN.test(character)),
    )
    expect(nonPureHanHints).toEqual([['aqiu', '阿Ｑ']])
    expect(analysis.nonHanHints).toEqual([
      {
        line: 93,
        code: 'aqiu',
        hint: '阿Ｑ',
        nonHanCharacters: [{ character: 'Ｑ', codePoint: 'U+FF31' }],
      },
    ])
  })

  it('五笔词表全部编码恰为 4 字符且全部约束通过', () => {
    const { manifest, files } = fixture
    const { entries, analysis } = validateWordlistBytes(files.wubi8k, 'wubi', 'wubi8k.wordlist')
    const wubiFile = manifest.files.find((file) => file.mode === 'wubi')

    expect(entries).toHaveLength(8192)
    expect(entries.every(([code]) => CODE_PATTERN.test(code))).toBe(true)
    expect(entries.every(([code]) => code.length === 4)).toBe(true)
    expect(entries.every(([, hint]) => ALLOWED_HINT_PATTERN.test(hint))).toBe(true)
    expect(analysis).toMatchObject({
      count: 8192,
      uniqueCodeCount: 8192,
      minCodeLength: 4,
      maxCodeLength: 4,
      codeLengthDistribution: { 4: 8192 },
      averageCodeLength: 4,
      duplicateCodeGroupCount: 0,
      prefixConflictCount: 0,
      duplicateHintCount: 0,
      nonHanHints: [],
    })
    expect(() =>
      assertWordlistExpectations(analysis, wubiFile.expectations, 'wubi', 'wubi8k.wordlist'),
    ).not.toThrow()

    const codes = entries.map(([code]) => code)
    expect(new Set(codes).size).toBe(8192)
    const sortedCodes = [...codes].sort()
    expect(
      sortedCodes.filter((code, index) => index > 0 && code.startsWith(sortedCodes[index - 1])),
    ).toEqual([])
    expect(new Set(entries.map(([, hint]) => hint)).size).toBe(8192)
  })

  it('生成的词表 JSON 与 provenance 和重新解析的原始数据逐字段一致', async () => {
    const { manifest, manifestBytes, files, artifacts } = fixture

    const generatedBytes = await readWorkspaceFile(GENERATED_WORDLISTS_PATH)
    const provenanceBytes = await readWorkspaceFile(PROVENANCE_PATH)
    expect(generatedBytes.equals(Buffer.from(artifacts.generatedJson, 'utf8'))).toBe(true)
    expect(provenanceBytes.equals(Buffer.from(artifacts.provenanceJson, 'utf8'))).toBe(true)

    const generated = JSON.parse(generatedBytes.toString('utf8'))
    expect(Object.keys(generated)).toEqual(['formatVersion', 'sourceCommit', 'lists'])
    expect(generated.formatVersion).toBe(1)
    expect(generated.sourceCommit).toBe(COMMIT)
    expect(Object.keys(generated.lists)).toEqual(['pinyin', 'wubi'])

    const reparsedPinyin = parseWordlistText(
      decodeUtf8Strict(files.pinyin8k, 'pinyin8k.wordlist'),
      'pinyin',
      'pinyin8k.wordlist',
    ).entries
    const reparsedWubi = parseWordlistText(
      decodeUtf8Strict(files.wubi8k, 'wubi8k.wordlist'),
      'wubi',
      'wubi8k.wordlist',
    ).entries
    expect(generated.lists.pinyin.entries).toHaveLength(8192)
    expect(generated.lists.wubi.entries).toHaveLength(8192)
    expect(generated.lists.pinyin.entries).toEqual(reparsedPinyin)
    expect(generated.lists.wubi.entries).toEqual(reparsedWubi)
    expect(generated.lists.pinyin.entries[92]).toEqual(['aqiu', '阿Ｑ'])
    expect(generated.lists.pinyin.stats).toEqual({
      count: 8192,
      minCodeLength: 3,
      maxCodeLength: 6,
    })
    expect(generated.lists.wubi.stats).toEqual({
      count: 8192,
      minCodeLength: 4,
      maxCodeLength: 4,
    })

    const provenance = JSON.parse(provenanceBytes.toString('utf8'))
    expect(Object.keys(provenance)).toEqual([
      'formatVersion',
      'upstream',
      'expectedSha256',
      'files',
      'licenses',
      'conversion',
      'knownEntries',
    ])
    expect(provenance.formatVersion).toBe(1)
    expect(provenance.upstream).toEqual({
      repository: 'https://github.com/cfbao/chinese-diceware',
      commit: COMMIT,
      commitDate: '2017-07-04T18:40:16Z',
    })
    expect(provenance.expectedSha256).toEqual({
      path: EXPECTED_MANIFEST_PATH,
      bytes: manifestBytes.length,
      sha256: sha256Hex(manifestBytes),
    })
    expect(provenance.files).toHaveLength(manifest.files.length)
    for (const manifestFile of manifest.files) {
      const provenanceFile = provenance.files.find((file) => file.id === manifestFile.id)
      expect(provenanceFile).toMatchObject({
        id: manifestFile.id,
        kind: manifestFile.kind,
        path: manifestFile.path,
        sourceUrl: manifestFile.sourceUrl,
        bytes: manifestFile.bytes,
        sha256: manifestFile.sha256,
      })
      expect(provenanceFile.sourceCommit).toBe(manifestFile.sourceCommit)
      expect(provenanceFile.license).toBe(manifestFile.license)
      expect(sha256Hex(files[manifestFile.id])).toBe(provenanceFile.sha256)
      expect(files[manifestFile.id].length).toBe(provenanceFile.bytes)
    }
    expect(provenance.licenses).toEqual(manifest.licenses)
    expect(provenance.conversion).toEqual({
      description:
        '将两份 8k 词表的原始两列 TAB 行（编码<TAB>提示）按原始行序转换为 [code, hint] 数组；不排序、不重排、不去重、不改写编码或提示。',
      inputFormat: 'UTF-8（无 BOM），LF 换行，每行两列：编码<TAB>提示，共 8192 行且末尾恰好一个 LF',
      outputPath: GENERATED_WORDLISTS_PATH,
      entryShape: '[code, hint]',
      ordering: 'original-file-order',
      mutations: 'none',
    })
    expect(provenance.knownEntries).toEqual(manifest.knownEntries)
    expect(artifacts.generatedJson).not.toContain(WORKSPACE_ROOT)
    expect(artifacts.provenanceJson).not.toContain(WORKSPACE_ROOT)
  })

  it('data:check 通过且不修改任何数据文件（含修改时间）', async () => {
    const { manifest } = fixture
    const paths = [
      EXPECTED_MANIFEST_PATH,
      ...manifest.files.map((file) => file.path),
      GENERATED_WORDLISTS_PATH,
      PROVENANCE_PATH,
    ]
    const reportAbsolutePath = resolve(WORKSPACE_ROOT, VERIFICATION_REPORT_PATH)
    if (existsSync(reportAbsolutePath)) paths.push(VERIFICATION_REPORT_PATH)

    const before = await snapshotFiles(WORKSPACE_ROOT, paths)
    const result = await checkWordlists({ rootDir: WORKSPACE_ROOT })
    const after = await snapshotFiles(WORKSPACE_ROOT, paths)
    expect(after).toEqual(before)

    expect(result.generated).toEqual({
      path: GENERATED_WORDLISTS_PATH,
      bytes: before[GENERATED_WORDLISTS_PATH].bytes,
      sha256: before[GENERATED_WORDLISTS_PATH].sha256,
    })
    expect(result.provenance).toEqual({
      path: PROVENANCE_PATH,
      bytes: before[PROVENANCE_PATH].bytes,
      sha256: before[PROVENANCE_PATH].sha256,
    })
  })

  it('重建生成物具有确定性（重复构建字节完全一致）', () => {
    const { manifest, manifestBytes, files, artifacts } = fixture
    const rebuilt = buildWordlistArtifacts({ manifest, manifestBytes, files })
    expect(rebuilt.generatedJson).toBe(artifacts.generatedJson)
    expect(rebuilt.provenanceJson).toBe(artifacts.provenanceJson)
    expect(rebuilt.reportJson).toBe(artifacts.reportJson)
  })

  it('reports/wordlist-verification.json 结构完整且与真实统计/哈希一致', async () => {
    const { manifest, manifestBytes, artifacts } = fixture
    let reportBytes
    const workspaceReport = resolve(WORKSPACE_ROOT, VERIFICATION_REPORT_PATH)
    try {
      reportBytes = await readFile(workspaceReport)
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
      // reports/ 是本地忽略产物：全新克隆尚未运行 data:build 时，在临时副本中生成同一份报告。
      reportBytes = await withWorkspaceTempDir('report-', async (fixtureRoot) => {
        await copyWorkspaceData(fixtureRoot)
        await writeWordlists({ rootDir: fixtureRoot, logger: silentLogger })
        return readFile(resolve(fixtureRoot, VERIFICATION_REPORT_PATH))
      })
    }

    expect(reportBytes.equals(Buffer.from(artifacts.reportJson, 'utf8'))).toBe(true)
    const report = JSON.parse(reportBytes.toString('utf8'))
    expect(report).toEqual(artifacts.report)
    expect(report.formatVersion).toBe(1)
    expect(report.result).toBe('pass')
    expect(report.repository).toBe('https://github.com/cfbao/chinese-diceware')
    expect(report.sourceCommit).toBe(COMMIT)
    expect(report.expectedManifest).toEqual({
      path: EXPECTED_MANIFEST_PATH,
      bytes: manifestBytes.length,
      sha256: sha256Hex(manifestBytes),
    })
    expect(report.sourceFiles.map((file) => file.id)).toEqual(manifest.files.map((file) => file.id))
    expect(report.sourceFiles.every((file) => file.verified === true)).toBe(true)
    expect(report.wordlists.pinyin).toMatchObject({
      id: 'pinyin8k',
      mode: 'pinyin',
      path: 'data/upstream/pinyin8k.wordlist',
      bytes: 111071,
      sha256: '0afdec57d3b3cf344cd119e6fa56be701a022d6acafc3607eae5d1e8b6174978',
      count: 8192,
      minCodeLength: 3,
      maxCodeLength: 6,
      codeLengthDistribution: { 3: 13, 4: 577, 5: 2553, 6: 5049 },
      averageCodeLength: 5.5427,
      uniqueCodeCount: 8192,
      prefixConflictCount: 0,
      duplicateHintCount: 0,
      nonHanHintCount: 1,
    })
    expect(report.wordlists.pinyin.nonHanHints).toEqual([
      {
        line: 93,
        code: 'aqiu',
        hint: '阿Ｑ',
        nonHanCharacters: [{ character: 'Ｑ', codePoint: 'U+FF31' }],
      },
    ])
    expect(report.wordlists.wubi).toMatchObject({
      id: 'wubi8k',
      mode: 'wubi',
      path: 'data/upstream/wubi8k.wordlist',
      bytes: 98304,
      sha256: '32680dc7ea16e48e67c3e8f152c7cb2ddaf705b2b2630f3eea0ec863841533c6',
      count: 8192,
      minCodeLength: 4,
      maxCodeLength: 4,
      codeLengthDistribution: { 4: 8192 },
      averageCodeLength: 4,
      uniqueCodeCount: 8192,
      prefixConflictCount: 0,
      duplicateHintCount: 0,
      nonHanHintCount: 0,
      nonHanHints: [],
    })
    for (const mode of ['pinyin', 'wubi']) {
      const checks = report.wordlists[mode].checks
      expect(Object.keys(checks)).toEqual([
        'expectedBytes',
        'expectedSha256',
        'noUtf8Bom',
        'strictUtf8',
        'lfLineStructure',
        'fieldCount',
        'entryCount',
        'codeFormat',
        'codeLength',
        'hintCharset',
        'uniqueCodes',
        'prefixFree',
        'uniqueHints',
        'expectedStatistics',
        'knownEntries',
      ])
      expect(Object.values(checks).every((value) => value === true)).toBe(true)
    }
    const generatedBytes = await readWorkspaceFile(GENERATED_WORDLISTS_PATH)
    const provenanceBytes = await readWorkspaceFile(PROVENANCE_PATH)
    expect(report.generated).toEqual({
      path: GENERATED_WORDLISTS_PATH,
      bytes: generatedBytes.length,
      sha256: sha256Hex(generatedBytes),
    })
    expect(report.provenance).toEqual({
      path: PROVENANCE_PATH,
      bytes: provenanceBytes.length,
      sha256: sha256Hex(provenanceBytes),
    })
  })
})
