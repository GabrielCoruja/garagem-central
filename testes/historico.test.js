/*
  O histórico da central. As regras de gravação valem sem banco; o resto usa um MongoDB de verdade:
    MONGO_URL=mongodb://localhost:27017 npm test
*/
import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { MongoClient } from 'mongodb';
import { Drafts, History } from '../servidor/historico.mjs';

const at = (minute, second = 0) => new Date(Date.UTC(2026, 11, 22, 15, minute, second)).toISOString();
const message = (id, { story = id, time = at(0), status = 'flying', attempts = 0, ...rest } = {}) => ({
  specversion: '1.0', id, source: '/garagem/store', type: 'order.created', time, correlationid: story, data: { orderId: story },
  from: 'store', to: [{ name: 'workshop', status, attempts, at: null, queuedAt: 1 }], ...rest,
});

describe('o que falta gravar', () => {
  test('grava uma vez só o recado que mudou várias vezes', async () => {
    const written = [];
    const drafts = new Drafts(async (messages) => { written.push(messages.map(({ id }) => id)); });
    ['a', 'b', 'a'].forEach((id) => drafts.add(message(id)));
    await drafts.flush();
    await drafts.flush();
    assert.deepEqual(written, [['a', 'b']]);
  });

  test('com o banco fora do ar nada se perde, e só avisa quando gravou de verdade', async () => {
    const written = [];
    let up = false;
    const drafts = new Drafts(async (messages) => {
      if (!up) throw new Error('banco fora do ar');
      written.push(...messages.map(({ id }) => id));
    });
    let told = false;
    drafts.add(message('a'));
    drafts.saved().then(() => { told = true; });
    await assert.rejects(drafts.flush(), /fora do ar/);
    drafts.add(message('b'));
    assert.equal(told, false);
    up = true;
    await drafts.flush();
    await Promise.resolve();
    assert.deepEqual(written, ['a', 'b']);
    assert.equal(told, true);
  });

  test('o que muda durante a gravação fica para a próxima', async () => {
    const written = [];
    let release;
    const drafts = new Drafts(async (messages) => {
      written.push(messages.map(({ id, to }) => `${id} ${to[0].status}`));
      if (written.length === 1) await new Promise((resolve) => { release = resolve; });
    });
    drafts.add(message('a'));
    const first = drafts.flush();
    drafts.add(message('a', { status: 'done' }));
    let told = false;
    const second = drafts.saved().then(() => { told = true; });
    release();
    await first;
    assert.equal(told, false);
    await drafts.flush();
    await second;
    assert.deepEqual(written, [['a flying'], ['a done']]);
  });

  test('quem pergunta no meio da gravação espera ela terminar', async () => {
    let release;
    const drafts = new Drafts(() => new Promise((resolve) => { release = resolve; }));
    drafts.add(message('a'));
    const writing = drafts.flush();
    let told = false;
    const answer = drafts.saved().then(() => { told = true; });
    await new Promise(setImmediate);
    assert.equal(told, false);
    release();
    await Promise.all([writing, answer]);
  });

  test('sem nada para gravar, avisa na hora', async () => {
    await new Drafts(async () => assert.fail('não havia nada para gravar')).saved();
  });
});

const url = process.env.MONGO_URL;
describe('no MongoDB', { skip: !url && 'defina MONGO_URL para testar com o banco de verdade' }, () => {
  const name = `teste_${randomUUID().slice(0, 8)}`;
  const address = new URL(url ?? 'mongodb://localhost');
  address.pathname = `/${name}`;
  let history;
  let raw; // para olhar o banco por fora
  const keep = async (...messages) => { messages.forEach((item) => history.add(item)); await history.flush(); };
  const story = (id) => raw.db(name).collection('stories').findOne({ _id: id });

  before(async () => {
    raw = await new MongoClient(address.href).connect();
    history = new History(address.href);
    await history.open();
  });
  beforeEach(() => raw.db(name).collection('stories').deleteMany({}));
  after(async () => {
    await raw.db(name).dropDatabase();
    await Promise.all([raw.close(), history.close()]);
  });

  test('uma conversa é um documento só, com os recados na ordem em que chegaram', async () => {
    await keep(message('pedido', { time: at(1) }));
    await keep(message('resposta', { story: 'pedido', time: at(1, 2), type: 'stock.reserved', from: 'workshop', source: '/garagem/workshop' }));
    const saved = await story('pedido');
    assert.deepEqual(saved.messages.map(({ id }) => id), ['pedido', 'resposta']);
    assert.equal(saved.startedAt.toISOString(), at(1));
    assert.deepEqual(saved.messages[0].data, { orderId: 'pedido' });
  });

  test('o recado que muda de situação é trocado no lugar, sem repetir', async () => {
    await keep(message('entregue', { time: at(2) }), message('eco', { story: 'entregue', time: at(2, 1) }));
    await keep(message('entregue', { time: at(2), status: 'done', attempts: 1 }));
    await keep(message('entregue', { time: at(2), status: 'done', attempts: 1 }));
    const { messages } = await story('entregue');
    assert.deepEqual(messages.map(({ id, to }) => `${id} ${to[0].status}`), ['entregue done', 'eco flying']);
  });

  test('guarda o conteúdo como veio, mesmo parecido com um comando do banco', async () => {
    const data = { orderId: '$$ROOT', note: '$data', items: [{ sku: '$sum' }] };
    await keep(message('cifrao', { data, time: at(3) }));
    assert.deepEqual((await story('cifrao')).messages[0].data, data);
  });

  test('um número de conversa estranho não alcança a conversa dos outros', async () => {
    await keep(message('dona', { time: at(3) }));
    await keep(message('intruso', { story: { $gt: '' }, time: at(3) }));
    assert.deepEqual((await story('dona')).messages.map(({ id }) => id), ['dona']);
  });

  test('não guarda o que só serve para a central acompanhar a fila', async () => {
    await keep(message('limpo', { time: at(4) }));
    assert.deepEqual(Object.keys((await story('limpo')).messages[0].to[0]).sort(), ['at', 'attempts', 'name', 'status']);
  });

  test('um recado que o banco recusa não segura os outros', async () => {
    const giant = message('gigante', { time: at(5), data: { text: 'x'.repeat(17 * 1024 * 1024) } });
    await keep(giant, message('normal', { time: at(5) }));
    assert.equal(await story('gigante'), null);
    assert.equal((await story('normal')).messages.length, 1);
    await history.saved();
  });

  test('entrega as conversas mais antigas em páginas, sem repetir nem pular', async () => {
    const started = [['a', at(1)], ['b', at(2)], ['c', at(3)], ['d', at(3)], ['e', at(4)]]; // c e d começaram no mesmo instante
    await keep(...started.map(([id, time]) => message(id, { time })), message('d2', { story: 'd', time: at(6) }));
    const read = async (from) => { const { messages, more } = await history.page({ limit: 2, ...from }); return [messages.map(({ id }) => id), more]; };
    assert.deepEqual(await read({ before: at(5), id: '' }), [['e', 'd', 'd2'], true]);
    assert.deepEqual(await read({ before: at(3), id: 'd' }), [['c', 'b'], true]);
    assert.deepEqual(await read({ before: at(2), id: 'b' }), [['a'], false]);
  });

  test('ao ligar, devolve as últimas conversas e as antigas que ainda não terminaram', async () => {
    await keep(
      message('velha', { time: at(1), status: 'done' }), message('parada', { time: at(2) }), message('com-erro', { time: at(3), status: 'dead' }),
      ...[4, 5, 6].map((minute) => message(`m${minute}`, { time: at(minute), status: 'done' })),
    );
    const ids = (await history.recent(2)).map(({ id }) => id).sort();
    assert.deepEqual(ids, ['com-erro', 'm5', 'm6', 'parada']);
  });

  test('ligado, devolve o que já havia e grava sozinho o que muda', async () => {
    await keep(message('antes', { time: at(1) }));
    const running = new History(address.href);
    const remembered = [];
    const stopped = running.run((messages) => remembered.push(...messages.map(({ id }) => id)));
    running.add(message('durante', { time: at(2) }));
    await running.saved();
    assert.deepEqual(remembered, ['antes']);
    assert.equal((await story('durante')).messages.length, 1);
    running.add(message('no-fim', { time: at(3) }));
    await running.close();
    assert.equal((await story('no-fim')).messages.length, 1);
    await stopped;
  });
});
