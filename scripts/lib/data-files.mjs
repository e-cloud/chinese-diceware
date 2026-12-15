/**
 * 数据脚本共用的文件系统辅助：工作区路径约束、读取期望清单/原始文件、事务式落盘。
 *
 * 所有路径操作都限制在调用方传入的 rootDir 内；事务暂存目录位于工作区内的
 * `.build/data-tmp/`，避免在工作区外留下临时文件。
 */
import { lstat, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import {
  EXPECTED_MANIFEST_PATH,
  WordlistValidationError,
  decodeUtf8Strict,
  validateExpectedManifest,
} from './wordlists.mjs'

export const DEFAULT_TEMP_ROOT = '.build/data-tmp'

function assertRelativeWorkspacePath(relativePath, label) {
  if (
    typeof relativePath !== 'string' ||
    relativePath.length === 0 ||
    relativePath.includes('\\') ||
    relativePath.includes('\0') ||
    isAbsolute(relativePath) ||
    /^[A-Za-z]:/.test(relativePath)
  ) {
    throw new Error(`${label}: 必须是工作区内的相对 POSIX 路径，实际为 ${String(relativePath)}`)
  }
  const segments = relativePath.split('/')
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
    throw new Error(`${label}: 路径含非法路径段，实际为 ${relativePath}`)
  }
}

/** 将工作区相对路径解析为绝对路径，并验证结果仍位于 rootDir 内。 */
export function resolveWorkspacePath(rootDir, relativePath, label = relativePath) {
  assertRelativeWorkspacePath(relativePath, label)
  const root = resolve(rootDir)
  const target = resolve(root, relativePath)
  const relativeToRoot = relative(root, target)
  if (
    relativeToRoot === '' ||
    relativeToRoot === '..' ||
    relativeToRoot.startsWith(`..${sep}`) ||
    isAbsolute(relativeToRoot)
  ) {
    throw new Error(`${label}: 路径越出工作区根目录：${relativePath}`)
  }
  return target
}

/** 读取并校验 `data/expected-sha256.json`；返回原始字节供派生哈希使用。 */
export async function readExpectedManifest(rootDir) {
  const manifestPath = resolveWorkspacePath(rootDir, EXPECTED_MANIFEST_PATH, '期望清单路径')
  let manifestBytes
  try {
    manifestBytes = await readFile(manifestPath)
  } catch (error) {
    throw new Error(
      `读取期望清单失败：${EXPECTED_MANIFEST_PATH}（${error.code ?? error.message}）`,
      {
        cause: error,
      },
    )
  }

  let manifest
  try {
    const text = decodeUtf8Strict(manifestBytes, EXPECTED_MANIFEST_PATH)
    manifest = JSON.parse(text)
  } catch (error) {
    if (error instanceof WordlistValidationError) throw error
    throw new Error(`期望清单不是合法 JSON：${EXPECTED_MANIFEST_PATH}（${error.message}）`, {
      cause: error,
    })
  }
  validateExpectedManifest(manifest)
  return { manifest, manifestBytes, manifestPath }
}

/** 按期望清单读取所有原始文件字节；缺失或不可读时带路径失败。 */
export async function readExpectedSourceFiles(rootDir, manifest) {
  const files = {}
  for (const file of manifest.files) {
    const absolutePath = resolveWorkspacePath(rootDir, file.path, file.path)
    try {
      files[file.id] = await readFile(absolutePath)
    } catch (error) {
      throw new Error(`读取原始文件失败：${file.path}（${error.code ?? error.message}）`, {
        cause: error,
      })
    }
  }
  return files
}

/**
 * 多文件事务式落盘。
 *
 * 1. 先将全部新内容写入工作区内暂存目录（不触碰任何既有目标）；
 * 2. 预检所有目标：已存在时必须是普通文件，否则拒绝覆盖；
 * 3. 将既有目标移动到备份区，再逐个 rename 暂存文件到目标路径；
 * 4. 任一步失败：移除已落盘的新文件并将备份恢复原位；无法完全回滚时保留暂存区并报错；
 * 5. 全部成功后清理暂存目录。不会跨工作区写文件。
 */
export async function replaceFilesTransactionally({
  rootDir,
  files,
  tempRoot = DEFAULT_TEMP_ROOT,
}) {
  if (!Array.isArray(files) || files.length === 0) {
    throw new Error('事务落盘需要至少一个目标文件')
  }
  const root = resolve(rootDir)
  const tempBase = resolveWorkspacePath(root, tempRoot, '临时目录')
  const targets = files.map((file, index) => {
    if (!file || typeof file.path !== 'string') {
      throw new Error(`files[${index}] 缺少 path`)
    }
    if (!(file.bytes instanceof Uint8Array)) {
      throw new Error(`files[${index}]（${file.path}）缺少 Uint8Array 字节`)
    }
    return {
      relativePath: file.path,
      absolutePath: resolveWorkspacePath(root, file.path, `files[${index}].path`),
      bytes: file.bytes,
    }
  })

  const seenAbsolutePaths = new Set()
  for (const target of targets) {
    if (seenAbsolutePaths.has(target.absolutePath)) {
      throw new Error(`事务落盘目标路径重复：${target.relativePath}`)
    }
    seenAbsolutePaths.add(target.absolutePath)
  }

  await mkdir(tempBase, { recursive: true })
  const stagingDir = await mkdtemp(join(tempBase, 'txn-'))
  const stagedDir = join(stagingDir, 'staged')
  const backupDir = join(stagingDir, 'backup')
  const backups = []
  const placed = []

  const cleanupStaging = async () => {
    try {
      await rm(stagingDir, { recursive: true, force: true })
    } catch {
      // 暂存清理失败不应掩盖已提交结果或原始错误；目录位于忽略的临时区。
    }
  }

  try {
    await mkdir(stagedDir, { recursive: true })
    await mkdir(backupDir, { recursive: true })
    for (const [index, target] of targets.entries()) {
      await writeFile(join(stagedDir, `${index}.bin`), target.bytes)
    }

    // 预检阶段只读，不触碰任何目标。
    for (const target of targets) {
      try {
        const info = await lstat(target.absolutePath)
        if (!info.isFile()) {
          throw new Error(`目标路径不是普通文件，拒绝覆盖：${target.relativePath}`)
        }
      } catch (error) {
        if (error.code !== 'ENOENT') throw error
      }
    }

    for (const target of targets) {
      await mkdir(dirname(target.absolutePath), { recursive: true })
    }

    for (const [index, target] of targets.entries()) {
      let exists = true
      try {
        await lstat(target.absolutePath)
      } catch (error) {
        if (error.code === 'ENOENT') {
          exists = false
        } else {
          throw error
        }
      }
      if (!exists) continue
      const backupPath = join(backupDir, `${index}.bak`)
      await rename(target.absolutePath, backupPath)
      backups.push({ target, backupPath })
    }

    for (const [index, target] of targets.entries()) {
      await rename(join(stagedDir, `${index}.bin`), target.absolutePath)
      placed.push(target)
    }

    await cleanupStaging()
    return { written: targets.map((target) => target.relativePath) }
  } catch (error) {
    const rollbackErrors = []
    for (const target of [...placed].reverse()) {
      try {
        await rm(target.absolutePath, { force: true })
      } catch (rollbackError) {
        rollbackErrors.push(`移除新文件 ${target.relativePath} 失败：${rollbackError.message}`)
      }
    }
    for (const backup of [...backups].reverse()) {
      try {
        await rename(backup.backupPath, backup.target.absolutePath)
      } catch (rollbackError) {
        rollbackErrors.push(`恢复 ${backup.target.relativePath} 失败：${rollbackError.message}`)
      }
    }
    if (rollbackErrors.length === 0) {
      await cleanupStaging()
      throw error
    }
    throw new Error(
      `事务落盘失败且回滚未完全成功，请人工检查：${error.message}；${rollbackErrors.join('；')}；暂存目录保留在 ${stagingDir}`,
      { cause: error },
    )
  }
}
