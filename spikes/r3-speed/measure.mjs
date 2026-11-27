// Spike R3：整章耗时 —— 并发 2 / 4 / 8 对比（延迟、吞吐、限流）
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { extractChapters } from '../lib/epub.mjs';
import { loadEnv, translateOne, pool, pct, SPIKES_DIR } from '../lib/llm.mjs';

const env = loadEnv();
if (!env?.DEEPSEEK_API_KEY || env.DEEPSEEK_API_KEY.startsWith('sk-在这里')) { console.error('未找到 spikes/.env 或 key 未填入'); process.exit(1); }
const CONC = (process.argv[2] || '2,4,8').split(',').map(Number);

const book = extractChapters(join(SPIKES_DIR, 'fixtures', 'huckfinn.epub'));
const ch2 = book.chapters.find((c) => c.title === 'Chapter II'), ch3 = book.chapters.find((c) => c.title === 'Chapter III');
const paras = [...ch2.paragraphs, ...ch3.paragraphs];
const tasks = paras.map((text, i) => ({ book: book.title, chapter: i < ch2.paragraphs.length ? ch2.title : ch3.title, prevTail: paras[i - 1]?.slice(-200), text }));
const words = tasks.reduce((a, t) => a + t.text.split(/\s+/).length, 0);
console.log(`样本：Huck Finn 第 II+III 章 ${tasks.length} 段 / ${words} 词；并发对比 ${CONC.join(' / ')}`);

const runs = [];
for (const c of CONC) {
  await new Promise((r) => setTimeout(r, 3000));
  const t0 = Date.now();
  const rs = await pool(tasks, c, async (t) => translateOne(env, t).catch((e) => ({ ok: false, latencyMs: 0, error: String(e) })));
  const wall = Date.now() - t0;
  const ok = rs.filter((r) => r.ok), lat = ok.map((r) => r.latencyMs);
  const tin = ok.reduce((a, r) => a + (r.usage?.prompt_tokens || 0), 0), tout = ok.reduce((a, r) => a + (r.usage?.completion_tokens || 0), 0);
  const row = { concurrency: c, total: rs.length, ok: ok.length, limited: rs.filter((r) => r.status === 429).length, failed: rs.length - ok.length, wallMs: wall, p50: pct(lat, 0.5), p90: pct(lat, 0.9), tin, tout, cost: (tin / 1e6) * 2 + (tout / 1e6) * 8 };
  runs.push(row);
  console.log(`并发 ${c}：${ok.length}/${rs.length} 成功，限流 ${row.limited}，整章 ${Math.round(wall / 1000)}s，p50 ${row.p50}ms，p90 ${row.p90}ms，¥${row.cost.toFixed(3)}`);
}

let md = `# Spike R3 报告 · 整章耗时（${new Date().toISOString().slice(0, 10)}）\n\n样本：Huck Finn 第 II+III 章，${tasks.length} 段 / ${words} 词　模型：${env.DEEPSEEK_MODEL || 'deepseek-flash'}\n\n| 并发 | 成功 | 限流(429) | 失败 | 整章耗时 | 单段 p50 | 单段 p90 | 费用(高峰) | 每章推算(43章同规模) |\n|---|---|---|---|---|---|---|---|---|\n`;
for (const r of runs) md += `| ${r.concurrency} | ${r.ok}/${r.total} | ${r.limited} | ${r.failed} | ${Math.round(r.wallMs / 1000)}s | ${r.p50}ms | ${r.p90}ms | ¥${r.cost.toFixed(3)} | — |\n`;
md += `\n判定标准（设计文档 §14）：并发 2 整章 ≤ 10 分钟；无限流。\n`;
mkdirSync(join(SPIKES_DIR, 'r3-speed', 'out'), { recursive: true });
writeFileSync(join(SPIKES_DIR, 'r3-speed', 'out', 'r3-report.md'), md);
writeFileSync(join(SPIKES_DIR, 'r3-speed', 'out', 'r3-runs.json'), JSON.stringify(runs, null, 2));
console.log('→', join(SPIKES_DIR, 'r3-speed', 'out', 'r3-report.md'));
