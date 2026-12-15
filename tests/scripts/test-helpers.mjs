/**
 * 词表数据脚本测试的共用夹具工具。
 * 所有临时目录都创建在工作区内的 `.build/data-tmp/` 下，并由调用测试负责清理。
 */
import { copyFile, mkdir, mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { readExpectedManifest } from '../../scripts/lib/data-files.mjs'
import {
  EXPECTED_MANIFEST_PATH,
  GENERATED_WORDLISTS_PATH,
  PROVENANCE_PATH,
  sha256Hex,
} from '../../scripts/lib/wordlists.mjs'

export const WORKSPACE_ROOT = resolve(import.meta.dirname, '..', '..')
export const TEMP_BASE = resolve(WORKSPACE_ROOT, '.build', 'data-tmp')
export const silentLogger = { log() {} }

export async function createWorkspaceTempDir(prefix = 'test-') {
  await mkdir(TEMP_BASE, { recursive: true })
  return mkdtemp(join(TEMP_BASE, prefix))
}

export async function removeWorkspaceTempDir(dir) {
  const resolved = resolve(dir)
  const rel = relative(TEMP_BASE, resolved)
  if (
    rel === '' ||
    rel === '..' ||
    rel.startsWith(`..${sep}`) ||
    isAbsolute(rel) ||
    resolved === TEMP_BASE
  ) {
    throw new Error(`拒绝清理工作区临时目录之外的路径：${resolved}`)
  }
  await rm(resolved, { recursive: true, force: true })
}

/** 在自动清理的工作区临时目录中运行回调。 */
export async function withWorkspaceTempDir(prefix, callback) {
  const dir = await createWorkspaceTempDir(prefix)
  try {
    return await callback(dir)
  } finally {
    await removeWorkspaceTempDir(dir)
  }
}

export async function readWorkspaceFile(relativePath) {
  return readFile(resolve(WORKSPACE_ROOT, relativePath))
}

/** 记录一组工作区相对路径的字节数、SHA-256 与 mtime，用于断言只读/失败关闭。 */
export async function snapshotFiles(rootDir, relativePaths) {
  const snapshot = {}
  for (const relativePath of [...relativePaths].sort()) {
    const absolutePath = resolve(rootDir, relativePath)
    const [bytes, info] = await Promise.all([readFile(absolutePath), stat(absolutePath)])
    snapshot[relativePath] = {
      bytes: bytes.length,
      sha256: sha256Hex(bytes),
      mtimeMs: info.mtimeMs,
    }
  }
  return snapshot
}

async function copyWorkspaceFile(relativePath, rootDir) {
  const destination = resolve(rootDir, relativePath)
  await mkdir(resolve(destination, '..'), { recursive: true })
  await copyFile(resolve(WORKSPACE_ROOT, relativePath), destination)
}

/** 只复制期望清单到夹具。 */
export async function copyExpectedManifest(rootDir) {
  await copyWorkspaceFile(EXPECTED_MANIFEST_PATH, rootDir)
}

/**
 * 复制真实期望清单、原始文件，可选复制生成物到夹具工作区。
 * 返回真实清单，便于调用方知道文件列表。
 */
export async function copyWorkspaceData(
  rootDir,
  { includeRaw = true, includeOutputs = false } = {},
) {
  const { manifest } = await readExpectedManifest(WORKSPACE_ROOT)
  await copyExpectedManifest(rootDir)
  if (includeRaw) {
    for (const file of manifest.files) {
      await copyWorkspaceFile(file.path, rootDir)
    }
  }
  if (includeOutputs) {
    await copyWorkspaceFile(GENERATED_WORDLISTS_PATH, rootDir)
    await copyWorkspaceFile(PROVENANCE_PATH, rootDir)
  }
  return manifest
}

function base26(index, width) {
  let value = index
  let result = ''
  for (let position = 0; position < width; position += 1) {
    result = String.fromCharCode(97 + (value % 26)) + result
    value = Math.floor(value / 26)
  }
  if (value !== 0) throw new Error(`index ${index} 超出 base26 宽度 ${width}`)
  return result
}

/**
 * 合成 8192 条合法词表条目，用于负向校验测试。
 * - pinyin：固定 6 字符编码（'p' + 5 位 base26），提示为 U+4E00 起连续汉字；
 * - wubi：固定 4 字符编码（4 位 base26），提示相同；
 * 固定长度确保基准数据没有前缀冲突，提示各不相同。
 */
export function makeSyntheticEntries(mode) {
  const entries = []
  for (let index = 0; index < 8192; index += 1) {
    const code = mode === 'pinyin' ? `p${base26(index, 5)}` : base26(index, 4)
    const hint = String.fromCodePoint(0x4e00 + index)
    entries.push([code, hint])
  }
  return entries
}

export function serializeEntries(entries) {
  return `${entries.map(([code, hint]) => `${code}\t${hint}`).join('\n')}\n`
}

export function makeValidWordlist(mode) {
  return serializeEntries(makeSyntheticEntries(mode))
}
