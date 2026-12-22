/* O recado só sai da fila da central depois de entrar no histórico. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Mail } from '../servidor/correio.mjs';
import { Journal } from '../servidor/diario.mjs';
import { EVENTS } from '../servidor/topologia.mjs';

const order = { id: 'a', type: 'order.created', source: '/garagem/store', time: '2026-12-22T15:00:00.000Z', data: {} };
const delivery = { content: Buffer.from(JSON.stringify(order)), fields: { exchange: EVENTS, routingKey: order.type }, properties: {} };
const turn = () => new Promise(setImmediate);

function open(saved) {
  const journal = new Journal();
  return { journal, mail: new Mail('amqp://localhost', { journal, history: { saved }, onChange: () => undefined }) };
}

test('mostra o recado na hora, mas só o confirma depois de gravado', async () => {
  let written;
  const { journal, mail } = open(() => new Promise((resolve) => { written = resolve; }));
  const confirmed = [];
  const kept = mail.keep({ ack: (message) => confirmed.push(message) }, delivery);
  await turn();
  assert.equal(journal.messages[0].id, 'a');
  assert.deepEqual(confirmed, []);
  written();
  await kept;
  assert.deepEqual(confirmed, [delivery]);
});

test('se a fila cair antes da confirmação, segue em frente: o recado será entregue de novo', async () => {
  const { journal, mail } = open(async () => undefined);
  const closed = { ack() { throw new Error('Channel closed'); } };
  await mail.keep(closed, delivery);
  await mail.keep(closed, delivery);
  assert.equal(journal.messages.length, 1);
});

test('conteúdo que a central não entende não a derruba nem trava a fila', async () => {
  const { journal, mail } = open(async () => undefined);
  const confirmed = [];
  for (const content of ['{estragado', 'null', '42', '{}']) await mail.keep({ ack: (message) => confirmed.push(message) }, { ...delivery, content: Buffer.from(content) });
  assert.deepEqual([journal.messages.length, confirmed.length], [0, 4]);
});
