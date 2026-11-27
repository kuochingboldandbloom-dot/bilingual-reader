// R2/R3 共用：提示词 + DeepSeek(OpenAI 兼容) 调用 + .env 读取 + 简单并发池
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SPIKES_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');

export function loadEnv() {
  const p = join(SPIKES_DIR, '.env');
  if (!existsSync(p)) return null;
  const env = {};
  for (const line of readFileSync(p, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/); if (m) env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
  return env;
}

export const SYSTEM_PROMPT = `你是资深文学翻译。把用户给出的英文段落译成自然、准确、贴合中文阅读习惯的简体中文。
要求：
1. 只输出一个 JSON 对象，格式：{"translation":"中文译文","notes":[{"term":"原文词或短语","note":"解释"}]}
2. notes 可以是空数组。只有当段落里出现中国读者（已通过英语六级、掌握常见词汇）难以理解的本土化内容时才加注释：俚语或方言、历史与宗教典故、地名与制度、双关与幽默、字面意思会误导的习语。不要解释普通生词。每段最多 3 条。
3. note 不超过 60 字，说清"这是什么、为什么这样理解"。译文保持原文语气和口语感，不为通顺而删减；专有名词首次出现可写"中文（English）"。
4. 译文与原文段落一一对应：不拆段、不合并、不增删内容，不输出 JSON 以外的任何文字。`;

export function buildUserPrompt({ book, chapter, prevTail, text }) {
  const ctx = [`书名：${book}`, `章节：${chapter}`];
  if (prevTail) ctx.push(`上一段结尾（仅供理解指代，不要翻译）：…${prevTail}`);
  ctx.push('', '待译段落：', text);
  return ctx.join('\n');
}

export async function translateOne(env, { book, chapter, prevTail, text }, { temperature = 0.3 } = {}) {
  const started = Date.now();
  const res = await fetch(`${env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com'}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${env.DEEPSEEK_API_KEY}` },
    body: JSON.stringify({
      model: env.DEEPSEEK_MODEL || 'deepseek-flash',
      temperature,
      max_tokens: 2000,
      response_format: { type: 'json_object' },
      thinking: { type: 'disabled' },
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: buildUserPrompt({ book, chapter, prevTail, text }) },
      ],
    }),
  });
  const latencyMs = Date.now() - started;
  if (!res.ok) return { ok: false, status: res.status, latencyMs, error: (await res.text()).slice(0, 300) };
  const data = await res.json();
  const raw = data.choices?.[0]?.message?.content ?? '';
  return { ok: true, status: res.status, latencyMs, raw, usage: data.usage, model: data.model };
}

/** 解析模型输出：严格 JSON → 去掉 ```json 围栏 → 抽取第一个 {...}；都失败则 raw 当译文 */
export function parseResult(raw) {
  const tries = [raw, raw.replace(/^```(?:json)?\s*|\s*```$/g, ''), (raw.match(/\{[\s\S]*\}/) || [''])[0]];
  for (let i = 0; i < tries.length; i++) {
    try {
      const o = JSON.parse(tries[i]);
      if (o && typeof o.translation === 'string') {
        const notes = Array.isArray(o.notes) ? o.notes.filter((n) => n && (n.term || n.note)) : [];
        return { jsonOk: i === 0, translation: o.translation.trim(), notes };
      }
    } catch { /* 下一种 */ }
  }
  return { jsonOk: false, translation: raw.trim(), notes: [], fallback: true };
}

export async function pool(items, concurrency, worker) {
  const results = new Array(items.length); let next = 0; let running = 0;
  await new Promise((resolve) => {
    const launch = () => { while (running < concurrency && next < items.length) { const i = next++; running++; worker(items[i], i).then((r) => (results[i] = r)).finally(() => { running--; launch(); if (next >= items.length && running === 0) resolve(); }); } };
    launch();
  });
  return results;
}

export const pct = (arr, p) => { if (!arr.length) return 0; const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
