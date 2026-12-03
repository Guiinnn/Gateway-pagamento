# Caso A — Pix pago e não creditado

**Cenário (CASOS.md, dados fictícios).** A Loja Ana relata: "Minha cliente pagou R$ 197,00 por Pix às 10:02 e o pedido continua 'aguardando'. Ela mandou o comprovante."

Dados do sistema:
10:02:41 — O banco confirmou o Pix de R$ 197,00, com a referência TX-1001.
10:02:42 — O gateway registrou a cobrança como pendente.
10:03:05 — Estava previsto o envio de um aviso de pagamento aprovado para a Loja Ana, mas nenhum envio foi registrado.
10:09:15 — A cobrança foi consultada novamente, mas continuava pendente no gateway.

Como reproduzir no simulador: No simulador, podemos fazer o banco confirmar o Pix sem enviar o aviso ao gateway. Nesse caso, o provedor registra o pagamento como confirmado, mas o gateway continua mostrando a cobrança como pendente.
A consulta de suporte identifica essa diferença. Depois, o sistema consulta o provedor novamente e atualiza a cobrança para PAID (paga).

## O que sei (fatos)
O banco confirmou o Pix de R$ 197,00, com a referência TX-1001.
O gateway registrou o pagamento como PENDING (pendente), e ele continuava assim às 10:09:15.
O sistema deveria ter enviado um aviso de pagamento aprovado para https://lojaana.example/hook, mas não há registro desse envio.
A loja informou que a cliente enviou o comprovante do pagamento.

## O que suponho (hipóteses)
O aviso de pagamento do banco ou provedor pode não ter chegado ao gateway, ou pode ter chegado, mas o sistema não o processou.
O aviso enviado à loja pode ter falhado por algum problema, como endereço incorreto, conexão, resposta do servidor, tempo limite, assinatura inválida ou loja indisponível.
A loja pode não ter recebido ou processado o aviso. Também precisamos confirmar se o comprovante enviado pela cliente corresponde ao Pix TX-1001 de R$ 197,00.

## O que preciso confirmar
Se o provedor confirma que o Pix TX-1001 foi pago no valor de R$ 197,00, podemos consultar usando a referência do pagamento ou a chave de identificação da cobrança.
Existe algum registro do aviso payment.approved no sistema?
O sistema tentou enviar o aviso à loja? Se sim, qual foi a resposta e o resultado dessas tentativas?
O endereço da loja usa https? O servidor responde 200? A assinatura X-Signature está correta? O sistema evitou processar o mesmo aviso mais de uma vez?
O comprovante enviado pela cliente corresponde ao Pix TX-1001 no valor de R$ 197,00?

## Resposta ao produtor (Loja Ana)
Olá! Verificamos que o Pix de R$ 197,00 (TX-1001) foi confirmado pelo banco, mas o pagamento ainda aparece como pendente no nosso sistema.
Por favor, não peça à cliente que pague novamente.
Vamos confirmar o pagamento no provedor e verificar o que aconteceu com o aviso enviado à loja. O comprovante recebido ajuda na conferência, mas não é necessário realizar outro pagamento.

## Ticket de escalonamento
Gravidade: alta. O dinheiro foi recebido, mas o pagamento ainda não foi confirmado no gateway. Existe o risco de a cliente pagar novamente por engano.
Dados do caso
- Pagamento: TX-1001
- Valor: R$ 197,00
- Método: Pix
- 10:02:41 — Banco confirmou o pagamento.
- 10:02:42 — Gateway registrou como pendente.
- 10:03:05 — Não há registro de envio do aviso de pagamento aprovado.
- 10:09:15 — Gateway ainda mostrava o pagamento como pendente.
- Endereço de recebimento do aviso: https://lojaana.example/hook
O que já verificamos ou precisamos conferir
- Consultar o status do pagamento no gateway e no provedor.
- Verificar se o sistema registrou algum aviso de pagamento aprovado.
- Conferir se houve tentativas de enviar o aviso à loja.
- Verificar se a assinatura e o endereço de recebimento estão corretos.
- Conferir se o comprovante da cliente corresponde ao Pix TX-1001 de R$ 197,00.
O que fazer
- Atualizar o pagamento existente, sem criar outro.
- Conferir os registros do sistema para entender o que aconteceu.
- Consultar o provedor e atualizar o status usando POST /charges/:id/reconcile.
- Tentar enviar novamente o aviso de pagamento aprovado usando POST /webhooks/deliveries/:id/resend.
- Garantir que o mesmo aviso não seja processado mais de uma vez.
- Corrigir o endereço ou a assinatura, caso seja identificado algum problema.

# O que provavelmente aconteceu?
O banco confirmou o recebimento do Pix de R$ 197,00, mas o gateway continuou mostrando o pagamento como pendente (PENDING). Isso pode ter acontecido porque o aviso de confirmação do banco não chegou ao gateway ou chegou, mas não foi processado. Também não há registro de envio do aviso de pagamento aprovado para a Loja Ana.

# O que verifico primeiro?
Eu seguiria esta ordem:
1. Consultar o pagamento TX-1001 no provedor para confirmar o status e o valor de R$ 197,00.
2. Verificar se o gateway recebeu e registrou o aviso de pagamento aprovado.
3. Conferir se houve alguma tentativa de envio do aviso para a Loja Ana.
4. Verificar o endereço de recebimento, a assinatura e os registros de erro.
5. Conferir se o comprovante enviado pela cliente corresponde ao pagamento TX-1001.

# O que escalo ao time técnico e com quais dados?
Caso A — Pix confirmado no banco, mas pendente no gateway
Gravidade: alta. O dinheiro foi recebido, mas o pagamento não foi atualizado no sistema.

Dados da ocorrência:
- Produtora: Loja Ana
- Identificação: `TX-1001`
- Valor: R$ 197,00 (`19700` centavos)
- Método: Pix
- 10:02:41 — Banco confirmou o recebimento.
- 10:02:42 — Gateway registrou a cobrança como pendente.
- 10:03:05 — Não há registro de envio do aviso `payment.approved`.
- 10:09:15 — Gateway continuava mostrando o pagamento como pendente.
- Destino do aviso: `https://lojaana.example/hook`

Verificações necessárias:
1. Consultar o status do pagamento no provedor.
2. Verificar os registros de recebimento e processamento do evento.
3. Conferir as tentativas de envio do webhook e possíveis erros.
4. Verificar a URL e a assinatura do receptor.
5. Confirmar se o comprovante corresponde à cobrança.

Ações recomendadas:
- Consultar e conciliar a cobrança existente.
- Executar `POST /charges/:id/reconcile`.
- Se necessário, reenviar o aviso com `POST /webhooks/deliveries/:id/resend`.
- Garantir que o evento não seja processado mais de uma vez, usando `event_id`.
- Corrigir possíveis problemas na URL ou assinatura.