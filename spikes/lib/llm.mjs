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

export const PROMPTS = {
  v1: `你是资深文学翻译。把用户给出的英文段落译成自然、准确、贴合中文阅读习惯的简体中文。
要求：
1. 只输出一个 JSON 对象，格式：{"translation":"中文译文","notes":[{"term":"原文词或短语","note":"解释"}]}
2. notes 可以是空数组。只有当段落里出现中国读者（已通过英语六级、掌握常见词汇）难以理解的本土化内容时才加注释：俚语或方言、历史与宗教典故、地名与制度、双关与幽默、字面意思会误导的习语。不要解释普通生词。每段最多 3 条。
3. note 不超过 60 字，说清"这是什么、为什么这样理解"。译文保持原文语气和口语感，不为通顺而删减；专有名词首次出现可写"中文（English）"。
4. 译文与原文段落一一对应：不拆段、不合并、不增删内容，不输出 JSON 以外的任何文字。`,
  // v2：R1 轮实测注释率 70%（目标 20–40%），约 1/4 注释是普通名词/人名 → 收紧判断标准、上限 2 条
  v2: `你是资深文学翻译。把用户给出的英文段落译成自然、准确、贴合中文阅读习惯的简体中文。
要求：
1. 只输出一个 JSON 对象，格式：{"translation":"中文译文","notes":[{"term":"原文词或短语","note":"解释"}]}
2. 读者画像：已通过英语六级，常见词汇和句式都懂，缺的是对英语世界"本土常识"的了解。注释的唯一目的：补上这块常识。
3. 判断标准——这位读者如果不查资料，会不会"误解"或"完全读不出味道"？会 → 注；只是"不认识某个词" → 不注，直接在译文里译到位即可。
   该注：方言与故意拼错的词、宗教/历史/文学典故、时代特有的器物与制度、双关与反讽、字面意思会误导的习语。
   不该注：普通名词与生词、人名地名、六级词汇表内的短语、字面就能看懂的比喻、读者自己能从译文看出的内容。
   宁缺毋滥：没有该注的就给空数组。每段最多 2 条。只注释"待译段落"正文里出现的词，上下文里出现的不算。
4. note 不超过 60 字，先说"是什么"，必要时说"为什么重要"。译文保持原文语气和口语感，不为通顺而删减；专有名词首次出现可写"中文（English）"。
5. 译文与原文段落一一对应：不拆段、不合并、不增删内容，不输出 JSON 以外的任何文字。`,
};

export const SYSTEM_PROMPT = PROMPTS.v2;

export function buildUserPrompt({ book, chapter, prevTail, text }) {
  const ctx = [`书名：${book}`, `章节：${chapter}`];
  if (prevTail) ctx.push(`上一段结尾（仅供理解指代，不要翻译）：…${prevTail}`);
  ctx.push('', '待译段落：', text);
  return ctx.join('\n');
}

export async function translateOne(env, { book, chapter, prevTail, text }, { temperature = 0.3, system = SYSTEM_PROMPT } = {}) {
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
        { role: 'system', content: system },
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
