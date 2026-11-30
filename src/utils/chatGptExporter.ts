import type { DocumentBlock, WebDocument } from './extension';
import { sanitizeVisualMarkup } from './visualMarkup';

const MAX_VISUAL_HTML_LENGTH = 200000;

export function parseChatGptExporter(source: string): WebDocument | undefined {
  const input = source.trim();
  if (!input.startsWith('{')) return;
  let parsed: unknown;
  try {
    parsed = JSON.parse(input);
  } catch {
    return;
  }
  if (!parsed || typeof parsed !== 'object' || !('messages' in parsed) || !Array.isArray(parsed.messages)
    || !('metadata' in parsed) || !parsed.metadata || typeof parsed.metadata !== 'object') return;
  const metadata = parsed.metadata as { title?: unknown; powered_by?: unknown };
  const messages = parsed.messages.filter((message): message is { role: string; say: string } =>
    message && (message.role === 'Prompt' || message.role === 'Response') && typeof message.say === 'string');
  if (!messages.length || (messages.length !== parsed.messages.length && typeof metadata.powered_by !== 'string')) return;

  const blocks: DocumentBlock[] = [];
  const add = (kind: DocumentBlock['kind'], text: string, html?: string) => {
    if (!text.trim() || blocks.length >= 2000) return;
    blocks.push({ id: crypto.randomUUID(), order: blocks.length, kind, text: text.slice(0, 100000),
      markdown: html ? undefined : text.slice(0, 120000), html });
  };
  for (const message of messages) {
    add('heading', message.role === 'Prompt' ? '## 질문' : '## 답변');
    const text = message.say;
    // Fenced source examples stay code. Exporter also emits raw SVG between prose blocks.
    const parts = /^ {0,3}(`{3,}|~{3,})[^\r\n]*(?:\r?\n|$)[\s\S]*?(?:^ {0,3}\1[ \t]*\r?$|(?![\s\S]))|<svg\b[\s\S]*?<\/svg\s*>/gim;
    let offset = 0;
    for (const match of text.matchAll(parts)) {
      if (match[1]) continue;
      add('paragraph', text.slice(offset, match.index).trim());
      const raw = match[0];
      const html = raw.length <= MAX_VISUAL_HTML_LENGTH ? sanitizeVisualMarkup(raw) : '';
      if (html.startsWith('<svg')) add('html', new DOMParser().parseFromString(html, 'text/html').body.textContent?.trim() || 'SVG 다이어그램', html);
      else add('paragraph', 'SVG 다이어그램');
      offset = match.index + raw.length;
    }
    add('paragraph', text.slice(offset).trim());
  }
  const now = Date.now();
  return {
    id: crypto.randomUUID(), source: 'chatgpt-answer', title: typeof metadata.title === 'string' && metadata.title.trim()
      ? metadata.title.trim().slice(0, 300) : 'ChatGPT에서 가져온 대화',
    blocks, createdAt: now, updatedAt: now,
  };
}
