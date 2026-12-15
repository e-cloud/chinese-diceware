import { describe, expect, it } from 'vitest'

import { isCleanGitStatus, validateReleaseReport } from '../../scripts/verify-release.mjs'

const HEAD = '0123456789abcdef0123456789abcdef01234567'
const HTML_SHA = '1'.repeat(64)
const NOTICES_SHA = '2'.repeat(64)
const SUMS_SHA = '3'.repeat(64)

function validReport() {
  return {
    schemaVersion: 1,
    result: 'PASS',
    candidateId: HEAD.slice(0, 12),
    sourceCommit: HEAD,
    sourceClean: true,
    htmlSha256: HTML_SHA,
    htmlBytes: 100,
    indexSha256: HTML_SHA,
    noticesSha256: NOTICES_SHA,
    sha256sumsSha256: SUMS_SHA,
    files: {
      'chinese-diceware.html': { bytes: 100, sha256: HTML_SHA },
      'index.html': { bytes: 100, sha256: HTML_SHA },
      'THIRD_PARTY_NOTICES.md': { bytes: 20, sha256: NOTICES_SHA },
      'SHA256SUMS.txt': { bytes: 10, sha256: SUMS_SHA },
    },
  }
}

describe('verify-release 报告校验', () => {
  it('接受与当前 HEAD 绑定且干净的候选报告', () => {
    expect(validateReleaseReport(validReport(), HEAD)).toEqual([])
  })

  it('拒绝非干净工作区候选', () => {
    const errors = validateReleaseReport({ ...validReport(), sourceClean: false }, HEAD)
    expect(errors.join('\n')).toContain('sourceClean')
  })

  it('拒绝旧提交或错误候选 ID', () => {
    const errors = validateReleaseReport(
      { ...validReport(), sourceCommit: 'f'.repeat(40), candidateId: 'f'.repeat(12) },
      HEAD,
    )
    expect(errors.join('\n')).toContain('sourceCommit')
    expect(errors.join('\n')).toContain('candidateId')
  })

  it('拒绝 result 非 PASS、schemaVersion 非 1 或报告不是对象', () => {
    expect(validateReleaseReport({ ...validReport(), result: 'FAIL' }, HEAD).join('\n')).toContain(
      'result',
    )
    expect(
      validateReleaseReport({ ...validReport(), schemaVersion: 2 }, HEAD).join('\n'),
    ).toContain('schemaVersion')
    expect(validateReleaseReport(null, HEAD).join('\n')).toContain('普通 JSON 对象')
  })

  it('拒绝两个入口哈希不一致或非法哈希', () => {
    const errors = validateReleaseReport({ ...validReport(), indexSha256: '4'.repeat(64) }, HEAD)
    expect(errors.join('\n')).toContain('indexSha256')
    expect(
      validateReleaseReport({ ...validReport(), htmlSha256: 'not-a-sha' }, HEAD).join('\n'),
    ).toContain('htmlSha256')
  })

  it('拒绝 files 白名单或文件哈希与顶层摘要不一致', () => {
    const extraFileReport = validReport()
    extraFileReport.files['extra.txt'] = { bytes: 1, sha256: '4'.repeat(64) }
    expect(validateReleaseReport(extraFileReport, HEAD).join('\n')).toContain('files')

    const badHashReport = validReport()
    badHashReport.files['SHA256SUMS.txt'].sha256 = '4'.repeat(64)
    expect(validateReleaseReport(badHashReport, HEAD).join('\n')).toContain(
      'files.SHA256SUMS.txt.sha256',
    )
  })

  it('拒绝非法 SHA-256 或 HEAD', () => {
    expect(validateReleaseReport(validReport(), 'HEAD')).toEqual([
      '当前 HEAD 不是 40 位小写提交："HEAD"',
    ])
    expect(
      validateReleaseReport({ ...validReport(), noticesSha256: '' }, HEAD).join('\n'),
    ).toContain('noticesSha256')
  })
})

describe('verify-release 工作区状态判断', () => {
  it('只有空白输出才算干净', () => {
    expect(isCleanGitStatus('')).toBe(true)
    expect(isCleanGitStatus(' \r\n\t')).toBe(true)
    expect(isCleanGitStatus(' M src/App.vue\n')).toBe(false)
    expect(isCleanGitStatus('?? temp.txt\n')).toBe(false)
  })
})
