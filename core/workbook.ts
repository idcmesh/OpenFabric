import { Zip, ZipDeflate, strToU8 } from 'fflate';
import { Result, Snapshot, draft } from './engine.js';
import { Project } from './config.js';
import { sheets, row, safe, Cell } from './report.js';

const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const relationships =
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">';
const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
const styles = `<styleSheet xmlns="${main}">
<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF0369A1"/></patternFill></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
const escape = (text: string) =>
  text
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
function column(n: number): string {
  return (n > 26 ? column(Math.floor((n - 1) / 26)) : '') + String.fromCharCode(65 + ((n - 1) % 26));
}

// Emit worksheet XML into synchronous deflate in bounded blocks. Only the
// compressed output and a limited dictionary of common values survive a block.
export async function workbook(r: Result, p: Project, a?: Snapshot): Promise<ArrayBuffer> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  const zip = new Zip((err, data) => {
    if (err) throw err;
    chunks.push(data);
    size += data.length;
  });
  function open(path: string) {
    const file = new ZipDeflate(path, { level: 3 });
    zip.add(file);
    return (text: string, final = true) => file.push(strToU8(text), final);
  }
  const tables = sheets(r, p, a);
  const shared = new Map<string, number>();
  let count = 0;
  let types =
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>';
  let refs = relationships;
  function part(id: string, kind: string, path: string) {
    const type = kind === 'officeDocument' ? 'sheet.main' : kind;
    types += '<Override PartName="/xl/' + path + '" ContentType="' + mime + type + '+xml"/>';
    const entry =
      '<Relationship Id="' +
      id +
      '" Type="' +
      rel +
      '/' +
      kind +
      '" Target="' +
      (kind === 'officeDocument' ? 'xl/' : '') +
      path +
      '"/>';
    if (kind === 'officeDocument') open('_rels/.rels')(xml + relationships + entry + '</Relationships>');
    else refs += entry;
  }
  part('rId1', 'officeDocument', 'workbook.xml');
  part('styles', 'styles', 'styles.xml');
  part('strings', 'sharedStrings', 'sharedStrings.xml');
  open('xl/styles.xml')(xml + styles);
  let book =
    xml +
    '<workbook xmlns="' +
    main +
    '" xmlns:r="' +
    rel +
    '"><bookViews><workbookView/></bookViews><sheets>';
  for (const [index, [name, rows]] of tables.entries()) {
    const id = index + 1,
      path = 'worksheets/sheet' + id + '.xml';
    part('rId' + id, 'worksheet', path);
    book += '<sheet name="' + escape(name) + '" sheetId="' + id + '" r:id="rId' + id + '"/>';
    const write = open('xl/' + path);
    const mapping = name.startsWith('08');
    const width = rows.reduce((n, line) => Math.max(n, line.length), 0);
    const columns = Array.from({ length: width }, (_, i) => column(i + 1));
    const length = rows.length + (mapping ? r.edges.length : 0);
    let block =
      xml +
      `<worksheet xmlns="${main}"><dimension ref="A1:${column(width)}${length}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>`;
    for (let i = 1; i <= width; i++)
      block +=
        '<col min="' +
        i +
        '" max="' +
        i +
        '" width="' +
        (i === 1 ? 34 : i === 3 ? 44 : 23) +
        '" customWidth="1"/>';
    block += '</cols><sheetData>';
    for (let n = 1; n <= length; n++) {
      const cells: Cell[] = n <= rows.length ? rows[n - 1] : row(r, n - rows.length - 1);
      block +=
        '<row r="' + n + '"' + (n === 1 ? ' ht="22" customHeight="1" s="1" customFormat="1"' : '') + '>';
      for (let j = 0; j < cells.length; j++) {
        const v = safe(cells[j]);
        if (v == null) continue;
        block += '<c r="' + columns[j] + n + '"' + (n === 1 ? ' s="1"' : '');
        if (typeof v === 'number') block += '><v>' + v + '</v></c>';
        else {
          let key = shared.get(v);
          if (key === undefined && shared.size < 4096) {
            key = shared.size;
            shared.set(v, key);
          }
          if (key === undefined)
            block += ' t="inlineStr"><is><t xml:space="preserve">' + escape(v) + '</t></is></c>';
          else {
            count++;
            block += ' t="s"><v>' + key + '</v></c>';
          }
        }
      }
      block += '</row>';
      if (block.length >= 65536) {
        write(block, false);
        block = '';
      }
    }
    write(
      block +
        '</sheetData><headerFooter><oddHeader>' +
        escape(draft) +
        '</oddHeader></headerFooter></worksheet>',
    );
  }
  open('xl/sharedStrings.xml')(
    xml +
      '<sst xmlns="' +
      main +
      '" count="' +
      count +
      '" uniqueCount="' +
      shared.size +
      '">' +
      Array.from(shared.keys(), (v) => '<si><t xml:space="preserve">' + escape(v) + '</t></si>').join(
        '',
      ) +
      '</sst>',
  );
  open('xl/workbook.xml')(book + '</sheets></workbook>');
  open('xl/_rels/workbook.xml.rels')(xml + refs + '</Relationships>');
  open('[Content_Types].xml')(xml + types + '</Types>');
  zip.end();
  const buffer = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    buffer.set(chunk, offset);
    offset += chunk.length;
  }
  return buffer.buffer;
}
