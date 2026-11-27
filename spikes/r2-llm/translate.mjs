// Spike R2：LLM 输出稳定性 —— JSON 合法率 / 段落 1:1 / 注释占比 / 延迟 / 费用
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { extractChapters } from '../lib/epub.mjs';
import { loadEnv, translateOne, parseResult, pool, pct, SPIKES_DIR, PROMPTS } from '../lib/llm.mjs';

const VER = process.argv[2] || 'v2';
const env = loadEnv();
if (!env?.DEEPSEEK_API_KEY || env.DEEPSEEK_API_KEY.startsWith('sk-在这里')) { console.error('未找到 spikes/.env 或 key 未填入：请复制 .env.example 为 .env 并填入 DEEPSEEK_API_KEY'); process.exit(1); }

const FIX = join(SPIKES_DIR, 'fixtures');
const SETS = [
  { file: 'huckfinn.epub', chapter: 'Chapter I', take: 9 },
  { file: 'oldman.epub', chapter: /全文|The Old Man/, take: 14 },
  { file: 'lighthouse.epub', chapter: 'Chapter 1', take: 14 },
];
const tasks = [];
for (const s of SETS) {
  const book = extractChapters(join(FIX, s.file));
  const ch = book.chapters.find((c) => typeof s.chapter === 'string' ? c.title === s.chapter : s.chapter.test(c.title));
  if (!ch) { console.error(`找不到章节 ${s.chapter} in ${s.file}`); continue; }
  ch.paragraphs.slice(0, s.take).forEach((text, i) => tasks.push({ book: book.title, chapter: ch.title, prevTail: ch.paragraphs[i - 1]?.slice(-200), text }));
}
console.log(`样本 ${tasks.length} 段，并发 2，模型 ${env.DEEPSEEK_MODEL || 'deepseek-flash'}，提示词 ${VER}`);
const t0 = Date.now();
const results = await pool(tasks, 2, async (t) => ({ ...t, ...(await translateOne(env, t, { system: PROMPTS[VER] }).catch((e) => ({ ok: false, latencyMs: 0, error: String(e) }))) }));
const wall = Date.now() - t0;

const rows = results.map((r) => {
  const parsed = r.ok ? parseResult(r.raw) : { jsonOk: false, translation: '', notes: [], fallback: true };
  const enWords = r.text.split(/\s+/).length;
  return { book: r.book, chapter: r.chapter, en: r.text, enWords, ok: r.ok, status: r.status, error: r.error, latencyMs: r.latencyMs, usage: r.usage, raw: r.raw, ...parsed, zhChars: parsed.translation.length, breaks: (parsed.translation.match(/\n\s*\n/g) || []).length };
});
const okRows = rows.filter((r) => r.ok);
const jsonStrict = rows.filter((r) => r.jsonOk).length;
const oneToOne = rows.filter((r) => r.ok && r.translation && r.breaks === 0).length;
const withNotes = rows.filter((r) => r.notes.length > 0).length;
const terms = rows.flatMap((r) => r.notes.map((n) => (n.term || '').toLowerCase()));
const dupTerms = [...new Set(terms.filter((t, i) => terms.indexOf(t) !== i))];
const perBook = [...new Set(rows.map((r) => r.book))].map((b) => { const rs = rows.filter((r) => r.book === b); return `${b.slice(0, 14)} ${Math.round((rs.filter((r) => r.notes.length).length / rs.length) * 100)}%`; });
const lat = okRows.map((r) => r.latencyMs);
const tin = okRows.reduce((a, r) => a + (r.usage?.prompt_tokens || 0), 0), tout = okRows.reduce((a, r) => a + (r.usage?.completion_tokens || 0), 0);
const costPeak = (tin / 1e6) * 2 + (tout / 1e6) * 8, costOff = (tin / 1e6) * 1 + (tout / 1e6) * 4;
const ratio = okRows.length ? okRows.reduce((a, r) => a + r.zhChars / r.enWords, 0) / okRows.length : 0;

let md = `# Spike R2 报告 · LLM 输出稳定性（${new Date().toISOString().slice(0, 10)}）\n\n模型：${results[0]?.model || env.DEEPSEEK_MODEL}　样本：${rows.length} 段（3 本各取一章开头）　并发：2　thinking：关闭　temperature：0.3\n\n`;
md += `| 指标 | 结果 | 目标 | 判定 |\n|---|---|---|---|\n`;
md += `| 请求成功率 | ${okRows.length}/${rows.length} | 100% | ${okRows.length === rows.length ? '✅' : '❌'} |\n`;
md += `| 严格 JSON 合法率 | ${jsonStrict}/${rows.length} | ≥ 97% | ${jsonStrict / rows.length >= 0.97 ? '✅' : '⚠️ 需兜底解析'} |\n`;
md += `| 段落 1:1（有译文且未拆段） | ${oneToOne}/${rows.length} | 100% | ${oneToOne === rows.length ? '✅' : '❌'} |\n`;
md += `| 带注释的段落占比 | ${Math.round((withNotes / rows.length) * 100)}%（分书：${perBook.join('；')}） | 20–40% | ${withNotes / rows.length >= 0.2 && withNotes / rows.length <= 0.4 ? '✅' : '⚠️ 人工看样本判断是否过度/不足'} |\n`;
md += `| 注释总数 / 均每段 | ${rows.reduce((a, r) => a + r.notes.length, 0)} / ${(rows.reduce((a, r) => a + r.notes.length, 0) / rows.length).toFixed(2)} | — | 跨段重复词：${dupTerms.length ? dupTerms.join('、') : '无'} |\n`;
md += `| 单段延迟 p50 / p90 | ${pct(lat, 0.5)}ms / ${pct(lat, 0.9)}ms | p50 ≤ 5000ms | ${pct(lat, 0.5) <= 5000 ? '✅' : '❌'} |\n`;
md += `| 吞吐（并发 2） | ${(rows.length / (wall / 60000)).toFixed(1)} 段/分钟 | — | — |\n`;
md += `| 中文字数 / 英文词 均值 | ${ratio.toFixed(2)} | 1.5–2.2 | ${ratio >= 1.5 && ratio <= 2.2 ? '✅' : '⚠️ 可能漏译或增译'} |\n`;
md += `| tokens 入/出 | ${tin} / ${tout} | — | — |\n`;
md += `| 本批费用（高峰/空闲） | ¥${costPeak.toFixed(4)} / ¥${costOff.toFixed(4)} | — | — |\n`;
md += `| 推算每千词费用（高峰） | ¥${okRows.length ? ((costPeak / okRows.reduce((a, r) => a + r.enWords, 0)) * 1000).toFixed(3) : 0} | — | 一章 1 万词 ≈ ¥${okRows.length ? ((costPeak / okRows.reduce((a, r) => a + r.enWords, 0)) * 10000).toFixed(2) : 0} |\n\n`;
if (rows.some((r) => !r.ok)) { md += `## 失败请求\n\n` + rows.filter((r) => !r.ok).map((r) => `- [${r.status}] ${r.error}`).join('\n') + `\n\n`; }
md += `## 逐段样本（人工评审通顺度与注释质量）\n\n`;
rows.forEach((r, i) => {
  md += `### ${i + 1}. ${r.book.slice(0, 28)} · ${r.chapter} · ${r.latencyMs}ms${r.jsonOk ? '' : ' · 非严格JSON'}\n\n**EN** ${r.en.slice(0, 500)}${r.en.length > 500 ? '…' : ''}\n\n**ZH** ${r.translation.replace(/\n/g, ' ')}\n\n`;
  md += r.notes.length ? r.notes.map((n) => `- 📌 **${n.term}**：${n.note}`).join('\n') + '\n\n' : `（无注释）\n\n`;
});
mkdirSync(join(SPIKES_DIR, 'r2-llm', 'out'), { recursive: true });
writeFileSync(join(SPIKES_DIR, 'r2-llm', 'out', `r2-samples-${VER}.json`), JSON.stringify(rows, null, 2));
writeFileSync(join(SPIKES_DIR, 'r2-llm', 'out', `r2-report-${VER}.md`), md);
console.log(md.split('## 逐段样本')[0]);
console.log('→', join(SPIKES_DIR, 'r2-llm', 'out', `r2-report-${VER}.md`));
