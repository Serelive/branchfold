import { validToolName, validTools, taskTools, toolFields } from './toolAnnotation';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import type { Root, RootContent } from 'mdast';
import type { Forest, TaskNode } from './tree';

import { validDeadline } from './deadlines';

function readMetadata(comment: string): Record<string, unknown> | undefined {
  const match = /^<!--branchfold:(\{.*\})-->$/s.exec(comment);
  if (!match) return;
  try {
    const value = JSON.parse(match[1]);
    if (('tool' in value && !validToolName(value.tool)) || ('tools' in value && !validTools(value.tools)) || ('tool' in value && 'tools' in value) || ('deadline' in value && !validDeadline(value.deadline))) return;
    return value;
  } catch { return; }
}
const encodeMetadata = (value: Record<string, unknown>) => JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
function metadata(node: TaskNode) {
  return { ...node.metadata, ...toolFields(taskTools(node)), ...(node.deadline ? { deadline: node.deadline } : {}) };
}
function taskMetadata(fields: Record<string, unknown>): Partial<TaskNode> {
  const extra = Object.fromEntries(Object.entries(fields).filter(([key]) => !['tool', 'tools', 'deadline'].includes(key)));
  const tools = fields.tools as string[] | undefined ?? (fields.tool ? [fields.tool as string] : []);
  return { ...toolFields(tools), ...(fields.deadline ? { deadline: fields.deadline as string } : {}),
    ...(Object.keys(extra).length ? { metadata: extra } : {}) };
}
const parser = unified().use(remarkParse).use(remarkGfm);

/** Import checklist structure only. Source documents are never changed by importing. */
export function importMarkdown(source: string): Forest {
  const text = source.replace(/^\uFEFF/, '');
  const ast = parser.parse(text) as Root;
  const forest: Forest = [];
  function visit(node: Root | RootContent, destination: Forest) {
    if (node.type === 'listItem') {
      const start = node.position?.start.offset ?? 0;
      const line = text.slice(start).split(/\r?\n/, 1)[0];
      // Empty checklists are useful unfinished tasks, although GFM doesn't assign checked to them.
      const empty = /^(?:[-+*]|\d+[.)])[ \t]+\[([ xX])\][ \t]*$/.exec(line);
      if (typeof node.checked === 'boolean' || empty) {
        const paragraph = node.children[0];
        const inlines = paragraph?.type === 'paragraph' ? paragraph.children : [];
        const comments = inlines.filter(inline => inline.type === 'html' && inline.value.startsWith('<!--branchfold:'));
        const last = inlines.at(-1);
        const tool = comments.length === 1 && last === comments[0] && last?.type === 'html' ? readMetadata(last.value) : undefined;
        let title = empty ? '' : paragraph?.type === 'paragraph' ? inlines.filter(inline => !tool || inline !== last).map(inline => {
          if (inline.type === 'text') return inline.value;
          if (inline.type === 'break') return '\n';
          // Keep link destinations and inline syntax as literal task-label content.
          return text.slice(inline.position?.start.offset, inline.position?.end.offset);
        }).join('') : '';
        if (tool) title = title.replace(/ $/, '');
        const task: TaskNode = { id: crypto.randomUUID(), title, ...(tool ? taskMetadata(tool) : {}), done: typeof node.checked === 'boolean' ? node.checked : empty![1].toLowerCase() === 'x', children: [] };
        destination.push(task);
        destination = task.children;
      }
    }
    if ('children' in node) for (const child of node.children) visit(child as RootContent, destination);
  }
  visit(ast, forest);
  return forest;
}

/** Literal labels are escaped so titles cannot become headings, HTML, or extra list items. */
export function treeSignature(forest: Forest): string {
  return JSON.stringify(forest, (key, value) => key === 'id' ? undefined : value);
}

export function exportMarkdown(forest: Forest): string {
  const lines: string[] = [];
  function write(nodes: Forest, depth: number) {
    for (const node of nodes) {
      if (/\u0000|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(node.title))
        throw new Error('A task title contains invalid text for Markdown. Correct the title or export JSON to preserve it.');
      const title = node.title.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/[\\`*{}\[\]()#+\-.!_|~]/g, '\\$&')
        .replace(/[\r\n\t]/g, char => `&#${char.charCodeAt(0)};`)
        .replace(/^ +| +$/g, spaces => '&#32;'.repeat(spaces.length));
      if (node.tool !== undefined && !validToolName(node.tool)) throw new Error('Invalid tool name.');
      if (node.tools !== undefined && !validTools(node.tools)) throw new Error('Invalid tool name.');
      if (node.deadline !== undefined && !validDeadline(node.deadline)) throw new Error('Invalid deadline.');
      const fields = metadata(node);
      const annotation = Object.keys(fields).length ? ` <!--branchfold:${encodeMetadata(fields)}-->` : '';
      lines.push(`${'  '.repeat(depth)}- [${node.done ? 'x' : ' '}] ${title}${annotation}`);
      write(node.children, depth + 1);
    }
  }
  write(forest, 0);
  return lines.length ? lines.join('\n') + '\n' : '';
}

export function decodeMarkdown(bytes: ArrayBuffer): string {
  const source = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  if (source.includes('\u0000')) throw new Error('Choose a UTF-8 Markdown text file.');
  return source;
}

/** Appending the same backup twice must not introduce duplicate node identities. */
export function appendForest(existing: Forest, incoming: Forest): Forest {
  const copy = (nodes: Forest): Forest => nodes.map(node => ({ ...node, id: crypto.randomUUID(), children: copy(node.children) }));
  return [...existing, ...copy(incoming)];
}

/** Patch only deadlines when all other task data is unchanged; retain the original bytes elsewhere. */
export function saveMarkdown(source: string, forest: Forest): string {
  const original = importMarkdown(source);
  const withoutDeadlines = (nodes: Forest): string => JSON.stringify(nodes, (key, value) => ['id', 'deadline'].includes(key) ? undefined : value);
  if (withoutDeadlines(original) !== withoutDeadlines(forest)) return exportMarkdown(forest);
  const flatten = (nodes: Forest): TaskNode[] => nodes.flatMap(node => [node, ...flatten(node.children)]);
  const before = flatten(original), after = flatten(forest);
  const bom = source.startsWith("\uFEFF") ? 1 : 0;
  const ast = parser.parse(source.slice(bom)) as Root;
  const edits: { start: number; end: number; text: string }[] = [];
  let index = 0;
  function visit(node: Root | RootContent) {
    if (node.type === 'listItem') {
      const start = (node.position?.start.offset ?? 0) + bom;
      const line = source.slice(start).split(/\r?\n/, 1)[0];
      if (typeof node.checked === 'boolean' || /^(?:[-+*]|\d+[.)])[ \t]+\[([ xX])\][ \t]*$/.test(line)) {
        const old = before[index], next = after[index++];
        if (old.deadline !== next.deadline) {
          const paragraph = node.children[0];
          const last = paragraph?.type === 'paragraph' ? paragraph.children.at(-1) : undefined;
          const comment = last?.type === 'html' ? readMetadata(last.value) : undefined;
          if (node.children[0]?.type === 'paragraph' && (node.children[0].children.filter(child => child.type === 'html' && child.value.startsWith('<!--branchfold:')).length > 1 || (node.children[0].children.some(child => child.type === 'html' && child.value.startsWith('<!--branchfold:')) && !comment)))
            throw new Error('Resolve ambiguous Branchfold metadata in the source before changing its deadline.');
          const fields = { ...comment };
          if (next.deadline) fields.deadline = next.deadline; else delete fields.deadline;
          const text = Object.keys(fields).length ? `<!--branchfold:${encodeMetadata(fields)}-->` : '';
          const end = comment ? last!.position!.end.offset! + bom : paragraph?.position?.end.offset !== undefined ? paragraph.position.end.offset + bom : start + line.length;
          edits.push({ start: comment ? last!.position!.start.offset! + bom : end, end, text: comment ? text : ` ${text}` });
        }
      }
    }
    if ('children' in node) node.children.forEach(child => visit(child as RootContent));
  }
  visit(ast);
  return edits.sort((a, b) => b.start - a.start).reduce((text, edit) => text.slice(0, edit.start) + edit.text + text.slice(edit.end), source);
}
