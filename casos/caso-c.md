# Caso C — webhook não chega (3 tentativas com HTTP 301)

**Cenário (CASOS.md, dados fictícios).** A Duda Infoprodutos relata: "Não recebo o aviso de venda aprovada na minha plataforma desde ontem."

Dados do sistema:
- Evento: EV-3001
- Tipo: payment.approved
- Endereço configurado: http://duda.example/webhook
- Tentativa 1: resposta 301.
- Tentativa 2: resposta 301.
- Tentativa 3: resposta 301.
- Resultado: gateway encerrou as tentativas de envio.

**Como reproduzir no simulador:** coloque o receptor do produtor no modo `redirect301` com `POST /admin/mode {"mode":"redirect301"}`. Ao gerar um `payment.approved`, o gateway faz 3 tentativas, registra `REDIRECT_BLOCKED` e `http_status=301`, guarda o `Location`, marca o webhook como `FAILED` e mantém a venda `PAID`. Depois de corrigir a URL, use `POST /webhooks/deliveries/:id/resend`.

## O que sei (fatos)
O aviso de venda aprovada payment.approved, identificado como EV-3001, foi enviado para o endereço http://duda.example/webhook.
As três tentativas de envio receberam a resposta 301 (redirecionamento).
O gateway não segue redirecionamentos automaticamente e encerrou as tentativas após três falhas.
A venda continua com status PAID (paga) no gateway. O problema foi apenas no envio do aviso para a plataforma da Duda.

## O que suponho (hipóteses)
O endereço cadastrado pode estar errado, desatualizado ou usando http em vez de https. Por isso, o servidor redireciona para outro endereço (301).
Como o gateway não segue esse redirecionamento automaticamente, o aviso não chega ao endereço final.
A plataforma da Duda pode estar usando um endereço novo, mas ele ainda não foi atualizado no gateway.

## O que preciso confirmar
Qual é o endereço completo cadastrado no gateway? Ele começa com http ou https? O caminho está correto?
Para qual endereço o servidor está redirecionando (Location)?
O endereço final aceita o envio de avisos (POST), confere a assinatura X-Signature e responde rapidamente com 200?
Depois de corrigir o endereço, o servidor para de responder com 301?
A chave secreta usada para conferir a assinatura está correta?
A plataforma da Duda tem registros do evento EV-3001? Houve alguma mudança no endereço ou na configuração desde ontem?

## Resposta ao produtor (Duda Infoprodutos)
Olá, Duda! Identificamos que o aviso de venda aprovada (EV-3001) não chegou à sua plataforma porque o endereço cadastrado retornou o erro 301 nas três tentativas de envio.
Isso significa que o endereço está redirecionando para outro. Nosso sistema não segue esse redirecionamento automaticamente por segurança.
Pedimos que atualize o endereço do webhook para a URL final, usando https, sem redirecionamento e com o caminho correto. Também é importante que seu servidor esteja configurado para receber o aviso e responder com 200.
Depois que o endereço for corrigido, poderemos reenviar o aviso.
Fique tranquila: a venda continua aprovada no nosso sistema (PAID). O problema foi apenas no envio da notificação, não no pagamento.

## Ticket de escalonamento
Gravidade: alta. A venda foi aprovada, mas a produtora não recebeu o aviso.
Dados do caso
- Evento: EV-3001
- Tipo: payment.approved
- Endereço cadastrado: http://duda.example/webhook
- As três tentativas receberam resposta 301 (redirecionamento).
- O gateway encerrou as tentativas e marcou o envio como FAILED (falhou).
- Não houve uma quarta tentativa.
- A venda continua PAID (paga) no gateway.
O que já verificamos ou precisamos conferir
- Para qual endereço o servidor tentou redirecionar (Location) em cada tentativa.
- Qual é o endereço correto, usando https e sem redirecionamento.
- Se o endereço correto aceita avisos por POST e responde com 200.
- Se a assinatura X-Signature e a chave secreta estão corretas.
- Se a plataforma da Duda tem algum registro do evento EV-3001.
O que fazer
- Conferir para onde o endereço antigo está redirecionando.
- Registrar o endereço indicado pelo servidor e o motivo do bloqueio (REDIRECT_BLOCKED).
- Manter o limite de três tentativas, com intervalos entre elas, e guardar o histórico de cada tentativa.
- Orientar a Duda a corrigir o endereço do webhook.
- Depois da correção, reenviar o aviso manualmente, garantindo que ele não seja processado duas vezes.
- Fazer um teste de envio para confirmar que tudo está funcionando.
- Conferir se os avisos enviados e as vendas registradas estão consistentes.

## Causa mais provável
O endereço do webhook está redirecionando para outro endereço e responde 301.
Como o gateway não segue esse redirecionamento automaticamente, o aviso não chega à plataforma. Depois de três tentativas sem sucesso, o sistema encerra o envio e marca o evento como FAILED (falhou).
Isso pode acontecer quando o endereço muda de http para https ou quando a plataforma continua usando um endereço antigo.

## O que pedimos à produtora
Atualizar o endereço do webhook para a URL correta, usando https e sem redirecionamento.
Garantir que o endereço cadastrado seja o definitivo, com o caminho correto.
Configurar o servidor para responder rapidamente com 200 OK.
Conferir se a assinatura X-Signature está sendo validada corretamente.
Verificar os registros de recebimento na plataforma.
Depois de corrigir o endereço, solicitar o reenvio manual do aviso.

## Responsabilidade dela e nossa
Responsabilidade da produtora (Duda)
- Manter o endereço do webhook correto, sem redirecionamento (301).
- Garantir que o servidor responda rapidamente com 200 OK.
- Conferir se a assinatura recebida está correta.
- Evitar processar o mesmo aviso mais de uma vez, usando event_id.
- Manter o serviço disponível e acompanhar os registros de recebimento.
- Guardar corretamente a chave secreta usada para validar a assinatura.
Nossa responsabilidade (gateway)
- Enviar os avisos com assinatura de segurança HMAC-SHA256 no cabeçalho X-Signature.
- Fazer até três tentativas de envio, com intervalos entre elas.
- Não seguir redirecionamentos 301 automaticamente.
- Registrar o resultado de cada tentativa, incluindo código HTTP, endereço de redirecionamento (Location), timeout e possíveis erros.
- Marcar o envio como FAILED quando as tentativas terminarem sem sucesso, sem alterar o status financeiro da venda.
- Permitir o reenvio manual do aviso, evitando processamento duplicado.
- Conferir se a venda e os avisos estão consistentes e orientar a produtora sobre a correção.

## Como evitar repetição
Validar o endereço no cadastro: exigir https, testar o envio de um POST e rejeitar endereços que retornem redirecionamento (3xx).
Fazer testes periódicos: enviar um aviso de teste (canário) para verificar se o endereço continua funcionando. Criar alertas: avisar a equipe quando ocorrerem várias falhas seguidas no envio.
Guardar os registros: salvar o endereço indicado pelo redirecionamento (Location) e o resultado de cada tentativa.
Orientar os produtores: explicar que o gateway não segue redirecionamentos automaticamente.
Manter o reenvio manual: permitir uma nova tentativa depois que o problema for corrigido e manter a conciliação: conferir se as vendas aprovadas continuam corretas, mesmo quando o aviso não é entregue.
