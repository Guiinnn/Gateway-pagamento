# REVISAO_TEXTOS — revisão de linguagem (não reescrevi os textos)

Objetivo: apontar, **sem reescrever** `ESPECIFICACAO.md` nem `casos/*.md`, (a) trechos que citam documentos internos como se o leitor os conhecesse, (b) frases difíceis de entender, e (c) o que está faltando em relação ao que o README do desafio pede. Você reescreve com suas palavras.

## Legenda
- **(a) Cita documento interno:** `PLANO`, `PLANO.md`, `CASOS.md`, `Resumão`, `readme`, `ESPECIFICACAO`, nomes de classes/endpoints como se bastassem.
- **(b) Frase difícil/telegráfica:** encadeamentos com `;`, `→`, `+`, siglas sem explicação, frases sem verbo, listas sem introdução.
- **(c) Falta vs README:** README pede resposta **3 a 6 linhas**; resposta completa; **Caso:** `o que sei`, `o que suponho`, `o que preciso confirmar`, `resposta ao produtor`, `ticket de escalonamento`. Mínimo A/C, desejável B, D só escrita.

---

## ESPECIFICACAO.md — por pergunta

### 1
- (a) cabeçalho “Alinhada ao `PLANO.md`”; `Idempotency-Key`.
- (b) `inteiro em centavos`, `IEEE-754`, `BRL`, `pix|card`.
- (c) README pede por que centavos **e** informações mínimas; responde, mas 3-6 linhas não garantidas. `document`/`name`/`email` são comprador fictício; README não exige campos exatos.

### 2
- (a) `(PLANO)`, `POST /charges/:id/reconcile`, `UNKNOWN`.
- (b) `PENDING → PAID / DECLINED / EXPIRED / UNKNOWN / FAILED`, `somente por consulta/evento confiável do provedor`, `resultado incerto`.
- (c) README pede **quais transições nunca podem acontecer**; lista proibidas parcial. Estado `UNKNOWN` é extensão PLANO, não do README original. Falta explicar em linguagem simples.

### 3
- (a) `(Mantida, alinhada ao PLANO.)`.
- (b) `Idempotency-Key`, `hash do corpo`, `idempotency_keys`, `mesma chave + corpo diferente → 409`.
- (c) README pede o que acontece se produtor envia duas vezes (clicou 2x ou timeout retry); responde, mas sem exemplo de corpo e sem dizer resposta HTTP exata.

### 4
- (a) `(Mantida.)`.
- (b) `Pix`, `cartão`, `PENDING`, `delay`, `timeout`, `error500`.
- (c) README pede quem avisa quem e quando; responde, mas não é claro `pay_pix` vs `pay_pix_silent`; `pay_pix_silent` é Caso A/PLANO.

### 5
- (a) `PROVIDER_TIMEOUT_MS`, `PLANO`, `reconcile`, `idempotency_key`.
- (b) `UNKNOWN`, `DECLINED`, `6000 ms`, `resultado conclusivo`.
- (c) README original pede “não marcar como falhou”; **não exige `UNKNOWN`**. Timeout `6000ms` vem do PLANO, não do README. No código, `DECLINED` é recusa e `FAILED` é falha confiável do provedor; timeout não vira nenhum dos dois.

### 6
- (a) `provider_events`, `event_log`, `provider_event_id`.
- (b) `RECEIVED/PROCESSING/PROCESSED/FAILED`, `efeito financeiro`.
- (c) README pede como evitar processar duas vezes; responde, mas sem exemplo de aviso repetido e sem dizer resposta HTTP ao provedor.

### 7
- (a) `Caso C`, `PUT /producer`, `POST /webhooks/deliveries/:id/resend`, `X-Signature`.
- (b) `corpo bruto`, `HMAC-SHA256`, `crypto.timingSafeEqual`, `segredo do produtor`, `401`.
- (c) README pede conteúdo do evento + como produtor sabe que veio do gateway e não impostor. Lista evento; `data` vago. Não explica `sha256=` opcional.

### 8
- (a) `PLANO demo`, `2s,4s,8s`, `não-2xx`, `Caso C` original cita “até 3 tentativas”.
- (b) `espera crescente`, `backoff`, `não-2xx`, `não segue redirect`.
- (c) README pede **até 3 tentativas** e “o que fazer quando tentativas acabam”; intervalos **não** estão no README original. `2s/4s/8s` vem do PLANO. Reenvio manual é PLANO, não README.

### 9
- (a) `Caso C`, `event_id`, `http_status`, `Location`.
- (b) `HTTP 200/2xx`, `301 não seguir`, `POST→GET`, `500`, `timeout`, `não duplicar`.
- (c) README pede `200`, `301`, `500`, `resposta lenta`, deduplicação. `301 não seguir por segurança` vem PLANO/Caso C. `timeout 5s` vem PLANO, não README. Não diz `Location` em linguagem simples.

### 10
- (a) `(Mantida.)`.
- (b) `ledger imutável`, `crédito/débito/taxa/saque`, `nunca apagados`, `saldo = soma`.
- (c) README pede por que guardar lançamentos em vez de atualizar saldo; responde. No PLANO/PROBLEMAS, `RELEASE` novo lançamento, nunca UPDATE/DELETE. README original não exige `RELEASE`.

### 11
- (a) `(PLANO...)`, `FEE_PERCENT_BPS`, `FEE_FIXED_CENTS`, `BALANCE_RELEASE_DELAY_MS`, `Caso A`.
- (b) `4% + R$0,50`, `Math.round`, `PENDING`, `AVAILABLE`, `a liberar → disponível`, `prazo configurável`.
- (c) README pede exemplo numérico, taxa percentual + valor fixo, saldo disponível vs a liberar, quando disponível. **`4%+R$0,50`, `838`, `18862`, `D+...`** são exemplo/suposição PLANO, não valores reais. `D+14/D+30` **não aparece no texto atual mas é ambiguidade a confirmar**. `Prazo não fixado`.

### 12
- (a) `GET /reconciliation`, `Caso A`, `PLANO`.
- (b) `gateway × provedor`, `charge_id/provider_ref/idempotency_key`, `não alterar saldo às cegas`.
- (c) README pede exemplo "pago no provedor, pendente aqui"; divergência. PLANO pede relatório com 5 casos; texto lista, mas mistura. Falta explicar `valor/status` e `provedor sem gateway` claramente.

### 13
- (a) `(Mantida + PLANO.)`.
- (b) `PROCESSING`, `COMPLETED`, `REFUSED`, `UNKNOWN`, `reserva atômica`, `POST /withdrawals/:id/reconcile`.
- (c) README pede sucesso, recusa, **desconhecido**. PLANO usa `UNKNOWN`, `REFUSED`, não `desconhecido`. `COMPLETED` nome PLANO.

### 14
- (a) `Caso B`, `UNKNOWN`, `PLANO`.
- (b) `timeout`, `saldo reservado`, `devolução prematura`, `pagamento duplicado/prejuízo`.
- (c) README pede estado saque quando provedor não responde e por que não devolver saldo na hora. `UNKNOWN` vem PLANO; original `FALHOU`. **Caso B exatamente `Falhou` + estornado + provedor `CONCLUÍDO`.** Texto denso.

### 15
- (a) `GET /support/:id`, `POST /withdrawals/:id/reconcile`, `Caso B`, `idempotency_key`.
- (b) `Idempotency-Key`, `409`, `reserva atômica`, `COMPLETED/CONCLUÍDO`, `REFUSED/RECUSADO/FAILED`, `UNKNOWN`.
- (c) README pede não pagar duas vezes + suporte descobre desfecho real + consulta provedor pela chave + atualizar estado interno. `REFUSED` vs `FAILED`, `COMPLETED`, `RECUSADO` nomes variam. **`FAILED` no original vs `REFUSED` PLANO.** Falta listar atualização `COMPLETED` vs `REFUSED` mais claro.

---

## CASOS

### Caso A (`casos/caso-a.md`)
- (a) `CASOS.md`, `PLANO`, `provider_events`, `webhook_attempts`, `POST /provider/simulate`, `POST /charges/:id/reconcile`, `POST /webhooks/...`, `PROVIDER_PAID_GATEWAY_NOT_PAID`.
- (b) `CONFIRMED`, `PENDENTE`, `PENDING`, `UNKNOWN`, `X-Signature`, `callback`, `http`, `301`, `Pix`, `TX-1001`, `Loja Ana`, `pay_pix_silent`, `PROVIDER_CONFIRMED_GATEWAY_NOT_NOTIFIED`.
- (c) CASOS.md pede `o que sei`, `o que suponho`, `o que preciso confirmar`, `resposta ao produtor`, `ticket de escalonamento`. Caso original só pede 4 perguntas; ticket é requisito do CASOS.md. **Corrigido nesta rodada: `pay_pix_silent` mantém `PENDING`, não `UNKNOWN`.** `UNKNOWN` só timeout. `PAID` após reconcile. Falta explicar `provider_status` vs `status`.

### Caso B (`casos/caso-b.md`)
- (a) `CASOS.md`, `PLANO`, `withdrawalRepository`, `UNKNOWN`, `reconcile`, `WITHDRAWAL_RESERVE`, `WITHDRAWAL_RELEASED`, `WITHDRAWAL_COMPLETED`.
- (b) `timeout 504`, `FALHOU`, `estorno`, `CONCLUÍDO`, `COMPLETED`, `REFUSED`, `FALHOU`, `pagamento duplicado`, `UNKNOWN`.
- (c) CASOS.md `Falhou` + estornado + `CONCLUÍDO`; **`Falhou` original vs `UNKNOWN` PLANO; `REFUSED` vs `FALHOU`.** `WITHDRAWAL_COMPLETED` citado no ticket, mas no simulador a reserva permanece e status `COMPLETED`. `reverter estorno com lançamento auditado` é suposição. Caso B é desejável, não obrigatório.

### Caso C (`casos/caso-c.md`)
- (a) `CASOS.md`, `PLANO`, `Resumão`, `redirect:'manual'`, `X-Signature`, `REDIRECT_BLOCKED`, `POST /admin/mode`, `POST /webhooks/...`.
- (b) `301 Moved Permanently`, `Location`, `http`→`https`, `não segue`, `não-2xx`, `backoff`, `canário`, `HMAC-SHA256`, `FAILED`, `PAID`, `Duda`, `EV-3001`.
- (c) CASOS.md pede causa provável, o que pedir à produtora, responsabilidades, evitar repetição + ticket. `3 tentativas` no original; **`POST /admin/mode {"mode":"redirect301"}` nome interno**, `on` vs `online` etc. `financeiro PAID` no simulador, não no original. `não segue redirect` vem PLANO.

### Caso D (`casos/caso-d.md`)
- (a) `(Só escrita; não precisa no simulador.)`, `AmploPay`, `PLANO` no `Princípios`.
- (b) `palavra cumprida`, `franqueza com respeito`, `não pedir pagamento duplicado`, `lançamento auditado`, `idempotência`.
- (c) CASOS.md só pede resposta ao produtor irritado; `o que sei/suponho/confirmar`, `resposta ao produtor`, `ticket` **não** são exigidos para Caso D. Texto bom; remove `(AmploPay/PLANO)` se quiser que seja só resposta ao produtor.

---

## Conclusão
Nenhum texto foi reescrito. Há confusão entre **README original**, **PLANO**, **CASOS.md** e nomes internos. Frases telegráficas podem ser suavizadas, mas isso fica para você.
