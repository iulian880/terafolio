import 'fake-indexeddb/auto';
import { strToU8, zipSync } from 'fflate';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { CLIENT_DEFAULTS, uuid7 } from '@terafolio/shared';
import { ImportClients } from './ImportClients';
import { parseCSV, previewRows, readClientSheet } from './import-clients';
import { parseXlsx } from './xlsx';
import { selectClients, useEntities } from '../../local/entities';
import { localDb, wipeLocal } from '../../local/db';
import { vault } from '../../local/vault';
import { clearToasts } from '../../ui';

const today = '2026-03-22';

it('reads Romanian headings, quoted multiline cells, missing fields and leading zeros', () => {
  const csv =
    '\ufeffCod;Nume pacient;Status;Observații;Data începerii;Vârstă (ani);Ignorată\r\n001;Ana;În pauză;"a; ""b""\nc";28.2.2026;32;abc\nZZ;;;;;;';
  const { items, ignored } = previewRows(parseCSV(csv), [], today, 200);
  expect(ignored).toEqual(['Ignorată']);
  expect(items[0]?.draft).toMatchObject({
    code: '001',
    displayName: 'Ana',
    status: 'pauza',
    notes: 'a; "b"\nc',
    age: 32,
    startDate: '2026-02-28',
  });
  expect(items[1]?.draft).toMatchObject({ code: 'ZZ', startDate: today, fee: 200, age: null });
});

it('flags duplicates across files and the library, dates, fees and malformed rows', async () => {
  const csv = 'cod,tarif,data\n zz ,,,\nac,10,\nAc,30,\nQT,-2,31.02.2026\nRR,0,,x';
  const { items } = previewRows(parseCSV(csv), ['ZZ'], today, 0);
  expect(items.map((i) => i.issue)).toEqual([
    'Cod deja în bibliotecă',
    undefined,
    'Cod repetat în fișier',
    expect.stringContaining('Dată incorectă'),
    'Mai multe valori decât coloane',
  ]);
  expect(() => parseCSV('Cod,Nume\nA,"oops')).toThrow('ghilimelele');
  expect(() => previewRows(parseCSV('Cod;cod client\nA;B'), [], today, 0)).toThrow('antetul');
  expect(() => parseCSV('Cod\n' + 'A\n'.repeat(251))).toThrow('250');
  await expect(readClientSheet(new File(['x'], 'test.xls'))).rejects.toThrow('xlsx');
  await expect(readClientSheet(new File([new Uint8Array(2100000)], 'test.xlsx'))).rejects.toThrow(
    '2 MB',
  );
});

function book(cell = '<v>45292</v>') {
  return zipSync({
    'xl/workbook.xml': strToU8(
      '<workbook xmlns:r="urn:rels"><sheets><sheet r:id="rId3"/></sheets></workbook>',
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      '<Relationships><Relationship Id="rId3" Target="/xl/worksheets/sheet2.xml"/></Relationships>',
    ),
    'xl/sharedStrings.xml': strToU8('<sst><si><t>Cod</t></si><si><t>Data începerii</t></si></sst>'),
    'xl/worksheets/sheet2.xml': strToU8(
      '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row><row r="2" hidden="1"><c r="A2"><v>3</v></c></row><row r="3"><c r="A3" t="inlineStr"><is><t>ax</t></is></c><c r="C3">' +
        cell +
        '</c></row></sheetData></worksheet>',
    ),
  });
}

it('reads only first sheet values from xlsx, skips hidden rows and rejects formulas', () => {
  const { rows, date1904 } = parseXlsx(book());
  const { items } = previewRows(rows, [], today, 10, true, date1904);
  expect(items).toHaveLength(1);
  expect(items[0]).toMatchObject({ row: 3, draft: { code: 'AX', startDate: '2024-01-01' } });
  expect(() => parseXlsx(book('<f>1+2</f><v>3</v>'))).toThrow('formule');
  expect(() => parseXlsx(new Uint8Array(40))).toThrow('Excel');
});

it('previews locally, rechecks new duplicates on confirmation, then persists only encrypted records', async () => {
  await vault.unlock({ userId: 'import-test', dekRaw: crypto.getRandomValues(new Uint8Array(32)) });
  const done = vi.fn();
  const user = userEvent.setup();
  const view = render(<ImportClients close={vi.fn()} done={done} />);
  const choose = (csv: string) => {
    const file = Object.assign(new File([csv], 'client.csv'), {
      arrayBuffer: async () => new TextEncoder().encode(csv).buffer,
    });
    fireEvent.change(screen.getByLabelText('Fișier de import'), { target: { files: [file] } });
  };
  try {
    choose('Cod;Nume\nAB;Ana Test');
    expect(await screen.findByText('AB · Ana Test')).toBeVisible();
    expect(selectClients(useEntities.getState())).toHaveLength(0);
    useEntities.getState().create('client', uuid7(), {
      ...CLIENT_DEFAULTS,
      code: 'AB',
      number: 1,
      numberProvisional: true,
      startDate: today,
    });
    await user.click(screen.getByRole('button', { name: 'Confirmă importul' }));
    expect(await screen.findByText(/Biblioteca s-a schimbat/)).toBeVisible();
    expect(done).not.toHaveBeenCalled();
    choose('Cod;Nume\nBX;Ana Test\nCC;Ilinca Test');
    expect(await screen.findByText('CC · Ilinca Test')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Confirmă importul' }));
    await waitFor(() => expect(done).toHaveBeenCalledOnce());
    const added = selectClients(useEntities.getState()).find((c) => c.data.code === 'CC');
    if (!added) throw Error('missing record');
    const stored = await localDb.records.get(added.id);
    if (!stored?.env) throw Error('missing encrypted data');
    expect(JSON.stringify(stored)).not.toContain('Ilinca Test');
    expect(await vault.decrypt(added.id, stored.env)).toMatchObject({
      data: { displayName: 'Ilinca Test', number: 3, numberProvisional: true },
    });
  } finally {
    view.unmount();
    clearToasts();
    await vault.lock();
    await wipeLocal();
  }
});
