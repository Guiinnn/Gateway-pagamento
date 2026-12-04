# LEIAME — fontes, tecnologias, uso de IA, decisões

## Entrega
Simulador local do gateway **AmploPay**, desenvolvido para o desafio da AmploPay. Todos os dados, chaves e pagamentos são fictícios. A entrega reúne o gateway, o provedor falso, o receptor local de webhooks do produtor e as telas de checkout, painel do vendedor (o "produtor" do enunciado), suporte e provedor.

## Fontes

**Sobre o que é um gateway de pagamento**
- Stone, "Gateway de pagamento": https://conteudo.stone.com.br/gateway-de-pagamento/
- Vídeo: https://youtu.be/s64e2bf9lEU
**Sobre as ferramentas usadas**
- **Node.js:** documentação oficial do `node:sqlite` (`DatabaseSync`) e do `node --test`: https://nodejs.org/api/sqlite.html e https://nodejs.org/api/test.html
- **Express:** documentação oficial: https://expressjs.com/ · vídeo: https://youtu.be/am27wpm5QRY
- **zod:** documentação oficial: https://zod.dev/ · vídeo: https://youtu.be/pC27vH0vRTc · artigo: https://medium.com/@rv.bobrovskiy/why-you-should-use-zod-instead-of-typescript-alone-e3f349f44b0c

## Tecnologias

- **Node.js 22.13 ou mais novo.** É a versão que o package.json exige. Nessa faixa, o node:sqlite (o banco que uso) ainda é marcado como experimental.
- **Express 5.** Cria o servidor e as rotas da API.
- **Banco SQLite embutido no Node (node:sqlite, com DatabaseSync).** Não precisa instalar nem compilar nada, e o banco vira um arquivo local. A estrutura das tabelas está em database/schema.sql. Alguns cuidados que tomei com o banco:
  - **Transações (BEGIN IMMEDIATE, COMMIT e ROLLBACK):** uma operação financeira ou acontece inteira ou não acontece. O `IMMEDIATE` garante a vez de escrever logo no começo, para duas operações não se atrapalharem.
  - **`PRAGMA foreign_keys`:** o banco recusa registros ligados a algo que não existe, por exemplo um lançamento de uma cobrança inexistente.
  - **`busy_timeout`:** se o banco estiver ocupado, ele espera um pouco em vez de dar erro na hora.
  - **WAL:** modo do SQLite que deixa ler enquanto outra operação escreve (usado quando o banco é um arquivo).
- **`zod`.** Confere se os dados recebidos pela API estão corretos (valor, método, e-mail etc.) antes de qualquer coisa ser salva.
- **`cors`.** Controla quais endereços podem chamar a API pelo navegador.
- **`node --test`.** Executor de testes que já vem no Node, então não preciso de biblioteca de testes.
- **HTML e JavaScript puros, sem build.** As telas são arquivos simples em public/, que o próprio servidor entrega.

## Onde a IA foi usada
A assistencia da IA foi usado como apoio na revisão da especificação, no backend, no frontend, nos testes e na documentação. O autor revisou cada alteração e deve conseguir explicar cada parte na call.

- Ferramenta(s) de IA e modelo(s) utilizados: a preencher pelo autor.
- Ferramentas: OpenCode
- Modelos: Sonnet 5.5, DeepSeek V4.1 Flash (Free), Seaglass Alpha (Free), Tidepool Alpha (Free)
- Ia foi principalmente usada na parte da interface visual, além disso foi usada como assistente em tempo integral ajudando a comparar ferramentas e usa-las da melhor forma

## Decisões técnicas

- **Dinheiro em centavos inteiros.** Guardado e calculado tudo em centavos (R$ 19,70 vira 1970). O que evita erros de arredondamento que acontecem com números decimais.
- **Seis estados para a cobrança:** PENDING, PAID, DECLINED, EXPIRED, UNKNOWN e FAILED.
  - Se o provedor não responde em 6 segundos, a cobrança vai para UNKNOWN ("não sei"). Não marco como recusada, porque o pagamento pode ter acontecido.
  - DECLINED é quando o emissor ou o provedor recusa o pagamento.
  - FAILED é uma falha que o provedor confirma por aviso (POST /provider/events). É um estado final e não mexe em dinheiro.
  - Um UNKNOWN só sai dessa situação depois de consultar o provedor (reconcile).
- **Banco SQLite embutido no Node (`node:sqlite`).** Não precisa instalar nem compilar nada, e uso transações para que uma operação ou acontece inteira ou não acontece.
- **Proteção contra cobrança duplicada.** Cada pedido leva um Idempotency-Key. Repetir o mesmo pedido devolve o mesmo resultado; usar a mesma chave com dados diferentes dá erro 409.
- **Provedor falso para testar situações difíceis.** O /provider/simulate reproduz Pix aprovado, Pix pago sem aviso (Caso A), cartão aprovado ou recusado, atraso, timeout e erro 500. A ação precisa combinar com o método: Pix usa pay_pix e pay_pix_silent, cartão usa approve_card e decline_card. Se não combinar, a API responde 422 (ACTION_METHOD_MISMATCH) e a cobrança continua PENDING. O checkout já mostra só as opções do método escolhido. Avisos repetidos do provedor são ignorados (provider_events).
- **Webhooks seguros e com nova tentativa.** Cada aviso ao vendedor é assinado (HMAC-SHA256, cabeçalho X-Signature) e leva um event_id.
  - Se o receptor falhar, o gateway tenta mais duas vezes (3 no total, esperando 2s, 4s e 8s). O vendedor tem 5 segundos para responder.
  - Redirecionamentos não são seguidos, e uma falha de webhook nunca altera o dinheiro.
  - O reenvio manual é contado à parte, por exemplo 2/3 + 1 reenvio manual, para o contador não passar de 3.
- **Tela de suporte pensada para investigar.** Mostra a linha do tempo completa (event_log), aceita o ID inteiro ou só o final dele e destaca no topo o que precisa de atenção.
- **E-mail do comprador validado só pelo formato.** Aceita .com.br, .edu.br e outros domínios, tanto no checkout quanto na API.
- **Visual simples e único.** As quatro telas usam o mesmo public/styles.css, só com HTML e JavaScript puro (sem bibliotecas), e os valores aparecem em R$.
- **Saldo calculado pelo extrato (ledger).** Cada movimentação é um lançamento que nunca é alterado; o saldo é a soma deles. A taxa de exemplo é 4% + R$ 0,50, e o dinheiro fica "a liberar" antes de ficar "disponível". Há conciliação entre gateway e provedor.
- **Saque com cuidado extra.** Passa por PROCESSING, COMPLETED, REFUSED ou UNKNOWN. O valor fica reservado, e se o provedor não responde (UNKNOWN) o dinheiro **não** volta sozinho: só devolvo depois de confirmar com o provedor. O saque também usa Idempotency-Key.

## Limites / "não sei"

- **Taxa e prazo são de exemplo.** A taxa de 4% + R$ 0,50 e o prazo para o dinheiro ficar disponível foram escolhidos só para ilustrar.
- **O `node:sqlite` ainda é experimental** nas versões do Node que o projeto exige (a partir da 22.13.0). Funcionou no ambiente em que eu testei, mas o comportamento pode mudar em outras versões.
- **O receptor da porta 4000 é só local.** Numa versão real ele precisaria de HTTPS e de autenticação.
- **Não há login.** Todas as telas e rotas são abertas, porque é um simulador local.
- **Só aceito reais (`BRL`).** O campo de moeda existe, mas outras moedas exigiriam saldo e extrato separados por moeda, tratamento de casas decimais e taxa para cada uma devido ao tempo resolvi não implementar.
- **Priorizei as etapas obrigatórias.** Não implementei estorno nem chargeback de verdade.
- **O que testei em pasta limpa:** numa cópia sem node_modules e sem data/, o npm install (0 vulnerabilidades), o npm test (34 de 34) e o npm start funcionaram, e as cinco páginas responderam 200. Não repeti a instalação em outro computador.