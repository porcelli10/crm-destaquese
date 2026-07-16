# Changelog — 2026-07-16

Resumo do trabalho do dia. Deploys no backend/frontend da VPS de produção
`2.24.81.12` (repo `origin`, serviços `crm-destaquese_*`).

---

## 1. Novo canal de conexão: uazapi (uazapiGO)

Adicionado o canal **`uazapi`** como novo modo de conexão WhatsApp, via QR Code
no próprio painel. Servidor e admintoken globais no env do backend:

- `UAZAPI_URL=https://destaqueseagora.uazapi.com`
- `UAZAPI_ADMIN_TOKEN=<no stack file / env do serviço>`

**Arquitetura:** gateway HTTP + webhook. Cada conexão cria sua própria instância
no uazapi (guarda `uazapiToken`/`uazapiInstanceId`), registra o webhook
(`/uazapi-webhook/:whatsappId`), mostra o QR Code (base64) no painel e faz
polling do status até conectar.

**Arquivos:** `backend/src/services/UazapiServices/*` (uazapiApi, StartUazapiSession,
HandleUazapiWebhook, SendText/SendMediaMessageUazapi, DispatchUazapiIntegration),
`controllers/UazapiWebhookController.ts`, `routes/uazapiWebhookRoutes.ts`,
migrations de colunas, e branches por `channel === "uazapi"` nos dispatchers/checks.
Frontend: opção no `WhatsAppModal` + `QrcodeModal` renderiza QR base64.

### Refinamentos do canal
- **Não reconectar instância já conectada no boot** (evita 401/DISCONNECTED falso).
- **Número do contato vem do `chatid`** (`@s.whatsapp.net`), não do `sender`
  (que é um `@lid` interno, não o telefone).
- **Encaminhamento ao agente externo** (`DispatchUazapiIntegration`): mensagens
  recebidas E enviadas (`fromMe`) vão ao agente; o tratamento por `fromMe` é do
  agente. Grupos nunca vão ao agente.
- **`fromMe` gravado no CRM** (resposta do dono pelo celular aparece na conversa),
  com dedup por `id` (não duplica o eco de envios da API — verificado:
  `response.messageid == message.messageid`).
- **Mídia** baixada para `public/` só quando será persistida/usada.
- **Auto-aceitar:** resposta do dono pelo celular numa conversa privada move o
  ticket de `pending → open` ("atendendo"), pausando a IA (espelha o iaSolution).
  Não se aplica a grupos.

### Flag de grupos (por conexão)
- Coluna `importGroups` (default `false`) na conexão uazapi + toggle no
  `WhatsAppModal`. Ligada: grupos aparecem no CRM (contato do grupo com nome via
  `/group/info`, ticket de grupo, remetente prefixado no corpo). **Grupos nunca
  vão ao agente**, com ou sem flag.

### Aba "Grupos" nos tickets
- Nova aba **Grupos** (dirigida por `isGroup`); abas normais excluem grupos.
- Tickets de grupo **não têm** botões de aceitar/finalizar (lista e detalhe).
- Backend: filtro `isGroup` em `ListTicketsService` + `TicketController`; frontend
  `TicketsManagerTabs`/`TicketsListCustom`/`useTickets` + itens/ações.

### Pendências do uazapi (NÃO feitas)
- **Ajuste 2 — resolução de `@lid`:** contatos novos que chegam como `@lid`
  (chatid não-`@s.whatsapp.net`) ainda são **descartados** → mensagens de números
  novos se perdem, e enviar para um contato criado com o lid falha
  (`no LID found` / `not on WhatsApp`). Precisa achar o telefone real no payload.
- **Self-heal:** se a instância é apagada no lado do uazapi (token 401), a conexão
  não se recupera sozinha (só recria instância quando `uazapiToken` está vazio).

---

## 2. Correção de bug — unicidade de integração por empresa

`QueueIntegrations` tinha unique **global** em `name`/`projectName` (uma empresa
travava os nomes das outras → erro cru `duplicate key`). Trocado por unique
**composto** `(companyId, name)` e `(companyId, projectName)`. Migration
`20260716160000`. Alinha com a validação por empresa do serviço.

---

## 3. Auditoria de prontidão para produção (clientes reais)

Rodadas 4 auditorias (multi-tenant, endpoints públicos, segredos, estabilidade).
**Veredito: não estava pronto** — falhas graves no núcleo (base whaticket).
Principais achados e status de correção abaixo.

### Onda A — hardening (FEITO)
- **JWT fail-fast:** `config/auth.ts` exige `JWT_SECRET`/`JWT_REFRESH_SECRET`
  (removido o fallback público `mysecret`/`myanothersecret`).
- **VERIFY_TOKEN fail-closed:** removido o default `whaticket`.
- **Rate limit no `/auth/login`** (20/5min por IP) — `middleware/rateLimiter.ts`
  (in-memory, sem dependência).
- **Anti-SSRF** (`helpers/isSafePublicUrl.ts`) nos downloads de mídia dos webhooks
  uazapi/hub/iaSolution (bloqueia IP interno/metadata; no iaSolution evita vazar
  o Bearer).

### Onda B — isolamento multi-tenant (FEITO)
Adicionado check de `companyId` (dono) em Show/Update/Delete que carregavam por PK
sem checar empresa. Domínios: **QueueIntegration** (vazava segredos), **User**
(tomada de conta via reset de senha — corrigido usando o `companyId` real do
alvo, super-admin preservado), **Tag**, **QuickMessage**, **Campaign** (+mídia,
cancel/restart), **DeleteWhatsAppMessage**, **TicketNote** (escopado via `Contact`
pai; List/FindAll não tinham escopo nenhum), **QueueOption** (via `Queue` pai),
**ContactList/ContactListItem**. Padrão: `companyId` opcional nos Show (compat.
callers internos), obrigatório nos Delete.

### Log de PII removido (FEITO)
Removido o log temporário `[uazapi-raw]` que gravava telefone+texto a cada
mensagem.

### PENDENTE (remediação em STANDBY a pedido do usuário)
- **Onda C:** auth nos endpoints abertos (`/dashboard/*`, `/invoices/list`,
  `/plans/*`, `/companies/cadastro`); **verificação de assinatura** nos webhooks
  (Meta `X-Hub-Signature-256`, hub, uazapi) e no webhook de pagamento.
- **⚠️ Senha do admin padrão** `admin@admin.com` / `123456` (re-semeada a cada
  deploy pelo `docker-entrypoint.sh`) — **ação do usuário**: trocar no painel.
- Backups automáticos (hoje manuais via `pg_dump`), `process.on("unhandledRejection")`,
  segredos JWT reais no `.env.example`, senhas fracas nos compose files versionados.

---

## Observações de ambiente
- Há **múltiplas empresas** em uso (companyId 1 e 3) — por isso o isolamento
  multi-tenant importa de fato.
- Deploy: `git push origin main` → na VPS `2.24.81.12` `git pull` + `docker build`
  (sem `--no-cache`) + `docker service update --force`. Migrations rodam no boot.
