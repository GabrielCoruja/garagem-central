/*
  Histórico da central, no MongoDB: cada conversa é um documento, com todos os recados dentro.

  Um pedido e tudo o que ele causou têm o mesmo correlationid e são sempre lidos juntos, então ficam juntos.
  Cada tipo de recado tem os próprios campos, e o documento guarda cada um como veio.
*/
import { MongoClient } from 'mongodb';

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const NEWEST = { startedAt: -1, _id: -1 };
const MAX_MESSAGES = 200; // uma conversa tem poucos recados. O limite vale para um sistema que responda a si mesmo sem parar

/** O que mudou e ainda não foi gravado. Vai em lotes, e o que falhar espera a próxima vez. */
export class Drafts {
  constructor(write) {
    this.write = write;
    this.changed = new Map();
    this.waiting = [];
    this.writing = null; // quem espera o lote que está sendo gravado agora
  }

  add(message) { this.changed.set(message.id, message); }

  /** Cumpre quando tudo o que mudou até agora estiver gravado. */
  saved() {
    const line = this.changed.size ? this.waiting : this.writing;
    return line ? new Promise((resolve) => { line.push(resolve); }) : Promise.resolve();
  }

  async flush() {
    if (!this.changed.size) return;
    const batch = this.changed;
    this.writing = this.waiting;
    this.changed = new Map();
    this.waiting = [];
    try {
      await this.write([...batch.values()]);
      this.writing.forEach((resolve) => resolve());
    } catch (error) {
      this.changed = new Map([...batch, ...this.changed]);
      this.waiting = [...this.writing, ...this.waiting];
      throw error;
    } finally {
      this.writing = null;
    }
  }
}

/** Troca o recado no lugar, se a conversa já o tem, ou o põe no fim. Gravar duas vezes dá no mesmo que gravar uma. */
function upsert({ to, ...envelope }) {
  // $literal: o conteúdo do recado é dado, nunca comando.
  const stored = { $literal: { ...envelope, to: to.map(({ queuedAt, ...target }) => target) } };
  const id = { $literal: envelope.id };
  const known = { $ifNull: ['$messages', []] };
  return {
    updateOne: {
      filter: { _id: String(envelope.correlationid) },
      update: [{
        $set: {
          startedAt: { $min: ['$startedAt', new Date(envelope.time)] },
          messages: {
            $cond: [
              { $in: [id, { $map: { input: known, in: '$$this.id' } }] },
              { $map: { input: known, in: { $cond: [{ $eq: ['$$this.id', id] }, stored, '$$this'] } } },
              { $slice: [{ $concatArrays: [known, [stored]] }, -MAX_MESSAGES] },
            ],
          },
        },
      }],
      upsert: true,
    },
  };
}

export class History {
  constructor(url) {
    this.client = new MongoClient(url, { serverSelectionTimeoutMS: 3000, ignoreUndefined: true });
    this.client.on('serverHeartbeatSucceeded', () => { this.up = true; }).on('serverHeartbeatFailed', () => { this.up = false; });
    this.up = false;
    this.closed = false;
    this.stories = this.client.db().collection('stories');
    this.drafts = new Drafts((messages) => this.write(messages));
  }

  /** Liga, devolve o que já havia e grava o que muda. Se o MongoDB cair, continua tentando. */
  async run(onReady) {
    while (!this.closed) {
      try {
        await this.open();
        onReady(await this.recent());
        console.log('Central ligada no MongoDB');
        while (!this.closed) { await this.flush(); await wait(100); }
      } catch (error) {
        if (this.closed) return;
        console.warn('MongoDB fora do ar, tentando de novo:', error.message);
        await wait(2000);
      }
    }
  }

  /** Confere a ligação e prepara a ordem em que o histórico é lido. */
  async open() { await this.stories.createIndex(NEWEST); }

  /** Grava o que faltava e desliga. */
  async close() {
    this.closed = true;
    try { await this.flush(); } finally { await this.client.close(); }
  }

  add(message) { this.drafts.add(message); }
  saved() { return this.drafts.saved(); }
  flush() { return this.drafts.flush(); }

  async write(messages) {
    try {
      await this.stories.bulkWrite(messages.map(upsert));
    } catch {
      await this.ping(); // fora do ar, tudo espera. No ar, algum recado foi recusado: vai um por um, para ele não segurar os outros
      for (const message of messages) {
        try {
          await this.stories.bulkWrite([upsert(message)]);
        } catch (error) {
          await this.ping();
          console.warn(`O MongoDB recusou o recado ${message.id}:`, error.message);
        }
      }
    }
  }

  /** As conversas que começaram antes de outra, da mais nova para a mais antiga. O id desempata as do mesmo instante. */
  async page({ before, id = '', limit = 8 }) {
    const moment = new Date(before);
    const stories = await this.stories
      .find({ $or: [{ startedAt: { $lt: moment } }, { startedAt: moment, _id: { $lt: id } }] })
      .sort(NEWEST).limit(limit + 1).toArray();
    return { messages: stories.slice(0, limit).flatMap(({ messages }) => messages), more: stories.length > limit };
  }

  /** O que a central precisa lembrar ao ligar: as últimas conversas e as antigas com recado parado no caminho. */
  async recent(limit = 40) {
    const [latest, unfinished] = await Promise.all([
      this.stories.find().sort(NEWEST).limit(limit).toArray(),
      this.stories.find({ 'messages.to.status': { $in: ['flying', 'retrying', 'dead'] } }).limit(500).toArray(),
    ]);
    const stories = new Map([...latest, ...unfinished].map((story) => [story._id, story.messages]));
    return [...stories.values()].flat();
  }

  ping() { return this.client.db().command({ ping: 1 }); }
}
