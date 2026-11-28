import { describe, it, expect } from 'vitest'
import { checkPackageListing, REQUIRED_ENTRIES } from './package-rules.mjs'

// asar 列出来的路径：正斜杠、以 / 开头、目录不带尾斜杠
const OK = [
  '/out',
  ...REQUIRED_ENTRIES,
  '/node_modules',
  '/node_modules/fflate/package.json',
  '/node_modules/fflate/README.md'
]

describe('checkPackageListing', () => {
  it('只有该有的 → 通过', () => {
    expect(checkPackageListing(OK)).toEqual([])
  })

  it('缺了渲染层 → 报缺哪一项', () => {
    const lines = OK.filter((l) => l !== '/out/renderer/index.html')
    expect(checkPackageListing(lines)).toEqual(['缺少 /out/renderer/index.html'])
  })

  it('依赖包自带的 README.md 不算违规', () => {
    expect(checkPackageListing(OK)).toEqual([])
    expect(checkPackageListing([...OK, '/node_modules/foo/docs/README.md'])).toEqual([])
  })

  it('混进仓库目录 → 按目录计数；epub 放哪都点名', () => {
    const lines = [...OK, '/spikes', '/spikes/lib/epub.mjs', '/out/lighthouse.epub']
    expect(checkPackageListing(lines)).toEqual([
      '不该进包的文件：/out/lighthouse.epub（.epub）',
      '不该进包的目录：/spikes/（1 项）'
    ])
  })

  it('仓库自己的文档和测试不许进包', () => {
    const lines = [...OK, '/README.md', '/src/main/appPaths.test.ts']
    expect(checkPackageListing(lines)).toEqual([
      '不该进包的文件：/README.md（.md）',
      '不该进包的文件：/src/main/appPaths.test.ts（.test.ts）'
    ])
  })

  it('目录本身那一项（不带尾斜杠）也算违规，但不重复计数', () => {
    expect(checkPackageListing([...OK, '/docs'])).toEqual(['不该进包的目录：/docs/（0 项）'])
  })
})
