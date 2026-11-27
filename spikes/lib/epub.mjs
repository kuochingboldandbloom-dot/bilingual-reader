// EPUB → 章节/段落（R1 验证后的参考实现，纯 Node，无 Electron 依赖；正式版可平移到 src/main/services）
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { unzipSync } from 'fflate';
import { XMLParser } from 'fast-xml-parser';
import { parse } from 'node-html-parser';

const xml = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '', trimValues: true, isArray: (n) => ['item', 'itemref', 'navPoint'].includes(n) });
const BLOCK = new Set(['p', 'blockquote', 'pre', 'dd', 'dt', 'td', 'th', 'figcaption']);
const HEADINGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
const CONTAINERS = new Set(['div', 'section', 'article', 'aside', 'body', 'main', 'header', 'footer', 'nav', 'li', 'blockquote', 'td', 'dd', 'dt']);
const MAX_PARA = 700;
const norm = (s) => (s ?? '').toString().replace(/\s+/g, ' ').trim();

export function readEpub(path) {
  const files = unzipSync(new Uint8Array(readFileSync(path)));
  const map = new Map();
  for (const [name, data] of Object.entries(files)) map.set(name, new TextDecoder('utf-8').decode(data));
  return map;
}

export function findOpfPath(files) {
  const c = files.get('META-INF/container.xml');
  const m = c && c.match(/full-path="([^"]+)"/);
  return m ? m[1] : [...files.keys()].find((k) => k.endsWith('.opf'));
}

export function parseOpf(files, opfPath) {
  const pkg = xml.parse(files.get(opfPath)).package;
  const base = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : '';
  const manifest = new Map();
  for (const it of pkg.manifest.item) manifest.set(it.id, { href: it.href, type: it['media-type'], props: it.properties || '' });
  const spine = (pkg.spine.itemref || []).map((r) => manifest.get(r.idref)).filter(Boolean).map((m) => ({ ...m, path: decodeURIComponent(base + m.href) }));
  const toc = [...manifest.values()].find((m) => m.type === 'application/x-dtbncx+xml') || [...manifest.values()].find((m) => (m.props || '').includes('nav'));
  const meta = pkg.metadata || {};
  const title = norm(meta['dc:title'] ?? meta.title ?? '');
  return { title, spine, toc: toc ? { ...toc, path: decodeURIComponent(base + toc.href) } : null, version: pkg.version };
}

export function parseNcx(files, ncxPath) {
  const base = ncxPath.includes('/') ? ncxPath.slice(0, ncxPath.lastIndexOf('/') + 1) : '';
  const ncx = xml.parse(files.get(ncxPath));
  const leaves = []; const parts = [];
  const label = (n) => norm((Array.isArray(n.navLabel) ? n.navLabel[0]?.text : n.navLabel?.text) ?? '');
  const walk = (np, parents) => {
    for (const n of Array.isArray(np) ? np : [np]) {
      const l = label(n); const src = n.content?.src ?? '';
      if (n.navPoint) { parts.push({ label: l, depth: parents.length }); walk(n.navPoint, [...parents, l]); }
      else if (src) leaves.push({ label: l, part: parents[parents.length - 1] || '', src: decodeURIComponent(base + src) });
    }
  };
  walk(ncx.ncx?.navMap?.navPoint ?? [], []);
  return { leaves, parts };
}

function docToBlocks(html) {
  const root = parse(html, { comment: false });
  root.querySelectorAll('script, style, head').forEach((n) => n.remove());
  const blocks = [];
  const idsOf = (el) => [el.id, ...el.querySelectorAll('[id]').map((x) => x.getAttribute('id'))].filter(Boolean);
  const pushText = (tag, raw, ids) => { const t = norm(raw); if (t) blocks.push({ tag, text: t, ids }); };
  const walk = (node) => {
    for (const el of node.childNodes) {
      if (el.nodeType !== 1) continue;
      const tag = el.tagName.toLowerCase();
      if (HEADINGS.has(tag)) { pushText(tag, el.text, idsOf(el)); continue; }
      if (BLOCK.has(tag)) {
        const nestedBlocks = el.querySelectorAll('*').filter((x) => BLOCK.has(x.tagName.toLowerCase()));
        if (tag === 'li' && nestedBlocks.length) { walk(el); continue; }
        if (el.querySelectorAll('br').length) el.innerHTML.split(/<br\s*\/?>/i).forEach((part) => pushText('p', parse(part).text, []));
        else pushText(tag, el.text, idsOf(el));
        continue;
      }
      if (CONTAINERS.has(tag)) {
        const hasBlockChild = el.childNodes.some((c) => c.nodeType === 1 && (BLOCK.has(c.tagName.toLowerCase()) || CONTAINERS.has(c.tagName.toLowerCase()) || c.tagName.toLowerCase() === 'br'));
        if (!hasBlockChild) pushText('div', el.text, idsOf(el));
        else { if (tag !== 'body') pushText('div', el.childNodes.filter((c) => c.nodeType === 3).map((c) => c.text).join(' '), idsOf(el)); walk(el); }
        continue;
      }
      walk(el);
    }
  };
  walk(root.querySelector('body') || root);
  return blocks;
}

export function splitLong(text, maxLen = MAX_PARA) {
  if (text.length <= maxLen) return [text];
  // 惰性匹配：每个片段要么到「句末标点 + 闭合引号/括号 + 空白或结尾」，要么到文本末尾。
  // 关键性质：不跳过任何字符（旧版用排除型字符类，遇到 ")" "”" 会整句吞掉）。
  const sentences = text.match(/.+?(?:[.!?…]+[”"’)\]]*(?=\s|$)|$)/gs) || [text];
  const squash = (s) => s.replace(/\s+/g, ' ').trim();
  if (squash(sentences.join(' ')) !== squash(text)) {
    // 兜底：按 maxLen 在空格处硬切，宁可切断句子也不能丢字
    const out = [];
    for (let i = 0; i < text.length; i += maxLen) out.push(squash(text.slice(i, i + maxLen)));
    return out;
  }
  const out = []; let cur = '';
  for (const s of sentences) { const t = squash(s); if (!t) continue; if ((cur + ' ' + t).length > maxLen && cur) { out.push(cur); cur = t; } else cur = cur ? cur + ' ' + t : t; }
  if (cur) out.push(cur);
  // 单句本身超长（意识流 / 对话密集，700 字内没有句末标点）→ 在中间最近的空格处硬切
  const hard = (piece) => piece.length <= maxLen ? [piece] : (() => { const cut = piece.lastIndexOf(' ', Math.floor(piece.length / 2)); return cut > 0 ? [piece.slice(0, cut), ...hard(piece.slice(cut + 1))] : [piece]; })();
  return out.flatMap(hard);
}

/** 主入口：返回 { title, chapters:[{index,title,part,kind,paragraphs:[string]}] }，kind: body|front|noncontent */
export function extractChapters(filePath) {
  const files = readEpub(filePath);
  const pkg = parseOpf(files, findOpfPath(files));
  const blocks = []; const anchors = new Map();
  pkg.spine.forEach((doc, fi) => {
    const html = files.get(doc.path); if (!html) return;
    const start = blocks.length; const b = docToBlocks(html);
    for (const blk of b) blk.file = fi;
    blocks.push(...b);
    if (b.length) anchors.set(doc.path, start);
    b.forEach((blk, i) => blk.ids.forEach((id) => anchors.set(`${doc.path}#${id}`, start + i)));
  });
  let leaves = []; let mode = 'ncx';
  if (pkg.toc?.path?.endsWith('.ncx')) leaves = parseNcx(files, pkg.toc.path).leaves;
  if (!leaves.length) {
    const hs = blocks.filter((b) => HEADINGS.has(b.tag) && b.text.length <= 60);
    leaves = hs.length >= 2 && hs.length <= 200 ? hs.map((h) => ({ label: h.text, part: '', _i: blocks.indexOf(h) })) : [];
    mode = leaves.length ? 'headings' : 'single';
  }
  if (!leaves.length) { leaves = [{ label: pkg.title || '全文', part: '', _i: 0 }]; mode = 'single'; }
  const resolve = (l) => {
    if (l._i !== undefined) return l._i;
    const [p, frag] = l.src.split('#'); const path = decodeURIComponent(p);
    if (frag && anchors.has(`${path}#${frag}`)) return anchors.get(`${path}#${frag}`);
    if (anchors.has(path)) return anchors.get(path);
    const fi = pkg.spine.findIndex((d) => d.path === path);
    return fi >= 0 ? blocks.findIndex((b) => b.file === fi) : -1;
  };
  const starts = leaves.map((l) => ({ ...l, idx: resolve(l) })).filter((l) => l.idx >= 0);
  const isContents = (title, paras) => /^contents|目录|table of contents$/i.test(title) || (paras.length >= 5 && paras.filter((t) => /^chapter\s+[ivxlc\d]+$/i.test(t)).length / paras.length >= 0.8);
  const chapters = [];
  const front = blocks.slice(0, starts[0]?.idx ?? 0).filter((b) => !HEADINGS.has(b.tag));
  if (front.length) chapters.push({ index: 0, title: '前言', part: '', kind: 'front', paragraphs: front.flatMap((b) => splitLong(b.text)) });
  starts.forEach((l, i) => {
    const end = i + 1 < starts.length ? starts[i + 1].idx : blocks.length;
    const paras = blocks.slice(l.idx, end).filter((b) => !HEADINGS.has(b.tag)).flatMap((b) => splitLong(b.text));
    chapters.push({ index: i + 1, title: l.label || `第 ${i + 1} 节`, part: l.part || '', kind: isContents(l.label, paras) ? 'noncontent' : 'body', paragraphs: paras });
  });
  return { title: pkg.title, mode, chapters };
}
