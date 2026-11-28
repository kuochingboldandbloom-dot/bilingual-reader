export const MAX_PARA_LEN = 700
/**
 * 单句本身超过 maxLen、又找不到分句标点时的硬上限。
 * 超过它才允许在空格处硬切——为的是别让一次请求长到超时，不是为了凑 700。正常英文散文到不了这里。
 */
export const HARD_MAX_PARA_LEN = 2000

const squash = (s: string): string => s.replace(/\s+/g, ' ').trim()

/** 分句边界：分号、破折号、冒号（后面得跟空白，避开 10:30 这类） */
const CLAUSE = /;|—|–|:\s/g
/** 切口离两头至少这么远，免得切出几个字的碎片 */
const MIN_EDGE = 40

/**
 * 最靠近中间的分句切口；没有 → -1。
 * 切口不吞掉任何非空白字符：标点后面是空白 → 切在空白之前；破折号紧贴下一个词（伍尔芙的 "—who"）→ 切在破折号之前。
 */
function clauseCut(piece: string): number {
  const mid = piece.length / 2
  let best = -1
  for (const m of piece.matchAll(CLAUSE)) {
    const after = m.index + m[0].length
    // 标点自己带着空白，或后面紧跟空白 → 切在空白之前；否则（"—who"）切在标点之前
    const glued = !/\s$/.test(m[0]) && !/\s/.test(piece[after] ?? '')
    const pos = glued ? m.index : after
    if (pos < MIN_EDGE || piece.length - pos < MIN_EDGE) continue
    if (best === -1 || Math.abs(pos - mid) < Math.abs(best - mid)) best = pos
  }
  return best
}

/**
 * 把超过 maxLen 的段落在句边界处切开。
 * 关键性质：不跳过任何字符。匹配是惰性的，每个片段要么停在"句末标点 + 闭合引号/括号 + 空白"，
 * 要么一直到文本末尾，所以不会像排除型字符类那样遇到 ")" "”" 就把整句吞掉。
 *
 * 单句本身超长（伍尔芙式的长句）：先在分句标点处切，取最靠近中间的那个；没有就整句保留，
 * 绝不在句子中间的空格处硬切——那是把一句话拦腰斩断，译文和原文都对不上。
 */
export function splitLong(
  text: string,
  maxLen: number = MAX_PARA_LEN,
  hardMaxLen: number = HARD_MAX_PARA_LEN
): string[] {
  const hardMax = Math.max(hardMaxLen, maxLen)
  if (text.length <= maxLen) return [text]

  // 句末 = 句末标点 (+ 闭合引号/括号) + 空白，且空白后不是小写字母："? she asked" "Mr. Ramsay" 都不是句末
  const sentences = text.match(/.+?(?:[.!?…]+[”"’)\]]*(?=\s(?![a-z])|$)|$)/gs) ?? [text]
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

  // 单句本身超长（意识流 / 对话密集）→ 分句标点处切；都没有就整句保留
  const hard = (piece: string): string[] => {
    if (piece.length <= maxLen) return [piece]
    const cut = clauseCut(piece)
    if (cut > 0) return [...hard(squash(piece.slice(0, cut))), ...hard(squash(piece.slice(cut)))]
    if (piece.length <= hardMax) return [piece]
    // 最后的兜底：在中间最近的空格处硬切
    const space = piece.lastIndexOf(' ', Math.floor(piece.length / 2))
    return space > 0 ? [piece.slice(0, space), ...hard(piece.slice(space + 1))] : [piece]
  }
  return out.flatMap(hard)
}
