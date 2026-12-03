# Caso B — saque "Falhou", mas estornado (provedor depois CONCLUÍDO)

**Cenário (CASOS.md, dados fictícios).** O Rafa Cursos relata: "Pedi um saque de R$ 480,00. Apareceu 'Falhou' e o valor voltou para o meu saldo em segundos. Meu banco diz que recebeu o dinheiro."

Dados do sistema:
14:20:01 — O saque W-2001 foi criado no valor de R$ 480,00 e ficou com o status PROCESSANDO (em andamento).
14:20:08 — A chamada ao provedor demorou demais e terminou com timeout (504), após 6,8 segundos.
14:20:08 — O sistema marcou o saque como FALHOU, com o motivo “erro do provedor”.
14:20:09 — Os R$ 480,00 foram devolvidos ao saldo do produtor.
15:40:30 — Uma nova consulta ao provedor, usando a chave W-2001, confirmou que o saque foi CONCLUÍDO.

## O que sei (fatos)
O saque W-2001 foi criado no valor de R$ 480,00 e estava com o status PROCESSANDO.
A chamada ao provedor demorou demais e terminou em timeout (504) após 6,8 segundos.
O sistema marcou o saque como FALHOU e devolveu os R$ 480,00 ao saldo no segundo seguinte.
Mais tarde, uma consulta usando a chave W-2001 confirmou que o provedor concluiu o saque.
O produtor informou que o banco recebeu o dinheiro.

## O que suponho (hipóteses)
O timeout pode ter sido causado por uma falha de comunicação, e não por uma recusa do provedor. Mesmo sem receber a resposta, o provedor pode ter concluído o saque.
O sistema pode ter devolvido o dinheiro ao saldo antes de confirmar o resultado do saque. Isso cria o risco de o produtor pedir outro saque e receber o dinheiro duas vezes.
A consulta feita às 15:40:30 indica que o saque foi concluído, mas ainda precisamos confirmar se o dinheiro realmente entrou na conta bancária.

## O que preciso confirmar
O provedor confirma que o saque W-2001 foi concluído (COMPLETED)? O valor e a data estão corretos?
O banco do produtor confirma que recebeu os R$ 480,00? Existe um comprovante?
Os R$ 480,00 já foram devolvidos ao saldo? O produtor solicitou outro saque depois disso?
Quais movimentações foram registradas no histórico financeiro (ledger)? O valor foi reservado? Houve liberação dessa reserva?
Os registros do sistema confirmam o timeout e a consulta posterior ao provedor?

## Resposta ao produtor (Rafa Cursos)
Olá, Rafa! Identificamos que o saque W-2001, de R$ 480,00, teve uma falha de comunicação com o provedor. Por isso, o sistema devolveu o valor ao seu saldo antes de confirmar se a transferência havia sido concluída.
Uma consulta posterior indicou que o saque foi concluído.
Por favor, não solicite outro saque nem utilize esses R$ 480,00 por enquanto.
Vamos conferir o resultado com o provedor e o banco para confirmar se o dinheiro foi recebido. Se a transferência foi concluída, vamos corrigir o registro do saque e ajustar o estorno para evitar qualquer duplicidade.
Retornaremos assim que a verificação terminar.

## Ticket de escalonamento
Gravidade: alta. Existe o risco de o produtor receber o dinheiro duas vezes.
Dados do caso
- Saque: W-2001
- Valor: R$ 480,00
- Status inicial: PROCESSING (em andamento).
- A chamada ao provedor terminou com timeout (504) após 6,8 segundos.
- O sistema devolveu R$ 480,00 ao saldo do produtor.
- Uma consulta posterior, usando a chave W-2001, confirmou que o provedor concluiu o saque.
- O produtor informou que recebeu o dinheiro no banco.
O que já verificamos ou precisamos conferir
- Consultar o status do saque no provedor usando a chave W-2001.
- Conferir o histórico financeiro (ledger) para verificar se o valor foi reservado e se houve liberação da reserva.
- Verificar se o produtor tem um comprovante bancário e a data em que recebeu o dinheiro.
- Conferir se os R$ 480,00 já voltaram ao saldo e se houve outro saque depois.

## Por que mostrou "Falhou"?
No sistema original, o timeout (504) foi tratado como falha (FAILED). Isso está errado porque o timeout não significa que o saque foi recusado. Significa apenas que o sistema não recebeu uma resposta a tempo.

## O que significado para o produtor
Mesmo que o sistema tenha mostrado "Falhou" e devolvido o dinheiro ao saldo, o provedor pode ter concluído a transferência. Por isso, o produtor precisa aguardar a confirmação antes de solicitar outro saque ou utilizar o valor devolvido.

## Risco para a plataforma
Pagamento em duplicidade e prejuízo: estorno + provedor CONCLUÍDO + novo saque. A conciliação é obrigatória.

## Resultado no simulador
No simulador, quando ocorre um timeout:
- O saque fica com status UNKNOWN (resultado ainda não confirmado).
- O valor continua reservado, sem voltar ao saldo.
- Não é criado um lançamento de liberação (WITHDRAWAL_RELEASED).
- Se a conciliação confirmar que o saque foi concluído (COMPLETED), o saque é finalizado.
- No histórico financeiro (ledger), permanece apenas um lançamento de reserva (WITHDRAWAL_RESERVE).

## Passo a passo na tela (simulador)

1. Suba o gateway com `npm start`. A tela de suporte fica em `http://localhost:3000/public/support.html`.
2. Para ter saldo disponível rápido, inicie com a liberação imediata: `BALANCE_RELEASE_DELAY_MS=0 npm start`. No PowerShell: `$env:BALANCE_RELEASE_DELAY_MS=0; npm start`. Com o padrão, aguarde 60s após pagar a venda.
3. Crie e pague uma venda pelo checkout (`/public/checkout.html`) ou pela API. Exemplo de venda de R$ 100,00 paga via Pix:
   ```bash
   curl -X POST http://localhost:3000/charges \
     -H "Content-Type: application/json" \
     -H "Idempotency-Key: venda-caso-b" \
     -d '{"amount_cents":10000,"currency":"BRL","method":"pix","customer":{"name":"Rafa Cursos","email":"rafa@example.com","document":"52998224725"}}'
   ```
   Depois simule o Pix pago com o `id` retornado:
   ```bash
   curl -X POST http://localhost:3000/provider/simulate \
     -H "Content-Type: application/json" \
     -d '{"chargeId":"chg_...","action":"pay_pix"}'
   ```
4. Crie o saque com timeout do provedor. O valor precisa caber no saldo disponível:
   ```bash
   curl -X POST http://localhost:3000/withdrawals \
     -H "Content-Type: application/json" \
     -H "Idempotency-Key: W-2001" \
     -d '{"amount_cents":48000,"currency":"BRL","provider_action":"timeout"}'
   ```
   A resposta traz `"status":"UNKNOWN"` e o `id` com prefixo `wth_`.
5. Abra o saque na tela de suporte: `http://localhost:3000/public/support.html?id=wth_...`, ou cole o ID no campo e clique em **Buscar**. Confira:
   - status `UNKNOWN` e status do provedor `UNKNOWN`;
   - divergência `WITHDRAWAL_UNKNOWN_RESERVE_HELD`;
   - lançamento `WITHDRAWAL_RESERVE` (reserva mantida) e **nenhum** `WITHDRAWAL_RELEASED`.
6. Clique em **Provedor: concluído** (envia `POST /withdrawals/:id/reconcile` com `{"provider_status":"COMPLETED"}`). A tela recarrega o saque como `COMPLETED` e a reserva continua única. Repetir o passo com **Provedor: recusado** libera a reserva via `WITHDRAWAL_RELEASED`.
