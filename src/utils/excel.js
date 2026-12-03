import ExcelJS from 'exceljs';

/** Streams an .xlsx file. columns = [{ header, key, width }], rows = plain objects. */
export async function sendSheet(res, filename, sheetName, columns, rows) {
  const wb = new ExcelJS.Workbook(); wb.creator = 'ILLAM360'; wb.created = new Date();
  const ws = wb.addWorksheet(sheetName.slice(0, 30));
  ws.columns = columns.map((c) => ({ header: c.header, key: c.key, width: c.width || 18 }));
  rows.forEach((r) => ws.addRow(r));
  const head = ws.getRow(1); head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  head.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF142D4E' } }; c.alignment = { vertical: 'middle' }; });
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}.xlsx"`);
  await wb.xlsx.write(res); res.end();
}
export const fmtDate = (d) => (d ? new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }) : '');
