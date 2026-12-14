// Fontkit ships JavaScript. Use the PDF writer's interface for its font adapter.
declare module 'fontkit' {
  import type { PDFDocument } from '@pdfme/pdf-lib';
  export const create: Parameters<PDFDocument['registerFontkit']>[0]['create'];
}
