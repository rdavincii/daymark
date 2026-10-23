import { describe, expect, it } from 'vitest';
import { buildJson, csvCell, toCsv } from '@/lib/export';

describe('export', () => {
  it('quotes commas, quotes and newlines', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('a\nb')).toBe('"a\nb"');
  });
  it('neutralises spreadsheet formulas but keeps plain numbers', () => {
    expect(csvCell('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(csvCell('@cmd')).toBe("'@cmd");
    expect(csvCell('-5')).toBe('-5');
    expect(csvCell(3)).toBe('3');
  });
  it('handles null and arrays', () => {
    expect(csvCell(null)).toBe('');
    expect(csvCell([1, 2])).toBe('"[1,2]"');
  });
  it('builds a CSV with a header and CRLF rows', () => {
    expect(toCsv([{ a: 1, b: 'x' }, { a: 2, b: null }], ['a', 'b'])).toBe('a,b\r\n1,x\r\n2,\r\n');
  });
  it('builds JSON with metadata', () => {
    const j = JSON.parse(buildJson({ habits: [{ name: 'Read' }] }, { exportedAt: '2026-10-23T00:00:00Z' }));
    expect(j.app).toBe('Daymark');
    expect(j.tables.habits[0].name).toBe('Read');
  });
});
