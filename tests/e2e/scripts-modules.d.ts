// 为 E2E 测试提供 scripts/ 下 ESM 模块的最小只读类型声明（不改动这些模块的运行实现）。
declare module '*/check-artifact.mjs' {
  export interface ArtifactCheckFailure {
    code: string
    message: string
  }
  export interface ArtifactCheckResult {
    ok: boolean
    result: string
    checks: { id: string; ok: boolean; message?: string }[]
    failures: ArtifactCheckFailure[]
    warnings: ArtifactCheckFailure[]
    report?: {
      result?: string | null
      sourceCommit?: string | null
      sourceClean?: boolean | null
      htmlSha256?: string | null
    } | null
  }
  export function checkArtifact(options?: {
    rootDir?: string
    distDir?: string
    reportPath?: string
    env?: NodeJS.ProcessEnv
  }): Promise<ArtifactCheckResult>
}

declare module '*/lib/csp.mjs' {
  export interface CspValidationResult {
    ok: boolean
    violations: { code: string; message: string }[]
    content: string
    directives: Map<string, string[]>
    scriptHashes: string[]
    styleHashes: string[]
  }
  export function buildCspContent(input: { scriptHashes: string[]; styleHashes: string[] }): string
  export function hashInlineText(text: string): string
  export function hashInlineTexts(texts: string[]): string[]
  export function validateCspContent(content: string): CspValidationResult
}
