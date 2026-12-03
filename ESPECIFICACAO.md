# Especificação — AmploPay Payment Gateway

## Etapa 1 — Cobrança

### 1. Quais informações mínimas uma cobrança precisa ter, e por que guardar o valor como inteiro em centavos?
**Resposta:**

Uma cobrança precisa ter: identificador único (id), valor em centavos, moeda, método de pagamento, comprador (nome, email, documento), status, Idempotency-Key, provider_ref, created_at, updated_at. Os valores monetários são inteiros pra poderem garantir a exatidao em somas de saldo.

---

### 2. Quais estados a cobrança pode ter? Quais transições são permitidas e quais nunca podem acontecer?
**Resposta:**

Os estados da cobrança são: Pendente (PENDING), Pago (PAID), Recusado (DECLINED), Falhou (FAILED), Expirado (EXPIRED) e Desconhecido (UNKNOWN).

As transições permitidas incluem PENDING para PAID, DECLINED, EXPIRED, UNKNOWN ou FAILED. Quando está UNKNOWN, só pode mudar após uma confirmação confiável do provedor: UNKNOWN para PAID, DECLINED, EXPIRED ou FAILED. FAILED (evento confiável payment.failed/FAILED) é estado final distinto de DECLINED.

Não é permitido voltar de um estado final para PENDING, nem alterar um pagamento confirmado (PAID) para outro estado. FAILED não pode ir para PAID, DECLINED, UNKNOWN ou PENDING. Um timeout não significa falha ou recusa: significa que o resultado ainda é desconhecido (UNKNOWN), não FAILED.

---

### 3. O que acontece se o mesmo pedido de cobrança for enviado duas vezes?
**Resposta:**

O sistema utiliza a Idempotency-Key para evitar cobranças duplicadas. Se a mesma chave for enviada com os mesmos dados, o sistema retorna a cobrança já existente. Se a chave for reutilizada com dados diferentes, retorna erro HTTP 409 (conflito).

---

## Etapa 2 — Pagamento e provedor

### 4. Qual a diferença entre Pix e cartão?
**Resposta:**

Pix: o pagamento geralmente aguarda a confirmação do banco ou provedor, mantendo a cobrança como `PENDING` até a confirmação.

Cartão: o provedor solicita a aprovação ao emissor, podendo aprovar ou recusar a transação. A aprovação não significa necessariamente que o dinheiro já foi recebido.

---

### 5. Se o provedor não responder dentro do seu limite de tempo, qual é o estado da cobrança e por que não marcá-la como "falhou"?
**Resposta:**

A cobrança fica com o estado UNKNOWN (desconhecido) quando o provedor não responde dentro do tempo limite. Isso acontece porque não sabemos se o pagamento foi processado ou não, por isso não devemos marcá-lo como FAILED.
Devemos consultar o provedor para confirmar o resultado, utilizando a Idempotency-Key para evitar cobranças duplicadas.

---

### 6. Como evitar processar duas vezes o mesmo aviso do provedor?
**Resposta:**

Registrar cada evento recebido do provedor para identificar mensagens repetidas e evitar que sejam processadas mais de uma vez. Salvar o evento antes de processá-lo, acompanhar seu andamento e garantir que uma repetição não gere uma nova movimentação financeira.

---

## Etapa 3 — Webhooks (Aviso ao produtor)

### 7. Quais informações vão no evento, e como o produtor sabe que ele veio do gateway e não de um impostor?
**Resposta:**

Cada evento deve conter informações sobre o pagamento, como identificador, valor, moeda, status e data. O gateway envia o evento ao produtor com uma assinatura de segurança (HMAC-SHA256) para comprovar que a mensagem é verdadeira. O produtor confere essa assinatura e, se ela for inválida, rejeita a mensagem com erro 401. 

---

### 8. Quantas tentativas de envio serão feitas, com que intervalo, e o que fazer quando as tentativas acabam?
**Resposta:**

O sistema tenta enviar o evento ao produtor até 3 vezes, aguardando 2, 4 e 8 segundos entre as tentativas. Se todas falharem, o evento fica marcado como FAILED e pode ser reenviado manualmente. A falha no envio do aviso não altera o estado financeiro do pagamento.

---

### 9. Como evitar processar o mesmo evento duas vezes? E o que muda se o produtor responder 301, 500 ou muito devagar?
**Resposta:**

O gateway e o produtor devem identificar cada evento para evitar que ele seja processado mais de uma vez. Respostas de sucesso (2xx) confirmam o recebimento. Se o produtor responder 500 ou demorar mais de 5 segundos, o gateway considera uma falha temporária e realiza novas tentativas, respeitando o limite de 3 envios. Se retornar 301, o gateway não segue o redirecionamento automaticamente por segurança, e o produtor deve corrigir o endereço para HTTPS.

---

## Etapa 4 — Saldo, taxas e conciliação

### 10. Por que guardar lançamentos em vez de atualizar apenas o saldo?
**Resposta:**

O sistema registra todas as movimentações financeiras, como créditos, débitos, taxas e saques, sem apagar os registros anteriores. O saldo é calculado pela soma desses lançamentos, permitindo acompanhar o histórico, conferir os valores e identificar possíveis divergências.

---

### 11. Dê um exemplo numérico de taxa e valor líquido de uma venda, e diga quando esse dinheiro fica disponível.
**Resposta:**

A taxa cobrada é composta por uma porcentagem do valor da venda mais uma tarifa fixa de R$ 0,50. Por exemplo, em uma venda de R$ 197,00, a taxa total é de R$ 8,38, e o produtor recebe R$ 188,62 líquidos.
O valor fica inicialmente como PENDING (a liberar), sem possibilidade de saque. Após um prazo configurado, passa para AVAILABLE (disponível para saque).

---

### 12. Como descobrir que gateway e provedor discordam (por exemplo, "pago no provedor, pendente aqui")?
**Resposta:**

O sistema compara os pagamentos registrados no gateway com os dados do provedor para identificar diferenças, como valores ou status divergentes, pagamentos ausentes ou cobranças que aparecem em apenas um dos lados. Quando encontra uma divergência, deve consultar o provedor, corrigir o estado do pagamento de forma controlada e registrar todas as alterações para auditoria, sem modificar o saldo indevidamente.

---

## Etapa 5 — Saque

### 13. O que acontece com o saldo do produtor desde o pedido até a conclusão, em cada desfecho (sucesso, recusa, desconhecido)?
**Resposta:**

Antes de realizar um saque, o sistema reserva o valor solicitado, retirando-o do saldo disponível. Se o saque for concluído (COMPLETED), o débito é confirmado; se for recusado (REFUSED), o valor é liberado novamente. Se o resultado for desconhecido (UNKNOWN), a reserva é mantida até que o sistema consulte o provedor e confirme o resultado.

---

### 14. Quando o provedor não responde, qual é o estado do saque e por que não devolver o saldo na hora?
**Resposta:**

Quando ocorre um timeout, o saque fica com o estado UNKNOWN (desconhecido) e o valor permanece reservado. Não devemos devolver o saldo imediatamente, pois o provedor pode concluir o saque mesmo sem enviar a resposta. A reserva só deve ser liberada após a confirmação do resultado, evitando pagamentos duplicados e prejuízos.

---

### 15. Como evitar pagar duas vezes o mesmo saque, e como o suporte descobre o desfecho real?
**Resposta:**

O sistema evita pagar o mesmo saque duas vezes usando uma chave de idempotência e reservando o saldo antes de iniciar a operação. Se houver uma nova solicitação com a mesma chave e os mesmos dados, retorna a solicitação existente; se os dados forem diferentes, rejeita.
O suporte pode consultar os detalhes do saque e verificar diretamente com o provedor o resultado da operação. Se não houver confirmação, o saque continua como UNKNOWN e o valor permanece reservado.
---