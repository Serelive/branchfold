import { validToolName, validTools, taskTools, toolFields } from './toolAnnotation';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import type { Root, RootContent } from 'mdast';
import type { Forest, TaskNode } from './tree';


function readMetadata(comment: string): Record<string, unknown> | undefined {
  const match = /^<!--branchfold:(\{.*\})-->$/s.exec(comment);
  if (!match) return;
  try {
    const value = JSON.parse(match[1]);
    if (('tool' in value && !validToolName(value.tool)) || ('tools' in value && !validTools(value.tools)) || ('tool' in value && 'tools' in value)) return;
    return value;
  } catch { return; }
}
export const encodeMetadata = (value: object) => JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
function metadata(node: TaskNode) {
  return { ...Object.fromEntries(Object.entries(node.metadata ?? {}).filter(([key]) => key !== 'deadline')), ...toolFields(taskTools(node)) };
}
function taskMetadata(fields: Record<string, unknown>): Partial<TaskNode> {
  const extra = Object.fromEntries(Object.entries(fields).filter(([key]) => !['tool', 'tools', 'deadline'].includes(key)));
  const tools = fields.tools as string[] | undefined ?? (fields.tool ? [fields.tool as string] : []);
  return { ...toolFields(tools),
    ...(Object.keys(extra).length ? { metadata: extra } : {}) };
}
const parser = unified().use(remarkParse).use(remarkGfm);

/** Import checklist structure only. Source documents are never changed by importing. */
export function importMarkdown(source: string, goalAnnotations?: string[]): Forest {
  const text = source.replace(/^\uFEFF/, '');
  const ast = parser.parse(text) as Root;
  if (goalAnnotations) for (const block of ast.children) {
    if (block.type === 'html' && block.value.startsWith('<!--branchfold-goals:')) {
      goalAnnotations.push(block.value.slice('<!--branchfold-goals:'.length, -3));
    }
  }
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

/** Compare saved content independently of editor IDs and task field insertion order. */
export function treeSignature(forest: Forest): string {
  const content = (node: TaskNode): unknown => ({
    title: node.title, done: node.done, tools: taskTools(node), metadata: node.metadata, children: node.children.map(content),
  });
  return JSON.stringify(forest.map(content));
}

export function escapeTitle(title: string) {
  return title.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/[\\`*{}\[\]()#+\-.!_|~]/g, '\\$&')
    .replace(/[\r\n\t]/g, char => `&#${char.charCodeAt(0)};`)
    .replace(/^ +| +$/g, spaces => '&#32;'.repeat(spaces.length));
}

export function exportMarkdown(forest: Forest): string {
  const lines: string[] = [];
  function write(nodes: Forest, depth: number) {
    for (const node of nodes) {
      if (/\u0000|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(node.title))
        throw new Error('A task title contains invalid text for Markdown. Correct the title or export JSON to preserve it.');
      const title = escapeTitle(node.title);
      if (node.tool !== undefined && !validToolName(node.tool)) throw new Error('Invalid tool name.');
      if (node.tools !== undefined && !validTools(node.tools)) throw new Error('Invalid tool name.');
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
