# Payment Gateway AmploPay · Simulador local (desafio, tudo fictício)

**Node.js >= 22.13.0 · Express 5 · `node:sqlite` (embutido, experimental nessa faixa, sem compilar) · `zod` · `dotenv` · `cors` · `node --test` · HTML+JS puro (sem build).**

Simulador local de um **gateway de pagamentos** para o desafio da AmploPay. **Nenhum dado real, chave real ou pagamento real.** Dinheiro sempre **inteiro em centavos**. Pasta `paymentgateway/`. A especificação está em [`ESPECIFICACAO.md`](ESPECIFICACAO.md). O enunciado original é o do repositório template do desafio.

---

## Subir com no máximo 3 comandos (máquina zerada, sem `.env`)

```bash
npm install
npm start
# abra http://localhost:3000
```

É só isso. `node:sqlite` é **embutido** no Node (nada a instalar/compilar). O banco SQLite é criado automaticamente em `./data/amplopay.db`. Sem `.env`, usam-se padrões; `.env.example` documenta as variáveis (copie para `.env` se quiser).

### Testes

```bash
npm test
```

(`node --test`. Cobre idempotência, dedupe, transições proibidas, Pix/cartão, timeout→`UNKNOWN`, `UNKNOWN`→reconcile, assinatura HMAC válida/inválida, webhook duplicado, 3 tentativas + 301 sem seguir redirect + reenvio, `event_log`, ledger/taxa, conciliação, saque/`UNKNOWN`, persistência SQLite, Casos A/B/C.)

---

## O que sobe com `npm start`

- **Gateway (porta `3000`)** + frontend estático + API + Provedor falso + Suporte.
- **Receptor local do produtor (porta `4000`)**: `POST /hook`, `POST /admin/mode`.

### Interfaces (HTML + JS puro, consomem a API real)

- **Checkout:** http://localhost:3000/public/checkout.html (ou `/`) — cria cobranças Pix ou cartão e mostra o resultado.
- **Painel do produtor:** http://localhost:3000/public/producer.html — vendas pagas com valor bruto, taxa e líquido; saldo a liberar e disponível; pedido de saque com ação do provedor; reenvio idempotente; lista de saques com conciliação de `UNKNOWN`.
- **Tela de suporte (linha do tempo — a mais importante):** http://localhost:3000/public/support.html — busca por cobrança (`chg_...`) ou saque (`wth_...`), eventos, tentativas de webhook, lançamentos, divergências, reenvio manual e conciliação.
- **Provedor falso:** http://localhost:3000/public/provider.html — lista cobranças e oferece as ações `pay_pix`, `pay_pix_silent`, `approve_card`, `decline_card`, `delay`, `timeout` e `error500`.
- **Receptor do produtor:** http://localhost:4000/ (modos `on`,`off`,`redirect301`,`slow`,`error500`)

> Se não houver build, o frontend serve de `public/`. (Também expomos `/checkout.html`, etc.)

---

## Endpoints

### Gateway
- `GET /health`
- `POST /charges` — `Idempotency-Key`; centavos; método `pix|card`; comprador fictício. (`201`, replay `200`, mesma chave + corpo diferente `409`, inválido `422`.)
- `GET /charges/:id` · `GET /charges`
- `POST /charges/:id/reconcile` — consulta provedor e resolve `UNKNOWN`.

### Provedor falso
- `POST /provider/simulate` `{ "chargeId": "...", "action": "..." }`
  - `pay_pix` (confirma por aviso), `pay_pix_silent` (**Caso A**: banco recebeu, gateway não foi avisado), `approve_card`, `decline_card`, `delay`, `timeout`, `error500`.
- `POST /provider/events` — aviso ao gateway com `id` único (dedupe `provider_events`); aceita `payment.approved`, `payment.declined` e `payment.failed` (ou `status` equivalente).
- `GET /provider/transactions/:ref`

### Webhooks (gateway → produtor)
- `PUT /producer` `{ "url": "...", "secret": "..." }`
- `GET /webhooks/deliveries`
- `POST /webhooks/deliveries/:id/resend`
- **3 tentativas**, espera crescente (`2s,4s,8s` demo; configurável), timeout do produtor `5s`, **não segue redirect**, qualquer não-2xx = falha.
- Assinatura **HMAC-SHA256** do corpo; cabeçalho **`X-Signature`**; produtor valida; segredo do produtor.
- `event_log` único alimenta a **tela de suporte**.

### Receptor do produtor (porta `4000`)
- `POST /hook` (valida `X-Signature`, idempotência por `event_id`, modos)
- `POST /admin/mode` `on` | `off` | `redirect301` | `slow` | `error500`

### Suporte
- `GET /support/:id` → linha do tempo de uma cobrança ou de um saque (eventos, tentativas de webhook, lançamentos, divergências).

### Saldo / conciliação
- `GET /balance` · `GET /ledger` · `GET /reconciliation`
- **ledger imutável** `ledger_entries`; saldo = soma; taxa **4% + R$0,50** (exemplo; R$197,00 → taxa `838` → líquido `18862`); **a liberar × disponível**.
- Conciliação gateway × provedor (divergências).

### Saque (etapa 5 / desejável)
- `POST /withdrawals` `Idempotency-Key`; `GET /withdrawals`; `GET /withdrawals/:id`; `POST /withdrawals/:id/reconcile`
- `PROCESSING` → `COMPLETED` | `REFUSED` | `UNKNOWN`; **UNKNOWN só sai por consulta**; reserva; **não estorna no timeout**; idempotência.

---

## Máquina de estados (cobrança — 6 estados)
`PENDING`, `PAID`, `DECLINED`, `EXPIRED`, `UNKNOWN`, `FAILED`.

- **Permitidas:** `PENDING → PAID | DECLINED | EXPIRED | UNKNOWN | FAILED`; `UNKNOWN → PAID | DECLINED | EXPIRED | FAILED` (**só por consulta/evento confiável do provedor**).
- **Proibidas:** estado final (`PAID`, `DECLINED`, `EXPIRED`, `FAILED`) nunca muda; nada volta para `PENDING`; `FAILED → PAID/DECLINED/UNKNOWN`; timeout **não** vira `FAILED` (vira `UNKNOWN`).
- **Diferença:** `DECLINED` = recusa do cartão pelo emissor/provedor; `FAILED` = falha confiável do provedor (`payment.failed`/`status: FAILED` em `POST /provider/events`, final, sem lançamento financeiro nem webhook `payment.approved`); `UNKNOWN` = sem resposta/resultado incerto.

## Moeda
Inteiro em centavos (R$19,70 = `1970`). Sem ponto flutuante. 

## Estrutura
`src/` (`server.js`, `app.js`, `producerReceiver.js`, `config`, `database` (`db.js`), `middlewares`, `modules/{charges,provider,webhooks,ledger,withdrawals,support}`, `utils`) · `database/` (`schema.sql`) · `public/` · `tests/` · `casos/`.

## Casos
`casos/caso-a.md`, `casos/caso-b.md`, `casos/caso-c.md`, `casos/caso-d.md`.

## Regras
Tudo fictício: nenhum dado, chave ou pagamento real. O arquivo `.env` nunca vai para o repositório (veja `.gitignore`). O uso de IA está descrito no `LEIAME.md`.
