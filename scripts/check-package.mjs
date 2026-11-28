// 打包后跑：npm run verify:package。核对安装包里只有运行要的东西。来源：docs/prototype/bet5-packaging/spec.md §5
import { readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { listPackage } from '@electron/asar'
import { checkPackageListing, SIZE_LIMIT_BYTES } from './package-rules.mjs'

const unpackedDir = 'dist/win-unpacked'
const asarPath = join(unpackedDir, 'resources', 'app.asar')
const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`

const problems = []

// asar 列出来的路径在 Windows 上是反斜杠，先统一成正斜杠再交给规则
const listing = listPackage(asarPath).map((p) => p.split('\\').join('/'))
problems.push(...checkPackageListing(listing))
console.log(`app.asar：${listing.length} 项，${mb(statSync(asarPath).size)}`)

const installer = readdirSync('dist').find((name) => name.endsWith('-setup.exe'))
if (!installer) {
  problems.push('dist 里找不到安装包（*-setup.exe）——先跑 npm run build:win')
} else {
  const size = statSync(join('dist', installer)).size
  const limitMb = SIZE_LIMIT_BYTES / 1024 / 1024
  console.log(`安装包：${installer}，${mb(size)}（PRD 目标 ≤ ${limitMb} MB）`)
  if (size > SIZE_LIMIT_BYTES) {
    console.log(`超过 PRD 的 ${limitMb} MB 目标：不判失败，但要在 log 里如实记录`)
  }
}

console.log('\n包内文件（node_modules 除外）：')
for (const line of listing.filter((l) => !l.startsWith('/node_modules'))) console.log(`  ${line}`)

if (problems.length) {
  console.error(`\n未通过：${problems.length} 项\n${problems.join('\n')}`)
  process.exit(1)
}
console.log('\nverify:package ok')
