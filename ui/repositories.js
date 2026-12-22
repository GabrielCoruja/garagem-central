/* Onde fica o código de cada sistema no GitHub. A central mora no repositório do portfólio. */
const GITHUB = 'https://github.com/GabrielCoruja/';
const REPOSITORIES = { rental: 'garagem-locadora', workshop: 'garagem-oficina', store: 'garagem-loja', meets: 'garagem-encontros' };
const HOME = 'GabrielCoruja.github.io';

/** A página do sistema no GitHub. Sem nome conhecido, a da central. */
export const repository = (name) => `${GITHUB}${REPOSITORIES[name] ?? `${HOME}/tree/main/garagem-central`}`;

/** Um arquivo do sistema no GitHub. */
export const sourceFile = (name, path) => `${GITHUB}${REPOSITORIES[name] ? `${REPOSITORIES[name]}/blob/main/` : `${HOME}/blob/main/garagem-central/`}${path}`;
