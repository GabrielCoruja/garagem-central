/* O diário da central: em que pé está cada recado, só pelo que o RabbitMQ conta. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Journal } from '../servidor/diario.mjs';
import { CONSUMERS } from '../servidor/topologia.mjs';
import rental from '../demo/rental.js';
import workshop from '../demo/workshop.js';
import store from '../demo/store.js';
import meets from '../demo/meets.js';

function open() {
  let now = Date.UTC(2026, 11, 22, 15);
  const told = []; // o que o diário avisou que mudou
  const journal = new Journal({ keep: 5, clock: () => now, onMessage: ({ id, to }) => told.push(`${id} ${to[0]?.status}`) });
  const send = (id, type = 'order.created') => { now += 10; journal.publish({ id, type, source: '/garagem/store', time: new Date(now).toISOString(), data: {} }); };
  const look = (name, ready, consumers = 1) => { now += 10; journal.depth(name, { ready, consumers, askedAt: now }); };
  const status = (id) => journal.messages.find((message) => message.id === id).to.map((target) => target.status).join();
  return { journal, send, look, status, told, advance: (ms) => { now += ms; } };
}

/** Um recado como o histórico devolve: sem o que só vale enquanto a central está no ar. */
const stored = (id, minute, status = 'done') => ({
  id, type: 'order.created', source: '/garagem/store', correlationid: id, time: new Date(Date.UTC(2026, 11, 22, 14, minute)).toISOString(), data: {},
  from: 'store', to: [{ name: 'workshop', status, attempts: status === 'done' ? 1 : 0, at: null }],
});

test('as ligações do servidor são as mesmas da demonstração', () => {
  Object.entries({ rental, workshop, store, meets }).forEach(([name, service]) => {
    assert.deepEqual([...CONSUMERS[name]].sort(), Object.keys(service.consumes).sort());
  });
});

test('quem está desligado acumula, e ao voltar lê em ordem', () => {
  const { journal, send, look, status } = open();
  ['a', 'b', 'c'].forEach((id) => send(id));
  look('workshop', 3, 0);
  assert.equal(journal.snapshot().power.workshop, false);
  assert.equal(journal.snapshot().queues.workshop.length, 3);
  look('workshop', 1);
  assert.deepEqual(['a', 'b', 'c'].map(status), ['done', 'done', 'flying']);
  look('workshop', 0);
  assert.equal(status('c'), 'done');
});

test('recado recusado espera antes de contar como entregue', () => {
  const { journal, send, look, status, advance } = open();
  send('a');
  journal.reject('workshop', 'a', 1);
  look('workshop', 0);
  assert.equal(status('a'), 'retrying');
  advance(5_100);
  look('workshop', 0);
  assert.equal(status('a'), 'done');
});

test('três falhas levam à fila de erros, e dá para mandar de volta ou descartar', () => {
  const { journal, send, look, status } = open();
  send('a');
  journal.bury('workshop', { id: 'a', type: 'order.created', source: '/garagem/store', data: {} }, 3, 'Pedido sem itens');
  assert.equal(journal.snapshot().dead.workshop.length, 1);
  assert.equal(journal.messages[0].to[0].error, 'Pedido sem itens');
  journal.retry('workshop');
  assert.equal(status('a'), 'flying');
  look('workshop', 0);
  assert.equal(status('a'), 'done');
});

test('guarda os últimos recados sem esquecer os que ainda não terminaram', () => {
  const { journal, send, look } = open();
  send('preso');
  look('workshop', 1, 0);
  Array.from({ length: 9 }, (_, i) => send(`x${i}`, 'rental.started'));
  assert.equal(journal.messages.length, 5);
  assert.ok(journal.messages.some(({ id }) => id === 'preso'));
});

test('conta também os recados de antes da central ligar', () => {
  const { journal, look } = open();
  look('store', 4, 0);
  assert.equal(journal.snapshot().queues.store.length, 4);
});

test('avisa cada mudança uma vez, para o histórico gravar', () => {
  const { journal, send, look, told, advance } = open();
  send('a');
  look('workshop', 1);
  journal.reject('workshop', 'a', 1);
  advance(5_100);
  look('workshop', 0);
  look('workshop', 0);
  journal.bury('workshop', { id: 'b', type: 'order.created', source: '/garagem/store', data: {} }, 3, 'Pedido sem itens');
  journal.retry('workshop');
  journal.bury('workshop', { id: 'b' }, 3, 'Pedido sem itens');
  journal.drop('workshop');
  assert.deepEqual(told, ['a flying', 'a retrying', 'a done', 'b flying', 'b dead', 'b flying', 'b dead', 'b dropped']);
});

test('ao ligar, lembra do que o histórico guardou e termina o que ficou pela metade', () => {
  const { journal, look, status, told } = open();
  journal.restore([stored('novo', 9, 'flying'), stored('velho', 5), stored('meio', 7, 'flying')]);
  assert.deepEqual(journal.messages.map(({ id }) => id), ['velho', 'meio', 'novo']);
  assert.deepEqual(told, []);
  look('workshop', 1);
  assert.deepEqual(['meio', 'novo'].map(status), ['done', 'flying']);
  look('workshop', 0);
  assert.deepEqual(told, ['meio done', 'novo done']);
});

test('recado que esperava outra tentativa não conta como entregue só porque a central religou', () => {
  const { journal, look, status, advance } = open();
  journal.restore([stored('a', 5, 'retrying')]);
  look('workshop', 0);
  assert.equal(status('a'), 'retrying');
  advance(5_100);
  look('workshop', 0);
  assert.equal(status('a'), 'done');
});

test('o que chegou antes de o histórico responder não volta para uma versão velha', () => {
  const { journal, send, look, status } = open();
  send('a');
  look('workshop', 0);
  journal.restore([stored('a', 5, 'flying'), stored('b', 4)]);
  assert.equal(status('a'), 'done');
  assert.deepEqual(journal.messages.map(({ id }) => id), ['b', 'a']);
});

test('recado sem hora vale a hora em que chegou', () => {
  const { journal } = open();
  journal.publish({ id: 'a', type: 'order.created', source: '/garagem/store', data: {} });
  journal.publish({ id: 'b', type: 'order.created', source: '/garagem/store', time: 'ontem', data: {} });
  assert.deepEqual(journal.messages.map(({ time }) => time), ['2026-12-22T15:00:00.000Z', '2026-12-22T15:00:00.000Z']);
});
