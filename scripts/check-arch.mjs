// 依赖方向 + 色值规范检查。规则来源：docs/prototype/bet1-ugly-version/spec.md §1、§6.3
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const files = []
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p)
    else if (/\.(ts|vue|css)$/.test(p) && !p.endsWith('.test.ts')) files.push(p)
  }
}
walk('src')

const problems = []
const norm = (p) => p.replace(/\\/g, '/')
for (const file of files) {
  const src = readFileSync(file, 'utf8')
  const p = norm(file)
  if (
    p.startsWith('src/renderer/') &&
    !p.includes('/renderer/src/api/') &&
    /window\.api\./.test(src)
  ) {
    problems.push(`${p}: 只有 renderer/src/api/ 可以访问 window.api`)
  }
  if (p.startsWith('src/renderer/') && /from ['"](electron|src\/(main|preload))/.test(src)) {
    problems.push(`${p}: renderer 不能 import electron / main / preload`)
  }
  if (p.startsWith('src/main/') && /from ['"][^'"]*renderer\//.test(src)) {
    problems.push(`${p}: main 不能 import renderer`)
  }
  if (
    p.startsWith('src/shared/') &&
    (/from ['"](electron|fs|path|os|node:[a-z]+)['"]/.test(src) ||
      /\bwindow\.|\bdocument\./.test(src))
  ) {
    problems.push(`${p}: shared 不能依赖 Electron / Node / 浏览器 API`)
  }
  const styleOnly = p.endsWith('.vue') ? src.replace(/<script[\s\S]*?<\/script>/g, '') : src
  if (
    (p.endsWith('.vue') || (p.endsWith('.css') && !p.endsWith('tokens.css'))) &&
    /#[0-9a-fA-F]{3,8}\b/.test(styleOnly)
  ) {
    problems.push(`${p}: 不能写色值，颜色只能用 var(--xxx)；色值只允许出现在 tokens.css`)
  }
}

if (problems.length) {
  console.error(problems.join('\n'))
  process.exit(1)
}
console.log(`lint:arch ok (${files.length} files)`)
