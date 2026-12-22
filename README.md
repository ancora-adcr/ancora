# Âncora · ADCR Geisel

V 4.00 em validação. Aplicação web da tesouraria, com prioridade para celular.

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

- Execute `node --check app.js && node --check finance.js && node --check cantina.js && node --check collections.js && node --check reports.js`.
- Com Playwright para Python e Chromium instalados, execute `python tests/mobile.py` na raiz. O teste usa dados simulados, porta 8174 e grava capturas temporárias em /tmp. CHROME pode indicar um executável alternativo.
- Execute tests/access.sql, tests/finance.sql, tests/cantina.sql e tests/collections.sql apenas em banco de testes isolado com privilégios de administração. O teste modifica contas dentro de uma transação e termina com rollback.

## Antes de liberar

Hospede index.html, style.css, collections.js, reports.js, cantina.js, finance.js, app.js e coast.svg juntos com HTTPS. Configure Site URL e redirecionamentos permitidos no Supabase Auth para o endereço exato da aplicação. Verifique o envio de e-mail e configure SMTP para os operadores. Teste o link de acesso, a recusa de contas sem autorização, a revogação de sessão e edições simultâneas em dois aparelhos. A primeira etapa atualiza dados ao retomar a aba e a cada 30 segundos em uso. A sincronização de estoque pertence à etapa 3.

## V 2.00 · Caixa

Na primeira utilização, cadastre o ministério e vincule as pessoas. Ao criar uma função, conceda acesso ao caixa apenas nos ministérios necessários. Conferir Pix, ver anexos, lançar, conceder crédito, estornar, fechar e reabrir são permissões separadas. Administradores têm todas as permissões.

Em Caixa, use Lançar para registrar uma obrigação ou saldo inicial. Uma conta a receber ou pagar pode nascer com vencimento futuro. Em Baixar, distribua o valor entre as contas do mesmo ministério, preenchendo dinheiro e Pix. Um Pix informado sem imagem permanece em aberto e a parcela fica reservada até conferência, baixa com comprovante ou estorno. Pagamentos mistos exigem comprovante se houver Pix. Anexos aceitam fotos e capturas de tela. A transferência entre dinheiro e Pix é interna ao ministério.

Selecione a pessoa nos filtros para baixar seu extrato em Mais. Os filtros afetam a lista e o CSV. Os saldos superiores representam o ministério inteiro. A verba reservada inclui créditos ainda disponíveis. Para liberar uma reserva, estorne o registro com justificativa. Para corrigir uma conta, estorne as baixas vinculadas e depois a conta. Refaça o lançamento no detalhe do registro estornado.

O fechamento guarda o esperado, a contagem e a diferença. Iniciar novo período conserva o saldo contábil. Reabrir exige motivo. O histórico preserva fechamentos anteriores e não cria entradas de ajuste.

A interface consulta a revisão do caixa a cada oito segundos com a aba ativa, e novamente ao recuperar a conexão. Alterações simultâneas exigem nova conferência. Se a resposta falhar, repita o envio no mesmo formulário sem alterar os dados. Após fechar a janela, confira o extrato antes de relançar. Não há fila de gravação offline.

Antes do piloto, validar SMTP, redirecionamentos de login, duas sessões físicas, política de comprovantes, responsáveis e valores iniciais. O extrato é carregado integralmente por ministério e precisa de teste de volume antes da migração histórica.

## V 3.00 · Cantina

Uma edição pode ficar aberta por ministério. A equipe informada na abertura é uma anotação de escala. As permissões continuam definidas em Gestão, por função e ministério.

- **Cozinha** usa Cardápio para cadastrar produtos com preço, quantidade e foto opcional. Repor soma ao disponível. Recontar substitui apenas a quantidade livre. Reservas já foram descontadas. A cozinha pode pausar, registrar perdas e cortesias, marcar preparo e entregar em partes.
- **Atendimento** alterna rascunhos numerados e pode dividi-los ou juntar seus itens antes da confirmação. O número da ficha em papel é único por edição. Confirmar uma reserva consome o estoque uma única vez. Até a confirmação, as quantidades ainda podem ser vendidas por outra pessoa.
- **Tesouraria** precisa de Atendimento, Ver caixa e Lançar e receber para vender. Fiado exige responsável cadastrado no ministério. Dinheiro gera baixa imediata. Pix informado aguarda comprovante ou conferência no Caixa. Trocar Pix pendente por fiado exige Estornar. Cancelar uma venda sem entregas também exige Estornar. Pagamentos agrupados já feitos devem ser tratados no Caixa primeiro.
- **Fechamento** requer Abrir e encerrar cantina e Ver caixa. Resolva reservas e entregas pendentes. O esperado da cantina soma troco e recebimentos físicos atribuídos aos pedidos. Custos e doações são campos de conferência. Movimentações financeiras correspondentes são registradas no Caixa. O extrato do fechamento permanece congelado. Para receber fiados depois, use Baixar no Caixa e selecione as contas de cada pedido.
- Um pagamento que reúne várias contas é distribuído na ordem informada, primeiro em dinheiro e depois em Pix. O saldo quitado com crédito anterior aparece separadamente, sem nova entrada no caixa.

### Sincronização e contingência

O Supabase Realtime sinaliza mudanças por ministério usando uma tabela com acesso restrito por RLS. A interface busca os registros pela função autenticada. A aba visível também verifica a revisão a cada seis segundos e ao recuperar conexão. A reserva, venda, baixa e entrega dependem de confirmação do servidor. O banco usa transações, versões, histórico e identificação de reenvios.

Rascunhos ficam na sessão da aba, separados por sessão de acesso, ministério e edição. Sair limpa os rascunhos. Em falta prolongada de rede, use fichas numeradas. Antes de redigitar, confirme os pedidos já processados e revise os nomes provisórios. Não há envio automático de vendas offline.

Em homologação, validar dois aparelhos com contas distintas, a suspensão do celular, retomada após queda de rede e o tempo de propagação em Wi-Fi e rede móvel. Confirmar permissões, política de fiado e saldo inicial com a liderança antes do primeiro culto.

## V 4.00 · Cobranças

A central reúne as contas a receber de um ministério por responsável. Pessoas sem cadastro associadas a vendas avulsas permanecem separadas. Os títulos mostram o beneficiário quando existe um vínculo de mensalidade ou campanha. No início, o resumo do ministério leva à sua lista. Para manter cinco destinos no rodapé, Gestão fica no início e no cabeçalho quando Cobranças está ativa.

### Permissões

A função precisa de Ver caixa e Cobranças e contatos. Conceda Gerar mensalidades, Gerir campanhas ou Autorizar isenções conforme a tarefa. Gerar títulos e receber também exige Lançar e receber. Substituir uma cobrança existente exige Estornar. Isenções exigem autorização própria. A conta administrativa tem acesso integral. As permissões são conferidas no banco.

### Mensalidades e campanhas

- Escolha o exercício, abra o participante e marque somente os meses aplicáveis. O dia de vencimento é obrigatório para cobranças. A referência de R$ 7 é sugerida apenas em 2026. Datas inexistentes são recusadas. Para saída, marque os meses fora do período. Para retorno, inclua os meses da nova vigência. Alterações em cobranças com pagamentos exigem a revisão das baixas.
- Os modelos de fardamento local e congresso reproduzem os dois parcelamentos de 2026. Ajuste datas e valores antes de salvar. Cada inscrição registra uma quantidade, um tamanho e um responsável por participante na campanha. A encomenda pode ser entregue antes ou depois da quitação. Se houver custo, o sistema cria também uma conta separada do fornecedor.
- Na ficha financeira, marque os títulos e revise a divisão. Um recebimento pode combinar cantina, mensalidades e campanhas do mesmo ministério. Pix aguardando comprovante fica reservado. A conferência posterior não gera outra entrada.
- Os contatos guardam observação, retorno e promessa. Mensagens são rascunhos para revisar e copiar. O site não envia mensagens. Os filtros consideram o contato mais recente.
- As relações consideram todos os registros filtrados. Excel gera um arquivo XLSX local. PDF usa a impressão do navegador em nova janela e a opção Salvar como PDF. No Caixa use Mais. Na cantina abra Fechamento.

O teste tests/collections.sql valida doze meses, entrada em dezembro, dois planos de R$ 55, entrega separada da quitação, compra fiada na cantina e pagamento único de R$ 43, além de contato, isenção e bloqueio por função. Executar em banco isolado. A migração de dados históricos e o piloto em aparelhos reais pertencem à etapa 5.
