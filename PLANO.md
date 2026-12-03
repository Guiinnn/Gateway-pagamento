# PLANO — Simulador de Payment Gateway (AmploPay)

Entrega: **04/12, 17:05** (meta: entregar até 12:00) · Call: **07/12** · Dúvidas (Issues): até **03/12, 17:05**

## Como marcar o progresso

| Marca | Significa |
|---|---|
| `[ ]` | pendente |
| `[~]` | em andamento |
| `[x]` | feito e testado |
| `[-]` | cortado de propósito (registrar o motivo no Registro de mudanças) |

- Cada tarefa só vira `[x]` quando passa no critério de "pronto" ao lado dela.
- Ao fim de cada sessão: atualizar as marcas, o **Placar** e o **Registro de progresso** (no fim do arquivo).
- Se o código divergir da `ESPECIFICACAO.md`, anotar em **Registro de mudanças** e ajustar a especificação.

**Placar** (atualizar sempre): Obrigatório etapas1-3+tela+A/C feitos; critérios mínimos 9/9; pasta limpa `npm install`+`npm start`+`npm test` verificada; pendentes externos (repo privado, issues, call) · Desejável etapas4-5+B+D + docs feitos · Última atualização: 02/12

---

## 1. Regras de trabalho

- [x] **Git:** nunca commitar, criar branch, dar push nem rodar qualquer comando git sem autorização ou pedido explícito do Nocelli. Só editar arquivos. *(nesta execução: nenhum comando git; nada commitado/pushed.)*
- [x] Tudo fictício: sem chave, senha ou dado real. `.env` nunca vai para o repositório.
- [x] Não instalar pacote novo sem avisar. *(removido `better-sqlite3`; sincronizado lock sem pacote novo.)*
- [x] Todo trecho gerado por IA é anotado (para o `LEIAME.md`) e explicado, para defender na call.
- [x] Dinheiro sempre em inteiro, em centavos.

## 2. Stack

Node.js 26.14 · Express 5 · `node:sqlite` (embutido, sem compilar) · `zod` (validação) · `dotenv` · `cors` · `node --test` · HTML + JS puro (sem build) · `curl` para testar a API.

- [x] Remover `better-sqlite3` e `allowScripts` do `package.json`. *(usando `node:sqlite`.)*
- [x] Criar `.gitignore` (`node_modules`, `.env`, `*.db`) — só o arquivo, sem comandos git.
- [x] Criar `.env.example` (o sistema deve funcionar sem `.env`, com padrões).

## 3. Escopo

**Obrigatório:** etapas 1, 2 e 3 · tela de suporte · casos A e C
**Desejável:** etapas 4 e 5 · caso B
**Só escrita:** caso D
**Bônus (fora, salvo sobra):** estorno e chargeback

**Corte pré-combinado se atrasar:** etapa 5 vira só desenho (a especificação já cobre) e caso B vira só texto.

## 4. Decisões técnicas fixadas

| Tema | Decisão |
|---|---|
| Estados da cobrança | `PENDING`, `PAID`, `DECLINED`, `EXPIRED`, `UNKNOWN`, `FAILED` (timeout `UNKNOWN`; `DECLINED` recusa; `FAILED` falha definitiva reportada) |
| Transições permitidas | `PENDING → PAID / DECLINED / EXPIRED / UNKNOWN / FAILED` · `UNKNOWN → PAID / DECLINED / EXPIRED / FAILED` (só por consulta/evento confiável) |
| Transições proibidas | estado final nunca muda · `PAID → PENDING` · `DECLINED → PAID` · `UNKNOWN → PENDING` · `FAILED → PAID/PENDING/DECLINED/UNKNOWN` |
| Estados do saque | `PROCESSING`, `COMPLETED`, `REFUSED`, `UNKNOWN` · `UNKNOWN` só sai por consulta |
| Idempotência | mesma chave + mesmo corpo → devolve o recurso existente · mesma chave + corpo diferente → `409` |
| Webhook | **3 tentativas**, espera crescente (2s, 4s, 8s no demo; configurável), timeout do produtor 5s, **não segue redirect**, qualquer não-2xx conta como falha |
| Assinatura | gateway assina o corpo com HMAC-SHA256 (segredo do produtor) e envia `X-Signature`; produtor valida |
| Timeout do provedor | 6s; resultado vira `UNKNOWN`, nunca `FAILED` |
| Taxa (exemplo) | 4% + R$ 0,50 sobre a venda (R$ 197,00 → taxa 838 → líquido 18862 centavos) |
| Liberação do saldo | "a liberar" → "disponível" após prazo configurável (padrão curto no demo) — *a confirmar* |
| Linha do tempo | tabela única `event_log` alimenta a tela de suporte |

## 5. Estrutura de pastas

```
src/
  server.js            # sobe gateway, provedor falso, receptor e frontend
  config/              # env e padrões
  middlewares/         # idempotência, erros, validação
  modules/
    charges/  provider/  webhooks/  ledger/  withdrawals/  support/
  routes/  services/  utils/   # hmac, money, clock
database/              # schema.sql e conexão node:sqlite
public/                # checkout, painel, suporte, provedor (HTML + JS)
tests/
casos/                 # caso-a.md, caso-b.md, caso-c.md (+ caso-d.md)
PLANO.md  ESPECIFICACAO.md  LEIAME.md  readme.md
```

**Tabelas:** `charges` · `idempotency_keys` · `provider_events` (id do provedor único) · `webhook_deliveries` · `webhook_attempts` · `ledger_entries` (imutável) · `withdrawals` · `event_log`

## 6. Endpoints (contrato)

- `GET /health`
- `POST /charges` (`Idempotency-Key`; valor em centavos, método `pix|card`, comprador fictício) · `GET /charges/:id` · `GET /charges`
- `POST /charges/:id/reconcile` — consulta o provedor e resolve `UNKNOWN`
- **Provedor falso:** `POST /provider/simulate` com `{chargeId, action}` onde action ∈ `pay_pix`, `pay_pix_silent` (banco recebeu, gateway não foi avisado — Caso A), `approve_card`, `decline_card`, `delay`, `timeout`, `error500` · `POST /provider/events` (aviso ao gateway, com id único) · `GET /provider/transactions/:ref`
- **Webhooks:** `PUT /producer` (url e segredo) · `GET /webhooks/deliveries` · `POST /webhooks/deliveries/:id/resend`
- **Receptor do produtor (porta 4000):** `POST /hook` · `POST /admin/mode` ∈ `on`, `off`, `redirect301`, `slow`, `error500`
- **Suporte:** `GET /support/:id` → linha do tempo (eventos, tentativas, lançamentos)
- **Saldo:** `GET /balance` · `GET /ledger` · `GET /reconciliation`
- **Saque:** `POST /withdrawals` (`Idempotency-Key`) · `GET /withdrawals/:id` · `POST /withdrawals/:id/reconcile`

---

## 7. Tarefas por dia

### Terça 01/12 — Especificação e base
- [x] Corrigir `ESPECIFICACAO.md`: respostas 1, 2, 5, 7, 8, 9, 11, 14, 15 *(todas as perguntas respondidas; adequada ao PLANO)*
- [x] Alinhar webhook para 3 tentativas na especificação
- [x] Limpeza do `package.json`, `.gitignore`, `.env.example` (seção 2)
- [ ] Criar repositório privado `teste-suporte-seunome` e convidar `amplopaydevelop` *(feito pelo Nocelli)*

### Quarta 02/12 — Etapas 1 e 2
- [x] Schema SQLite + helper de transação (`BEGIN/COMMIT/ROLLBACK`) *(banco criado ao iniciar, sem comando extra; `node:sqlite`)*
- [x] `POST /charges` e `GET /charges/:id` com idempotência e 409 *(teste de chave repetida passa)*
- [x] Máquina de estados com transições proibidas rejeitadas
- [x] Provedor falso com todas as ações da seção 6
- [x] Pix confirma por aviso do provedor; cartão responde na hora
- [x] Timeout → `UNKNOWN` + `reconcile`
- [x] Dedupe de aviso do provedor *(aviso repetido não muda nada)*
- [x] Escrever `event_log` em todo evento relevante
- [x] Testes: idempotência, dedupe, transições proibidas

### Quinta 03/12 — Etapa 3, telas e casos
- [x] Assinatura HMAC + `X-Signature`
- [x] Entrega com 3 tentativas, espera crescente, sem seguir redirect
- [x] Log de tentativas + botão/endpoint "reenviar"
- [x] Receptor do produtor com modos (`off`, `redirect301`, `slow`, `error500`) *(PLANO `on/off/redirect301/slow/error500`.)*
- [x] Tela **Checkout**
- [x] Tela **Painel do produtor**
- [x] Tela **Suporte** com linha do tempo *(a mais importante)*
- [x] Tela **Provedor** com os botões
- [x] Reproduzir **Caso A** na tela de suporte + `casos/caso-a.md` *(`pay_pix_silent` mantém `PENDING`; `reconcile` `PENDING→PAID`.)*
- [x] Reproduzir **Caso C** na tela de suporte + `casos/caso-c.md`
- [x] Teste do caso A e do caso C
- [ ] Antes das 17:05: abrir dúvidas pendentes nas Issues (label `dúvida`, sem expor solução)

### Sexta 04/12 — Desejável, documentos e entrega (meta 12:00)
- [x] Ledger imutável + taxa (percentual + fixo) + a liberar × disponível
- [x] Relatório de conciliação gateway × provedor
- [x] Saque com reserva, idempotência e `UNKNOWN`
- [x] Reproduzir **Caso B** + `casos/caso-b.md` *(não cortado; testado.)*
- [x] `casos/caso-d.md` (só escrita)
- [x] README próprio com no máximo 3 comandos
- [x] `LEIAME.md`: fontes e onde a IA foi usada *(fontes só projeto + docs oficiais Node/Express/zod + confirmar; sem inventar.)*
- [x] Testar do zero em pasta limpa: `npm install` → `npm start` → abrir `localhost:3000` *(cópia sem `node_modules`/`data`/`.git`; páginas 200; `npm test` 22/22.)*

### Fim de semana — Call 07/12
- [ ] Roteiro da demo (15 min): checkout → provedor → webhook → tela de suporte → casos
- [x] Seção "o que não consegui e por quê" *(em `LEIAME.md` limites; adicionar na call.)*
- [ ] Ensaiar as perguntas de "por quê" (idempotência, `UNKNOWN`, não seguir redirect, ledger, uso de IA)

---

## 8. Critérios de "pronto" (testes mínimos)

- [x] Mesma `Idempotency-Key` duas vezes → mesma cobrança, sem duplicar
- [x] Mesma chave com corpo diferente → `409`
- [x] Aviso do provedor repetido → sem efeito duplicado
- [x] Timeout do provedor → `UNKNOWN`, nunca `DECLINED`
- [x] Transição proibida → rejeitada
- [x] Assinatura inválida → rejeitada
- [x] Webhook com 301 → 3 tentativas registradas, sem seguir redirect, status `FAILED` e "reenviar" disponível
- [x] Caso A visível na tela de suporte (Pix confirmado no banco, cobrança `PENDING`, nenhum envio)
- [x] `npm install && npm start` funciona sem `.env` *(pasta limpa, sem `.env`; páginas 200; `npm test` verde.)*

## 9. Checklist de entrega

- [ ] Repositório privado novo, `amplopaydevelop` convidada *(Nocelli)*
- [x] Sem `node_modules`, `.env` nem banco no repositório *(`.gitignore`; nada commitado.)*
- [x] `ESPECIFICACAO.md` com as 15 respostas e mudanças registradas
- [x] README (≤3 comandos), `LEIAME.md`, pasta `casos/`
- [x] Teste em pasta limpa feito
- [ ] Entregue antes de 04/12, 17:05

## 10. Riscos

| Risco | Resposta |
|---|---|
| Pouco tempo (10–12 h de carga) | seguir o corte pré-combinado (seção 3) |
| `node:sqlite` é "release candidate" | helper de transação próprio; registrar no `LEIAME.md` |
| Não conseguir explicar código gerado por IA | revisar cada módulo ao terminar, antes de marcar `[x]` |
| Demo lenta por esperas em minutos | esperas em segundos, configuráveis |

---

## Registro de mudanças (decisões que divergiram do plano ou da especificação)

| Data | O que mudou | Por quê |
|---|---|---|
| 02/12 | `ESPECIFICACAO.md` e documentação alinhadas ao código: 6 estados `PENDING/PAID/DECLINED/EXPIRED/UNKNOWN/FAILED`; timeout → `UNKNOWN`; `FAILED` só por evento confiável (`payment.failed`), final e sem efeito financeiro | código/schema são a fonte da verdade |
| 02/12 | timeout provedor `5000`→`6000`; produtor webhook `5000`; webhook 3 tentativas `2s/4s/8s`; `node:sqlite` + remoção `better-sqlite3`/`allowScripts` | PLANO + Node 26 sem compilar |
| 02/12 | taxa exemplo `4%+R$0,50` (`838`/`18862`); liberação saldo `BALANCE_RELEASE_DELAY_MS` mantida *a confirmar* | PLANO; enunciado não fixa prazo/taxa real |
| 02/12 | caso B reproduzido (não cortado); caso D só escrita | tempo suficiente; priorizar obrigatório |
| 02/12 | `publicDir` corrigido para `path.join(__dirname,'..','public')` | páginas não abrem |
| 02/12 | taxa `FEE` acompanha ciclo da venda; saldo disponível sem negativo por venda recém-criada | saldo a liberar→disponível |
| 02/12 | ledger imutável: `releasePending` insere `RELEASE` (-valor PENDING +valor AVAILABLE), sem UPDATE/DELETE; schema `RELEASE` + `release_of` | PLANO ledger imutável |
| 02/12 | `pay_pix_silent` mantém `PENDING` (provedor `CONFIRMED`, sem aviso); divergência `PROVIDER_PAID_GATEWAY_NOT_PAID`; `reconcile` `PENDING→PAID`; `UNKNOWN` só timeout | Caso A |
| 02/12 | `engines.node >=22.13.0` (`node:sqlite` sem flag) | `node:sqlite` em Node 22.13+ |
| 02/12 | `LEIAME.md` fontes só projeto + docs oficiais Node/Express/zod + `[CONFIRMAR PELO NOCELLI...]`; uso de IA atualizado | não inventar fontes |
| 02/12 | `REVISAO_TEXTOS.md` criado (não reescreveu textos; lista citações internas/difíceis/falta vs README) | linguagem revisada pelo usuário |
| 02/12 | verificação final em pasta limpa sem `node_modules`/`data`/`.git`, sem `.env`: `npm install`, `npm start`, páginas `200`, idempotência `201/200/409`, Caso A, `/balance`, `npm test 22/22` | item 8 + verificação final |

## Registro de progresso

| Data | O que foi feito | Próximo passo |
|---|---|---|
| 01/12 | Plano criado | Corrigir `ESPECIFICACAO.md` |
| 02/12 | `ESPECIFICACAO` + `node:sqlite` + etapas 1-3 + telas + casos + ledger/saque + testes (21/21) + docs; `npm test` verde; nada git/commit/push | teste pasta limpa; call; repo privado Nocelli; issues |
| 02/12 | itens 1-8 corrigidos + verificação final pasta limpa + `npm test` 22/22; PLANO atualizado; `REVISAO_TEXTOS.md` | repo privado Nocelli; issues; call; roteiro demo |
