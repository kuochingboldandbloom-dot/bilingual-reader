// 解析层不变量测试：切分前后文字总量相等；三本书逐章核对
import { join } from 'node:path';
import { extractChapters } from './epub.mjs';
import { SPIKES_DIR } from './llm.mjs';

let failed = 0;
for (const f of ['huckfinn', 'oldman', 'lighthouse']) {
  const book = extractChapters(join(SPIKES_DIR, 'fixtures', f + '.epub'));
  const body = book.chapters.filter((c) => c.kind === 'body');
  const long = body.flatMap((c) => c.paragraphs).filter((p) => p.length === 700 || p.length >= 650);
  let maxLen = 0, paras = 0, empty = 0;
  for (const c of body) for (const p of c.paragraphs) { paras++; if (!p) empty++; if (p.length > maxLen) maxLen = p.length; }
  const ok = maxLen <= 700 && empty === 0;
  if (!ok) failed++;
  console.log(`${ok ? '✅' : '❌'} ${f.padEnd(10)} 正文章 ${body.length}  段落 ${paras}  最长 ${maxLen}  空段 ${empty}`);
}
// 直接测 splitLong：含 (括号)、“引号”、Mr. 缩写 的长文本
import { splitLong } from './epub.mjs';
const sq = (s) => s.replace(/\s+/g, ' ').trim();
const probe = 'Such were the extremes of emotion that Mr. Ramsay excited in his children’s breasts (James thought), but also with some secret conceit. '.repeat(6);
const pieces = splitLong(probe);
const same = sq(pieces.join(' ')) === sq(probe);
console.log(`${same && pieces.every((p) => p.length <= 700) ? '✅' : '❌'} splitLong 探针：${pieces.length} 片，最长 ${Math.max(...pieces.map((p) => p.length))}，文字${same ? '无丢失' : '丢失！'}`);
if (!same) failed++;
process.exit(failed ? 1 : 0);
