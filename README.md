# Âncora · ADCR Geisel

V 1.00 em validação. Aplicação web da tesouraria, com prioridade para celular.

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

- Execute `node --check app.js`.
- Com Playwright para Python e Chromium instalados, execute `python tests/mobile.py` na raiz. O teste usa dados simulados, porta 8174 e grava capturas temporárias em /tmp. CHROME pode indicar um executável alternativo.
- Execute tests/access.sql apenas em banco de testes isolado com privilégios de administração. O teste modifica contas dentro de uma transação e termina com rollback.

## Antes de liberar

Hospede index.html, style.css, app.js e coast.svg juntos com HTTPS. Configure Site URL e redirecionamentos permitidos no Supabase Auth para o endereço exato da aplicação. Verifique o envio de e-mail e configure SMTP para os operadores. Teste o link de acesso, a recusa de contas sem autorização, a revogação de sessão e edições simultâneas em dois aparelhos. A primeira etapa atualiza dados ao retomar a aba e a cada 30 segundos em uso. A sincronização de estoque pertence à etapa 3.
