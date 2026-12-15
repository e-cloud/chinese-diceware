/**
 * `pnpm data:build` 与 `pnpm data:check`。
 *
 * --write：
 *   读取 data/expected-sha256.json 与全部归档原始文件，核对字节/SHA-256，
 *   完整解析校验两份词表并核对固定统计，确定性生成
 *   data/generated/wordlists.json、data/provenance.json、reports/wordlist-verification.json，
 *   三者全部成功准备后事务式原子落盘。
 *
 * --check：
 *   用同样的逻辑从原始文件重建并逐字节比对现有生成物，同时重新核对原始文件；
 *   不修改任何文件，缺失/被篡改/序列化不一致即以非零退出。
 */
import { Buffer } from 'node:buffer'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import {
  DEFAULT_TEMP_ROOT,
  readExpectedManifest,
  readExpectedSourceFiles,
  replaceFilesTransactionally,
  resolveWorkspacePath,
} from './lib/data-files.mjs'
import {
  GENERATED_WORDLISTS_PATH,
  PROVENANCE_PATH,
  VERIFICATION_REPORT_PATH,
  buildWordlistArtifacts,
  sha256Hex,
} from './lib/wordlists.mjs'

const PROJECT_ROOT = resolve(import.meta.dirname, '..')

function isJsonObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function collectJsonDifferences(actual, expected, path, output, limit = 5) {
  if (output.length >= limit || isDeepStrictEqual(actual, expected)) return

  if (Array.isArray(actual) && Array.isArray(expected)) {
    if (actual.length !== expected.length) {
      output.push(`${path} 长度 ${actual.length} ≠ ${expected.length}`)
      return
    }
    for (let index = 0; index < actual.length; index += 1) {
      if (!isDeepStrictEqual(actual[index], expected[index])) {
        collectJsonDifferences(actual[index], expected[index], `${path}[${index}]`, output, limit)
        if (output.length >= limit) return
      }
    }
    return
  }

  if (isJsonObject(actual) && isJsonObject(expected)) {
    const keys = new Set([...Object.keys(actual), ...Object.keys(expected)])
    for (const key of keys) {
      if (output.length >= limit) return
      const childPath = `${path}.${key}`
      if (!Object.hasOwn(expected, key)) {
        output.push(`${childPath}（多余字段）`)
      } else if (!Object.hasOwn(actual, key)) {
        output.push(`${childPath}（缺失字段）`)
      } else if (!isDeepStrictEqual(actual[key], expected[key])) {
        collectJsonDifferences(actual[key], expected[key], childPath, output, limit)
      }
    }
    return
  }

  output.push(`${path}（值不一致）`)
}

async function rebuildArtifacts(rootDir) {
  const { manifest, manifestBytes } = await readExpectedManifest(rootDir)
  const files = await readExpectedSourceFiles(rootDir, manifest)
  return buildWordlistArtifacts({ manifest, manifestBytes, files })
}

async function assertArtifactMatches(rootDir, relativePath, expectedBytes) {
  const absolutePath = resolveWorkspacePath(rootDir, relativePath, relativePath)
  let existing
  try {
    existing = await readFile(absolutePath)
  } catch (error) {
    if (error.code === 'ENOENT') {
      throw new Error(`生成物缺失：${relativePath}；请先审查并运行 pnpm data:build`, {
        cause: error,
      })
    }
    throw new Error(`读取生成物失败：${relativePath}（${error.code ?? error.message}）`, {
      cause: error,
    })
  }

  if (existing.equals(expectedBytes)) return

  let detail
  try {
    const actualJson = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(existing))
    const expectedJson = JSON.parse(expectedBytes.toString('utf8'))
    if (isDeepStrictEqual(actualJson, expectedJson)) {
      detail = '字段内容相同但字节序列化不同（键顺序、缩进、转义或换行被改动）'
    } else {
      const differences = []
      collectJsonDifferences(actualJson, expectedJson, '$', differences)
      detail = `字段不一致：${differences.join('；')}`
    }
  } catch (error) {
    detail = `现有内容不是合法 JSON 或编码不一致（${error.message}）`
  }

  throw new Error(
    `${relativePath} 与根据原始文件重建的结果不一致（现有 ${existing.length} 字节/${sha256Hex(existing)}，期望 ${expectedBytes.length} 字节/${sha256Hex(expectedBytes)}；${detail}）。请审查变化后运行 pnpm data:build；--check 不会修改任何文件`,
  )
}

/**
 * 重建、校验并原子写入生成物、provenance 与验证报告。
 *
 * @param {object} [options]
 * @param {string} [options.rootDir] 工作区根目录（测试夹具）
 * @param {string} [options.tempRoot] 工作区内暂存目录
 * @param {{ log: (...args: unknown[]) => void }} [options.logger] 日志输出
 */
export async function writeWordlists({
  rootDir = PROJECT_ROOT,
  tempRoot = DEFAULT_TEMP_ROOT,
  logger = console,
} = {}) {
  const artifacts = await rebuildArtifacts(rootDir)
  const generatedBytes = Buffer.from(artifacts.generatedJson, 'utf8')
  const provenanceBytes = Buffer.from(artifacts.provenanceJson, 'utf8')
  const reportBytes = Buffer.from(artifacts.reportJson, 'utf8')

  await replaceFilesTransactionally({
    rootDir,
    tempRoot,
    files: [
      { path: GENERATED_WORDLISTS_PATH, bytes: generatedBytes },
      { path: PROVENANCE_PATH, bytes: provenanceBytes },
      { path: VERIFICATION_REPORT_PATH, bytes: reportBytes },
    ],
  })

  logger.log(
    `wrote ${GENERATED_WORDLISTS_PATH}: bytes=${generatedBytes.length} sha256=${sha256Hex(generatedBytes)}`,
  )
  logger.log(
    `wrote ${PROVENANCE_PATH}: bytes=${provenanceBytes.length} sha256=${sha256Hex(provenanceBytes)}`,
  )
  logger.log(
    `wrote ${VERIFICATION_REPORT_PATH}: bytes=${reportBytes.length} sha256=${sha256Hex(reportBytes)}`,
  )

  return {
    generated: {
      path: GENERATED_WORDLISTS_PATH,
      bytes: generatedBytes.length,
      sha256: sha256Hex(generatedBytes),
    },
    provenance: {
      path: PROVENANCE_PATH,
      bytes: provenanceBytes.length,
      sha256: sha256Hex(provenanceBytes),
    },
    report: {
      path: VERIFICATION_REPORT_PATH,
      bytes: reportBytes.length,
      sha256: sha256Hex(reportBytes),
    },
  }
}

/**
 * 只读重建并逐字节比对生成物与 provenance；原始文件也在此过程中重新核对。
 * 不创建临时文件、不修改任何工作区文件。
 */
export async function checkWordlists({ rootDir = PROJECT_ROOT } = {}) {
  const artifacts = await rebuildArtifacts(rootDir)
  const generatedBytes = Buffer.from(artifacts.generatedJson, 'utf8')
  const provenanceBytes = Buffer.from(artifacts.provenanceJson, 'utf8')

  await assertArtifactMatches(rootDir, GENERATED_WORDLISTS_PATH, generatedBytes)
  await assertArtifactMatches(rootDir, PROVENANCE_PATH, provenanceBytes)

  return {
    generated: {
      path: GENERATED_WORDLISTS_PATH,
      bytes: generatedBytes.length,
      sha256: sha256Hex(generatedBytes),
    },
    provenance: {
      path: PROVENANCE_PATH,
      bytes: provenanceBytes.length,
      sha256: sha256Hex(provenanceBytes),
    },
  }
}

async function main(argv) {
  if (argv.length !== 1 || (argv[0] !== '--write' && argv[0] !== '--check')) {
    console.error('用法：node scripts/build-wordlists.mjs --write|--check')
    return 1
  }
  const mode = argv[0]
  try {
    if (mode === '--write') {
      await writeWordlists()
      console.log('data:build completed.')
      return 0
    }
    const result = await checkWordlists()
    console.log(
      `data:check passed: ${result.generated.path} bytes=${result.generated.bytes} sha256=${result.generated.sha256}; ${result.provenance.path} bytes=${result.provenance.bytes} sha256=${result.provenance.sha256}`,
    )
    return 0
  } catch (error) {
    console.error(`${mode === '--write' ? 'data:build' : 'data:check'} 失败：${error.message}`)
    return 1
  }
}

if (import.meta.main) {
  process.exitCode = await main(process.argv.slice(2))
}
