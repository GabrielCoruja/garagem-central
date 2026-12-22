/*
  De onde vêm as mensagens: da demonstração no navegador ou do servidor da central.
  As duas fontes têm a mesma forma, e quem desenha não precisa saber qual está em uso.
*/
import { isDare as asksForDare } from '../demo/dare.js';

export const CENTRAL = new URL('../', import.meta.url);
export const config = globalThis.GARAGEM ?? {};
export const isDemo = !config.api;
/** "?desafio" no endereço, só na demonstração: um banco de verdade não recomeça do zero a cada visita. */
export const isDare = isDemo && asksForDare();
/** O portfólio, para onde a pessoa volta depois do desafio. */
export const site = config.site ?? 'https://gabrielcoruja.github.io/';

const FOLDERS = { rental: 'garagem-locadora', workshop: 'garagem-oficina', store: 'garagem-loja', meets: 'garagem-encontros' };
export const links = {
  ...Object.fromEntries(Object.entries(FOLDERS).map(([name, folder]) => [name, new URL(`../${folder}/`, CENTRAL).href])),
  central: CENTRAL.href,
  ...config.links,
};

async function demoSource() {
  const garage = await import(new URL('demo/garage.js', CENTRAL).href);
  return { ...garage, demo: true, consumers: garage.consumers };
}

async function liveSource() {
  let state = { power: {}, queues: {}, dead: {}, messages: [] };
  const listeners = new Set();
  const api = new URL('api/', CENTRAL).href;
  const refresh = async () => {
    const response = await fetch(`${api}state`);
    if (response.ok) { state = await response.json(); listeners.forEach((listener) => listener()); }
  };
  const post = async (path) => {
    const response = await fetch(`${api}${path}`, { method: 'POST' });
    if (!response.ok) throw new Error(`A central respondeu ${response.status}`);
    await refresh();
  };
  await refresh();
  new EventSource(`${api}stream`).addEventListener('message', refresh);
  return {
    demo: false,
    snapshot: () => state,
    subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
    /** Conversas mais antigas do que as do snapshot. A demonstração não tem isto: tudo o que ela lembra já está lá. */
    history: async (from) => {
      const response = await fetch(`${api}history?${new URLSearchParams(from)}`);
      if (!response.ok) throw new Error(`A central respondeu ${response.status}`);
      return response.json();
    },
    retryDead: (name) => post(`dead/${name}/retry`),
    dropDead: (name) => post(`dead/${name}/drop`),
    sendBrokenMessage: () => post('broken'),
  };
}

let opened;
/** Abre a fonte uma vez só por página. */
export const openSource = () => { opened ??= isDemo ? demoSource() : liveSource(); return opened; };
