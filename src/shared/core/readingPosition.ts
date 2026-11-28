/**
 * 当前段落 = 第一个还没完全滚出滚动容器顶部的段。
 * @param edges edges[i] = 第 i 段底边相对容器顶边的偏移（已滚出去的是负数或 0）
 * @returns 段号；都滚出去了（底部回弹区）返回最后一段；空数组返回 0
 */
export function topVisible(edges: number[]): number {
  if (!edges.length) return 0
  const i = edges.findIndex((e) => e > 0)
  return i === -1 ? edges.length - 1 : i
}
