// 安装包里必须有、不许有的东西。来源：docs/prototype/bet5-packaging/spec.md §5
export const REQUIRED_ENTRIES = [
  '/out/main/index.js',
  '/out/preload/index.js',
  '/out/renderer/index.html',
  '/package.json'
]

export const FORBIDDEN_PREFIXES = ['/docs/', '/spikes/', '/tests/', '/.pm-wiki/', '/scripts/']

/** 依赖包自带 README 之类，不算违规，所以这几条只管 node_modules 之外 */
const FORBIDDEN_OUTSIDE_NODE_MODULES = ['.md', '.test.ts']

/** 任何位置都不许有：书是用户的，样本是有版权的书 */
const FORBIDDEN_ANYWHERE = ['.epub']

/** PRD 的安装包体积目标，只用来提醒，不判失败 */
export const SIZE_LIMIT_BYTES = 150 * 1024 * 1024

/**
 * @param {string[]} lines asar 里的路径，统一成正斜杠、以 / 开头、目录不带尾斜杠
 * @returns {string[]} 错误说明；空数组 = 通过
 */
export function checkPackageListing(lines) {
  const errors = []
  for (const entry of REQUIRED_ENTRIES) {
    if (!lines.includes(entry)) errors.push(`缺少 ${entry}`)
  }

  const dirCounts = new Map()
  for (const line of lines) {
    const dir = FORBIDDEN_PREFIXES.find((p) => line === p.slice(0, -1) || line.startsWith(p))
    if (dir) {
      const inside = line.startsWith(dir) ? 1 : 0
      dirCounts.set(dir, (dirCounts.get(dir) ?? 0) + inside)
      continue
    }
    const inNodeModules = line.startsWith('/node_modules/')
    const suffixes = inNodeModules
      ? FORBIDDEN_ANYWHERE
      : [...FORBIDDEN_ANYWHERE, ...FORBIDDEN_OUTSIDE_NODE_MODULES]
    const suffix = suffixes.find((s) => line.endsWith(s))
    if (suffix) errors.push(`不该进包的文件：${line}（${suffix}）`)
  }
  for (const [dir, count] of dirCounts) errors.push(`不该进包的目录：${dir}（${count} 项）`)
  return errors
}
