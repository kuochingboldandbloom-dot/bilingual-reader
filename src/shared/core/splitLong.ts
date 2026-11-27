export const MAX_PARA_LEN = 700

const squash = (s: string): string => s.replace(/\s+/g, ' ').trim()

/**
 * 把超过 maxLen 的段落在句边界处切开。
 * 关键性质：不跳过任何字符。匹配是惰性的，每个片段要么停在"句末标点 + 闭合引号/括号 + 空白"，
 * 要么一直到文本末尾，所以不会像排除型字符类那样遇到 ")" "”" 就把整句吞掉。
 */
export function splitLong(text: string, maxLen: number = MAX_PARA_LEN): string[] {
  if (text.length <= maxLen) return [text]

  const sentences = text.match(/.+?(?:[.!?…]+[”"’)\]]*(?=\s|$)|$)/gs) ?? [text]
  if (squash(sentences.join(' ')) !== squash(text)) {
    // 兜底：宁可切断句子也不能丢字
    const out: string[] = []
    for (let i = 0; i < text.length; i += maxLen) out.push(squash(text.slice(i, i + maxLen)))
    return out
  }

  const out: string[] = []
  let cur = ''
  for (const s of sentences) {
    const t = squash(s)
    if (!t) continue
    if (cur && cur.length + 1 + t.length > maxLen) {
      out.push(cur)
      cur = t
    } else {
      cur = cur ? `${cur} ${t}` : t
    }
  }
  if (cur) out.push(cur)

  // 单句本身超长（意识流 / 对话密集）→ 在中间最近的空格处硬切
  const hard = (piece: string): string[] => {
    if (piece.length <= maxLen) return [piece]
    const cut = piece.lastIndexOf(' ', Math.floor(piece.length / 2))
    return cut > 0 ? [piece.slice(0, cut), ...hard(piece.slice(cut + 1))] : [piece]
  }
  return out.flatMap(hard)
}
