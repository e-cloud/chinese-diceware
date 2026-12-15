// 核心类型定义：仅描述纯数据与依赖边界，不引入 Vue 或 DOM 组件。

/** 编码模式（词表来源）。 */
export type Mode = 'pinyin' | 'wubi'

/** 词间分隔符标识。 */
export type Separator = 'none' | 'dash' | 'space'

/** 五字段的生成配置。 */
export interface PassphraseConfig {
  mode: Mode
  wordCount: number
  digitCount: number
  symbolCount: number
  separator: Separator
}

/** 单个词条：`[编码, 汉字提示]`，保持词表原始顺序。 */
export type WordEntry = readonly [code: string, word: string]

/** 通过运行期轻量结构检查后的只读词表。 */
export interface VerifiedWordlist {
  readonly mode: Mode
  readonly entries: readonly WordEntry[]
  readonly minCodeLength: number
  readonly maxCodeLength: number
}

/** 两份词表按模式组织。 */
export type VerifiedWordlists = Readonly<Record<Mode, VerifiedWordlist>>

/** 生成时唯一允许的随机源形状：由调用方注入，生产由 `globalThis.crypto` 提供。 */
export type RandomSource = Pick<Crypto, 'getRandomValues'>

/** 一次生成结果的完整快照。 */
export interface GeneratedPassphrase {
  readonly config: PassphraseConfig
  readonly selected: readonly WordEntry[]
  readonly digits: string
  readonly symbols: string
  readonly password: string
  readonly entropyBits: number
  readonly length: number
}

/** 预设标识，与 `PRESETS` 中的条目一一对应。 */
export type PresetId = 'balanced' | 'words' | 'enhanced' | '128-plus'

/** 预设定义：只包含名称与三个数量，不包含模式与分隔符。 */
export interface PresetDefinition {
  readonly id: PresetId
  readonly label: string
  readonly wordCount: number
  readonly digitCount: number
  readonly symbolCount: number
}

/** 生成前的长度估算范围。 */
export interface LengthRange {
  readonly min: number
  readonly max: number
}
