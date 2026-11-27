// Spike R1: EPUB 章节切分验证脚本（可丢弃，不进正式代码）
// 用法: node inspect.mjs            → 扫描 ../fixtures/*.epub，输出 out/report.md + out/report.json
// 思路: container → OPF(manifest/spine) → NCX 目录叶子 → 线性化 spine 为段落块 → 用目录锚点切章
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { unzipSync } from 'fflate';
import { XMLParser } from 'fast-xml-parser';
import { parse } from 'node-html-parser';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES = resolve(HERE, '../fixtures');
const OUT = join(HERE, 'out');
mkdirSync(OUT, { recursive: true });

const xml = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '', trimValues: true, isArray: (n) => ['item', 'itemref', 'navPoint'].includes(n) });
const BLOCK = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'pre', 'dd', 'dt', 'td', 'th', 'figcaption']);
const CONTAINERS = new Set(['div', 'section', 'article', 'aside', 'body', 'main', 'header', 'footer', 'nav', 'li', 'blockquote', 'td', 'dd', 'dt']);
const HEADINGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6']);

const norm = (s) => (s ?? '').toString().replace(/\s+/g, ' ').trim();

// ---------- 1. 解压 ----------
function readEpub(path) {
  const files = unzipSync(new Uint8Array(readFileSync(path)));
  const map = new Map();
  for (const [name, data] of Object.entries(files)) map.set(name, new TextDecoder('utf-8').decode(data));
  return map;
}

// ---------- 2. container → OPF ----------
function findOpfPath(files) {
  const container = files.get('META-INF/container.xml');
  const m = container && container.match(/full-path="([^"]+)"/);
  return m ? m[1] : [...files.keys()].find((k) => k.endsWith('.opf'));
}

// ---------- 3. OPF: manifest + spine + metadata ----------
function parseOpf(files, opfPath) {
  const opf = xml.parse(files.get(opfPath));
  const pkg = opf.package;
  const base = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : '';
  const manifest = new Map();
  for (const it of pkg.manifest.item) {
    manifest.set(it.id, { href: it.href, type: it['media-type'], props: it.properties || '' });
  }
  const spine = (pkg.spine.itemref || []).map((r) => manifest.get(r.idref)).filter(Boolean)
    .map((m) => ({ ...m, path: decodeURIComponent(join('', base, m.href).replace(/\\/g, '/')) }));
  const tocItem = [...manifest.values()].find((m) => m.type === 'application/x-dtbncx+xml') ||
    [...manifest.values()].find((m) => (m.props || '').includes('nav'));
  const title = norm(pkg.metadata?.['dc:title'] ?? pkg.metadata?.title ?? '');
  return { title, spine, toc: tocItem ? { ...tocItem, path: join('', base, tocItem.href).replace(/\\/g, '/') } : null, version: pkg.version };
}

// ---------- 4. NCX 目录 → 叶子章节（含父级 part 标题） ----------
function parseNcx(files, ncxPath) {
  const base = ncxPath.includes('/') ? ncxPath.slice(0, ncxPath.lastIndexOf('/') + 1) : '';
  const ncx = xml.parse(files.get(ncxPath));
  const leaves = []; const parts = [];
  const walk = (navPoint, parents) => {
    const np = Array.isArray(navPoint) ? navPoint : [navPoint];
    for (const n of np) {
      const label = norm((Array.isArray(n.navLabel) ? n.navLabel[0]?.text : n.navLabel?.text) ?? '');
      const src = n.content?.src ?? '';
      const children = n.navPoint;
      if (children) { parts.push({ label, depth: parents.length }); walk(children, [...parents, label]); }
      else if (src) leaves.push({ label, part: parents[parents.length - 1] || '', src: join('', base, src).replace(/\\/g, '/') });
    }
  };
  walk(ncx.ncx?.navMap?.navPoint ?? [], []);
  return { leaves, parts };
}

// ---------- 4b. 无目录时的退路：按正文标题切 ----------
function headingLeaves(blocks) {
  const hs = blocks.filter((b) => HEADINGS.has(b.tag));
  // 标题需"像章节名"：短、且数量在 2~200 之间，避免把正文里零散的 h 当章
  const cand = hs.filter((h) => h.text.length <= 60);
  if (cand.length < 2 || cand.length > 200) return [];
  return cand.map((h) => ({ label: h.text, part: '', src: `#${h.tag}`, _blockIndex: blocks.indexOf(h) }));
}

// ---------- 5. XHTML → 段落块（带锚点 id） ----------
function docToBlocks(html) {
  const root = parse(html, { comment: false });
  root.querySelectorAll('script, style, head').forEach((n) => n.remove());
  const blocks = [];
  const text = (el) => norm(el.text);
  const idsOf = (el) => [el.id, ...el.querySelectorAll('[id]').map((x) => x.getAttribute('id'))].filter(Boolean);
  const walk = (node) => {
    for (const el of node.childNodes) {
      if (el.nodeType !== 1) continue;
      const tag = el.tagName.toLowerCase();
      if (HEADINGS.has(tag)) { const t = text(el); if (t) blocks.push({ tag, text: t, ids: idsOf(el) }); continue; }
      if (BLOCK.has(tag) && tag !== 'blockquote') {
        const nested = el.querySelectorAll('*').filter((x) => BLOCK.has(x.tagName.toLowerCase()) || x.tagName.toLowerCase() === 'br');
        if (tag === 'li' && nested.some((x) => BLOCK.has(x.tagName.toLowerCase()))) { walk(el); continue; }
        // <br> 分隔的多行 → 拆成多段
        const t = text(el);
        if (nested.some((x) => x.tagName.toLowerCase() === 'br') && t.length) {
          el.innerHTML.split(/<br\s*\/?>/i).forEach((part) => { const pt = norm(parse(part).text); if (pt) blocks.push({ tag: 'p', text: pt, ids: [] }); });
        } else if (t) blocks.push({ tag, text: t, ids: idsOf(el) });
        continue;
      }
      if (CONTAINERS.has(tag)) {
        const hasBlockChild = el.childNodes.some((c) => c.nodeType === 1 && (BLOCK.has(c.tagName.toLowerCase()) || CONTAINERS.has(c.tagName.toLowerCase()) || c.tagName.toLowerCase() === 'br'));
        const directText = norm(el.childNodes.filter((c) => c.nodeType === 3).map((c) => c.text).join(' '));
        if (!hasBlockChild) { const t = text(el); if (t) blocks.push({ tag: 'div', text: t, ids: idsOf(el) }); }
        else { if (directText && tag !== 'body') blocks.push({ tag: 'div', text: directText, ids: idsOf(el) }); walk(el); }
        continue;
      }
      walk(el);
    }
  };
  walk(root.querySelector('body') || root);
  return blocks;
}

// ---------- 6. 线性化 spine，建锚点索引 ----------
function linearize(files, spine) {
  const blocks = []; const anchors = new Map(); const perFile = [];
  spine.forEach((doc, fi) => {
    const html = files.get(doc.path);
    if (!html) { perFile.push({ path: doc.path, blocks: 0, missing: true }); return; }
    const start = blocks.length;
    const b = docToBlocks(html);
    for (const blk of b) blk.file = fi;
    blocks.push(...b);
    perFile.push({ path: doc.path, blocks: b.length, headings: b.filter((x) => HEADINGS.has(x.tag)).length });
    if (b.length) anchors.set(doc.path, start);
    b.forEach((blk, i) => blk.ids.forEach((id) => anchors.set(`${doc.path}#${id}`, start + i)));
  });
  return { blocks, anchors, perFile };
}

// ---------- 7. 目录锚点 → 章节区间 ----------
function sliceChapters(leaves, blocks, anchors, spine) {
  const resolveSrc = (l) => {
    if (l._blockIndex !== undefined) return { idx: l._blockIndex, hit: 'heading' };
    const [path, frag] = l.src.split('#');
    const p = decodeURIComponent(path);
    const idx = frag ? anchors.get(`${p}#${frag}`) : anchors.get(p);
    if (idx !== undefined) return { idx, hit: frag ? 'fragment' : 'file-start' };
    // 容错：文件存在但锚点缺失 → 取该文件首个块
    const fi = spine.findIndex((d) => d.path === p);
    if (fi >= 0) { const first = blocks.findIndex((b) => b.file === fi); return { idx: first < 0 ? undefined : first, hit: 'fallback-file' }; }
    return { idx: undefined, hit: 'miss' };
  };
  const starts = leaves.map((l) => ({ ...l, ...resolveSrc(l) })).filter((l) => l.idx !== undefined);
  const chapters = starts.map((l, i) => {
    const end = i + 1 < starts.length ? starts[i + 1].idx : blocks.length;
    const paras = blocks.slice(l.idx, end).filter((b) => !HEADINGS.has(b.tag));
    const heads = blocks.slice(l.idx, end).filter((b) => HEADINGS.has(b.tag));
    return { index: i + 1, title: l.label, part: l.part, hit: l.hit, startBlock: l.idx, paragraphs: paras.length, headings: heads.map((h) => h.text).slice(0, 3), sample: paras[0]?.text.slice(0, 90) ?? '', chars: paras.reduce((s, b) => s + b.text.length, 0) };
  });
  // 丢弃被切点跳过的块（目录锚点之前的 front matter）
  const covered = chapters.reduce((s, c) => s + c.paragraphs, 0);
  const bodyBlocks = blocks.filter((b) => !HEADINGS.has(b.tag));
  const firstStart = starts[0]?.idx ?? 0;
  const uncoveredSample = blocks.slice(0, firstStart).filter((b) => !HEADINGS.has(b.tag)).slice(0, 6).map((b) => b.text.slice(0, 80));
  return { chapters, uncovered: bodyBlocks.length - covered, uncoveredSample };
}

// ---------- 7b. 超长段落：按句边界切成 ≤ maxLen 的块（只统计，不改数据） ----------
function splitLong(text, maxLen = 700) {
  if (text.length <= maxLen) return [text];
  const sentences = text.match(/[^.!?…”"”)]+[.!?…]+[”"’)]*\s*/g) || [text];
  const out = []; let cur = '';
  for (const s of sentences) { if ((cur + s).length > maxLen && cur) { out.push(cur.trim()); cur = s; } else cur += s; }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

// ---------- 8. 单本报告 ----------
function inspect(path) {
  const t0 = performance.now();
  const files = readEpub(path);
  const opfPath = findOpfPath(files);
  const pkg = parseOpf(files, opfPath);
  const lin = linearize(files, pkg.spine);
  let toc = { leaves: [], parts: [] };
  if (pkg.toc?.path?.endsWith('.ncx')) toc = parseNcx(files, pkg.toc.path);
  let tocMode = 'ncx';
  let leaves = toc.leaves;
  if (!leaves.length) { leaves = headingLeaves(lin.blocks); tocMode = leaves.length ? 'headings' : 'single'; }
  if (!leaves.length) leaves = [{ label: '全文', part: '', _blockIndex: 0 }];
  const sliced = sliceChapters(leaves, lin.blocks, lin.anchors, pkg.spine);
  const ms = performance.now() - t0;
  const bodyParas = lin.blocks.filter((b) => !HEADINGS.has(b.tag));
  const lens = bodyParas.map((b) => b.text.length).sort((a, b) => a - b);
  const q = (p) => lens[Math.floor((lens.length - 1) * p)] ?? 0;
  const words = bodyParas.reduce((s, b) => s + b.text.split(/\s+/).length, 0);
  const longParas = bodyParas.filter((b) => b.text.length > 700);
  const afterSplit = bodyParas.reduce((s, b) => s + splitLong(b.text).length, 0);
  const ch = sliced.chapters;
  const anomalies = {
    tinyChapters: ch.filter((c) => c.paragraphs < 2).map((c) => `${c.index}:${c.title}`),
    hugeChapters: ch.filter((c) => c.paragraphs > 400).map((c) => `${c.index}:${c.title}(${c.paragraphs})`),
    fallbackHits: ch.filter((c) => c.hit !== 'fragment' && c.hit !== 'file-start').map((c) => `${c.index}:${c.title}:${c.hit}`),
    headingMismatch: ch.filter((c) => c.headings.length && !c.headings.some((h) => h.toLowerCase().includes(c.title.toLowerCase().slice(0, 8)) || c.title.toLowerCase().includes(h.toLowerCase().slice(0, 8)))).map((c) => `${c.index}:${c.title}≠${c.headings[0]}`),
  };
  return { file: path.split(/[\\/]/).pop(), title: pkg.title, epubVersion: pkg.version, tocMode, spineDocs: pkg.spine.length, spineDocsMissing: lin.perFile.filter((f) => f.missing).length, spineDocsEmpty: lin.perFile.filter((f) => f.blocks === 0 && !f.missing).length, tocLeaves: toc.leaves.length, tocParts: toc.parts.length, chapters: ch.length, bodyParagraphs: bodyParas.length, uncoveredParagraphs: sliced.uncovered, uncoveredSample: sliced.uncoveredSample, longParas: longParas.length, longParaMax: longParas.reduce((m, b) => Math.max(m, b.text.length), 0), paragraphsAfterSplit: afterSplit, words, paraLen: { p10: q(.1), p50: q(.5), p90: q(.9), max: lens[lens.length - 1] ?? 0 }, shortParaRatio: bodyParas.length ? +(bodyParas.filter((b) => b.text.length < 40).length / bodyParas.length).toFixed(2) : 0, parseMs: Math.round(ms), anomalies, chapterList: ch };
}

// ---------- main ----------
const results = readdirSync(FIXTURES).filter((f) => f.endsWith('.epub')).map((f) => inspect(join(FIXTURES, f)));
writeFileSync(join(OUT, 'report.json'), JSON.stringify(results, null, 2));

let md = `# Spike R1 报告 · EPUB 章节切分（${new Date().toISOString().slice(0, 10)}）\n\n`;
md += `| 书 | EPUB | 切章依据 | spine 文件 | 空/缺失文件 | 目录叶子 | part | 切出章节 | 正文段落 | 按句切分后 | >700字段落(最长) | 未覆盖段落 | 词数 | 段长 p50/p90/max | <40字段落占比 | 解析耗时 |\n|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|\n`;
for (const r of results) md += `| ${r.title || r.file} | ${r.epubVersion} | ${r.tocMode} | ${r.spineDocs} | ${r.spineDocsEmpty}/${r.spineDocsMissing} | ${r.tocLeaves} | ${r.tocParts} | ${r.chapters} | ${r.bodyParagraphs} | ${r.paragraphsAfterSplit} | ${r.longParas}(${r.longParaMax}) | ${r.uncoveredParagraphs} | ${r.words} | ${r.paraLen.p50}/${r.paraLen.p90}/${r.paraLen.max} | ${Math.round(r.shortParaRatio * 100)}% | ${r.parseMs}ms |\n`;
for (const r of results) {
  md += `\n## ${r.title || r.file}\n\n`;
  if (r.uncoveredSample.length) md += `目录前未被覆盖的内容（${r.uncoveredParagraphs} 段，示例）：${r.uncoveredSample.map((s) => '「' + s.slice(0, 50) + '」').join(' ')}\n\n`;
  md += `异常：<40字的"迷你章节" ${r.anomalies.tinyChapters.length} 个（${r.anomalies.tinyChapters.slice(0, 12).join('、')}${r.anomalies.tinyChapters.length > 12 ? '…' : ''}）；超大章节 ${r.anomalies.hugeChapters.length} 个；锚点容错 ${r.anomalies.fallbackHits.length} 个；目录标题与正文标题不一致 ${r.anomalies.headingMismatch.length} 个。\n\n`;
  md += `| # | 章节标题 | part | 命中方式 | 段落数 | 字数 | 首段 |\n|---|---|---|---|---|---|---|\n`;
  for (const c of r.chapterList.slice(0, 80)) md += `| ${c.index} | ${c.title} | ${c.part} | ${c.hit} | ${c.paragraphs} | ${c.chars} | ${c.sample.replace(/\|/g, '∕')} |\n`;
  if (r.chapterList.length > 80) md += `\n…共 ${r.chapterList.length} 章，完整列表见 out/report.json\n`;
}
writeFileSync(join(OUT, 'report.md'), md);
console.log(md.split('\n').slice(0, 8).join('\n'));
console.log(`\n→ ${join(OUT, 'report.md')}`);
