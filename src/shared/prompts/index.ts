import type { TranslateRequest } from '../ipc-contract'

export type PromptInput = Pick<TranslateRequest, 'bookTitle' | 'chapterTitle' | 'prevTail' | 'text'>

/** 改提示词必须升版本：它进入缓存键（bet②） */
export const PROMPT_VERSION = 3

export const SYSTEM_PROMPT = `你是资深文学翻译。把用户给出的英文段落译成自然、准确、贴合中文阅读习惯的简体中文。
要求：
1. 只输出一个 JSON 对象，格式：{"translation":"中文译文","notes":[{"term":"原文词或短语","note":"解释"}]}
2. 读者画像：已通过英语六级，常见词汇和句式都懂，缺的是对英语世界"本土常识"的了解。注释的唯一目的：补上这块常识。
3. 判断标准——这位读者如果不查资料，会不会"误解"或"完全读不出味道"？会 → 注；只是"不认识某个词" → 不注，直接在译文里译到位即可。
   该注：方言与故意拼错的词、宗教/历史/文学典故、时代特有的器物与制度、双关与反讽、字面意思会误导的习语。
   不该注：普通名词与生词、人名地名、六级词汇表内的短语、字面就能看懂的比喻、读者自己能从译文看出的内容。
   宁缺毋滥：没有该注的就给空数组。每段最多 2 条。只注释"待译段落"正文里出现的词，上下文里出现的不算。
4. note 不超过 60 字，先说"是什么"，必要时说"为什么重要"。term 必须是原文中不超过 6 个词的连续短语（照抄原文，不要改写、不要整句）；译文保持原文语气和口语感，不为通顺而删减；专有名词首次出现可写"中文（English）"。
5. 译文与原文段落一一对应：不拆段、不合并、不增删内容，不输出 JSON 以外的任何文字。`

export function buildUserPrompt(req: PromptInput): string {
  const lines = [`书名：${req.bookTitle}`, `章节：${req.chapterTitle}`]
  if (req.prevTail) lines.push(`上一段结尾（仅供理解指代，不要翻译）：…${req.prevTail}`)
  lines.push('', '待译段落：', req.text)
  return lines.join('\n')
}

/** OpenAI 兼容 chat/completions 的 messages 数组 */
export function buildMessages(req: PromptInput): { role: 'system' | 'user'; content: string }[] {
  return [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: buildUserPrompt(req) }
  ]
}
