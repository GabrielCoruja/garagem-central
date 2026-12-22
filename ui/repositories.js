/* Onde fica o código de cada sistema no GitHub. */
const GITHUB = 'https://github.com/GabrielCoruja/';
const REPOSITORIES = { rental: 'garagem-locadora', workshop: 'garagem-oficina', store: 'garagem-loja', meets: 'garagem-encontros' };

/** A página do sistema no GitHub. Sem nome conhecido, a da central. */
export const repository = (name) => `${GITHUB}${REPOSITORIES[name] ?? 'garagem-central'}`;

/** Um arquivo do sistema no GitHub. */
export const sourceFile = (name, path) => `${repository(name)}/blob/main/${path}`;
