import { describe, expect, it } from 'vitest';
import { toCsv } from './csv';

const body = (csv: string) => csv.replace(/^﻿/, '');

describe('toCsv', () => {
  it('writes a header and rows, with a byte-order mark so Excel reads UTF-8', () => {
    const csv = toCsv(['Name', 'Amount'], [['Amina Yusuf', 8500]]);
    expect(csv.startsWith('﻿')).toBe(true);
    expect(body(csv)).toBe('Name,Amount\r\nAmina Yusuf,8500\r\n');
  });

  it('quotes a value with a comma, a quote or a line break, so the columns do not slip', () => {
    expect(body(toCsv(['A'], [['Lagos, Ikeja'], ['say "yes"'], ['two\nlines']]))).toBe(
      'A\r\n"Lagos, Ikeja"\r\n"say ""yes"""\r\n"two\nlines"\r\n',
    );
  });

  it('writes typed text that starts like a formula as text, never as a formula', () => {
    const csv = body(toCsv(['A'], [['=HYPERLINK("x")'], ['+234 803'], ['-5'], ['@sum']]));
    expect(csv).toBe('A\r\n"\'=HYPERLINK(""x"")"\r\n\'+234 803\r\n\'-5\r\n\'@sum\r\n');
  });

  it('leaves a number alone, even a negative one, and writes nothing for an empty value', () => {
    expect(body(toCsv(['A', 'B', 'C'], [[-250, null, undefined]]))).toBe('A,B,C\r\n-250,,\r\n');
  });
});
