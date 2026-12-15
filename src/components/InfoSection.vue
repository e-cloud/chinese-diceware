<script setup lang="ts">
import thirdPartyNotices from '../../THIRD_PARTY_NOTICES.md?raw'
</script>

<template>
  <div class="mt-8 space-y-6">
    <section
      aria-labelledby="usage-heading"
      class="rounded-card border border-slate-200 bg-white p-4 sm:p-5"
    >
      <h2 id="usage-heading" class="text-lg font-semibold text-slate-900">使用说明</h2>
      <ul class="mt-2 list-disc space-y-1 pl-5 text-sm leading-relaxed text-slate-700">
        <li>生成结果无法由本工具恢复。生成后请尽快记忆，并在安全环境建立离线应急备份。</li>
        <li>先随机抽取，再用画面或故事记忆，不能先编故事再选词。</li>
        <li>可以调整随机词语、数字、符号与分隔符，也可以点选预设；修改参数不会自动重新生成。</li>
      </ul>
    </section>

    <section
      aria-labelledby="boundary-heading"
      class="rounded-card border border-slate-200 bg-white p-4 sm:p-5"
    >
      <h2 id="boundary-heading" class="text-lg font-semibold text-slate-900">安全边界</h2>
      <ul class="mt-2 list-disc space-y-1 pl-5 text-sm leading-relaxed text-slate-700">
        <li>本工具不联网、不保存任何内容；刷新页面即恢复默认参数，已生成的结果会丢失。</li>
        <li>
          剪贴板历史与跨设备同步可能记录秘密。复制、清除或到期都不能保证撤销已经写入系统剪贴板的内容。
        </li>
        <li>
          清除只移除当前界面与内存中的引用；JavaScript
          字符串、浏览器进程内存、交换文件或截图都无法保证彻底擦除。
        </li>
        <li>对已经使用的 OnePass 账户，更换主密码意味着需要重新迁移网站密码。</li>
        <li>
          反复重新生成并挑选“更好记”的结果会改变随机分布。本工具不设生成次数上限，但请知悉这一点。
        </li>
      </ul>
    </section>

    <section
      aria-labelledby="memory-heading"
      class="rounded-card border border-slate-200 bg-white p-4 sm:p-5"
    >
      <h2 id="memory-heading" class="text-lg font-semibold text-slate-900">记忆说明</h2>
      <ul class="mt-2 list-disc space-y-1 pl-5 text-sm leading-relaxed text-slate-700">
        <li>实际密码是拼音或五笔编码组成的 ASCII 字符串，不是汉字。</li>
        <li>“拼音编码”不保证等同自然全拼或输入法结果；请以界面显示的编码为准。</li>
        <li>词卡按原始抽取顺序展示；数字与符号后缀单独列出，不改写词表中的编码与提示。</li>
      </ul>
    </section>

    <section
      aria-labelledby="about-heading"
      class="rounded-card border border-slate-200 bg-white p-4 sm:p-5"
    >
      <h2 id="about-heading" class="text-lg font-semibold text-slate-900">关于及署名</h2>
      <ul class="mt-2 list-disc space-y-1 pl-5 text-sm leading-relaxed text-slate-700">
        <li>
          上游词表来自 cfbao/chinese-diceware 的固定 commit
          <code class="break-all rounded bg-slate-100 px-1 py-0.5 font-mono text-xs">
            5a37230adedf91453d8f255e7826415b034b8562
          </code>
          中的 pinyin8k.wordlist 与 wubi8k.wordlist 两份 8k 词表，两份词表按 CC BY 4.0 发布。
        </li>
        <li>
          词表转换方式：把两份原始文件按 UTF-8 解码后，以原始行序将 TAB
          分隔的两列原文（编码与提示）转换为 [code, word] JSON 条目并内嵌到
          HTML，不排序、不重排、不去重、不改写。
        </li>
        <li>本项目自有代码采用 MIT 许可；词表内容不属于自有 MIT 数据。</li>
        <li>
          上游程序源码按 GPL-3.0 发布。本项目未复用其 C++/Qt 程序代码，仅归档上游 LICENSE 与 README
          用于来源审查，不将其混入构建产物。
        </li>
        <li>
          随单文件 HTML 分发的 Vue 3.5.47 与 Tailwind CSS 4.3.5 的版权声明和完整 MIT
          许可文本，以及本项目自有代码的许可声明，见下方可展开的第三方许可与署名全文。
        </li>
      </ul>

      <p class="mt-3 text-sm text-slate-700">以下链接将在新窗口打开外部网站：</p>
      <ul class="mt-1 list-disc space-y-1 pl-5 text-sm">
        <li>
          <a
            href="https://github.com/cfbao/chinese-diceware"
            target="_blank"
            rel="noopener noreferrer"
            class="break-all text-brand-700 underline hover:text-brand-800"
          >
            上游词表仓库：cfbao/chinese-diceware
          </a>
        </li>
        <li>
          <a
            href="https://github.com/cfbao/chinese-diceware/tree/5a37230adedf91453d8f255e7826415b034b8562"
            target="_blank"
            rel="noopener noreferrer"
            class="break-all text-brand-700 underline hover:text-brand-800"
          >
            固定 commit：5a37230adedf91453d8f255e7826415b034b8562
          </a>
        </li>
        <li>
          <a
            href="https://creativecommons.org/licenses/by/4.0/"
            target="_blank"
            rel="noopener noreferrer"
            class="break-all text-brand-700 underline hover:text-brand-800"
          >
            CC BY 4.0 许可说明
          </a>
        </li>
        <li>
          <a
            href="https://www.gnu.org/licenses/gpl-3.0.html"
            target="_blank"
            rel="noopener noreferrer"
            class="break-all text-brand-700 underline hover:text-brand-800"
          >
            GNU GPL-3.0 许可说明（上游程序源码，未复用）
          </a>
        </li>
      </ul>

      <details class="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
        <summary class="cursor-pointer text-sm font-medium text-slate-800">
          第三方许可与署名全文（THIRD_PARTY_NOTICES.md）
        </summary>
        <pre
          class="mt-2 max-h-96 overflow-auto whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-slate-700"
          >{{ thirdPartyNotices }}</pre>
      </details>
    </section>
  </div>
</template>
