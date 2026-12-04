# LEIAME — fontes, tecnologias, uso de IA, decisões

## Entrega
Simulador local do gateway **AmploPay**, desenvolvido para o desafio da AmploPay. Todos os dados, chaves e pagamentos são fictícios. A entrega reúne o gateway, o provedor falso, o receptor local de webhooks do produtor e as telas de checkout, painel do vendedor (o "produtor" do enunciado), suporte e provedor.

## Fontes
- Arquivos do projeto e do enunciado: `ESPECIFICACAO.md`, `CASOS.md`, `.env.example`.
- Documentação oficial do Node.js: `node:sqlite` (`DatabaseSync`) e `node --test`.
- Documentação oficial do Express.
- Documentação oficial do zod.
- Outras fontes consultadas pelo autor: a preencher pelo autor.

## Tecnologias
Node.js **>= 22.13.0** (exigência do `package.json`; `node:sqlite` é experimental nessa faixa) · Express 5 · **`node:sqlite` `DatabaseSync` embutido** (schema `database/schema.sql`, `BEGIN IMMEDIATE/COMMIT/ROLLBACK`, `PRAGMA foreign_keys`, `busy_timeout`, WAL para arquivo) · `zod` · `dotenv` · `cors` · `node --test` · HTML+JS puro · sem build. `package.json` **não** tem `better-sqlite3`/`allowScripts`.

## Onde a IA foi usada (transparência para a call)
Assistente de IA foi usado como apoio na revisão da especificação, no backend, no frontend, nos testes e na documentação. O autor revisou cada alteração e deve conseguir explicar cada parte na call.

- Ferramenta(s) de IA e modelo(s) utilizados: a preencher pelo autor.
- Trechos em que a IA foi usada e como foram revisados: a preencher pelo autor.

Não há dado ou chave real. O arquivo `.env` não vai para o repositório.

## Decisões técnicas
- **Centavos inteiros**, anti float.
- Cobrança **`PENDING/PAID/DECLINED/EXPIRED/UNKNOWN/FAILED`**: timeout **6s**→`UNKNOWN`; `DECLINED` = recusa do emissor/provedor; `FAILED` = falha confiável via `POST /provider/events` (`payment.failed`/`FAILED`), final e sem lançamento financeiro; reconcile.
- **`node:sqlite`** (não compilar). Transação.
- **`Idempotency-Key`** + `body_hash`, `409`.
- **Provedor falso** `/provider/simulate`, ações, `pay_pix_silent`, `pay_pix`, `approve_card`, `decline_card`, `delay`, `timeout`, `error500`; `provider_events` dedupe. A ação precisa combinar com o método: Pix (`pay_pix`, `pay_pix_silent`) e cartão (`approve_card`, `decline_card`); a combinação errada dá `422` `ACTION_METHOD_MISMATCH` e a cobrança segue `PENDING`. O checkout só oferece as ações do método escolhido.
- **Webhook** HMAC-SHA256 `X-Signature`, `event_id`, **3** tentativas `2s/4s/8s`, produtor `5s`, **não segue redirect**, `webhook_attempts`, `FAILED`, reenvio; falha não muda financeiro. `PUT /producer`. Receptor `:4000`. O reenvio manual é contado à parte das 3 tentativas automáticas (ex.: `2/3 + 1 reenvio manual`) para o contador não passar de 3.
- **event_log**. Tela suporte (busca por ID completo ou final do ID, bloco "Precisam de atenção").
- **E-mail do comprador** validado só pelo formato (aceita `.com.br`, `.edu.br` etc.), no checkout e na API.
- **Visual:** um único `public/styles.css` para as quatro telas; HTML + JS puro, sem biblioteca; valores em R$ a partir de centavos inteiros.
- **Ledger** + **4%+R$0,50** + `PENDING/AVAILABLE` + conciliação.
- **Saque** `PROCESSING/COMPLETED/REFUSED/UNKNOWN`, reserva, `UNKNOWN` não estorna, `reconcile`, `Idempotency-Key`.
- **Casos A e C obrigatórios; B desejável; D apenas escrito.**
- Sem `.env`, padrões. `.env.example`.

## Limites / "não sei"
- Valor exemplo 4%/R$0,50 e prazo liberação ilustrativos; não real.
- `node:sqlite` é experimental na faixa do Node exigida (`>= 22.13.0`); usado conforme disponível no ambiente do autor.
- Receptor `:4000` local; produção precisaria HTTPS/auth.
- **Sem autenticação:** todas as telas e rotas são abertas por serem um simulador local; num sistema real o painel do vendedor exigiria login e o suporte e o provedor ficariam em áreas internas.
- **Só `BRL`:** multimoeda exigiria saldo e ledger por moeda, casas decimais por moeda e taxa por moeda.
- Etapas obrigatórias priorizadas; sem chargeback real.
- Validação em pasta limpa: em uma cópia sem `node_modules` nem `data/`, `npm install` (0 vulnerabilidades), `npm test` (34/34) e `npm start` funcionaram, com as cinco páginas respondendo `200`. A instalação não foi repetida em outra máquina.

## Testes
`npm test`. Cobre ação × método (`422`), e-mail com domínio `.com.br`, idempotência, 409, zod, dedupe, transições, Pix/cartão, timeout `UNKNOWN`, reconcile, `error500`, `delay`, HMAC válida/inválida, duplicado, 3×301, retry, reenvio, receptor, `event_log`, SQLite, ledger, conciliação, saque, Casos.
