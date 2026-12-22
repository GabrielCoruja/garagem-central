# 🦉 Garagem Coruja

[![CI](https://github.com/GabrielCoruja/garagem-central/actions/workflows/ci.yml/badge.svg)](https://github.com/GabrielCoruja/garagem-central/actions/workflows/ci.yml)
![RabbitMQ](https://img.shields.io/badge/RabbitMQ_4-FF6600?style=flat-square&logo=rabbitmq&logoColor=white)
![MongoDB](https://img.shields.io/badge/MongoDB_9-47A248?style=flat-square&logo=mongodb&logoColor=white)
![CloudEvents](https://img.shields.io/badge/CloudEvents_1.0-1A6BFF?style=flat-square)
![AsyncAPI](https://img.shields.io/badge/AsyncAPI_3-4F2CB3?style=flat-square&logo=asyncapi&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-5FA04E?style=flat-square&logo=nodedotjs&logoColor=white)
![Docker Compose](https://img.shields.io/badge/Docker_Compose-2496ED?style=flat-square&logo=docker&logoColor=white)

Quatro sistemas em torno de carros clássicos elétricos: uma locadora, uma oficina, uma loja de peças e uma agenda de encontros. Cada um tem o próprio repositório, o próprio servidor e o próprio banco. Nenhum chama o outro: eles conversam por mensagens no RabbitMQ, e a coruja mostra cada recado viajando.

**Abra a central: https://gabrielcoruja.github.io/garagem-central/**

A página roda sem instalar nada. Nela, os quatro back-ends e a fila são simulados no navegador, com as mesmas rotas e mensagens. Com o Docker, a mesma página acompanha o RabbitMQ de verdade.

![Central com a coruja no meio e quatro sistemas ligados a ela por tubos. A Oficina está desligada, com quatro recados esperando na fila](docs/tela.webp)

## Experimente em um minuto

1. Aperte **Vender uma peça** e siga a cápsula até a Oficina. A resposta volta pelo outro tubo.
2. Desligue a **Oficina** na chave e venda de novo. A Loja continua aceitando pedidos, e os recados se juntam no tubo. Ligue e veja a fila andar em ordem.
3. Mande um **Recado estragado**. A Oficina tenta três vezes, ele vai para a fila de erros e os outros recados passam na frente.
4. Tente perder um pedido: o [desafio da coruja](https://gabrielcoruja.github.io/garagem-central/?desafio) assiste e diz se você conseguiu.
5. Abra [dois sistemas lado a lado](https://gabrielcoruja.github.io/garagem-central/lado-a-lado/) e compre uma peça na Loja. A gaveta da Oficina baixa na hora.

## Os desafios

O [portfólio](https://gabrielcoruja.github.io/#projetos) convida a quebrar uma regra de cada sistema. Com `?desafio` no endereço, a demonstração recomeça do zero só na memória da aba, e um juiz assiste às respostas da API:

| Desafio | Quem segura |
| :-- | :-- |
| [Comprar duas vezes o último motor](https://gabrielcoruja.github.io/garagem-loja/?desafio) | A linha da peça fica travada na Oficina até o fim da transação |
| [Repor uma gaveta com o crachá do aprendiz](https://gabrielcoruja.github.io/garagem-oficina/?desafio) | O perfil vem no token, e a rota só abre para quem pode |
| [Sair com dois carros no mesmo nome](https://gabrielcoruja.github.io/garagem-locadora/?desafio) | Carro e motorista ficam travados na mesma transação |
| [Entrar em um encontro lotado](https://gabrielcoruja.github.io/garagem-encontros/?desafio) | As vagas são contadas de novo na hora de gravar |
| [Perder um pedido desligando a Oficina](https://gabrielcoruja.github.io/garagem-central/?desafio) | Caixa de saída, fila durável e caixa de entrada |

Os textos e o juiz de cada um ficam em [`ui/dares.js`](ui/dares.js), com testes em [`testes/desafio.test.js`](testes/desafio.test.js). Se a regra cair de verdade, o ponto é da pessoa.

## Os quatro sistemas

| Sistema | O que faz | Servidor | Tela | Banco |
| :-- | :-- | :-- | :-- | :-- |
| 🚗 [Locadora](https://github.com/GabrielCoruja/garagem-locadora) | Aluga os carros e reserva para os encontros | Node.js, Express, TypeScript | React | MySQL |
| 🔧 [Oficina](https://github.com/GabrielCoruja/garagem-oficina) | Revisa os carros e cuida do estoque de peças | Java, Spring Boot, Spring Security | Angular | PostgreSQL |
| 🛒 [Loja](https://github.com/GabrielCoruja/garagem-loja) | Vende as peças | Java, Spring Boot | React, Redux | PostgreSQL |
| 🏁 [Encontros](https://github.com/GabrielCoruja/garagem-encontros) | Organiza a temporada e as inscrições | Java, Spring Boot | Angular | MySQL |

## As mensagens

```mermaid
flowchart LR
  encontros["🏁 Encontros"]
  locadora["🚗 Locadora"]
  oficina["🔧 Oficina"]
  loja["🛒 Loja"]
  encontros -- "inscrição nova ou cancelada" --> locadora
  locadora -- "carro reservado ou indisponível" --> encontros
  locadora -- "carro devolvido" --> oficina
  oficina -- "revisão aberta ou terminada" --> locadora
  loja -- "pedido novo ou cancelado" --> oficina
  oficina -- "peças separadas, falta de peça, estoque" --> loja
```

Todas passam pelo exchange `garage.events`, do tipo topic, no formato [CloudEvents](https://cloudevents.io/).

| Mensagem | De | Para |
| :-- | :-- | :-- |
| `order.created`, `order.cancelled` | Loja | Oficina |
| `stock.reserved`, `stock.rejected`, `stock.changed` | Oficina | Loja |
| `rental.finished` | Locadora | Oficina |
| `maintenance.opened`, `maintenance.finished` | Oficina | Locadora |
| `registration.created`, `registration.cancelled` | Encontros | Locadora |
| `car.reserved`, `car.unavailable` | Locadora | Encontros |
| `rental.started` | Locadora | ninguém por enquanto |

O contrato de cada uma está em [`contratos/eventos.schema.json`](contratos/eventos.schema.json), e a descrição completa em [`contratos/asyncapi.yaml`](contratos/asyncapi.yaml). Os testes dos quatro sistemas conferem as mensagens que eles publicam com esse contrato.

## Como nada se perde

- **Caixa de saída.** O sistema grava a mensagem no próprio banco, na mesma transação da mudança que a causou. Só depois ela vai para o RabbitMQ, que confirma o recebimento.
- **Uma fila para cada sistema.** Quem está desligado encontra os recados na volta, em ordem.
- **Caixa de entrada.** Quem recebe anota o número da mensagem na mesma transação do trabalho. Se ela chegar duas vezes, a segunda não faz nada.
- **Três tentativas.** Uma mensagem que falha espera cinco segundos em `<sistema>.retry` e volta para o fim da fila. Depois da terceira, vai para `<sistema>.dead`, de onde pode ser reenviada ou descartada.
- **Conversas com começo e fim.** Toda resposta leva o `correlationid` de quem a causou. É assim que a central junta os recados de uma mesma compra.

## O histórico

A central guarda no MongoDB tudo o que os sistemas disseram um ao outro. Cada conversa é um documento, com todos os recados dentro:

```js
{
  _id: '7b40249a…',                                // o correlationid, igual em todos os recados da conversa
  startedAt: ISODate('2026-12-22T22:25:37.994Z'),
  messages: [
    { id: '7b40249a…', type: 'order.created', from: 'store', data: { orderId: '…', items: [ … ] },
      to: [{ name: 'workshop', status: 'done', attempts: 1, at: '…' }], … },
    { id: '30d5ef86…', type: 'stock.reserved', from: 'workshop', data: { orderId: '…', items: [ … ] },
      to: [{ name: 'store', status: 'done', attempts: 1, at: '…' }], … },
  ],
}
```

- **Por que documentos.** Os recados de uma conversa são sempre lidos juntos, e cada um dos treze tipos tem os próprios campos. Assim a conversa inteira sai em uma leitura, e um tipo novo de recado entra sem mudar o banco.
- **Gravar duas vezes dá no mesmo que gravar uma.** Um recado que já está na conversa é trocado no lugar, em uma operação só. Por isso ele pode chegar repetido.
- **Com a central desligada**, os recados esperam na fila dela, `central.inbox`. Ela só confirma o recebimento de um recado depois de gravá-lo.
- **Com o MongoDB desligado**, o painel continua ao vivo. O que passou é gravado quando ele volta.
- **Páginas que não escorregam.** `GET /api/history?before=<data>&id=<conversa>` devolve as oito conversas que começaram antes daquela. As novas não empurram as antigas de uma página para outra.

As regras estão em [`servidor/historico.mjs`](servidor/historico.mjs). Para ver a última conversa como ela fica no banco:

```sh
docker compose exec mongo mongosh "mongodb://central:central@localhost/central" --eval "db.stories.find().sort({ startedAt: -1 }).limit(1)"
```

## Rodar tudo na sua máquina

Só precisa do Docker. Não é preciso clonar os outros repositórios.

```sh
git clone https://github.com/GabrielCoruja/garagem-central.git
cd garagem-central
docker compose up --build
```

A primeira vez monta os nove programas e leva alguns minutos.

| Sistema | Tela | API |
| :-- | :-- | :-- |
| Central | http://localhost:3000 | |
| Locadora | http://localhost:8081 | http://localhost:3001 |
| Oficina | http://localhost:8082 | http://localhost:3002 |
| Loja | http://localhost:8083 | http://localhost:3003 |
| Encontros | http://localhost:8084 | http://localhost:3004 |
| RabbitMQ | http://localhost:15672 (guest, guest) | |

Para ver a fila encher, desligue um sistema e trabalhe em outro:

```sh
docker compose stop oficina-api
docker compose start oficina-api
```

Se você clonou os quatro sistemas ao lado deste repositório e quer usar as suas mudanças:

```sh
docker compose -f docker-compose.yml -f docker-compose.local.yml up --build
```

## Testes

```sh
npm ci
npm test                    # contratos, demonstração, desafios, painel e servidor da central
npm run test:ponta-a-ponta  # com a garagem no ar
```

A gravação do histórico é testada em um MongoDB de verdade. Sem um por perto, esses testes são pulados. Com um, use `MONGO_URL=mongodb://localhost:27017 npm test`.

O último comando usa os quatro sistemas, os três bancos e o RabbitMQ de verdade. O GitHub Actions faz tudo isso a cada mudança e uma vez por semana. São onze cenas:

1. Os quatro sistemas sobem e a central enxerga todos.
2. A Loja vende, a Oficina separa a peça e a vitrine mostra o estoque novo.
3. Falta peça: o pedido é recusado e nada sai da gaveta.
4. Um carro devolvido passa da quilometragem, vai para a revisão e volta liberado.
5. Quem se inscreve em um encontro recebe um carro e, ao desistir, a reserva cai.
6. Com a Oficina desligada, a Loja vende. O pedido anda quando ela volta.
7. Com o RabbitMQ desligado, o pedido espera no banco da Loja e segue depois.
8. Um recado estragado falha três vezes e vai para a fila de erros, sem segurar os outros.
9. Com a central desligada, os sistemas continuam vendendo. Na volta, ela põe no histórico o que não viu.
10. Com o MongoDB desligado, o painel segue ao vivo, e o histórico recebe tudo depois.
11. As telas abrem com o endereço da API de verdade.

## O que há neste repositório

```
contratos/       # o formato das mensagens
demo/            # os quatro back-ends e a fila, simulados no navegador
ui/              # a barra, o correio e a faixa do desafio, que aparecem nos quatro sistemas
painel/          # a tela da central
lado-a-lado/     # dois sistemas na mesma janela
servidor/        # acompanha o RabbitMQ, guarda o histórico e entrega o painel no Docker
docker/          # um banco e um usuário para cada sistema
pecas/           # os desenhos das peças
testes/
```

A central só escuta. Ela recebe uma cópia dos recados e nunca fica no caminho: se ela cair, os quatro sistemas continuam conversando. Na volta, ela lê o que passou.

## Licença

MIT. Veja [LICENSE](LICENSE).

Feito por [Gabriel Dalseco](https://www.linkedin.com/in/gabrieldalseco/).
