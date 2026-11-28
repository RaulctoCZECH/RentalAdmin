import { unzipSync, strFromU8 } from '../../node_modules/fflate/esm/index.mjs';

function decodeXmlEntities(value) {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

export function parseWorkbook(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const files = unzipSync(bytes);
  const workbookXml = strFromU8(files['xl/workbook.xml']);
  const stylesXml = strFromU8(files['xl/styles.xml']);
  const sharedStringsXml = files['xl/sharedStrings.xml'] ? strFromU8(files['xl/sharedStrings.xml']) : '';
  const sharedStrings = Array.from(sharedStringsXml.matchAll(/<si>([\s\S]*?)<\/si>/g), (match) =>
    Array.from(match[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g), (t) => decodeXmlEntities(t[1])).join(''),
  );

  const numFmts = new Map();
  for (const match of stylesXml.matchAll(/<numFmt\s+numFmtId="(\d+)"\s+formatCode="([^"]*)"\s*\/>/g)) {
    numFmts.set(Number(match[1]), decodeXmlEntities(match[2]));
  }

  const cellXfsSection = stylesXml.match(/<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/)?.[1] ?? '';
  const cellXfs = Array.from(cellXfsSection.matchAll(/<xf\b([^>]*)>/g), (match) => {
    const attrs = match[1];
    const numFmtId = attrs.match(/numFmtId="(\d+)"/)?.[1];
    const fontId = attrs.match(/fontId="(\d+)"/)?.[1];
    const fillId = attrs.match(/fillId="(\d+)"/)?.[1];
    return {
      numFmtId: numFmtId ? Number(numFmtId) : undefined,
      formatCode: numFmtId ? numFmts.get(Number(numFmtId)) : undefined,
      fontId: fontId ? Number(fontId) : undefined,
      fillId: fillId ? Number(fillId) : undefined,
    };
  });

  const sheets = Array.from(workbookXml.matchAll(/<sheet\b([^>]+?)\/>/g), (match, idx) => {
    const attrs = match[1];
    const name = attrs.match(/name="([^"]+)"/)?.[1] ?? '';
    const xml = strFromU8(files[`xl/worksheets/sheet${idx + 1}.xml`]);
    const cells = new Map();
    const rowHeights = new Map();
    for (const rowMatch of xml.matchAll(/<row\b([^>]*)>/g)) {
      const rowAttrs = rowMatch[1];
      const r = Number(rowAttrs.match(/\br="(\d+)"/)?.[1] ?? 0);
      const ht = rowAttrs.match(/\bht="([^"]+)"/)?.[1];
      if (r && ht) rowHeights.set(r, Number(ht));
    }
    for (const cellMatch of xml.matchAll(/<c\s+([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const cellAttrs = cellMatch[1];
      const inner = cellMatch[2] ?? '';
      const ref = cellAttrs.match(/r="([A-Z]+\d+)"/)?.[1];
      if (!ref) continue;
      const t = cellAttrs.match(/t="([^"]+)"/)?.[1] ?? 'n';
      const sAttr = cellAttrs.match(/s="(\d+)"/)?.[1];
      const styleIndex = sAttr ? Number(sAttr) : undefined;
      const rawV = inner.match(/<v>([\s\S]*?)<\/v>/)?.[1];
      const hasFormula = /<f\b/.test(inner);
      let value = null;
      if (rawV !== undefined) {
        value = t === 's' ? (sharedStrings[Number(rawV)] ?? '') : Number(rawV);
      }
      cells.set(ref, {
        type: t,
        value,
        hasFormula,
        styleIndex,
        formatCode: styleIndex !== undefined ? cellXfs[styleIndex]?.formatCode : undefined,
      });
    }
    const cols = Array.from(xml.matchAll(/<col\b[^>]*width="([^"]+)"[^>]*\/>/g), (m) => Number(m[1]));
    const autoFilter = xml.match(/<autoFilter\s+ref="([^"]+)"/)?.[1] ?? null;
    const freezePane = xml.match(/<pane\b([^>]*)\/>/)?.[1] ?? null;
    return { name, xml, cells, rowHeights, cols, autoFilter, freezePane };
  });

  return { workbookXml, stylesXml, sharedStrings, sheets, cellXfs };
}
