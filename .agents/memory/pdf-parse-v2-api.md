---
name: pdf-parse v2 API
description: pdf-parse v2.x replaced the old v1 default-export-function API with a class-based PDFParse API; don't assume the classic `pdfParse(buffer)` signature.
---

The `pdf-parse` npm package changed its public API significantly at v2. The old, widely-documented v1 usage (`const pdfParse = require("pdf-parse"); const data = await pdfParse(buffer); data.text; data.numpages;`) no longer applies.

**Why:** v2 exports a `PDFParse` class instead of a default function, and its ESM entry point has no `default` export at all — importing `.default` silently type-errors (`Property 'default' does not exist`). Page count also moved from `numpages` to `total` on the result of `getText()`.

**How to apply:** With pdf-parse v2+, use:
```js
const { PDFParse } = await import("pdf-parse");
const parser = new PDFParse({ data: buffer });
const result = await parser.getText(); // { text, total, pages }
await parser.destroy();
```
Before wiring up any pdf-parse integration, check the installed version in `package.json`/lockfile — if it's v2+, use the class API above, not the v1 function-call pattern from older tutorials/training data.
