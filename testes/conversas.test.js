/* As conversas do painel: as que chegam ao vivo e as que vêm do histórico, juntas e na ordem certa. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Stories, startedAt } from '../painel/conversas.js';

const at = (minute, second = 0) => new Date(Date.UTC(2026, 11, 22, 15, minute, second)).toISOString();
const message = (id, minute, { story = id, second = 0, status = 'done' } = {}) => ({ id, correlationid: story, time: at(minute, second), type: 'order.created', from: 'store', to: [{ name: 'workshop', status }], data: {} });
const ids = (stories) => stories.shown.map(([id]) => id);
const many = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => message(`c${String(from + i).padStart(2, '0')}`, from + i));

/** Um histórico com páginas, como o do servidor, que anota cada pedido. */
function archive(messages, limit = 8) {
  const asked = [];
  const sorted = [...messages].sort((a, b) => Date.parse(b.time) - Date.parse(a.time));
  const read = async ({ before, id }) => {
    asked.push(before);
    const older = sorted.filter((item) => item.time < before || (item.time === before && item.id < id));
    return { messages: older.slice(0, limit), more: older.length > limit };
  };
  return { read, asked };
}

test('mostra as oito conversas mais novas, cada uma com os recados em ordem', () => {
  const stories = new Stories();
  stories.add([...many(1, 10), message('resposta', 10, { story: 'c10', second: 2 })]);
  assert.deepEqual(ids(stories), ['c10', 'c09', 'c08', 'c07', 'c06', 'c05', 'c04', 'c03']);
  assert.deepEqual(stories.shown[0][1].map(({ id }) => id), ['c10', 'resposta']);
});

test('a situação mais nova de um recado vale, e o que a central esqueceu continua na página', () => {
  const stories = new Stories();
  stories.add([message('a', 1), message('b', 2, { status: 'flying' })]);
  stories.add([message('b', 2, { status: 'done' })]);
  assert.deepEqual(ids(stories), ['b', 'a']);
  assert.equal(stories.shown[0][1][0].to[0].status, 'done');
});

test('o histórico completa a conversa que chegou pela metade, sem desfazer o que veio ao vivo', async () => {
  const { read } = archive([message('pedido', 1), message('resposta', 1, { story: 'pedido', second: 5, status: 'flying' })]);
  const stories = new Stories(read);
  stories.add([message('resposta', 1, { story: 'pedido', second: 5, status: 'done' })]);
  await stories.lookAhead();
  assert.deepEqual(stories.shown[0][1].map(({ id, to }) => `${id} ${to[0].status}`), ['pedido done', 'resposta done']);
});

test('só oferece mais quando há mais, e uma página por vez', async () => {
  const { read, asked } = archive(many(1, 20));
  const stories = new Stories(read);
  stories.add(many(17, 20));
  assert.equal(stories.hasMore, false);
  await stories.lookAhead();
  assert.deepEqual([ids(stories).length, stories.hasMore], [8, true]);
  await stories.showMore();
  assert.deepEqual([ids(stories).length, ids(stories).at(-1), stories.hasMore], [16, 'c05', true]);
  await stories.showMore();
  assert.deepEqual([ids(stories).length, ids(stories).at(-1), stories.hasMore], [20, 'c01', false]);
  const before = asked.length;
  await stories.lookAhead();
  assert.equal(asked.length, before, 'o histórico acabou, não precisa perguntar de novo');
});

test('com o histórico fora do ar, deixa tentar de novo e não perde o que já mostrava', async () => {
  const { read } = archive(many(1, 12));
  let up = false;
  const stories = new Stories((from) => (up ? read(from) : Promise.reject(new Error('fora do ar'))));
  stories.add(many(9, 12));
  await assert.rejects(stories.lookAhead(), /fora do ar/);
  assert.deepEqual([ids(stories).length, stories.hasMore], [4, true]);
  await assert.rejects(stories.showMore(), /fora do ar/);
  assert.equal(ids(stories).length, 4);
  up = true;
  await stories.showMore();
  assert.deepEqual([ids(stories).length, stories.hasMore], [12, false]);
});

test('um histórico que repete a mesma página não prende a tela', { timeout: 2000 }, async () => {
  let asked = 0;
  const stories = new Stories(async () => { asked += 1; if (asked > 50) throw new Error('laço sem fim'); return { messages: many(1, 2), more: true }; });
  await stories.lookAhead();
  assert.deepEqual([ids(stories), stories.hasMore], [['c02', 'c01'], false]);
});

test('recomeçar esquece tudo', () => {
  const stories = new Stories();
  stories.add(many(1, 12));
  stories.clear();
  stories.add([message('nova', 30)]);
  assert.deepEqual([ids(stories), stories.hasMore], [['nova'], false]);
});

test('a conversa de hoje mostra a hora, e a de outro dia mostra também o dia', () => {
  const now = new Date(2026, 11, 22, 19, 30);
  assert.equal(startedAt(new Date(2026, 11, 22, 18, 8, 40), now), '18:08:40');
  assert.equal(startedAt(new Date(2026, 11, 21, 18, 8, 40), now), '21/12, 18:08');
});
