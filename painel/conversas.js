/*
  As conversas que a página conhece: as que chegam ao vivo e as que vêm do histórico, recado a recado.
  Sempre fica uma página pronta adiante, para o botão "mais antigas" só existir quando há o que mostrar.
*/
const PAGE = 8;
const NOTHING = async () => ({ messages: [], more: false });
const sent = ([first]) => Date.parse(first.time);

const clock = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const calendar = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
/** Quando a conversa começou. O histórico vai além de hoje, e aí o dia também importa. */
export const startedAt = (moment, now = new Date()) => (moment.toDateString() === now.toDateString() ? clock : calendar).format(moment);

export class Stories {
  /** history({ before, id }) devolve os recados das conversas que começaram antes de outra, e se ainda há mais. */
  constructor(history = NOTHING) {
    this.history = history;
    this.clear();
  }

  clear() {
    this.known = new Map(); // conversa → recados, por id
    this.limit = PAGE;
    this.finished = false; // o histórico já entregou tudo
    this.failed = false;
  }

  /** O que chega ao vivo vale mais do que a página já sabia. */
  add(messages) { messages.forEach((message) => this.story(message).set(message.id, message)); }

  /** O que vem do histórico só completa o que falta. Devolve quantos recados eram novidade. */
  fill(messages) {
    const missing = messages.filter((message) => !this.story(message).has(message.id));
    this.add(missing);
    return missing.length;
  }

  story({ correlationid }) {
    if (!this.known.has(correlationid)) this.known.set(correlationid, new Map());
    return this.known.get(correlationid);
  }

  /** Da mais nova para a mais antiga. O id desempata, como no histórico. */
  get all() {
    return [...this.known]
      .map(([id, messages]) => [id, [...messages.values()].sort((a, b) => Date.parse(a.time) - Date.parse(b.time))])
      .sort(([idA, a], [idB, b]) => sent(b) - sent(a) || (idA < idB ? 1 : -1));
  }

  get shown() { return this.all.slice(0, this.limit); }
  /** Depois de uma falha o botão continua lá, para tentar de novo. */
  get hasMore() { return this.failed || this.known.size > this.limit; }

  async showMore() {
    await this.lookAhead();
    this.limit += PAGE;
    await this.lookAhead().catch(() => undefined); // esta página já está pronta: a falta da próxima aparece no próximo toque
  }

  /** Busca até ter uma página além da que está na tela. */
  lookAhead() {
    this.looking ??= this.fetch().finally(() => { this.looking = null; });
    return this.looking;
  }

  async fetch() {
    while (!this.finished && this.known.size < this.limit + PAGE) {
      const last = this.all.at(-1);
      try {
        const { messages, more } = await this.history(last ? { before: new Date(sent(last[1])).toISOString(), id: last[0] } : { before: new Date(Date.now() + 60_000).toISOString(), id: '' });
        this.finished = this.fill(messages) === 0 || !more; // página sem novidade também é o fim
        this.failed = false;
      } catch (error) {
        this.failed = true;
        throw error;
      }
    }
  }
}
