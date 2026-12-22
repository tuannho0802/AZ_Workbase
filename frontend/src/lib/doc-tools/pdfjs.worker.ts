/**
 * Worker của pdf.js, đóng gói cùng app (cùng origin - Web Worker không chạy được script khác origin).
 * Import là đủ: pdf.worker tự gắn vào `self` khi chạy trong worker. Bản legacy (có polyfill) - xem `pdfjs.ts`.
 */
import 'pdfjs-dist/legacy/build/pdf.worker.min.mjs';
