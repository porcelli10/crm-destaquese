# Changelog — 2026-07-17

Resumo do trabalho do dia. Deploys no backend/frontend da VPS de produção
`2.24.81.12` (repo `origin`, serviços `crm-destaquese_*`). Todos os itens abaixo
estão **no ar**, salvo indicação em contrário.

---

## 1. Facebook Embedded Signup — botão "Conectar com Facebook" (frontend)

**Sintoma:** ao clicar em Conectar com Facebook → `toast` "Embedded Signup não
configurado (App ID / Config ID ausentes no frontend)".

**Causa:** os `REACT_APP_FACEBOOK_*` são compilados no bundle em build-time, mas o
build do frontend não passava esses `--build-arg` — entravam vazios. O backend já
tinha os valores; só o frontend ficou sem.

**Correção:** o build do frontend passa agora
`REACT_APP_FACEBOOK_APP_ID=1353333190047603`,
`REACT_APP_FACEBOOK_CONFIG_ID=2070997357158625`,
`REACT_APP_FACEBOOK_GRAPH_VERSION=v21.0` (App ID/Config ID são públicos, espelham
o backend; `APP_SECRET` nunca vai ao frontend). `CLAUDE.md` (passo 3) atualizado
com os args obrigatórios e verificações. Commit `6554a10`.

**Pendente (config da Meta, não é código):** após o fix o popup abre mas mostra
"Sorry, something went wrong". A config "Embedded Signup Produção"
(`2070997357158625`) exibe no painel "Algumas permissões foram restritas". Falta
verificar em developers.facebook.com quais permissões estão restritas e se o app
está em Live vs Desenvolvimento.

---

## 2. Contatos/tickets duplicados pelo 9º dígito (celular do Norte)

**Sintoma:** mesma conversa aparecendo 2x na lista (canal uazapi, DDD 92/97).

**Causa raiz:** o WhatsApp entrega o jid de celular do Brasil ora COM o 9º dígito
(13 díg), ora SEM (12) — omite o 9 em vários DDDs. Recebidas chegavam sem o 9; a
saída da IA ia com o 9. O lookup por número exato criava dois contatos (e dois
tickets) para a mesma pessoa. Eram **43 pares** duplicados.

**Correções:**
- **Prevenção** (`CreateOrUpdateContactService`, commit `4f2137a`): lookup por
  `Op.in` com as variantes com/sem 9 (`brazilianNumberVariants`). Conservador —
  só afeta `55`+DDD do tamanho certo; últimos 8 dígitos distintos = variantes
  distintas, nunca funde pessoas diferentes.
- **Limpeza de dados:** 43 pares mesclados (piloto no par 110/111 + lote via bloco
  `DO` PL/pgSQL, subtransação por par, sobrevivente = contato SEM o 9). 42/42 sem
  falha, 0 órfãos. Backup em `/root/backups/atende-20260717-162731.sql`.

---

## 3. Kanban — busca, grupos e scroll (frontend, commit `7844bb2`)

- **Grupos fora do pipeline:** tickets `isGroup` filtrados no carregamento — somem
  das colunas, das contagens e do CSV (grupos não são leads).
- **Busca de lead:** campo na toolbar filtra os cards por nome/número do contato
  em todas as colunas, com botão de limpar.
- **Scroll:** `padding-bottom` no container de cards do react-trello — o último
  card não fica mais escondido ao rolar a coluna até o fim.

---

## 4. 9º dígito nas APIs externas do Kanban (move/get/campos/remove-tag)

**Sintoma:** `POST /api/kanban/move` respondendo `404 {"error":"Contato não
encontrado"}` em ~100% para DDD 92 (cliente Manoceo), e às vezes criando contato
duplicado minutos depois.

**Causa:** a lógica de variante do 9º dígito só existia no `CreateOrUpdateContactService`
(endpoints de escrita). O move e irmãos faziam `findOne` EXATO de `Contact.number`
→ o contato salvo sem o 9 nunca casava com a chamada externa que manda com o 9.

**Correção (commit `9756cd1`):** helper único
`backend/src/helpers/FindContactByNumber.ts` (exporta `brazilianNumberVariants` +
busca por `Op.in`; grupo = match exato; **não cria** contato; se houver duplicata
residual escolhe determinístico — ticket ativo/mais recente — e loga, sem apagar).
Aplicado em `MoveKanbanCardService`, `GetKanbanLeadService`,
`SetTicketCustomFieldsService`, `RemoveTagFromContactService`. O
`CreateOrUpdateContactService` passou a reusar o helper (fonte única).
**Teste:** `MoveKanbanCardService.spec.ts` (jest, models mockados, sem DB) —
contato salvo sem o 9 (`559295159827`) + move com o 9 (`5592995159827`) acha e
move; não-encontrado lança 404 sem criar contato/ticket. Primeiro teste do projeto.

---

## 5. uazapi — mensagem enviada presa no "reloginho de aguardando envio"

**Sintoma:** mensagens ficando com o ícone de relógio (ack pendente).

**Causa:** o `mapAck` do uazapi estava deslocado -1 da escala Baileys/WhatsApp que
o frontend usa (1=relógio, 2=✓, 3=✓✓, 4/5=azul): mapeava **SENT→1**. E as
mensagens enviadas nasciam com `ack:1` (relógio), dependendo de eventos de status
para avançar — mas esses eventos **não chegam de forma confiável** (webhook
inscrito em `messages_update`, porém 0 updates observados em produção).

**Correção (commits `80ec8c3`, `b1ca16e`):**
- `mapAck` corrigido: SENT→2, DELIVERED→3, READ→4, PLAYED→5, ERROR→0.
- **Determinístico:** `/send` retornou sucesso com messageid → mensagem enviada →
  nasce em **ack 2 (✓)** (SendText/SendMedia). Eco `fromMe` da IA também nasce em
  ack 2; recebidas ficam em 0. Não depende mais dos eventos de status.
- **Backfill:** 464 mensagens `fromMe` do uazapi promovidas para ack 2.

**Limitação:** o ✓✓ (entregue) e o azul (lido) dependem do uazapi enviar os
`messages_update`, que não estão chegando/casando por aqui — mensagens devem parar
no ✓. Investigação separada (capturar o payload real do webhook) fica pendente.

---

## 6. Tela branca / desloga a cada ~2 min (NÃO resolvido — aguarda evidência)

**Investigação:** backend saudável (sem crash-loop); durante a captura não houve
conexão de socket/erro de auth no servidor — o gatilho é **client-side**. Mecanismo
provável: o socket autentica com o access token (15 min) fixado no handshake
(`socket.ts`), e ao expirar o backend derruba a conexão → o frontend faz
`window.location.reload()` (`SocketContext.js`); o token do socket nunca é
atualizado após um refresh. Não bate exatamente com "2 min", então falta a
evidência do navegador (Console/Network) para fechar o diagnóstico. **Não mexer no
auth sem isso** (risco de trancar usuários).

---

## Pendências abertas

- **Facebook:** config de permissões da Meta (item 1).
- **uazapi delivered/read:** por que os `messages_update` não chegam (item 5).
- **Tela branca/logout:** aguardando Console/Network do navegador (item 6).
- **Limpeza:** `console.log(contact.whatsappId)` esquecido em
  `CreateOrUpdateContactService.ts` (imprime "6" nos logs) — remover.
