# Âncora · ADCR Geisel

V 2.00 em validação. Aplicação web da tesouraria, com prioridade para celular.

| Etapa | Escopo |
| --- | --- |
| 1 · Pessoas e acessos | Entrada por e-mail, pessoas, vínculos, ministérios, funções, contas, sessões e histórico |
| 2 · Caixa | Dinheiro, Pix, comprovantes, entradas, saídas e conferência |
| 3 · Cantina | Cardápio, estoque simultâneo, reservas, pedidos, responsáveis e fiado |
| 4 · Cobranças | Mensalidades, fardamentos, campanhas, atrasos e relatórios |
| 5 · Implantação | Migração das planilhas, conferência, treinamento e lançamento |

## Desenvolvimento

Execute `python3 -m http.server 8080 --bind 127.0.0.1` na raiz e abra `http://127.0.0.1:8080/`. Não há etapa de compilação. A interface depende dos scripts versionados no HTML.

O cliente em app.js aponta para o projeto da igreja e usa apenas a chave publicável. Para desenvolvimento com login, substitua os dois parâmetros de createClient por valores de homologação. Nunca use uma chave secreta no navegador. Aplique as migrações em ordem em um banco novo. O primeiro administrador deve ser provisionado em ambiente privado. A autorização exige conta ativa, endereço confirmado e sessão válida.

## Validação

- Execute `node --check app.js && node --check finance.js`.
- Com Playwright para Python e Chromium instalados, execute `python tests/mobile.py` na raiz. O teste usa dados simulados, porta 8174 e grava capturas temporárias em /tmp. CHROME pode indicar um executável alternativo.
- Execute tests/access.sql e tests/finance.sql apenas em banco de testes isolado com privilégios de administração. O teste modifica contas dentro de uma transação e termina com rollback.

## Antes de liberar

Hospede index.html, style.css, finance.js, app.js e coast.svg juntos com HTTPS. Configure Site URL e redirecionamentos permitidos no Supabase Auth para o endereço exato da aplicação. Verifique o envio de e-mail e configure SMTP para os operadores. Teste o link de acesso, a recusa de contas sem autorização, a revogação de sessão e edições simultâneas em dois aparelhos. A primeira etapa atualiza dados ao retomar a aba e a cada 30 segundos em uso. A sincronização de estoque pertence à etapa 3.

## V 2.00 · Caixa

Na primeira utilização, cadastre o ministério e vincule as pessoas. Ao criar uma função, conceda acesso ao caixa apenas nos ministérios necessários. Conferir Pix, ver anexos, lançar, conceder crédito, estornar, fechar e reabrir são permissões separadas. Administradores têm todas as permissões.

Em Caixa, use Lançar para registrar uma obrigação ou saldo inicial. Uma conta a receber ou pagar pode nascer com vencimento futuro. Em Baixar, distribua o valor entre as contas do mesmo ministério, preenchendo dinheiro e Pix. Um Pix informado sem imagem permanece em aberto e a parcela fica reservada até conferência, baixa com comprovante ou estorno. Pagamentos mistos exigem comprovante se houver Pix. Anexos aceitam fotos e capturas de tela. A transferência entre dinheiro e Pix é interna ao ministério.

Selecione a pessoa nos filtros para baixar seu extrato em Mais. Os filtros afetam a lista e o CSV. Os saldos superiores representam o ministério inteiro. A verba reservada inclui créditos ainda disponíveis. Para liberar uma reserva, estorne o registro com justificativa. Para corrigir uma conta, estorne as baixas vinculadas e depois a conta. Refaça o lançamento no detalhe do registro estornado.

O fechamento guarda o esperado, a contagem e a diferença. Iniciar novo período conserva o saldo contábil. Reabrir exige motivo. O histórico preserva fechamentos anteriores e não cria entradas de ajuste.

A interface consulta a revisão do caixa a cada oito segundos com a aba ativa, e novamente ao recuperar a conexão. Alterações simultâneas exigem nova conferência. Se a resposta falhar, repita o envio no mesmo formulário sem alterar os dados. Após fechar a janela, confira o extrato antes de relançar. Não há fila de gravação offline.

Antes do piloto, validar SMTP, redirecionamentos de login, duas sessões físicas, política de comprovantes, responsáveis e valores iniciais. O extrato é carregado integralmente por ministério e precisa de teste de volume antes da migração histórica.
