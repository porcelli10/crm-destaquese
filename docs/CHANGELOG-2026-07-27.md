# Changelog — 2026-07-27

Resumo do trabalho do dia. Deploys no backend/frontend da VPS de produção
`2.24.81.12` (repo `origin`, serviços `crm-destaquese_*`). Todos os itens abaixo
estão **no ar**, salvo indicação em contrário.

---

## 1. Limpeza da sidebar — commit `350c749` (só frontend)

Removidos três itens do menu lateral que não são usados no Destaque-se:

| Item | Rota |
|---|---|
| Ajuda | `/helps` |
| Informativos | `/announcements` (era só super-admin) |
| Prompts | `/prompts` (dependia de `plan.useOpenAi`) |

As **rotas continuam existindo** — só saíram do menu. Também saíram os imports
`HelpOutlineIcon`/`MemoryOutlinedIcon` e o state `showOpenAi`.

Verificação no bundle no ar: as chaves `mainDrawer.listItems.helps`,
`.annoucements` e `.prompts` sumiram (0 ocorrências), enquanto `.tags` e
`.connections` seguem presentes (controle).

---

## 2. Ordem de Serviço (O.S.) — commit `92a5653` (back + front + migration)

Novo módulo para gerar O.S. a partir de um atendimento, com orçamento por itens
e envio do PDF ao cliente.

### Modelo de dados

Migration `20260727120000-create-service-orders`:

- **`ServiceOrders`** — número sequencial **por empresa**, `companyId`,
  `contactId`, `ticketId`, `userId`, status, snapshot do cliente
  (nome/telefone/documento/endereço), equipamento (tipo, marca, modelo, nº de
  série, acessórios, estado de conservação, senha), serviço (problema relatado,
  laudo, serviço executado, observações internas), financeiro (desconto, total,
  forma de pagamento, garantia em dias), datas do fluxo e `statusHistory` (JSON).
- **`ServiceOrderItems`** — descrição, tipo (`peca`/`servico`), quantidade e
  valor unitário. `ON DELETE CASCADE`.
- Índices: único `(companyId, number)`, mais `(companyId, status)` e `contactId`.

O snapshot do cliente é proposital: o contato pode ser renomeado ou removido
depois, e a O.S. impressa precisa continuar batendo com o que foi entregue.

### Fluxo de status

`aberto → avaliacao → orcamento → aprovado | reprovado → concluido → garantia`

As transições são **livres** (a oficina nem sempre segue a ordem); só a lista de
status é validada. Toda mudança grava em `statusHistory` o status, a data e o
usuário. `approvedAt` e `closedAt` são carimbados na primeira vez que o status é
atingido.

### Rotas

```
GET    /service-orders            # lista, com searchParam/status/contactId/datas
GET    /service-orders/statuses
POST   /service-orders
GET    /service-orders/:id
PUT    /service-orders/:id
DELETE /service-orders/:id        # só admin
GET    /service-orders/:id/pdf    # devolve o PDF
POST   /service-orders/:id/send   # envia o PDF pelo canal do ticket
```

Criar e editar valem para qualquer usuário logado da empresa; **excluir é
restrito a admin**. Tudo com escopo por `companyId`.

### PDF — PDFKit, não puppeteer

O `puppeteer` já está no `package.json`, mas a imagem do backend é
`node:20-alpine` **sem Chromium** — ele só é usado num caminho que não roda em
produção. Qualquer geração de PDF/imagem neste projeto precisa de biblioteca JS
pura. Foi adicionado `pdfkit` (+ `@types/pdfkit`).

**O PDF é gravado na raiz de `public/`, nunca em subpasta.** Ao enviar mídia, os
senders gravam `mediaUrl: path.basename(media.path)` e o frontend monta
`${BACKEND_URL}/public/<arquivo>`. Numa subpasta o envio funcionaria, mas o link
de download da mensagem dentro do CRM quebraria silenciosamente.

O envio reusa **`SendWhatsAppMedia`**, que é o dispatcher que resolve o canal
(official/uazapi/hub/iasolution/baileys). Ele só consome `path`, `mimetype` e
`originalname`, então basta montar um `Express.Multer.File` mínimo apontando
para o arquivo gerado — padrão reaproveitável para qualquer feature futura que
precise mandar arquivo pelo ticket.

### Numeração e segurança do payload

- Número sequencial por empresa via `MAX+1` com **retry na violação do índice
  único**, em vez de travar a tabela.
- Create e update passam por whitelist (`WRITABLE_FIELDS` / `pickWritable`): o
  controller faz spread de `req.body` e, sem isso, um `id` injetado no corpo
  viraria chave primária.

### Frontend

- Página `/service-orders`: busca (nº, cliente, telefone, marca, modelo, série),
  filtro de situação, chips coloridos por status, ações de editar / gerar PDF /
  enviar / excluir, atualização em tempo real por socket
  (`company-<id>-serviceOrder`).
- `ServiceOrderModal`: formulário completo com itens de orçamento
  (qtd × unitário), desconto e total calculado ao vivo. "Gerar PDF" e "Enviar ao
  cliente" **salvam antes** de agir, para o cliente nunca receber um PDF
  diferente do que está na tela.
- Item **Ordens de Serviço** na sidebar.
- **"Gerar ordem de serviço"** no menu de opções do ticket, pré-preenchido com
  nome e telefone do contato.
- Bloco **Ordens de Serviço** no drawer do contato, com o histórico do cliente.

### Verificação pós-deploy

| Checagem | Resultado |
|---|---|
| Migration no `SequelizeMeta` | aplicada |
| Tabelas e 3 índices | criados |
| `dist` compilado | 9 services + controller + migration + rotas |
| `pdfkit` na imagem | presente |
| `/service-orders`, `/statuses`, `/:id/pdf` | 401 (existem) vs 404 de rota falsa |
| Bundle no ar | menu e rota presentes; Facebook Config ID intacto |

Como o `backend/Dockerfile` usa `yarn build || true`, build verde **não** prova
compilação — a validação foi procurar os arquivos no `dist` da imagem.

A renderização do PDF foi exercitada localmente com dados de exemplo antes do
deploy (uma página, acentuação correta em `Situação`/`Orçamento`/`Nº`).

### Limitações conhecidas

- Enviar o PDF pelo **canal oficial depende da janela de 24h** estar aberta; fora
  dela a Meta recusa mídia e o envio falha.
- O item de menu aparece para **todas as empresas** — não está amarrado a
  nenhuma flag de plano.
- Os PDFs se acumulam em `public/`, como as demais mídias do sistema.

---

## 3. Achado: senha admin documentada está desatualizada

O login `admin@admin.com` / `123456` que consta no `CLAUDE.md` **não funciona
mais** — a API devolve `ERR_INVALID_CREDENTIALS`. A senha foi trocada em algum
momento (provavelmente na remediação de segurança de julho). Por isso o smoke
test do módulo novo parou nas rotas retornando 401 em vez de criar e apagar uma
O.S. de teste.
