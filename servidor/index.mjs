/* Liga a central: RabbitMQ de um lado, MongoDB do outro e o painel no meio. */
import { createApp } from './app.mjs';
import { Mail } from './correio.mjs';
import { Journal } from './diario.mjs';
import { History } from './historico.mjs';

const {
  PORT = 3000, PUBLIC_HOST = 'http://localhost',
  RABBITMQ_URL = 'amqp://guest:guest@localhost:5672', MONGO_URL = 'mongodb://localhost:27017/central',
} = process.env;

const history = new History(MONGO_URL);
const journal = new Journal({ onMessage: (message) => history.add(message) });
const mail = new Mail(RABBITMQ_URL, { journal, history, onChange: () => changed() });
const { app, changed, disconnect } = createApp({ journal, mail, history, publicHost: PUBLIC_HOST });

history.run((messages) => { journal.restore(messages); changed(); });
mail.run();

const server = app.listen(PORT, () => console.log(`Central em ${PUBLIC_HOST}:${PORT}`));
process.on('SIGTERM', async () => {
  disconnect();
  server.close();
  await history.close().catch(() => undefined); // o que não deu para gravar não foi confirmado, e volta na próxima partida
  process.exit(0);
});
