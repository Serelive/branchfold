import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { PDFDocument, PageSizes } from '@pdfme/pdf-lib';
import { importMarkdown } from '../web/markdown';
import { renderPdf } from '../web/pdf';
import { chinese } from '../web/translations';

afterEach(() => vi.unstubAllGlobals());

it('paginates long outlines and unbroken labels on A4 without fetching fonts for ASCII', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const tree = importMarkdown('- [ ] Workshop\n' + '  - [x] Review\n'.repeat(65) + '- [ ] ' + 'W'.repeat(5500));
  const before = JSON.stringify(tree);
  const pdf = await PDFDocument.load(await renderPdf(tree, 'Workspace', 'Research', key => key));
  expect(pdf.getTitle()).toBe('Research');
  expect(pdf.getPageCount()).toBeGreaterThan(4);
  for (const page of pdf.getPages()) expect([page.getWidth(), page.getHeight()]).toEqual(PageSizes.A4);
  expect(fetch).not.toHaveBeenCalled();
  expect(JSON.stringify(tree)).toEqual(before);
});

it('embeds only the needed glyphs for a Chinese project with tools and dates', async () => {
  const font = readFileSync('node_modules/@expo-google-fonts/noto-sans-sc/400Regular/NotoSansSC_400Regular.ttf');
  vi.stubGlobal('fetch', vi.fn(async () => new Response(font)));
  const tree = importMarkdown('- [ ] 申请项目\n  - [x] 文献综述 <!--branchfold:{"tool":"Obsidian","queueDate":"2026-12-15"}-->\n');
  const bytes = await renderPdf(tree, 'Project', '申请项目', key => chinese[key] ?? key);
  const pdf = await PDFDocument.load(bytes);
  expect(pdf.getTitle()).toBe('申请项目');
  expect(pdf.getPageCount()).toBe(1);
  expect(bytes.length).toBeLessThan(font.length / 10);
});
