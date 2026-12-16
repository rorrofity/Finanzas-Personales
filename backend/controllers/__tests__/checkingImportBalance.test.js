jest.mock('../../config/database', () => ({}));
jest.mock('../../services/fintocBankBalanceService', () => ({ refreshBalance: jest.fn() }));

const XLSX = require('xlsx');
const Checking = require('../../models/Checking');
const { refreshBalance } = require('../../services/fintocBankBalanceService');
const { importFile } = require('../checkingController');

const bulkImport = jest.spyOn(Checking.prototype, 'bulkImport');
const setKnownBalance = jest.spyOn(Checking.prototype, 'setKnownBalance');

function cartola(rows = [['16/12/2026', 'Movimiento de prueba', 500, 0, 9500]]) {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([
    ['Fecha', 'Descripción', 'Cargos', 'Abonos', 'Saldo'],
    ...rows,
  ]), 'Movimientos');
  return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' });
}

async function importCartola(actorId = 'owner', rows) {
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  await importFile({ user: { id: 'owner' }, actorId, spacePerms: { isOwner: actorId === 'owner' }, file: { buffer: cartola(rows) } }, res);
  expect(res.status).not.toHaveBeenCalled();
  return res.json.mock.calls[0][0];
}

beforeEach(() => {
  bulkImport.mockResolvedValue({ inserted: 1, skipped: 0 });
  setKnownBalance.mockResolvedValue({});
  refreshBalance.mockResolvedValue({ state: 'available', freshness: 'current', amount: '8300' });
});

test('cartola guarda su saldo histórico y consulta el saldo canónico después de guardar los movimientos', async () => {
  expect(await importCartola()).toEqual({ inserted: 1, skipped: 0, total: 1, saldoActual: 9500, bankBalanceRefresh: 'current' });
  expect(setKnownBalance).toHaveBeenCalledWith('owner', 9500, '2026-12-16');
  expect(refreshBalance).toHaveBeenCalledWith('owner');
  expect(bulkImport.mock.invocationCallOrder[0]).toBeLessThan(refreshBalance.mock.invocationCallOrder[0]);
});

test('reimportar una cartola ya cargada consulta Fintoc y conserva el aviso si sigue desactualizado', async () => {
  bulkImport.mockResolvedValue({ inserted: 0, skipped: 1 });
  refreshBalance.mockResolvedValue({ state: 'available', freshness: 'stale' });
  expect(await importCartola()).toMatchObject({ inserted: 0, skipped: 1, bankBalanceRefresh: 'stale' });
  expect(refreshBalance).toHaveBeenCalledTimes(1);
});

test('una falla bancaria conserva la importación exitosa y no expone detalles del proveedor', async () => {
  refreshBalance.mockRejectedValue(new Error('PRIVATE provider response'));
  expect(await importCartola()).toEqual({ inserted: 1, skipped: 0, total: 1, saldoActual: 9500, bankBalanceRefresh: 'failed' });
});

test('un miembro que importa en un hogar ajeno no consulta el banco del titular', async () => {
  expect(await importCartola('member')).toMatchObject({ inserted: 1, bankBalanceRefresh: 'skipped' });
  expect(refreshBalance).not.toHaveBeenCalled();
});

test.each([0, -500])('el saldo válido %s se guarda con la fecha de su fila, sin confundirlo con una celda vacía', async amount => {
  const rows = [
    ['01/12/2026', 'Movimiento anterior', 500, 0, 1000],
    ['16/12/2026', 'Movimiento sin saldo', 300, 0, ''],
    ['15/12/2026', 'Movimiento con saldo', 500, 0, amount],
  ];
  expect(await importCartola('owner', rows)).toMatchObject({ saldoActual: amount, total: 3 });
  expect(setKnownBalance).toHaveBeenCalledWith('owner', amount, '2026-12-15');
});
