/* O que a central responde pela web, com a fila e o histórico no lugar dos de verdade. */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../servidor/app.mjs';
import { Journal } from '../servidor/diario.mjs';
import { missing } from './imports.mjs';

const history = { up: true, async page(from) { if (!this.up) throw new Error('fora do ar'); this.asked = from; return { messages: [{ id: 'a' }], more: false }; } };
let server;
let address;
before(async () => {
  const { app } = createApp({ journal: new Journal(), mail: { channel: {} }, history });
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  address = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

test('entrega tudo o que o painel e a tela dividida importam', async () => {
  for (const page of ['/', '/lado-a-lado/']) {
    const { lost, seen } = await missing(address + page);
    assert.ok(seen.includes('/ui/source.js'), 'os imports precisam ser seguidos até o fim');
    assert.deepEqual(lost, []);
  }
});

test('o histórico responde a partir de uma conversa', async () => {
  const response = await fetch(`${address}/api/history?before=2026-12-22T15:00:00.000Z&id=pedido`);
  assert.deepEqual([response.status, await response.json()], [200, { messages: [{ id: 'a' }], more: false }]);
  assert.deepEqual(history.asked, { before: new Date('2026-12-22T15:00:00.000Z'), id: 'pedido' });
});

test('recusa uma data que não existe', async () => {
  for (const query of ['', '?before=ontem', '?before[$gt]=1']) assert.equal((await fetch(`${address}/api/history${query}`)).status, 400);
});

test('sem o MongoDB, o histórico avisa e a central continua de pé', async () => {
  history.up = false;
  assert.equal((await fetch(`${address}/api/history?before=2026-12-22`)).status, 503);
  const health = await fetch(`${address}/health`);
  assert.deepEqual([health.status, await health.json()], [200, { status: 'UP', history: 'DOWN' }]);
  history.up = true;
});
