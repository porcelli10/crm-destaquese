# CLAUDE.md — Atende Chat · Destaque-se

Instruções permanentes para o Claude Code neste projeto. Leia antes de qualquer ação.

---

## O que é este projeto

CRM de atendimento via WhatsApp (multi-tenant SaaS), white-label com marca **Destaque-se**.
- Frontend: React.js + Material-UI v4
- Backend: Express.js + TypeScript + Sequelize
- Banco: PostgreSQL + Redis
- Infra: Docker Swarm na VPS Hostinger

---

## Estrutura de pastas

```
/
├── frontend/          # React app (porta 3001)
│   ├── src/
│   │   ├── App.js           ← tema MUI (cores, palette)
│   │   ├── layout/
│   │   │   ├── index.js     ← AppBar + Sidebar (Drawer)
│   │   │   └── MainListItems.js  ← itens do menu (emojis como ícones)
│   │   └── pages/Login/index.js  ← página de login
│   └── Dockerfile
├── backend/           # Express + TypeScript (porta 3000)
│   ├── src/
│   ├── Dockerfile
│   └── docker-entrypoint.sh
└── brands/            # Logos white-label (incluído no git)
    └── atendimento_destaque_se-logo.png
```

---

## VPS e Deploy

> Verificado em 2026-07-15 direto na VPS. Se algo aqui divergir do servidor, o servidor tem razão — atualize este arquivo.

- **IP:** 2.24.81.12 (Hostinger, Ubuntu 22.04, hostname `srv1648875`)
- **SSH:** `ssh root@2.24.81.12`
- **Código na VPS:** `/opt/atendimento_destaque_se`
- **Repositório GitHub:** `git@github.com:porcelli10/atendechat-destaque-se.git` (privado) — é o `origin` de `/opt/atendimento_destaque_se`
- **Deploy key na VPS:** `/root/.ssh/easypanel_atendechat`
- **Frontend:** https://atende.destaqueseagora.com.br
- **Backend/API:** https://api2.destaqueseagora.com.br
- **Banco:** `atendimento_destaque_se` (PostgreSQL 14)

### Nomes dos serviços ≠ nome da pasta

Cuidado: a pasta é `atendimento_destaque_se`, mas os serviços e imagens Docker se chamam **`crm-destaquese`**. Não existe serviço `atendimento_destaque_se_*` — esse nome é histórico.

| Coisa | Nome real |
|---|---|
| Serviços Swarm | `crm-destaquese_backend`, `crm-destaquese_frontend`, `crm-destaquese_postgres`, `crm-destaquese_redis`, `crm-destaquese_transcricao` |
| Imagens | `crm-destaquese-backend:latest`, `crm-destaquese-frontend:latest` |
| Stack file | `/opt/atendimento_destaque_se/stack-crm-destaquese.yml` |
| Traefik | `/etc/easypanel/traefik/config/crm-destaquese.yaml` |

`stack.yml` e `stack.yml.bak` na mesma pasta são de junho/2026 e **não** são os usados.

### ATENÇÃO — Não tocar
A VPS roda outros serviços via EasyPanel (`automacoes-destaquese_*` — n8n + Evolution API — e o próprio `easypanel`/`easypanel-traefik`). **Nunca mexer no que não começa com `crm-destaquese_`.**

### Existe uma segunda VPS (2.25.169.60)

Roda um stack **separado** com o mesmo código, servindo `crm-destaquese.destaqueseagora.com.br` + `apicrm.destaqueseagora.com.br`. Confusamente, os serviços lá **também** se chamam `crm-destaquese_*`. Sempre confira o IP antes de rodar qualquer comando.

---

## As mídias vivem num bind mount (2026-08-14)

```yaml
  backend:
    volumes:
      - /opt/crm-destaquese-media:/app/public
```

**A pasta fica FORA de `/opt/atendimento_destaque_se`**, de propósito: dentro do
repositório ela aparece como untracked, e um `git clean -fd` num troubleshooting
apagaria todas as imagens de uma vez — a mesma perda que o mount existe para
impedir. Mídia não é código e não tem por que morar numa árvore de trabalho do
git.

Toda mídia recebida e enviada (foto, áudio, vídeo, PDF, logo da O.S.) é gravada
em `public/` pelo `config/upload.ts`, e o `Message.mediaUrl` guarda **só o nome
do arquivo** — quem monta a URL é o getter do model
(`${BACKEND_URL}/public/<arquivo>`). Se o arquivo some, a mensagem continua no
banco apontando para o vazio.

**Até 2026-08-14 o serviço backend não tinha volume nenhum**, então `public/`
morava na camada gravável do container: **todo `service update --force`
apagava o histórico inteiro de mídia**. Medido no dia da correção: o banco
tinha 5.059 mensagens com mídia e restavam **270 arquivos** — 4.792 perdidos
(94,7%), tudo o que era anterior ao último deploy. Os 4.792 não voltam; os
containers antigos já tinham sido removidos e o banco não guarda o media id da
Meta, só o nome local.

O sintoma não parecia infraestrutura: `ModalImageCors` busca a imagem por
axios, e no 404 a promessa rejeita, `fetching` fica `true` para sempre e o
componente cai no `imageUrl` cru dentro do `<img>`. **O navegador desenha o
ícone de imagem quebrada e nada aparece no log** — só mídia antiga falhava, a
do dia funcionava, e isso lia como "às vezes não carrega".

**Bind mount, não volume nomeado.** Volume nomeado semeia a partir da
**imagem** (que tem só o `.gitkeep`), não da camada gravável do container em
pé — criá-lo direto teria levado junto os 270 arquivos que ainda existiam. Por
isso a ordem foi: `docker cp <container>:/app/public/. <pasta do host>/`
**primeiro**, depois o `stack deploy`.

Provado no mesmo dia: arquivo gravado pelo container sobreviveu a um
`service update --force` completo, com o container nascendo com outro id.

**A pasta do host entra no backup.** Ela não está no git nem no `pg_dump`; um
dump do banco sem ela restaura conversas com todas as imagens quebradas.

### O backup da mídia é SEMANAL, por cron — não a cada deploy (2026-08-25)

`/root/backup-midia.sh`, chamado por `0 6 * * 0` no crontab do root. **Domingo
06:00 no horário da VPS (03:00 no Brasil)**: depois do `OutrasUnidadesMonitor`
(3h, ~2h30) e do `InstagramTokenMonitor` (4h), para não disputar E/S. Log em
`/var/log/backup-midia.log`.

**Por que saiu do deploy.** Cada rodada re-empacota os 28 GB inteiros e leva
~15 min. Rodando a cada subida, em 2026-08-25 havia **14 tarballs somando
160 GB** — 171 GB dos 267 GB usados eram backup, com a partição em **69%**. E
eles crescem: 15 GB → 18 → 21 → 25 → 27. Mais quatro ou cinco enchiam o disco,
e disco cheio derruba o Postgres, não só o backup. Nenhum dos cinco deploys
daquele dia tinha tocado em mídia.

A limpeza de 2026-08-25 liberou **~96 GB** (10 tarballs de rotação + 15,3 GB de
build cache do Docker): 69% → **44%**.

O que o script protege, e cada item é uma armadilha que já custou algo:

- **Guarda de espaço antes de começar**: exige o tamanho da origem + 10 GB.
- **`set -u`, NUNCA `set -e`.** O `tar` sai com **1** legitimamente — o sistema
  está vivo e recebe foto durante o backup ("file changed as we read it"). Só
  código **> 1** é falha, e aí o arquivo parcial é removido. Foi esse detalhe
  que já matou o `docker tag` de rollback num deploy anterior.
- **Conferência contra truncamento**: tarball com menos de metade da origem é
  descartado. Ela **não prova que o arquivo abre** — isso exigiria `tar tzf`
  nos 27 GB, dobrando a E/S na mesma máquina que roda o banco. Escolha
  deliberada; se um dia a garantia forte for necessária, é uma linha.
- **Rotação só DEPOIS do sucesso.** Apagando antes, uma falha do novo deixaria
  a janela sem backup nenhum.
- **Marcos `antes-*` nunca entram na rotação.** É o retrato tirado de
  propósito antes de uma importação; apagar um checkpoint que alguém nomeou é
  diferente de girar um backup automático. A regra vale igual no script novo.

  > O exemplo que estava aqui, `public-antes-import-igor-*`, **foi apagado a
  > pedido em 2026-08-28**, dez dias depois da importação que ele protegia e
  > com ela conferida. Antes de apagar: dos 3.503 arquivos dele, só **14** não
  > existiam em nenhum outro lugar — e os 14 eram órfãos removidos naquele
  > mesmo dia. A janela de rollback de um marco tem prazo; a regra de não
  > girá-lo automaticamente, não.

**O dump do banco tem cron PRÓPRIO**, `30 2 * * * /root/offsite-banco.sh`. Ele
gera um dump completo gzipado (~74 MB), confere com `gzip -t`, manda por rsync
para a segunda VPS e poda o que passou de 90 dias localmente. A chave do outro
lado é write-only (`restrict,command="rrsync -wo"`), de propósito: esta VPS não
consegue apagar nada de lá, e é essa a proteção que se quer.

> Este parágrafo dizia que o dump era **por deploy** e que "se os deploys
> ficarem raros, o banco fica sem backup novo". Deixou de valer quando o
> `offsite-banco.sh` entrou: hoje há um dump verificado por dia, e o do deploy
> é só uma rede a mais para a migration daquela subida.

#### O tarball semanal virou SNAPSHOT INCREMENTAL diário (2026-08-28)

`/root/backup-midia-incremental.sh`, cron `0 6 * * *`. O script antigo
continua em `/root/backup-midia.sh`, **aposentado e recusando rodar** — ver
abaixo o porquê da guarda.

O tarball re-empacotava a pasta INTEIRA a cada rodada e a rotação guardava 3:
cada GB de mídia virava ~4 GB de disco, e o custo crescia junto com a pasta.
O `rsync --link-dest` copia só o que mudou e o que não mudou entra como
**hardlink** para o snapshot anterior — zero bytes a mais.

| | Tarball | Snapshot |
|---|---|---|
| Primeira rodada | ~15 min | **1 min 3 s** |
| Rodada seguinte | ~15 min | **2 s** |
| Custo em disco | uma cópia inteira por rodada | só o que entrou no dia |
| Frequência | semanal (era refém do custo) | **diária** |

**A frequência é o ganho que não aparece no disco.** Antes, uma perda podia
custar até 7 dias de mídia; agora custa até 1. Não é generosidade: passou a
ser possível porque a rodada deixou de custar 15 minutos e 27 GB.

Medido na troca: 40.808 arquivos e 16 GB no primeiro snapshot, e o segundo
sem custo real de disco. Cinco arquivos sorteados conferidos por MD5 contra a
origem.

##### O que hardlink NÃO protege

Ele protege contra **apagar** e contra o arquivo sumir da origem — que é o
modo real de perder mídia aqui (94,7% dela se perdeu assim antes do bind
mount). Ele **não** protege contra corrupção no lugar: arquivo reescrito com
lixo aparece corrompido em todos os snapshots, porque é o mesmo inode. Nada
nesta operação reescreve mídia — ela é só-acréscimo —, mas quem for confiar
nisto precisa saber.

E continua **sem sair da máquina**: o `offsite-banco.sh` manda só o dump do
banco para a segunda VPS.

##### Detalhes que não são preferência

- **`set -u`, NUNCA `set -e`** — pelo mesmo motivo do script antigo, com
  outro código: o rsync sai com **24** ("file vanished") legitimamente,
  porque a pasta recebe mídia durante a cópia. Com `set -e` isso descartaria
  um snapshot bom.
- **O snapshot é montado em `.parcial`** e só ganha o nome definitivo no fim.
  Uma queda no meio deixa um `.parcial` que a rotação ignora e a rodada
  seguinte refaz — nunca um snapshot pela metade se passando por bom.
  `.parcial` com mais de 12 h é varrido.
- **Conferência contra truncamento**: snapshot com menos de 95% dos arquivos
  da origem é descartado. Como no tarball, ela não prova que cada arquivo
  abre — provar exigiria reler 16 GB na mesma máquina que roda o banco.
- **Rotação só DEPOIS do sucesso**, 7 snapshots, e `antes-*` nunca entra.
  Apagar um snapshot **não** leva os arquivos que os outros compartilham: o
  hardlink só some quando a última referência sai. Provado em sandbox.
- **A guarda de espaço ficou barata**: exige o *delta* mais 5 GB, e só no
  primeiro snapshot exige a pasta inteira mais 10 GB. Era a pasta inteira
  **toda semana**.

##### A guarda de aposentadoria, e por que ela existe

`backup-midia.sh` agora recusa rodar e explica; `FORCAR=1` ainda o executa,
porque um tarball avulso continua útil para levar mídia para FORA da máquina.

Ela não é zelo: **no próprio dia da troca o script aposentado foi executado
por engano** — para "testar a recusa" antes de a recusa existir — e começou
a empacotar 16 GB. Foi morto no meio e o tarball parcial de 9,9 GB removido.
Script aposentado que ainda funciona é um alçapão.

##### E dois tropeços de operação que valem para qualquer script daqui

1. **`sed` com `#` como delimitador e `#` no texto** quebrou o pipeline
   `crontab -l | sed | crontab -`, e o crontab foi gravado **vazio** — os dois
   backups sumiriam de uma vez. O `crontab -l > backup` tirado uma linha antes
   é o que permitiu restaurar. Edite crontab por Python/arquivo, nunca por
   `sed` em pipeline direto para `crontab -`.
2. **O `bash -s` remoto SOBREVIVE ao timeout do cliente ssh.** A primeira
   tentativa "falhou" por timeout, mas o servidor seguiu executando as linhas
   seguintes e aplicou a troca do cron — o que só apareceu depois, com o
   crontab já mostrando o valor novo antes de eu o alterar. Timeout de ssh não
   é rollback: confira o estado antes de repetir o comando.

### Limpeza da mídia e compressão noturna dos vídeos (2026-11-16)

Em 16/11 a pasta tinha 116 GB e crescia ~51 GB/mês (outubro), 65% em vídeo.

**Órfãos e repetidos, feito uma vez.** 28.467 órfãos (6,3 GB, nenhuma coluna
do banco os cita — a maioria de atendimentos excluídos: apagar o ticket apaga
a mensagem, não o arquivo) e 2.270 cópias de conteúdo idêntico (11,9 GB, vídeo
RECEBIDO várias vezes — o dedup por hash só vale para o enviado). As 3.813
mensagens das cópias foram repontadas para a que ficou; só arquivo usado
APENAS por `Messages.mediaUrl` entrou (campanha, template, resposta rápida e
`MediaAssets` apagam o próprio arquivo, e compartilhar com eles seria arma).
Listas para desfazer: `/root/backups/dedup-midia-mapa-20261116.tsv` e
`orfaos-midia-apagados-20261116.tsv`. 116 → 98 GB.

> **A limpeza de 16/11 apagou 676 FOTOS DE O.S.** (descoberto em 18/11, queixa
> de "foto da O.S. sumindo / arquivo corrompido"). A busca de "nenhuma coluna
> os cita" não olhava `ServiceOrders.entryPhotos`, que guarda os nomes dentro
> de um **JSON** — as fotos da entrada do aparelho (desde 08/10) viraram
> "órfãs". Oficial TI 386, World Tech 271, Jacell 13, Leo Cell 6. **Todas
> restauradas em 18/11** do snapshot `/root/backups/midia/20261116-060045`
> (lista em `/root/backups/fotos-os-restauradas-20261118.txt`). Conferido no
> mesmo dia: dos 28 mil apagados, só essas 676 eram citadas no banco (grep dos
> nomes no dump inteiro). **Qualquer varredura de órfãos tem de incluir
> `ServiceOrders.entryPhotos` (JSON), `UsedDevicePhotos.fileName` e as
> configurações em `Settings` (logo da O.S.)** — e o jeito seguro é o grep dos
> nomes no `pg_dump`, que não depende de listar coluna nenhuma.

**Compressão noturna**: `/root/comprimir-videos.sh`, cron `30 3 * * *`
(00:30 Brasil, para às 08:30 UTC ou 15 GB de originais por noite). Recomprime
`.mp4` com +7 dias no perfil do envio (720p, CRF 30) e troca **no lugar** —
mesmo nome e data, então nada no banco muda. Regras:

- só vídeo usado apenas por mensagem (`/root/compressao-videos/elegiveis.sql`);
- nome de 64 hex é pulado: já saiu comprimido do envio;
- troca só se a duração bater (±1,5 s) e o novo tiver ≤ 80% do original;
- ffmpeg estático em `/root/bin/ffmpeg` (cópia do `@ffmpeg-installer` do
  backend), NÃO o container: um deploy de madrugada o derrubaria no meio;
- a pasta temporária fica em `/root/compressao-videos/tmp`, FORA da mídia —
  dentro, o snapshot das 06:00 copiaria arquivo pela metade;
- `feitos.tsv` é o histórico e a retomada (cada vídeo é tentado uma vez).

Fila em 16/11: 13.978 vídeos, 53,8 GB — ~4 noites. Depois disso ele segue
pegando o vídeo que completa 7 dias, ou seja, vira a compressão do RECEBIDO.
O original fica nos snapshots por 7 dias; o espaço no disco só aparece quando
eles giram. Testado: 8K HEVC de 95 MB → 0,9 MB, mesmo quadro.

#### Dois furos de rotação, achados em 2026-08-28

Os dois deixavam arquivo crescer para sempre, e nenhum dos dois dava erro.

1. **O glob da rotação era `public-*.tar.gz`.** Havia um
   `public-20260818-184411.tar` de **12 GB**, sem o `.gz`, que ela nunca
   enxergou — teria ficado no disco para sempre. Hoje é `public-*.tar*`.
   Backup que a rotação não vê é pior do que backup nenhum: ocupa e ninguém
   o conta.
2. **Os dumps avulsos do deploy nunca eram apagados.** O passo 0 grava
   `atende-<ts>.sql` **sem gzip**, e a poda do `offsite-banco.sh` procura
   `atende-*.sql.gz`, com o `.gz`. Eram **11 arquivos, 3,5 GB** — nove num
   único dia de deploys —, a 320 MB cada, permanentes.

A poda nova mora no `offsite-banco.sh` e a régua é **"coberto pelo dump de
hoje"**, não uma idade em dias: o `.sql.gz` que ele acabou de criar é um dump
COMPLETO, já verificado com `gzip -t` e já enviado à segunda VPS, então tudo
que é anterior a ele está contido nele.

```bash
find "$DESTINO" -maxdepth 1 -name 'atende-*.sql' ! -newer "$ALVO" -delete
```

**O `! -newer` é o ponto.** O dump de deploy tirado DEPOIS das 02:30 é o único
retrato do estado de hoje, e sobrevive até a rodada seguinte — custa 320 MB
guardá-lo mais um dia. Uma poda por idade o mataria junto com os outros.

As duas regras foram exercitadas num diretório de mentira antes de valer, com
os mesmos nomes que enganaram a rotação: o `.tar` sai, o marco `antes-` fica,
sobram 3 tarballs, e o dump de deploy posterior à rodada sobrevive.

A limpeza do dia liberou **15 GB** (48% → 44%).

### 61% da pasta de mídia era LIXO de envio recusado (2026-08-28)

> A seção logo abaixo projetava o disco cheio em meados de setembro, a partir
> de 2,7 GB/dia de mídia. **A projeção estava certa e a premissa não**: 87%
> daquele crescimento era um vazamento, não mídia. Fica registrada porque o
> método vale; os números dela leem-se com esta correção.

| | |
|---|---|
| Pasta de mídia | 39,0 GB |
| **Órfãos** — nenhuma das 15 colunas do banco os referencia | **23,9 GB (61%)** |
| Mídia de verdade | 15,1 GB |
| Crescimento medido | 2,69 GB/dia |
| **Crescimento real** | **0,36 GB/dia** |

Eram 901 arquivos sem dono, 534 deles vídeo somando 23,6 GB. **Um único vídeo
de 46 MB tinha 522 cópias — 23,5 GB, sozinho 60% da pasta.**

#### A causa, e ela tem número

O limite de vídeo da Cloud API é **16 MB**:

| | Acima de 16 MB |
|---|---|
| mp4 **órfãos** | **522 de 534 (98%)** |
| mp4 **entregues** | 36 de 2.437 (1%) |

O multer grava em `public/` no middleware, ANTES de tudo, e a mensagem só
nasce DEPOIS que a Meta aceita (em `SendMediaMessageOfficial`: `upload`,
`send`, e só então o `CreateMessageService`). Recusado o envio, a exceção
sobe, a mensagem nunca é criada e **o arquivo fica para sempre**. O atendente
tenta de novo, e cada tentativa deixa mais 46 MB. Não era acidente único:
eram 60 a 115 arquivos novos por dia.

É a mesma armadilha que o `UserAvatarService` já evitava do outro lado — *"a
permissão é conferida antes de mexer em arquivo, senão cada recusa deixaria o
upload do multer largado em public/"*.

#### As três medidas, e por que nesta ordem

1. **Limpeza**: 895 órfãos apagados (os 6 da última hora foram pulados — podem
   ser envios em curso). Pasta **40 GB → 16 GB**, disco **45% → 39%**. A lista
   com tamanho e data ficou em `/root/backups/orfaos-de-midia-*.csv`, e os
   mais antigos ainda existem dentro dos tarballs. Conferido: 40.746 arquivos
   com dono antes e depois.
2. **`helpers/apagarUploadNaoEnviado`**: o arquivo é removido quando o envio
   falha, nos dois controllers que sobem mídia (`store`, do painel, e `send`,
   da API externa). **Não** no ramo Baileys do `send`: ali o caminho é
   entregue a uma fila e o arquivo ainda vai ser lido por outro processo.
3. **`helpers/prepararMidiaParaEnvio`**: comprime e deduplica, nesta ordem.

#### Comprimir resolve o problema na origem

720p, CRF 30, áudio 64k, pelo **mesmo ffmpeg que já converte nota de voz**.
Medido no vídeo real das 522 cópias (1080x1920, 10 Mbps, 38s):

| Perfil | Resultado |
|---|---|
| 720p CRF 28 | 47 MB → 16 MB — em cima do teto |
| **720p CRF 30** | 47 MB → **12 MB**, 6 s de CPU |
| 540p CRF 30 | 47 MB → 7,3 MB — feio demais para catálogo |

Ou seja: aquele vídeo **teria sido entregue**. A compressão não é só economia
de disco — ela conserta o envio que falhava.

`veryfast` porque o gargalo é o relógio de quem apertou enviar; `slow`
economizaria ~10% de bytes e quadruplicaria a espera. O sucesso é conferido no
ARQUIVO e não no código de saída — o ffmpeg sai com 0 e deixa arquivo vazio em
alguns erros de codec, a mesma verificação que o `notaDeVoz` já faz.

#### Dedup por hash é o que dá ESCALA

O nome do arquivo passa a ser o SHA-256 do conteúdo. Uma transmissão para 500
contatos guarda **um** arquivo em vez de 500 — o custo do disco deixa de ser
por destinatário e passa a ser por conteúdo. O `mediaUrl` já guardava só o
nome (quem monta a URL é o getter do model), então vários registros apontando
para o mesmo arquivo funciona sem mudar nada mais.

- **Áudio fica de fora, e não é esquecimento.** A gravação do painel vira
  `.ogg` dentro do sender, que APAGA o original. Dois registros dividindo esse
  arquivo fariam a conversão de um apagar a mídia do outro. E não haveria
  ganho: ninguém grava duas vezes o mesmo áudio.
- **Comprimir vem ANTES de deduplicar**, senão o hash seria o do arquivo
  original e o nome apontaria para um conteúdo que deixou de existir no
  instante seguinte.

#### A guarda que o dedup obrigou a criar

Com arquivos compartilhados, a limpeza do item 2 vira uma arma: o 501º envio
falhando apagaria a mídia dos 500 que deram certo, e o sintoma seria imagem
quebrada em conversa antiga, longe de quem clicou.

Por isso `limparMidiaDoEnvioFalho` **conta as mensagens que usam aquele nome**
antes de apagar, e **na dúvida não apaga**: falha ao consultar o banco
preserva o arquivo. Um órfão a mais custa disco; apagar o que ainda é
referenciado custa a mídia de uma conversa — a mesma perda dos 4.792 arquivos
de antes do bind mount.

**Nada no sistema apaga mídia de mensagem hoje**, e é isso que torna o
compartilhamento seguro. Uma rotina futura que apague terá de fazer a mesma
conferência.

#### O que continua fora deste caminho

Campanhas, respostas rápidas, agendamentos, avisos e o PDF da O.S. gravam por
outras rotas, com nome e ciclo de vida próprios (e são eles que apagam o
próprio arquivo ao apagar o registro). Não passam por aqui — o vazamento
medido era todo dos dois controllers de mensagem.

26 testes em `helpers/__tests__/apagarUploadNaoEnviado.spec.ts` (9) e
`prepararMidiaParaEnvio.spec.ts` (10), mais os 7 do primeiro. O da compressão
**gera um vídeo real acima de 16 MB com o próprio ffmpeg** e confere o arquivo
produzido, não os argumentos passados.

### O disco é o teto desta VPS, e o relógio é curto (2026-08-28)

Medido com a máquina em produção. **Não é CPU nem RAM**: load 0,17 em 8
vCPUs, e 21 GB dos 31 GB de RAM disponíveis. O CRM inteiro são **2,2 GB**
(backend 216 MB, postgres 466 MB, transcrição 1,46 GB, redis 6 MB, frontend
22 MB) e o banco tem **496 MB** com 26 das 100 conexões.

É o **disco**, e o motor é vídeo:

| | |
|---|---|
| Disco | 388 GB, 44% usados |
| Mídia | 40 GB, crescendo **2,0 a 2,7 GB/dia** |
| Nos últimos 7 dias | 18,9 GB, dos quais **17,7 GB (94%) são 676 vídeos** |
| Vídeo médio | **26,8 MB** — o resto (2.624 fotos, 4.423 áudios, 557 PDFs) soma 1,2 GB |

**Cada GB de mídia vira ~4 GB no disco**: a pasta mais os 3 tarballs que a
rotação guarda. É essa multiplicação, e não a mídia em si, que encosta o
disco na parede — projetando com a taxa medida, o backup deixa de caber por
volta de **06/09** e o disco enche por volta de **13/09**.

**O primeiro sintoma é silencioso.** A guarda do script exige `mídia + 10 GB`
livres antes de começar; quando ela recusa, o backup simplesmente deixa de
existir e a única pista vai para `/var/log/backup-midia.log` — que em
2026-08-28 **ainda não existia**, porque o cron semanal nunca tinha rodado (os
três tarballs eram de terça, sexta e segunda, da época do backup por deploy).
A primeira rodada automática é 30/08.

O indicador que muda primeiro não é o `df`: é **livre ÷ mídia**. Quando o
livre cair abaixo de **duas vezes** a mídia, falta uma semana para o backup
parar.

O vídeo está espalhado por dez clientes (Heisentech 79, IBTECH 43, Ritech 29,
Tupã 25…), metade recebido e metade enviado — **não há um cliente a quem
pedir que pare**. As saídas de verdade são reduzir o fator 4 (rsync
incremental para a segunda VPS no lugar do tarball semanal), parar de guardar
vídeo acima de um tamanho, ou crescer o disco.

**A mídia NÃO vai para fora da VPS.** O `offsite-banco.sh` manda só o dump do
banco para a segunda VPS; os tarballs protegem contra apagão acidental, não
contra perder a máquina.

#### A VPS tem outros inquilinos, e são eles que crescem em RAM

São **33 containers em 4 stacks**. Cada cliente de automação é um n8n
completo — `wesley-consertcelll` e `caio-itvmanaus` têm 9 containers cada:

| Stack | Containers | RAM |
|---|---|---|
| `crm-destaquese` | 5 | 2.217 MiB |
| `automacoes-destaquese` | 8 | 1.938 MiB |
| `wesley-consertcelll` | 9 | 1.825 MiB |
| `caio-itvmanaus` | 9 | 1.637 MiB |

**Nenhum container tem limite de memória, e a máquina não tem swap.** Um
processo que dispare não deixa a VPS lenta: o kernel mata alguém, e escolhe a
vítima sozinho — pode ser o Postgres do CRM. É a combinação a vigiar quando a
RAM disponível cair de ~4 GB.

**O script vive só na VPS**, não no git.

### Falha ao baixar a mídia perde a imagem para sempre

`helpers/retentativaDeRede.ts` — **uma** implementação, usada pelo canal
oficial (`HandleOfficialWebhook`) e pelo Instagram (`HandleInstagramWebhook`).

Quando o download falha, o `mediaUrl` fica vazio e a mensagem é gravada como
texto: uma imagem sem legenda vira **balão em branco** no meio da conversa. Não
há segunda chance — a URL da Meta traz `ext=` com validade de ~5 min e o
`mediaId` não é guardado em lugar nenhum. O único rastro é uma linha no log.

Media em produção em 2026-08-14: **2 perdas por dia**, todas `AggregateError`
alcançando o `lookaside.fbsbx.com` — falha de rede, o tipo que a tentativa
seguinte resolve. Daí 3 tentativas, com 0,5s e 1,5s de espera.

- **A espera é curta porque a URL expira.** Não adianta tentar de novo tarde.
- **A URL é resolvida de novo a cada tentativa** (`getOfficialMediaUrl`), nunca
  reaproveitada: se a anterior venceu, insistir nela falharia sempre.
- **4xx não é retentado** (menos 408 e 429): mídia apagada ou token sem acesso
  responde a mesma coisa na segunda vez, e insistir gasta a janela. Erro **sem
  resposta HTTP** é o oposto — é justamente o caso que a retentativa cobre.
- **A checagem de SSRF do Instagram fica FORA da retentativa.** URL recusada é
  decisão nossa, não falha transitória.
- Isso não trava o webhook: o `OfficialWebhookController` responde 200 à Meta
  **antes**, e processa fora da requisição.

14 testes em `helpers/__tests__/retentativaDeRede.spec.ts`.

---

## Suporte é ETIQUETA, não coluna do Kanban (2026-10-17)

Decisão do Fabio em 2026-10-17. O suporte existe num lugar só: a **aba Suporte**
da lista de atendimentos (`pending` + etiqueta "Suporte"). No Kanban **não há
coluna Suporte**: o card fica na etapa em que estava (Agendado, Orçamento
enviado…) e mostra a etiqueta no corpo (sempre, mesmo com "etiquetas"
desligado nos campos do card).

**Por quê.** A coluna tinha virado depósito (medido no dia: 1.907 cards `open`
já aceitos, 42 fechados, 649 pendentes — a fila de verdade), cada entrada nela
apagava a etapa do funil, e arrastar o card pra fora deixava o ticket `pending`
com a IA pausada — ninguém respondia. Aceitar também tinha passado a não tirar
mais do Suporte (`25b6a17`, mesmo dia), o que só piorava o depósito.

**Como funciona.** `EnviarParaSuporteService` é o ÚNICO ponto de entrada:
etiqueta (idempotente) + `open` → `pending` sem dono via `UpdateTicketService`
com `paraFilaDeSuporte` (não dispara `ticket.returned`, a IA segue pausada;
quem retoma é Finalizar, Retornar ou automação) + linha do tempo
(`column_changed` para "Suporte", com `etiqueta: true` — é o que o relatório
de espera no suporte lê) + `NotificarSuporteService` + automações "ao entrar"
da etiqueta + socket. Chegam nele: a API do agente (`/api/kanban/move
column:"Suporte"`, `MoveKanbanCardService`), a etiqueta posta à mão na conversa
(`TicketTagController.store`, `SyncTagsService`). Sair do suporte continua
sendo Retornar/Finalizar/`/encerrar` (`RemoverEtiquetaDeSuporteService`).

**Guardas.** "Suporte" nunca nasce coluna (`CreateService`, `CriarColunaViaApi`,
`ApplyKanbanTemplateService`), não troca de nome nem vira coluna
(`UpdateService`) e não pode ser apagada (`DeleteService`) —
`ERR_SUPPORT_TAG_LOCKED`.

**Migração por empresa:** `npx ts-node src/scripts/migrarSuporteParaEtiqueta.ts
--simular | <ids> | --todas` — tira a etiqueta dos não pendentes e vira a(s)
coluna(s) em etiqueta (`kanban=0`). Enquanto a empresa não migra, o
`EnviarParaSuporteService` detecta a coluna velha e segue pelo
`SetTicketKanbanColumnService` — o deploy do código não depende da migração.
Reverter: `UPDATE "Tags" SET kanban=1 WHERE id IN (...)`.

---

## Processo de deploy

### 0. Backup antes (as migrations rodam sozinhas no start do backend)

**Os `docker tag` vêm PRIMEIRO.** Não é ordem indiferente: o tar da mídia leva
~15 min, e um `docker build` no meio disso reaponta o `:latest` — a tag de
rollback marcaria então a imagem **NOVA**, que é pior do que não ter rollback,
porque quem voltasse subiria a mesma coisa acreditando ter voltado. Aconteceu
em 2026-08-25 e a imagem antiga já tinha sido coletada pelo containerd; a saída
foi reconstruí-la a partir do commit anterior.

```bash
mkdir -p /root/backups
TS=$(date +%Y%m%d-%H%M%S)

# 1º: rollback. É metadado, custa zero, e é a rede de segurança de verdade.
docker tag crm-destaquese-backend:latest  crm-destaquese-backend:rollback-$TS
docker tag crm-destaquese-frontend:latest crm-destaquese-frontend:rollback-$TS

# Confira que a tag ficou DIFERENTE do :latest depois do build. Id igual quer
# dizer que ela não serve.
docker images crm-destaquese-backend --format '{{.Tag}} {{.ID}}'

# 2º: o banco. Só é obrigatório quando o deploy tem MIGRATION — deploy de
# código puro não muda schema nem dado.
docker exec $(docker ps -q -f name=crm-destaquese_postgres) \
  pg_dump -U postgres -d atendimento_destaque_se > /root/backups/atende-$TS.sql
```

**Não empacote a mídia aqui.** Ela tem um cron semanal desde 2026-08-25 — ver
a seção do bind mount. Fazê-lo a cada deploy foi o que encheu o disco: 14
tarballs somando **160 GB**, com a partição em 69%.

**Retenção combinada:** 3 tarballs de mídia (mais os marcos `antes-*`) e
**90 dias** de dumps.

### 1. Pull do código

```bash
cd /opt/atendimento_destaque_se
GIT_SSH_COMMAND='ssh -i /root/.ssh/easypanel_atendechat -o IdentitiesOnly=yes' \
  git pull --ff-only origin main
```

`frontend/yarn.lock` tem uma modificação local antiga. Ela não conflita (o arquivo não muda upstream) — não tente "limpar" com `git checkout .`.

### 2. Build — Backend

```bash
cd /opt/atendimento_destaque_se     # contexto = RAIZ do repo, não backend/

docker build -t crm-destaquese-backend:latest \
  -f backend/Dockerfile \
  --build-arg STACK_NAME=atendimento_destaque_se \
  .
```

### 3. Build — Frontend

Os `REACT_APP_*` são compilados **dentro** do bundle: errar a URL aqui quebra o painel em runtime, sem erro de build. Nesta VPS é `api2`, **não** `apicrm`.

```bash
docker build -t crm-destaquese-frontend:latest \
  -f frontend/Dockerfile \
  --build-arg REACT_APP_BACKEND_URL=https://api2.destaqueseagora.com.br \
  --build-arg REACT_APP_HOURS_CLOSE_TICKETS_AUTO=24 \
  --build-arg STACK_NAME=atendimento_destaque_se \
  --build-arg REACT_APP_COLOR='#682EE3' \
  --build-arg REACT_APP_TAB_NAME='Destaque-se Atendimento' \
  --build-arg REACT_APP_FACEBOOK_APP_ID=1353333190047603 \
  --build-arg REACT_APP_FACEBOOK_CONFIG_ID=4139155179710774 \
  --build-arg REACT_APP_FACEBOOK_ADS_CONFIG_ID=1753201792525000 \
  --build-arg REACT_APP_FACEBOOK_GRAPH_VERSION=v21.0 \
  .
```

**São DUAS configurações de login diferentes, e não se misturam:**

| Variável | Configuração | Ativos |
|---|---|---|
| `REACT_APP_FACEBOOK_CONFIG_ID` | Conexão do WhatsApp (Coexistência) | WABA e números |
| `REACT_APP_FACEBOOK_ADS_CONFIG_ID` | Contas de anúncios | Portfólio e contas de anúncios |

O **Instagram Direct não tem build arg** desde 2026-08-06: ele usa Instagram
Login, que é redirecionamento puro e não passa pelo SDK do Facebook. Havia um
`REACT_APP_FACEBOOK_INSTAGRAM_CONFIG_ID` aqui — não o traga de volta.

Não acrescente `ads_read` na configuração do WhatsApp para reaproveitá-la: ela
está amarrada ao `featureType: whatsapp_business_app_onboarding`, e mexer nela
arrisca o fluxo que **desconecta o app do celular do cliente** se der errado.
Além disso, pedir acesso aos anúncios no meio do onboarding do WhatsApp derruba
a conversão e é motivo de recusa na revisão da Meta.

**Os args de Facebook são obrigatórios.** Sem eles o botão "Conectar com Facebook" (Embedded Signup da Meta) falha com _"App ID / Config ID ausentes no frontend"_ — o guard está em `frontend/src/components/WhatsAppModal/index.js:150`. Ficaram vazios até 2026-07-17; foi assim que o bug apareceu. App ID e Config ID são **públicos** (vão para o bundle por design); os valores acima espelham os do backend (`FACEBOOK_APP_ID` / `FACEBOOK_CONFIG_ID` no stack file) e precisam continuar iguais. O `FACEBOOK_APP_SECRET` é secret e **nunca** entra no frontend.

Para conferir com que args a imagem no ar foi construída:

```bash
docker image inspect crm-destaquese-frontend:latest \
  --format '{{range .Config.Env}}{{println .}}{{end}}' | grep REACT_APP
```

Atenção: isso mostra só os `ENV` da imagem — **não** prova que o CRA inlinou o valor no bundle. A prova real é procurar o valor no JS compilado:

```bash
docker run --rm --entrypoint sh crm-destaquese-frontend:latest \
  -c 'grep -rlo 4139155179710774 build/static/js/'   # deve listar arquivos
```

**Não use `--no-cache`.** Os Dockerfiles foram reordenados (commit `7a4cb35`) para cachear o `yarn install`; `--no-cache` joga isso fora e o build vai de ~2 min para muitos minutos. O cache do Docker invalida por conteúdo — é seguro.

### 4. Subir (`--force` é obrigatório, senão fica a imagem antiga)

```bash
docker service update --force crm-destaquese_backend    # migrations rodam aqui
docker service update --force crm-destaquese_frontend
```

#### Mudou variável no stack file? `stack deploy` NÃO substitui o `--force`

Variável nova só entra com `docker stack deploy -c stack-crm-destaquese.yml
crm-destaquese`. Mas ele só recria serviço cuja **spec** mudou — e imagem
`:latest` reconstruída **não muda a spec**. Ou seja:

```bash
docker stack deploy -c stack-crm-destaquese.yml crm-destaquese   # pega as variáveis
docker service update --force crm-destaquese_backend             # pega a IMAGEM
docker service update --force crm-destaquese_frontend            # idem
```

Aconteceu em 2026-08-06: o backend ganhou as variáveis do Instagram (spec
mudou) e subiu com a imagem nova; o frontend não teve mudança de spec e **ficou
com a imagem antiga**, mesmo aparecendo `1/1` e `crm-destaquese-frontend:latest`
no `docker service ls`. Passou despercebido porque a conferência do bundle foi
feita **dentro da imagem** (`docker run ... grep build/static/js/`), que estava
correta — o que estava velho era o container.

**Confira sempre pela URL pública, e olhe o `content-type`.** O `serve -s`
responde **200 com o index.html** para arquivo inexistente, então baixar um
chunk e não achar a string não prova nada — pode ser o HTML disfarçado:

```bash
# o chunk que o index.html no ar referencia tem de existir de verdade
MAIN=$(curl -s https://atende.destaqueseagora.com.br/ | grep -o 'main\.[a-f0-9]*\.chunk\.js' | head -1)
curl -s -o /dev/null -w 'content-type: %{content_type}\n' \
  https://atende.destaqueseagora.com.br/static/js/$MAIN   # tem de ser application/javascript
```

#### O backend sobe SEM parada: start-first + `/health` (2026-09-14)

Até aqui o `service update --force` era **stop-first**: o container antigo
morria, o novo levava ~30 s (migrations + `listen`), e nesse intervalo webhook
da Meta, agente e painel batiam em nada. Quatro deploys num dia de operação
foram quatro buracos.

O serviço agora tem `update_order: start-first` e um healthcheck em
`GET /health` (`routes/healthRoutes.ts`, sem `isAuth`, só `{ok:true}`). O
Swarm sobe o novo, espera o `/health` responder, e SÓ ENTÃO para o antigo.
**Sem o healthcheck o start-first não serve**: o Swarm consideraria o novo
"pronto" no instante em que o processo nasce, antes do `listen`.

Está no `stack-crm-destaquese.yml` (bloco `deploy` e `healthcheck` do
backend) e no spec do serviço; o comando de subir continua o mesmo
`docker service update --force crm-destaquese_backend`. Durante a troca
existem DOIS backends por ~30 s — as filas Bull travam job no Redis, então não
há disparo em dobro; o socket de quem está com a tela aberta cai e reconecta.

O frontend continua stop-first: é o `serve -s` de arquivos estáticos, sobe em
segundos, e o `ChunkErrorBoundary` já cobre a aba que atravessa o deploy.

### 5. Verificar

```bash
docker service ls | grep crm-destaquese                       # todos 1/1

# Rotas novas devem dar 401 (existem, pedem token); uma rota falsa dá 404.
curl -s -o /dev/null -w '%{http_code}\n' https://api2.destaqueseagora.com.br/api/kanban/lead
curl -s -o /dev/null -w '%{http_code}\n' https://atende.destaqueseagora.com.br/   # 200

# O chunk que o index.html referencia existe de verdade? (o content-type é a prova)
MAIN=$(curl -s https://atende.destaqueseagora.com.br/ | grep -o 'main\.[a-f0-9]*\.chunk\.js' | head -1)
curl -s -o /dev/null -w 'content-type: %{content_type}\n' \
  https://atende.destaqueseagora.com.br/static/js/$MAIN   # application/javascript

# O bundle NO AR tem os IDs do Facebook?
#
# ATENÇÃO (corrigido em 2026-08-24): NÃO procure no `main`. Este comando dizia
# `grep -c ... $MAIN  # >= 1`, e hoje ele devolve **0 num build perfeitamente
# correto** — o `WhatsAppModal` entra por `lazy`, então o CRA inlina os IDs no
# chunk DELE, não no main. Quem seguisse a receita antiga concluiria que o build
# quebrou e rolaria de volta um deploy bom.
#
# Pergunte à IMAGEM em quais chunks o valor caiu, e confira ESSES no ar:
for c in $(docker run --rm --entrypoint sh crm-destaquese-frontend:latest \
             -c 'grep -rlo 4139155179710774 build/static/js/ | xargs -n1 basename'); do
  echo -n "$c -> "
  curl -s -o /tmp/c.js -w 'ct=%{content_type} ' \
    https://atende.destaqueseagora.com.br/static/js/$c
  grep -c 4139155179710774 /tmp/c.js   # 1, e o ct tem de ser application/javascript
done

# Migrations aplicadas?
docker exec $(docker ps -q -f name=crm-destaquese_postgres) \
  psql -U postgres -d atendimento_destaque_se -c 'SELECT name FROM "SequelizeMeta" ORDER BY name DESC LIMIT 5;'
```

`404` na raiz de `api2` é **normal** — a API não tem rota em `/`. Significa que está viva.

## Comandos úteis na VPS

```bash
docker service ls | grep crm-destaquese              # status (não use `docker stack services`)
docker service logs crm-destaquese_backend --tail 50
docker service logs crm-destaquese_frontend --tail 50
docker ps | grep crm-destaquese
```

### Erro conhecido e inofensivo no boot

No start do backend aparece:

```
== 20200904070005-create-default-company: migrating =======
ERROR: Validation error
```

É o seeder da empresa padrão falhando porque ela já existe. **Não é fatal** — o backend sobe e opera normalmente depois disso.

---

## Design — Editorial Bold

O sistema usa o estilo visual **Editorial Bold**. Decisões já tomadas — não reverter:

- **Fundo geral:** `#F5F3EF` (creme quente)
- **Cor primária:** `#682EE3` (roxo Destaque-se) — **só para ação e estado
  ativo.** Título, texto e moldura são tinta. Foi o roxo espalhado em tudo que
  deixou a interface com cara antiga: quando tudo destaca, nada destaca.
- **Login:** fundo creme, card branco com borda superior roxa de 4px
- **Sidebar:** fundo branco, borda direita `1px solid #E5E2DA`, sem sombra
- **Barra superior (2026-07-29):** branca como a sidebar, separada por um fio
  `chromeBorder`, texto em tinta. **Era roxa sólida** — o traço mais datado da
  interface. Os ícones herdam a cor da barra; não volte a fixar `color:"white"`
  neles (era isso que os fazia sumir ao trocar o fundo).
- **Item ativo no menu:** marcador esquerdo `3px solid #682EE3` + fundo `rgba(104,46,227,0.07)`
- **Ícones do menu:** MUI outlined (`DashboardOutlinedIcon` etc.), definidos em
  `MainListItems.js`. (Este arquivo dizia "emoji, componente `<Ei>`" até
  2026-07-29 — estava desatualizado, não existe `<Ei>` no código.)
- **Emoji: nenhum, em lugar nenhum da interface.** Decisão do Fabio em
  2026-07-29. Emoji renderiza diferente em cada sistema operacional, não aceita
  cor nem tamanho e destoa de produto B2B. Use ícone MUI outlined. O `©` do
  rodapé do Signup não conta — é símbolo tipográfico, não emoji.
  Para conferir antes de commitar:
  `node -e "const t=require('fs').readFileSync(f,'utf8'); console.log([...t.matchAll(/\p{Extended_Pictographic}/gu)].length)"`
- **Subheader "Administração":** uppercase 10px, letter-spacing 1.2px
- **Scrollbars:** 6px, tom creme, sem inset shadow

### O menu tem cinco grupos recolhíveis (2026-09-18)

`layout/MainListItems.js`. Eram **34 itens numa lista só** (mais a seção
Administração), que não cabia numa tela de 1080p sem rolar. Decisão do Fabio
entre três opções: cinco grupos por área, com cabeçalho clicável.

| grupo | quem vê | nasce |
|---|---|---|
| **Atendimento** — Atendimentos, Kanban, Contatos, Agendamentos, Respostas rápidas, Tarefas, Etiquetas, Chat interno | todos | aberto |
| **Loja** — O.S., Estoque, Compras, Caixa, Cobranças (admin) | todos | aberto |
| **Indicadores** — Dashboard, Ao vivo, Relatórios, Margem, DRE | admin | aberto |
| **Marketing** — Campanhas (submenu), Funis, Roleta, Anúncios, Origem dos leads, SMS | admin | fechado |
| **Administração** — Conexões, Templates, Usuários, Filas, Fluxos (submenu), Integrações, Arquivos, API, Configurações | admin | fechado |

**Nenhuma permissão mudou** — os mesmos `Can` de antes, só reagrupados.

- **O grupo da tela atual fica sempre aberto** (`ROTAS_DO_GRUPO`): quem chega
  por link direto em `/reports` não pode cair num menu com Indicadores
  fechado e o item ativo invisível. Fechá-lo à mão é recusado enquanto a
  tela estiver aberta.
- **A escolha fica no navegador** (`localStorage.menuGruposAbertos`), por
  grupo. Sem escolha vale o padrão da tabela.
- **Com o menu RECOLHIDO os cabeçalhos somem e todos os itens aparecem**, com
  um fio entre os grupos. Não há rótulo para clicar, e um ícone escondido
  atrás de um grupo fechado não tem como ser encontrado.
- **O clique no cabeçalho não fecha a gaveta no celular** (`stopPropagation`
  sobre o `onClick={drawerClose}` do menu inteiro) — senão a pessoa pediria
  para ver os itens e a gaveta sumiria.
- Os submenus (Campanhas, Fluxos) passaram a usar o `ListItemLink` com
  `subitem` (recuo) e ganharam estado ativo e tooltip, que não tinham.
  `exact` existe por causa de `/campaigns` × `/campaigns-config`.
- **Ao criar tela nova**: o item entra no grupo certo E na lista de rotas do
  grupo em `ROTAS_DO_GRUPO` — sem a segunda, o grupo não abre sozinho quando
  a tela está ativa.

### A etiqueta de conexão tem cor por número (2026-11-18)

No card da lista de atendimentos e no Painel Ao vivo, a etiqueta com o nome da
conexão era verde fixo para todas — numa empresa com dois números (Ritech:
Varejo e Atacado) as duas eram iguais. `helpers/corDaConexao.js`: 10 matizes,
escolhidos por `id % 10` da conexão (ids vizinhos, criados em sequência na mesma
empresa, sempre caem em cores diferentes; renomear não troca a cor). O
contraste do texto continua com o `tagTones`. Commit `c4ac28e`.

### Etiquetas: `components/Tag` + `helpers/tagTones`

Toda etiqueta colorida (tag de contato, fila, conexão, usuário) é
**monocromática**: fundo claro e escrita escura **da mesma cor**. Uma tag
laranja fica laranja claro com escrita laranja escura.

`helpers/tagTones(cor)` devolve `{ background, text, border }`. Ele converte
para HSL — RGB não separa matiz de luminosidade —, preserva o matiz e **escurece
a escrita em laço até atingir 4,5:1 de contraste**. Sem esse laço o amarelo
parava em 3,6:1. Testado nos 24 matizes da roda: pior caso 4,51:1.

**Desde 2026-09-18 o fundo é VIVO**: L=83% com a saturação inteira (era L=92%
com 62% da saturação — um pastel em que vermelho e laranja quase não se
separavam de relance; pedido do Fabio). O vermelho puro vira `#ffa8a8` com
escrita `#950404`. O laço de contraste é o que permitiu mudar sem medir tela
a tela: o texto se ajusta sozinho a cada matiz. Vale em tudo que passa pelo
helper — etiqueta, iniciais do avatar, barras por etiqueta no modo escuro.

Cinza, preto e branco (saturação < 8%) caem num cinza neutro — forçar saturação
neles inventaria um matiz que o usuário não escolheu.

**Não crave `color: "#FFF"` numa etiqueta.** A cor de fundo vem do usuário; com
texto branco fixo, uma tag amarela fica ilegível. Era assim antes, e quatro
telas disfarçavam com `textShadow: "1px 1px 1px #000"` — um halo preto atrás do
texto. Nenhuma faz mais isso.

`helpers/contrastColor.js` ficou órfão nessa mudança (devolvia só preto ou
branco). Está no repositório sem uso.

### A marca: use sempre `components/Wordmark`

Nunca coloque `<img src={logo}>` direto. O componente escolhe o arquivo certo
conforme o modo e o espaço. `size` é a **altura** em px; a largura acompanha.

| Arquivo em `src/assets/` | Quando | Como foi feito |
|---|---|---|
| `destaque-se-logo.png` | modo claro | branco → tinta |
| `destaque-se-logo-dark.png` | modo escuro | original, só reduzido |
| `destaque-se-mark.png` | sidebar recolhida | recorte do "D" |

Os três derivam de `brands/atendimento_destaque_se-logo.png` (4000×2000, 876 KB),
reduzidos para ~813px de largura e recortados na borda do conteúdo — o original
tem muita área transparente, que faria a logo renderizar pequena dentro de uma
caixa grande.

**A pegadinha que já custou caro:** na arte original, a palavra "estaque-se" é
**branca** — medido, 62% dos pixels opacos são `#FFFFFF`. Ela serve para fundo
escuro e **some em qualquer superfície clara**. Como a interface agora é clara,
a variante do modo claro tem esse branco convertido em tinta. Se você trocar a
arte, mantenha os nomes dos arquivos **e garanta que a versão clara tenha o
texto escuro**, senão a logo desaparece de novo.

`assets/logo.png` é a logo do **atendechat** (produto original) e não deve mais
ser usada em lugar nenhum — era falha de white-label, visível até na tela de
login.

### Ícones e prévia do link (2026-08-06)

Os cinco ícones de `frontend/public/` eram **o mesmo .jpg** de 112.803 bytes: a
bolha roxa do atendechat. Foram trocados por PNG da marca Destaque-se, gerados
de `brands/atendimento_destaque_se-favicon.ico` (que é um PNG 950×653, apesar da
extensão).

- **Favicon transparente; ícone de app com fundo branco.** iOS e Windows compõem
  transparência sobre **preto**, e a marca sumiria no `apple-touch-icon`.
- `maskable-512x512.png` tem margem maior (22%): o Android recorta o ícone em
  círculo e o "D" encostado na borda seria cortado.
- **O `favicon.ico` do repositório é sobrescrito no build.** O
  `copy_brand_assets.sh` (roda no Dockerfile do frontend) copia
  `brands/${STACK_NAME}-favicon.ico` por cima dele. Por isso a arte em `brands/`
  também foi trocada pelo ICO de verdade — mexer só em `public/` seria inútil.

**Por que a prévia do link mostrava o atendechat:** o `index.html` não tinha
**nenhuma** tag `og:`. Sem ela o robô do WhatsApp cai no `apple-touch-icon`, que
era a bolha roxa. Agora há `og:*` + `twitter:*` apontando para
`public/og-image.png` (1200×630, logo clara sobre o creme).

- **A URL da `og:image` é absoluta e cravada** em `atende.destaqueseagora.com.br`.
  Robô nenhum é obrigado a resolver caminho relativo, e alguns recusam. Na
  segunda VPS a prévia carrega a imagem do outro host — é a mesma arte.
- **Não troque a URL por `%REACT_APP_*%`.** Se o build não passar a variável, o
  CRA substitui por vazio e a prévia quebra **sem erro de build** — a mesma
  armadilha dos IDs do Facebook.
- **A logo do og-image é a variante clara** (`destaque-se-logo.png`, texto em
  tinta). A escura tem o texto branco e sumiria no fundo creme.
- Cuidado ao testar: o `serve -s` responde **200 com o index.html** para arquivo
  inexistente. `curl` na `og-image.png` "funcionando" não prova nada — confira o
  `content-type`.

Depois do deploy, force o WhatsApp/Facebook a reler o `head` no
[Sharing Debugger](https://developers.facebook.com/tools/debug/) — a prévia
antiga fica em cache por dias.

### Modo escuro: a paleta tem nome, e mora em `App.js` (2026-08-13)

`PALETAS = { light, dark }` no topo de `frontend/src/App.js`. Cada tom tem nome
e existe nos **dois** modos. **Nada fora de `App.js` deve escolher cor** — quem
precisa de uma superfície pede `palette.superficie`, de um fio pede
`palette.borda`.

| Token | claro | escuro | para quê |
|---|---|---|---|
| `canvas` | `#F5F3EF` | `#15151F` | fundo da página, lista de mensagens |
| `superficie` | `#FFFFFF` | `#1E1E2B` | papel, card, sidebar, barra superior |
| `superficie2` | `#EAE8E3` | `#282836` | cabeçalho de tabela, campo, card do Kanban |
| `superficie3` | `#E5E2DC` | `#32323F` | painéis e abas |
| `borda` / `bordaForte` / `bordaSuave` | creme | `#2F2F3E` / `#3C3C4E` / `#2A2A38` | fios |
| `tinta` / `tintaSuave` / `tintaFraca` | `#1A1A1A` / `#6B6B6B` / `#8A8A93` | `#ECECF2` / `#A2A2B2` / `#8E8EA0` | texto |

Os valores do modo **claro** são exatamente os que já estavam no ar — a mudança
só lhes deu nome. O escuro foi refeito inteiro.

**A primária escura é `#A78BFA`, um roxo CLARO — e isso muda o texto do botão.**
`#682EE3` sobre o fundo escuro dá **2,42:1**, abaixo do mínimo até para
elemento de interface; era por isso que o tema antigo trocava a primária por
**branco** no escuro, e com ela ia embora qualquer traço da marca. Clarear o
mesmo matiz devolve a marca com 6,05:1. Como a primária ficou clara, o MUI
calcula sozinho texto **escuro** para o `contained` — é o padrão certo no
escuro. **Não crave `color: "#FFF"` sobre a primária**; use
`palette.primary.contrastText`, senão o rótulo some.

**`background.default` e `background.paper` NÃO estavam definidos.** Sem eles o
MUI caía no `#303030`/`#424242` dele — um cinza que não pertence a paleta
nenhuma. Era o que pintava a gaveta, os diálogos e o `Paper` das 24 telas de
listagem. Uma linha conserta tudo isso de uma vez; não a remova.

Contrastes medidos (WCAG, contra `superficie`): tinta 13,99:1 · tintaSuave
6,54:1 · tintaFraca 4,51:1 sobre `superficie2` · marca 6,05:1 · tinta do botão
sobre a marca 6,53:1.

#### O que costuma quebrar, e por quê

- **Cor do modo claro cravada.** O menu inteiro (`MainListItems`) tinha rótulo
  `#3A3A42` e ícone `#6B6B72` fixos: tinta escura sobre sidebar escura. O mesmo
  na lista de atendimentos (`rgba(0,0,0,0.035)` de hover, que sobre fundo
  escuro simplesmente não existe) e no aviso de mensagem apagada
  (`rgba(0,0,0,0.36)`).
- **Bloco pastel com texto do tema.** Linha de vencimento em `CompaniesManager`
  e `Financeiro`, caixa vermelha em `Prompts`: fundo claro fixo + texto herdado
  = quase branco sobre pastel. Quando o fundo é sempre claro, **fixe a tinta
  junto** (`color: "#1A1A1A"`).
- **CSS de biblioteca.** O `react-big-calendar` é claro e fixo (fio `#DDD`, dia
  fora do mês `#e6e6e6`). Não tem tema — as classes que pintam estão
  redesenhadas dentro do `mainPaper` de `pages/Schedules`.
- **`CssBaseline` fora do ThemeProvider.** O do `index.js` pinta o `body` com o
  tema padrão do MUI, branco. Um efeito em `App.js` pinta `document.body` e
  ajusta `color-scheme` — sem ele havia um piscar branco a cada recarga e um
  vazamento claro na borracha do scroll.
- **Recharts é SVG solto**, fora do `makeStyles`: as cores vão em mão
  (`Charts.js`). As barras por etiqueta usam `tagTones(cor).text` no claro e
  `.background` no escuro — `text` é a versão escura do matiz, feita para
  escrever sobre a etiqueta clara, e como barra ela desaparece no painel
  escuro.

#### Existem DOIS temas, e o segundo não é redundância (2026-08-13)

Parte do sistema é **MUI v5** (`@mui/material`): o SpeedDial e os campos do
FlowBuilder, os seletores de data do `@mui/x-date-pickers`. O `ThemeProvider`
do v4 **não alcança** nenhum deles — são bibliotecas diferentes, com contextos
diferentes. Sem o provider v5 eles caem no tema padrão do v5, claro e azul:
campo de fundo branco no modo escuro e o `#1976d2` do MUI no meio de um sistema
roxo.

`App.js` monta os dois a partir dos **mesmos tokens** e aninha
`ThemeProviderV5 > ThemeProvider`. Não há conflito de estilo: o v4 escreve via
JSS e o v5 via emotion. Ao acrescentar componente de `@mui/material`, ele já
nasce no modo certo — **não** o estilize com hex.

### FlowBuilder: o acento é do bloco, o resto é do tema (2026-08-13)

`pages/FlowBuilderConfig/nodes/nodeTheme.js`. Cada tipo de bloco tem um
**acento** — é por ele que se reconhece "isto é uma pergunta" antes de ler o
rótulo — e é a única cor que o bloco escolhe. Superfície, fio e tinta saem do
`useTonsDoNo(acento, cartaoClaro)`.

Antes, os 13 arquivos escreviam as próprias cores em `style` inline, e não
concordavam entre si: nove eram cartões quase brancos (`#FEFAFA`, `#F8FCFD`,
`#ffffff`) com título `#232323` — no escuro, blocos brancos com texto preto — e
quatro eram `#555` chapado. O `ticketNode` sozinho tinha borda azul, ícone verde
e lixeira laranja.

- **O modo claro não mudou**: cada bloco passa o próprio `cartaoClaro` e recebe
  o mesmo valor de volta. Só o escuro é calculado.
- **No escuro o acento cru não serve** — `#215E97` dá 1,6:1 contra o cartão. O
  helper clareia o mesmo matiz **em laço até 4,5:1**, a técnica de
  `helpers/tagTones` na direção oposta (lá o fundo é claro e o texto escurece).
- **O cartão separa pouco do quadro** (1,6 a 2,0:1). Quem desenha o contorno é
  o fio no acento, não a diferença de superfície.
- **O corpo do texto é `#BEBECA`, não `tintaSuave`.** O cinza do sistema é
  calibrado contra superfícies neutras; sobre um cartão tingido ele cai para
  3,66:1 no laranja.
- **A alça de conexão era `#0000FF`** — azul puro, a única cor do sistema que
  não vinha de lugar nenhum. Agora é a primária (`useTomDaAlca`), e a seta
  dentro dela usa `contrastText`: no escuro a primária é clara e a seta branca
  sumiria.
- **`ACENTO_POR_TIPO` é a fonte única.** O menu de adicionar bloco usa
  `acentoDoMenu(tipo)`, que clareia contra o **papel** e não contra o cartão —
  são superfícies diferentes. Antes metade dos ícones do menu estava no laranja
  do intervalo, fosse qual fosse o tipo.
- **O anel de seleção** era `#0000FF` no bloco selecionado e `#13111C` nos
  demais. Como o não-selecionado tem `padding: 0`, o anel tem largura zero e
  aquele quase-preto nunca aparecia — valor sem efeito com cara de intenção.
  Hoje é primária / transparente.
- O CSS do **react-flow** é claro e fixo (controles brancos, máscara do
  minimapa `rgba(240,240,240,.6)`, ponteado `#81818a`). As classes que pintam
  estão redesenhadas no `mainPaper` de `FlowBuilderConfig`; `MiniMap` e
  `Background` recebem cor por **prop**, não por CSS.

### Onde estão os estilos
| O que | Arquivo |
|---|---|
| Paleta de cores / tema | `frontend/src/App.js` |
| AppBar + Drawer | `frontend/src/layout/index.js` |
| Itens do menu + emojis | `frontend/src/layout/MainListItems.js` |
| Página de login | `frontend/src/pages/Login/index.js` |

### Carregamento entre telas — onde fica o Suspense (2026-07-30)

As telas internas entram por `lazy`, e o limite do `Suspense` decide o que
some enquanto o arquivo chega. **São dois, de propósito:**

| Onde | Fallback | Atende |
|---|---|---|
| Fora do `Switch` | `BackdropLoading` | telas públicas (Signup, ForgetPassword) |
| Dentro do `LoggedInLayout` | `ContentLoading` | toda a navegação do app |

Havia só o de fora. Como o React esconde a árvore inteira sob o limite que
suspendeu (`display: none` nos nós já montados), trocar de tela fazia menu,
barra superior e conteúdo sumirem juntos, deixando apenas o `Backdrop` — que
o usuário via como **a tela ficando preta e voltando**. Só acontecia na
primeira visita a cada tela, porque depois o arquivo fica em cache; por isso
passava por intermitente.

Com o limite dentro do layout, só o miolo espera e a moldura não pisca. Se
acrescentar uma tela `lazy`, ela já entra no limite certo — mas **não mova as
rotas para fora desse `Suspense`**.

O `BackdropLoading` também deixou de ser preto: ele cobre a tela quando ainda
não há nada atrás (abertura da sessão, login, logout), e o preto translúcido
padrão do `Backdrop` do MUI lia como tela quebrada, não como espera. Agora usa
`palette.fancyBackground`.

### Padrão das telas de listagem (2026-07-29)

24 páginas montam o mesmo esqueleto: `MainContainer > MainHeader (Title +
MainHeaderButtonsWrapper) > Paper > Table`. Mexer nesses componentes
compartilhados muda todas elas de uma vez.

- **O roxo é da ação, não do texto.** `Title` é tinta escura (`#1A1A1A`),
  peso 700, e renderiza `<h1>` (era `<h5>` roxo, sem `<h1>` na página). Aceita
  `subtitle` opcional.
- **Uma ação primária por tela.** Só ela é `contained color="primary"`, sem
  ícone. As secundárias são `outlined color="primary"` **com** `startIcon` —
  o ícone compensa o recuo visual. Contatos tinha 6 botões roxos idênticos e
  nenhum se destacava.
- **Toda tabela precisa de estado vazio.** Componente `EmptyState`
  (`colSpan` = nº de colunas para usar dentro do `TableBody`). Emoji como
  ícone, pelo mesmo vocabulário da sidebar. O texto diz o próximo passo —
  nunca "nenhum registro encontrado". Trate busca vazia e lista vazia com
  textos diferentes.
- **`TableRowSkeleton` rende 5 linhas** (`rows` para mudar). **Confira o
  `columns` contra o `<TableHead>`** — várias telas pediam número errado
  (QueueIntegration pedia 7 numa tabela de 3) e transbordavam.
- **Ícone de ação sempre com `Tooltip` + `aria-label`.** Um `<svg>` sozinho
  não diz nada para o mouse nem para o leitor de tela.
- **Campo de busca:** `variant="outlined" size="small"`, ícone
  `<SearchIcon fontSize="small" color="disabled" />`. Nada de `color: "gray"`
  fixo, que ignora o modo escuro.

---

## O nome do cliente: contato × ficha (2026-08-26)

O nome tem UMA casa oficial: o **campo Nome do CONTATO**. A ficha do agente
não tem mais o campo "Nome" (`CAMPOS_SUGERIDOS`, commit `1fb066d`) — mantê-lo
nos dois lugares criava fontes que divergiam ("Dados do contato: 5551…" ao
lado de "Ficha: Nome = Carlos").

- **`POST /api/contacts/nome`** (tokenAuth, `SetContactNameFromAgentService`):
  o agente de IA espelha o nome que o cliente disse na conversa. A trava que
  importa: só grava quando o nome atual é vazio ou o próprio número (com/sem o
  9º dígito) — **nome posto por atendente nunca é sobrescrito**, a mesma
  filosofia do `CreateOrUpdateContactService`. Testes em
  `ContactServices/__tests__/SetContactNameFromAgentService.spec.ts`.
- **Fluxo é mão única (agente→CRM), por decisão do Fábio (26/08):** o campo
  Nome do contato é espaço do atendente (na Tupã ele guarda anotações livres
  ali). O agente NÃO lê esse campo — na conversa usa só o nome do banco dele.
  Não propor sync reverso nem afrouxar a trava.
- Se uma empresa readicionar "Nome" à lista da ficha nas configurações, o
  caminho antigo volta sozinho (painel → webhook `/ficha` → prompt do agente,
  com precedência máxima). Não é errado — só deixa de ser o padrão.
- Ao remover: os 17 registros de ficha "Nome" existentes (company 21) foram
  apagados em 26/08 com backup em
  `/var/lib/postgresql/data/backup-ficha-nome-20260826.csv` no container
  postgres.

## Correções já aplicadas no código (não reverter)

| Problema | Solução |
|---|---|
| TypeScript TS2769 errors | `"noEmitOnError": false` em `backend/tsconfig.json` |
| `yarn build` falha com erros TS | `RUN yarn build \|\| true` no `backend/Dockerfile` |
| Alpine não tem bash | `RUN apk add --no-cache bash` no `frontend/Dockerfile` |
| nodemon causa EMFILE em produção | `docker-entrypoint.sh` usa `node dist/server.js` diretamente |
| Traefik não carrega config JSON | Config em `.yaml` em `/etc/easypanel/traefik/config/` |
| brands/ estava no .gitignore | Removido — pasta `brands/` agora versionada no git |
| Login dizia "Copyright Atendechat - v 6.0.0" | `nomeEmpresa` no `frontend/package.json` virou `Destaque-se`. É de lá que sai o rodapé do Login (e o do Signup, hoje desligado) — não há texto fixo no componente. O `versionSystem` continua `6.0.0`, a versão do produto original |
| "Conectar com Facebook" dava _App ID / Config ID ausentes_ | Build do frontend agora passa `REACT_APP_FACEBOOK_APP_ID` / `_CONFIG_ID` / `_GRAPH_VERSION` (passo 3) — ver 2026-07-17 |
| Coexistência quebrava (o `/register` derrubava o app do celular) | Flag `officialCoexistence` pula o registro e usa `featureType: whatsapp_business_app_onboarding` — ver seção abaixo |
| PDF/imagem gerados no backend não funcionam com puppeteer | A imagem é `node:20-alpine` **sem Chromium**. Use biblioteca JS pura (o módulo de O.S. usa `pdfkit`) — ver seção abaixo |

---

## Coexistência (WhatsApp Business app + Cloud API no mesmo número)

**Não há switch, e é isso que faz o fluxo servir a todo mundo** (2026-09-02).
Quem decide entre Coexistência e onboarding comum é a **Meta**, dentro do
próprio Embedded Signup, a partir do número que o cliente digita: número que já
está no app WhatsApp Business cai na Coexistência, os demais seguem o fluxo
padrão. `Whatsapps.officialCoexistence` guarda qual dos dois rodou.

- Frontend manda `featureType: "whatsapp_business_app_onboarding"` +
  `sessionInfoVersion: "3"` no `FB.login` — **Embedded Signup v2**. Ele vai
  SEMPRE, para todo mundo: é o que pede a Coexistência, e é a ausência dele que
  faz a Meta rodar o fluxo padrão, que migra o número.

  > **O v4 foi tentado três vezes em 2026-09-02 e não funcionou** — ver a seção
  > do `/register` abaixo. A Meta deprecia o v2 em **15/10/2026**, então isto
  > tem prazo; o pré-requisito para tentar de novo é uma configuração de login
  > que passe no **Embedded Signup Builder** do painel.
- **O backend NUNCA registra o número.** `POST /{phone-number-id}/register`
  desconecta o app do celular; virou ação manual — ver a seção abaixo.
- Webhook aceita o field `smb_message_echoes`: mensagens que o atendente envia pelo celular entram no CRM como `fromMe: true`.

### O switch tinha SUMIDO, e isso travou todo mundo (2026-08-28)

> **O switch saiu de novo em 2026-09-02, e desta vez de propósito.** Ele pedia
> ao lojista uma decisão técnica que ele não tem como tomar, e errar custava ou
> não conseguir concluir, ou migrar o número e matar o app do celular. Quem
> escolhe é a Meta, pelo número digitado — ver o topo desta seção. O que fica
> desta história é o diagnóstico: quando "só funciona com a conta do Fabio", o
> primeiro palpite é **permissão sem Advanced Access na configuração de
> login**, e o segundo são os **domínios** do app.

Esta seção descrevia o switch acima enquanto ele **não existia no código**. Em
algum momento tudo passou a ser Coexistência à força: o `featureType` ia
sempre no `FB.login`, `handleEmbeddedSignup` era chamado sem o terceiro
argumento, e o `EmbeddedSignupController` **ignorava o `coexistence` do body de
propósito** — o comentário dizia que um bundle antigo em cache mandaria
`false` e o `/register` resultante desconectaria o app do cliente.

O medo era legítimo; o preço, invisível e alto: **nenhum número podia ser
conectado fora da Coexistência**. Quem não usa o app WhatsApp Business naquele
número, ou o instalou há menos de 7 dias, não tinha como conectar — e o
sintoma lia como "só funciona com a conta do Fabio".

### Uma permissão SEM Advanced Access travava todo mundo (2026-08-28)

> Esta seção dizia que a Coexistência era **liberada à parte** do Tech Provider
> e que faltava pedi-la à Meta. **Não existe esse pedido.** A causa era outra,
> e estava na configuração de login.

O sintoma: o app **aprovado**, a conta **Tech Provider**, e ainda assim só o
perfil que criou o app concluía o fluxo. Passou despercebido por um mês porque
**as 21 conexões foram todas feitas pela conta que tem papel no app**.

A causa é uma linha na tela da configuração de Embedded Signup:

> *"As permissões no acesso padrão só serão solicitadas a pessoas com funções
> neste app."*

A configuração antiga (`2070997357158625`) pedia **quatro** permissões, e uma
delas nunca teve Advanced Access:

| Permissão pedida | Estado real |
|---|---|
| `business_management` | advanced, live |
| `whatsapp_business_management` | advanced, live |
| `whatsapp_business_messaging` | advanced, live |
| **`whatsapp_business_manage_events`** | **`REJECTED`, `access_level: none`** |

Quem a arrastava era o produto **"Conversions API for Business Messaging
(WhatsApp)"**, marcado naquela configuração — acrescentado junto com o trabalho
de conversões de 05/08. É exatamente o que a seção do build já mandava não
fazer: **mexa na configuração de Anúncios, nunca na do WhatsApp.**

**A Coexistência não tem App Review nem permissão própria.** A documentação
lista os requisitos e nenhum é submissão: cliente com WhatsApp Business app
2.24.17+, país suportado, ser Solution Partner ou Tech Provider, webhook
digerindo payloads, e Embedded Signup com session logging. Todos atendidos aqui.
`whatsapp_business_app_onboarding` **não aparece na lista de privilégios do
app** — nem aprovado, nem rejeitado, nem solicitável: é um `featureType` do
`extras`, não uma permissão.

#### A configuração nova, e por que ela é a antiga menos duas coisas

> **Superada em 2026-09-02 pela configuração v4 `28682610961323476`.** O texto
> abaixo descrevia a `4139155179710774` ("Embedded Signup Coex"), que ficou
> como rollback. O raciocínio da paridade continua valendo e é por isso que ele
> fica: ao criar configuração nova, mude **uma coisa de cada vez**, senão uma
> falha não distingue a causa.

`4139155179710774` ("Embedded Signup Coex"). A antiga ficou intacta como
rollback — ela tem 21 conexões atrás dela, e editá-la arrisca o fluxo que
desconecta o app do celular do cliente.

A nova difere em **exatamente dois pontos**: o produto *Conversions API for
Business Messaging* saiu, e a permissão `whatsapp_business_manage_events` saiu.
Todo o resto é espelho — as 7 tarefas avançadas (`manage`, `develop`,
`manage_templates`, `view_phone_assets`, `manage_phone_assets`,
`view_templates`, `messaging`), o token de usuário do sistema sem expiração e
o ativo Contas do WhatsApp.

**A paridade não é zelo — é o que torna o teste conclusivo.** Mudando mais que
isso, uma falha não distinguiria "a permissão sem Advanced Access era a causa"
de "faltou uma tarefa". A primeira tentativa de configuração nova tinha só
`view_phone_assets` e `messaging`, e teria quebrado calada:

| Tarefa que faltava | O que o CRM perde sem ela |
|---|---|
| `manage` | `POST /{waba}/subscribed_apps` — **é o que faz o webhook chegar** |
| `view_templates` | listar template: o modal, `BuscarCorpoDoTemplateService`, a cobrança |
| `manage_templates` | criar template pelo painel |
| `manage_phone_assets` | `/register` e `/smb_app_data` (o histórico da Coexistência) |

A de `manage` é a pior: a conexão salva, envia, e **nada chega** — a mesma
armadilha já anotada no Instagram, onde a inscrição no webhook é fatal de
propósito.

#### O valor mora em UM lugar, e não é o código

`REACT_APP_FACEBOOK_CONFIG_ID`, build arg do frontend, lido em
`WhatsAppModal/index.js:242`. **O backend não lê `FACEBOOK_CONFIG_ID` em lugar
nenhum** — a variável no stack file é espelho, não uso. Trocar de configuração
é um rebuild do frontend, sem uma linha de código alterada.

#### O paliativo, se algum dia isto reaparecer

Cada pessoa como **Testador** do app, e ela precisa **aceitar** o convite. Mas
o primeiro palpite passa a ser outro: **abra a configuração de login e procure
permissão sem Advanced Access na lista.** É o mesmo formato do `#100` do
Instagram em 07/08 — duas contas, mesmo app, mesmo código, minutos de
diferença, e a única variável era o papel da conta.

### O `/register` deixou de ser automático — por causa de uma DATA (2026-09-02)

> A seção anterior dizia que quem decide registrar é a Meta, pelo `event` do
> `sessionInfoVersion: "3"`: `FINISH` registra, coexistência não, na dúvida
> não. **A régua estava certa e foi aposentada mesmo assim.**

A Meta deprecia o **Embedded Signup v2 e v3 em 15/10/2026**, e o anúncio é
explícito: integrações que usam o featureType de coexistência **não são
migradas sozinhas**, e depois da data ele "will default to the standard
embedded signup flow".

Junte as duas coisas: o fluxo padrão passa a rodar para todo mundo, o evento
volta `FINISH` para todo mundo, e **cada conexão nova registraria o número —
derrubando o WhatsApp Business do celular do cliente, sem uma linha de erro.**
Numa loja que responde pelo aparelho (na Tupã são 11.681 respostas pelo celular
contra 15 pelo CRM) isso para o atendimento, e não tem desfazer.

Um automatismo que só é seguro enquanto o contrato de um terceiro não muda não
é seguro. Hoje:

| | |
|---|---|
| Embedded Signup | **nunca** registra |
| `POST /whatsapp/:id/register-cloud` | registra, só admin, com `confirmo: true` no corpo |

**O custo de tirar isso do automático foi ZERO**, e isso foi medido antes: as
23 conexões da base são todas coexistência, e nenhuma precisou de `/register`.

- **O corpo exige `confirmo: true`.** A tela já pergunta num diálogo, mas um
  `POST` sem corpo não pode bastar para um efeito irreversível — botão mal
  ligado, ou chamada repetida por engano, custa o atendimento de uma loja.
- **A falha SOBE, com a mensagem da Meta.** É o oposto do best-effort de antes:
  o registro era um passo escondido no meio do onboarding e agora é o único
  efeito do botão que a pessoa apertou. "Already registered", PIN errado e
  "número em outra WABA" pedem coisas diferentes de quem clicou.
- **Registrar desliga `officialCoexistence`.** Sem isso a tela seguiria
  oferecendo a importação do histórico do app — que a Meta recusa com #131000 —
  e o selo continuaria dizendo "Coexistência ativa" sobre um número que migrou.

#### O `event` continua sendo lido, mas a assimetria INVERTEU

Ele agora responde só "a conexão está em Coexistência?", e alimenta um campo
que não manda mais em nada destrutivo: se vale pedir o histórico do app e o que
o selo escreve. Por isso `ehCoexistencia` assume **sim** na dúvida — o oposto
da régua antiga.

Pedir o histórico de um número que não está no aparelho custa um `#131000` no
log; **não** pedir o de um número que está custa 180 dias de conversa, e a
janela da Meta é de 24 horas, sem segunda chance. Só o `FINISH` explícito diz
"este número não está no app do celular".

O v4 trouxe **cinco** eventos de conclusão, três deles novos — `FINISH`,
`FINISH_ONLY_WABA`, `FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING`,
`FINISH_OBO_MIGRATION`, `FINISH_GRANT_ONLY_API_ACCESS`. Uma régua do tipo
"tudo que não é coexistência é onboarding comum" perderia o histórico de um
cliente a cada nome novo que a Meta inventar.

**`FINISH_ONLY_WABA` conclui SEM número de telefone** (v3 em diante). O CRM não
tem o que fazer com uma conexão assim — ela não envia nem recebe —, então a
recusa diz exatamente isso, em vez do "dados incompletos" genérico que mandava
procurar defeito no navegador.

6 testes em `controllers/__tests__/EmbeddedSignupController.spec.ts` e 7 em
`WABAServices/__tests__/RegistrarNumeroNaNuvemService.spec.ts`.

### O cliente que troca de celular é DESCONECTADO, e nada avisava (2026-09-02)

`services/WABAServices/HandleAccountUpdate.ts`, field **`account_update`**.

Cliente em Coexistência que troca de aparelho ou reinstala o WhatsApp Business
tem o companion da Cloud API **offboarded pela Meta**, sozinho. A partir daí a
conexão não envia nem recebe nada — e no CRM ela continua `CONNECTED`, porque
o app não estava inscrito nesse field e **não havia uma linha de código lendo
`account_update` em lugar nenhum** (conferido: `grep` = 0). O sintoma chegava
como "conectou e não funciona", dias depois, longe da causa.

A Meta reconecta sozinha quando o cliente termina o cadastro no aparelho novo —
**mas só se o app estiver inscrito neste field**. Ou seja, a assinatura não é
diagnóstico: é o que faz a recuperação automática acontecer.

| evento | conexão |
|---|---|
| `ACCOUNT_OFFBOARDED` | `DISCONNECTED` |
| `ACCOUNT_RECONNECTED` | `CONNECTED` |
| qualquer outro | só log, **status intocado** |

- **Marcar `DISCONNECTED` é o que PARA os envios**, como a doc manda ("pause
  any pending Cloud API message sends... as they fail while reonboarding is in
  progress"). O `ActionsWebhookService` e o disparo de campanha do `queues.ts`
  já recusam agir fora de `CONNECTED` — os dois passam a respeitar isto de
  graça.
- **Evento desconhecido não mexe no status.** A Meta acrescenta evento novo sem
  avisar, e derrubar uma conexão viva por causa de um nome que ainda não
  conhecemos é o inverso do que este handler existe para fazer.
- **É o único handler que recebe o `entry.id` além do `value`**: o payload de
  offboard traz só a **WABA**, não o número.
- **Não achou pelo número, vale a WABA inteira.** Perder o evento é pior do que
  alcançar as duas conexões da mesma WABA: conexão marcada como desconectada se
  conserta com um clique, e um offboard não notado só aparece quando o lojista
  reclama.
- Falha de socket não desfaz a gravação — script de linha de comando não tem
  `getIO()`.

10 testes em `WABAServices/__tests__/HandleAccountUpdate.spec.ts`.

### Sem isto no painel da Meta, não funciona

1. ~~**Webhooks → WhatsApp Business Account**: assinar o field
   **`smb_message_echoes`**~~ — **feito**. Conferido pela MCP da Meta em
   2026-08-28: o tópico `whatsapp_business_account` está assinado em
   `messages`, `smb_message_echoes`, `history` e `smb_app_state_sync`,
   habilitado, apontando para `api2.destaqueseagora.com.br`.

   ~~**Falta o `account_update`**~~ — **feito em 2026-09-02**, conferido pela Graph: o field está na lista (v26.0), callback `https://api2.destaqueseagora.com.br/webhooks` ativa. Vale saber que o *test send* do painel **não** produziu linha no log; quem exercita o handler de verdade é o primeiro cliente que trocar de celular. Ele é o que avisa
   quando o cliente é offboarded, e o que **habilita a reconexão automática**.
   Acrescente pelo painel: um `POST /{app-id}/subscriptions` substitui a lista
   inteira, e sobrescrever `messages`/`smb_message_echoes` derrubaria o
   recebimento de todos os clientes.

1-b. **Facebook Login for Business → Settings → Client OAuth settings.**
   Medido em 2026-09-02: `js_sdk_host_domains` tem só
   `atende.destaqueseagora.com.br` e `localhost:3001`, e **"Valid OAuth
   redirect URIs" está VAZIO**. A doc é explícita: os IDs só voltam para a
   janela que abriu o fluxo se o domínio estiver **nos dois campos**. Navegador
   embutido (o do WhatsApp, do Instagram, no celular) cai no redirect e falha
   — o que se lê como "no computador funciona e no celular não".

1-c. **Criar uma configuração de login v4** — **TENTADO 3x E REVERTIDO em
   2026-09-02.** A config `28682610961323476` foi criada e deployada, e o popup
   passou a dar *"Sorry, something went wrong"* **antes de concluir**: zero
   linhas `[embedded-signup]` no backend, ou seja, nenhum `code` chegou a voltar
   — a falha é dentro do diálogo da Meta, não nossa. Rollback do frontend
   restaurou a `4139155179710774` e o erro sumiu, o que fecha o diagnóstico.

   **A imagem com a config v4 está guardada na VPS como
   `crm-destaquese-frontend:v4-28682610961323476`. NÃO a suba** enquanto a
   configuração não passar no **Embedded Signup Builder** do painel — foi
   exatamente esse teste que ficou de fora e custou um deploy revertido.

   Suspeitos, do mais barato ao mais caro: a config foi criada em **outro app**
   (a conta tem 15), ou sem a login variation **WhatsApp Embedded Signup**, ou
   sem nenhuma Business Messaging API selecionada — sem API selecionada ela não
   é v4, e `extras: { setup: {} }` não tem o que rodar.
 O `extras: { setup: {} }` que o
   frontend manda é o formato do v4, e no v4 é a CONFIGURAÇÃO que define o
   fluxo. Configuração antiga recebendo `extras` vazio roda o **fluxo padrão**
   — que migra o número para a nuvem. Depois de criar, trocar o
   `REACT_APP_FACEBOOK_CONFIG_ID` do build do frontend (passo 3 do deploy).
2. ~~Habilitar o fluxo de **Coexistência** na configuração do Embedded
   Signup~~ — **não existe esse interruptor.** O que existe é o oposto: uma
   permissão sem Advanced Access na configuração restringe o fluxo a quem tem
   papel no app. Ver a seção da configuração acima.
3. Pré-requisito do cliente: número ativo no app WhatsApp Business há
   **7+ dias** e app **2.24.17 ou maior**.

   > **Câmera deixou de ser pré-requisito.** Este item dizia "celular com
   > câmera (o fluxo pede leitura de QR Code)". A documentação de 21/05/2026
   > descreve o fluxo com **código de verificação**: o cliente recebe uma
   > mensagem, toca em "Conectar à Plataforma Business", confirma, e **cola o
   > código**. A versão do QR Code (31/10/2025) ainda está publicada em outra
   > página — se as duas divergirem de novo, vale a mais recente.

### Conectar DESVINCULA o WhatsApp Web — e isso é esperado (2026-09-02)

A pergunta chega como *"conectei a Coexistência e o WhatsApp saiu do
WhatsApp Web"*, e soa como o pior defeito possível. Não é: está na
documentação, seção *Linked devices*.

> *"Once a business customer onboards to Cloud API with an existing WhatsApp
> Business app account and number, **all companion apps will be unlinked** from
> the account, and the business can then **re-link** any supported companion
> apps."*

| | |
|---|---|
| App do **celular** | **não desloga** — é o ponto da Coexistência |
| **Dispositivos vinculados** (WhatsApp Web, tablet) | desvinculados **uma vez**, na conexão |
| Conserto | o cliente vincula de novo: Aparelhos conectados → Conectar aparelho |

São **quatro** companions no máximo, e a conexão do CRM ocupa um deles.

**Duas exceções que não são contornáveis, e a segunda é silenciosa:**

1. **WhatsApp para Windows e para WearOS não são suportados** em Coexistência.
   Quem usa o app de desktop do Windows tem de passar para o **WhatsApp Web no
   navegador**.
2. **Mensagem enviada de um companion não suportado NÃO dispara webhook** — ou
   seja, **não aparece no CRM**. E mensagem enviada pelo CRM, vista num
   companion desses, mostra texto de espaço reservado mandando abrir no
   aparelho principal.

A segunda é a que vira chamado: *"respondo no computador e não aparece no
CRM"* quase sempre é o app do **Windows** no lugar do WhatsApp Web. Vale
perguntar isso antes de investigar webhook.

O mesmo vale depois de uma reconexão automática (troca de aparelho): *"Other
companion devices (such as WhatsApp Web) aren't automatically re-linked"* — o
cliente vincula na mão de novo.

### Limites da Coexistência (da Meta, não contornáveis)

- Throughput fixo de **20 mensagens/s**.
- **Grupos não funcionam** na Cloud API.
- Listas de transmissão viram somente-leitura.
- Mensagens temporárias, "ver uma vez" e localização ao vivo ficam desabilitadas.

Sync de histórico (`history`) e de contatos (`smb_app_state_sync`) **não** está implementado — exige concluir a importação dentro de 24h do onboarding.

---

## Histórico do WhatsApp na conexão (2026-08-14)

Ao conectar um número por Coexistência, o CRM importa até **180 dias** de
conversa do app do celular. Conversa importada é **consultável**, não vira
atendimento.

`PedirDadosDoAppService` (chamado pelo `CreateWhatsAppService`) →
`POST /{phone-number-id}/smb_app_data` → a Meta devolve por webhook nos fields
`smb_app_state_sync` (contatos) e `history` (mensagens) →
`HandleHistorySync` + `GravarMensagemDoHistorico`.

### A janela de 24h é o que manda

**A Meta dá 24h a partir do onboarding, e o pedido é de uma vez só.** Passou,
o único caminho é offboard + Embedded Signup novo — que desvincula os
dispositivos do cliente e, como a conexão renasce com **id novo**, deixa os
tickets antigos órfãos (`Tickets.whatsappId` é `SET NULL`) e racha a conversa
do mesmo cliente em duas. Em 2026-08-14, 8 das 11 conexões já estavam fora da
janela — elas ficam sem histórico, e não há contorno.

Por isso o pedido sai **no ato da criação da conexão**, e não num botão que
alguém aperta depois.

`Whatsapps.historySyncStatus` guarda o que aconteceu (`nao_pedido`, `pedido`,
`recebido`, `recusado_pelo_cliente`, `expirado`, `falhou`). Existe porque "o
cliente não tem histórico" tem três causas diferentes e a resposta da API não
distingue nenhuma: ela só confirma que o pedido foi aceito, **não diz se o
cliente aprovou** o compartilhamento na tela do Embedded Signup.

### O que a Meta manda, e o que não manda

| | |
|---|---|
| Período | 180 dias, em 3 fases (0–1, 1–90, 90–180) |
| Grupos | **não vêm** |
| Mídia | só das mensagens dos **últimos 14 dias**; o resto vem como `media_placeholder` |
| Volume | um único webhook pode descrever **milhares** de mensagens |

### Sete decisões que não são preferência

1. **Contatos ANTES do histórico.** O `thread.id` é só um telefone, sem nome.
   Invertendo a ordem, seis meses de conversa entram com o número no lugar do
   nome — e não há segunda chance.
2. **Caminho de gravação próprio, não o `CreateMessageService`.** Ele emite um
   evento de socket **por mensagem**; com milhares, o painel de todos os
   atendentes recebe a enxurrada. Aqui sai **um** aviso por chunk.
3. **Nunca o `FindOrCreateTicketService`.** Ele reabre em `pending` todo ticket
   fechado que recebe mensagem — despejaria centenas de conversas antigas na
   aba Aguardando. Ticket existente é reaproveitado **sem tocar em status nem
   em `unreadMessages`**; sem ticket, nasce um `closed`. **Achar esse ticket
   existente tem três degraus, e não um** — ver a seção logo abaixo; até
   2026-08-24 tinha um só, e a promessa desta frase não se cumpria.
4. **`Messages.createdAt` é o do histórico.** O `ListMessagesService` ordena
   por `createdAt`: com a data de hoje, meio ano de conversa apareceria como
   se tivesse acontecido agora.
5. **Nunca `upsert`.** O histórico cobre os últimos dias, que já estão no
   banco; sobrescrever trocaria o `ack` e o `origin` de mensagem real pelo
   status histórico — um envio que falhou voltaria a parecer entregue. Id que
   já existe é **pulado**.
6. **`Tickets.importedHistory` fica FORA dos Relatórios e do Dashboard.** Os
   tickets nascem hoje e sem atendente; como "IA" na tela quer dizer
   `userId IS NULL`, todos seriam contados como atendidos pelo agente,
   corrompendo justamente a métrica pela qual a operação se mede. É também o
   que permite desfazer uma importação inteira.
7. **Sem o fallback de "a única conexão oficial"** que o webhook de mensagens
   tem. Lá ele existe por causa do botão "Testar" da Meta; aqui, cair na
   conexão errada gravaria seis meses de conversa de uma empresa dentro de
   outra, calado.

`ackOficial.ts` — a tradução de status para `ack` saiu do
`HandleOfficialWebhook` e virou compartilhada, porque o `history_context.status`
usa MAIÚSCULAS (`READ`, `PLAYED`, `ERROR`) e o webhook de status usa
minúsculas. Uma segunda escala repetiria o bug de 2026-08-07, que pintava de
verde mensagem recusada pela operadora.

Mídia sem arquivo aparece como **"Mídia não sincronizada do histórico"** em
`MessagesList` — inclusive na condição que decide renderizar mídia, senão a
mensagem apareceria completamente vazia.

### Achar o atendimento existente tem TRÊS degraus (2026-08-24)

`acharOuCriarTicket` procurava assim:

```ts
where: { contactId, companyId, whatsappId: whatsapp.id }   // um degrau só
```

O escopo por `whatsappId` **espelha o índice único** da tabela (abaixo), então
parecia certo. Só que **toda reconexão da Coexistência nasce com id novo**: os
atendimentos do contato apontam para o id que morreu, a busca não achava nada,
e a importação criava um **SEGUNDO** atendimento — quebrando a promessa do
item 3 acima. Como o `ListMessagesService` filtra por `ticketId`, quem abria a
conversa do cliente **não via** o histórico: ele estava num card `closed` ao
lado.

Medido na produção antes da correção: **168 contatos** com a conversa partida
na empresa 10 e 13 na 21 — estes últimos **legítimos**, porque lá o importado
está no Varejo e o real no Atacado (números diferentes).

A ordem dos degraus é do mais específico para o menos:

1. atendimento na **mesma conexão**;
2. senão, em outra conexão com o **mesmo `officialPhoneNumberId`** (id antigo);
3. senão, atendimento **órfão** (`whatsappId` nulo), e só onde a empresa tem
   **uma conexão só** — órfão não guarda por qual número passou, e o palpite
   errado juntaria Varejo e Atacado num ticket só.

Nos degraus 2 e 3 o atendimento é **adotado** (`whatsappId` = o de hoje), o que
também devolve a ele a capacidade de responder: ticket sem conexão não tem por
onde. A adoção é **`silent`** — a lista ordena por `updatedAt`, e mexer nele
faria milhares de conversas antigas pularem para o topo.

#### `Tickets` tem `UNIQUE (contactId, companyId, whatsappId)`

Um contato só pode ter **um** atendimento por conexão. É a razão de a busca
original ser escopada assim, e é o que torna a adoção segura: ela só é
alcançada depois de o degrau 1 não achar nada, ou seja, com a vaga
comprovadamente livre.

**Quem apaga e adota na mesma transação tem de apagar PRIMEIRO.** A ordem
inversa derrubou a primeira execução real do script de acerto, com violação de
índice — o destino e o ticket a ser removido disputavam a mesma vaga.

#### `importedHistory` NÃO serve para medir isto

`FindOrCreateTicketService` faz `importedHistory: false` quando chega mensagem
nova, então **o ticket criado pela importação deixa de parecer importado assim
que o cliente escreve**. Medir pares "importado × real" cega justamente os
casos ativos: depois de essa leva zerar na empresa 10, sobravam **126 contatos**
partidos que aquele filtro não enxergava. Meça por **`whatsappId`** (na conexão
× nulo), que não muda sozinho.

#### Mensagem importada não tem carimbo de inserção

`GravarMensagemDoHistorico` grava `createdAt` **e `updatedAt`** com a data
histórica, e o ticket nasce com `Ticket.create({ createdAt: primeiraMensagemEm
}, { silent: true })`. Linha inserida hoje parece de fevereiro, e **não há
carimbo de inserção em lugar nenhum**: `WHERE updatedAt::date = CURRENT_DATE
AND createdAt < CURRENT_DATE` devolve **0 por construção**. Essa consulta fez
concluir duas vezes que "o import não gravou nada" quando ele acabara de gravar
1.623 tickets e ~39 mil mensagens. Para medir, use `Tickets.importedHistory` e
a **faixa de ids** — eles são sequenciais e altos.

#### O acerto do passado

`scripts/fundirHistoricoDuplicado.ts`, com dois modos sobre a mesma mecânica:

```bash
node dist/scripts/fundirHistoricoDuplicado.js <companyId> \
  [--modo=importado|orfao] [--simular] [--marcar-importado] [--limite=N]
```

`--modo=importado` junta o ticket da importação ao real; `--modo=orfao` junta o
órfão ao atendimento que está na conexão viva. Rodado na empresa 10 em
2026-08-24: **289 conversas juntadas, 5.597 mensagens reposicionadas**, e os
**53 atendimentos abertos sem conexão** — que o atendente abria e não conseguia
responder — foram a zero. A empresa 21 foi pulada, com o motivo impresso par a
par.

- **A linha do tempo é repontada** (`UPDATE TicketEvents SET ticketId`). A FK é
  CASCADE: sem repontar, apagar a origem destruiria o registro de quem aceitou,
  transferiu e finalizou.
- **A coluna do Kanban é transferida** só quando o destino não tem nenhuma.
  Conferido: nos 126 pares não havia **um** caso de colunas diferentes dos dois
  lados, então não há "qual vence" a decidir.
- **`TicketTraking` fica em SET NULL de propósito.** Repontá-lo daria dois
  trakings no mesmo ticket, e o Dashboard junta as duas tabelas — o atendimento
  contaria em dobro.
- As demais etiquetas (IA Pausada, Lead Morno/Quente/Frio) ficam para trás: são
  estado que envelheceu num ticket parado, e o destino já carrega as dele.

36 testes em `services/WABAServices/__tests__/`.

### Sem isto no painel da Meta, nada chega

O app precisa assinar os fields **`history`** e **`smb_app_state_sync`** em
Webhooks → WhatsApp Business Account. **Acrescentando** — um
`POST /{app-id}/subscriptions` substitui a lista inteira, e sobrescrever
`messages`/`smb_message_echoes` derrubaria o recebimento de todos os clientes.

---

### O histórico importado NÃO abre a janela de 24h (2026-10-20)

`helpers/janelaDeConversa.entradaQueAbreJanela(ultimaEntrada,
conexaoCriadaEm)`: mensagem recebida **antes** de `Whatsapps.createdAt` não
conta como última entrada do cliente.

O histórico da Coexistência é gravado com a data ORIGINAL e `fromMe: false`.
Para a Meta, porém, a janela só abre com mensagem recebida pela Cloud API, e o
que o cliente mandou pelo app antes do onboarding não conta. Sem o corte, nas
**primeiras 24h de toda conexão nova** a tela dizia "janela aberta" e a Meta
recusava o texto com 131047.

Caso que revelou: **Rei do Celular (empresa 87)**, conexão 130 criada em
19/10 19:33 UTC com 68.284 mensagens importadas. Dez recusas em três
atendimentos (Mi Cell, Sucell, Carol) cuja última mensagem foi pelo app 5 a 18
horas antes. A prova: a Carol escreveu às 12:05 e o envio seguinte saiu e foi
lido.

- **Vale para quem pega o MAX das recebidas**: se há entrada depois da
  conexão, ela é o MAX e passa; se o MAX é anterior, nenhuma passa. Por isso o
  corte é feito em JS depois da consulta, sem mudar o SQL do lote.
- Aplicado em todos os pontos que calculam a base: `ultimaEntradaDoTicket`
  (cobrança, prévia, envio da O.S.), `DispararPassoDoFunilService`,
  `ShowTicketFromUUIDService`, `ListTicketsService`, `PainelAoVivoService` (os
  includes de `Whatsapp` ganharam `createdAt`) e o SQL de
  `filtroDeJanela`. O frontend não mudou: ele só lê o `lastInboundAt` do
  servidor e as mensagens novas pelo socket, que são ao vivo.
- **É conservador numa RECONEXÃO**: conexão recriada nasce com outro
  `createdAt`, e nas primeiras 24h a janela pode aparecer fechada mesmo que a
  Meta ainda aceitasse texto. O custo é um template a mais, nunca uma
  mensagem recusada.
- Sem data da conexão (ticket órfão), a entrada vale como veio.

5 testes em `helpers/__tests__/entradaQueAbreJanela.spec.ts`.

## Importar conversa de OUTRO CRM, por CSV (2026-08-18)

```bash
node dist/scripts/importarConversasDeCsv.js <arquivo.csv> <companyId> <whatsappId> \
  [--corte=<ISO>] [--simular] [--sem-midia] [--lote=N] [--paralelo=N]
```

Traz para o painel o histórico que o cliente tinha no sistema anterior. Colunas
do CSV: `number, ticket_id, createdAt, ack, fromMe, body, mediaType, mediaUrl,
messageId, originalName`.

As **regras** moram em `helpers/backupDeConversas.ts` (29 testes); o script tem
só o que fala com banco e rede. Ele não passa pelo `CreateMessageService` (um
socket por mensagem, e são centenas de milhares) nem pelo
`FindOrCreateTicketService` (reabre em `pending` todo ticket fechado) — pelos
mesmos motivos já escritos na seção do histórico da Coexistência.

### Confira o FORMATO DOS IDS antes de escolher como evitar duplicata

> Corrigido em 2026-08-18, depois de errar. Esta seção afirmava que "os ids não
> colidem entre sistemas diferentes". **Colidem** — e a afirmação custou 4.120
> mensagens.

A conclusão errada veio de uma amostra ruim: as primeiras linhas do arquivo são
de fevereiro, da época em que o cliente ainda usava Baileys
(`3AE6732BDD5C9FEA970B`), e a produção usa `wamid.HBgN...`. Parecia óbvio que
eram universos separados. Contado depois, no arquivo inteiro:

| Formato do id | Quantos | Período |
|---|---|---|
| **`wamid.*` (Cloud API)** | **400.159** | 24/02 a 15/08 |
| estilo Baileys | 25.362 | 21/02 a 14/08 |
| sem id no backup (sintético) | 3.579 | 21/02 a 14/08 |

**93% do backup usa o MESMO id da produção**, porque o cliente migrou para a
Cloud API no meio do período. Ou seja, a chave primária protegia contra
duplicata o tempo todo, e o `ON CONFLICT DO NOTHING` teria bastado para quase
tudo.

Conferir leva um comando:

```bash
grep -o '"wamid[^"]*"' arquivo.csv | wc -l   # contra o total de linhas
```

### `--corte` descarta às cegas. Prefira `--conferir-desde`

`--corte` recebe o instante da primeira mensagem que este CRM já tem e **joga
fora tudo dali para a frente**, supondo que os dois sistemas gravaram a mesma
coisa. Foi o que se fez aqui, e não gravaram. Na janela de 12 a 15/08:

| | |
|---|---|
| CRM antigo (o arquivo) | 6.434 mensagens |
| Este CRM já tinha | 2.497 |
| **Descartadas por engano** | **4.120** (355 contatos) |

Eram agendamentos, endereço da loja, áudios — conversa que não existia em lugar
nenhum. Recuperadas depois com `--conferir-desde`: **3.916 entraram**, e as
outras 183 já estavam lá com o id idêntico, barradas pela chave primária.

**As duas defesas se complementam, e é por isso que valem as duas juntas:** a
chave primária pega o que tem o mesmo id (183 aqui), e a conferência por
conteúdo pega o que é a mesma mensagem gravada com ids diferentes (2.314).
Nenhuma das duas sozinha teria evitado duplicata na tela — conferido depois da
carga: **zero pares duplicados**.

`--corte` continua existindo para o caso em que se quer mesmo cortar (um
período que não interessa), não como defesa contra duplicata.

Para isso existe `--conferir-desde`: a partir daquele instante o script procura
cada mensagem do arquivo entre as que já estão no banco — por **contato,
direção, texto e se é texto ou mídia**, com 3 minutos de tolerância — e só
insere o que não achou. Cada mensagem do banco casa com **no máximo uma** do
arquivo: sem isso, dez "ok" seguidos do mesmo contato casariam todos com o
mesmo "ok" já gravado e nove entrariam duplicados.

`corpoParaComparar` tira a assinatura do atendente antes de comparar — o CRM
antigo a escrevia dentro do corpo e este não, então a MESMA mensagem tem textos
diferentes nos dois lados e nada casaria. O tipo é reduzido a **texto ou
mídia** (`ehMensagemDeTexto`), porque o `mediaType` exato não sobrevive à
comparação: a mesma foto é `image` de um lado e pode ser `media_placeholder` do
outro.

Uso combinado, para tratar só a janela:

```bash
node dist/scripts/importarConversasDeCsv.js <csv> <empresa> <conexao> \
  --desde=<instante> --conferir-desde=<instante>
```

### `--formato=agente`: o histórico do agente de IA (Supabase)

O mesmo importador lê o export da tabela do agente
(`id, telefone, role, content, datahora, cliente_id`), traduzido por
`lerCsvDoAgente`. Serve quando as respostas da IA não foram parar no CRM —
foi o caso do Igor - IBTECH, em que **o CRM tinha 5.068 recebidas e 2
enviadas** porque o agente entregava por outro provedor.

O que esse arquivo **não** tem, e por isso não se inventa: id de mensagem
(entra o determinístico), mídia (é só texto) e `ack`. Enviada entra como
**2 ("enviada")**, não 3: sabe-se que o agente mandou, não que a operadora
entregou.

O que ele tem de melhor que o CSV do CRM é a **autoria**: `role: assistant`
vira `origin: "ai"`, e a conversa ganha o selo do robô. `LinhaDoBackup.origem`
existe para isso — autoria que a ORIGEM conhece vence a adivinhação pelo corpo.

**A data do Postgres não é ISO.** Ela sai como `2026-08-12 00:05:23.985643+00`,
e o `+00` sozinho faz `Date.parse` devolver `NaN`. Como toda comparação com
`NaN` é falsa, a primeira conferência deste arquivo contra a produção deu
**zero em comum** — os dois lados certos, e só a data ilegível, sem erro em
lugar nenhum. `dataDoAgente` normaliza, e data que não dá para ler vira vazio,
nunca a data de hoje.

### A fase D compara com TUDO que está no banco, importado ou não

`--conferir-desde` filtrava por `importedHistory: false`, e isso estava errado:
o trecho que uma importação anterior trouxe ficava invisível para a conferência,
e entraria de novo. Passou despercebido na primeira vez porque naquele momento
não havia histórico importado naquele período — exatamente o tipo de erro que
só aparece na segunda importação.

### `Messages.importedHistory`, e por que `Tickets.importedHistory` não bastava

A marca do ticket cobre o atendimento que a importação **cria**. Ela não alcança
o caso em que a conversa antiga é **anexada a um atendimento real** — e é aí que
a métrica quebra: `ReportService/messageTimes` mede o tempo até a 1ª resposta
com `min("createdAt")` sobre as mensagens do ticket. Anexando fevereiro a um
ticket criado em agosto, o par primeira-do-cliente → primeira-resposta passa a
ser o de fevereiro, carimbado em agosto. Não fica vazio nem dá erro: fica
**errado**.

Medido antes de importar: **6.304 dos 6.508** atendimentos da empresa 9
receberiam conversa anterior — praticamente todo o Relatório daquela empresa. A
CTE agora tem `WHERE NOT m."importedHistory"`, num lugar só, que Dashboard e
Relatórios compartilham.

É também o que torna a importação **desfazível**:

```sql
DELETE FROM "Messages" WHERE "companyId" = <id> AND "importedHistory";
DELETE FROM "Tickets"  WHERE "companyId" = <id> AND "importedHistory";
```

### Atendimento existente é REAPROVEITADO, e nada nele é tocado

A conversa antiga entra no atendimento atual do contato, para o painel mostrar a
história contínua — `ListMessagesService` filtra por `ticketId`, então essa é a
única forma. Status, `unreadMessages`, `lastMessage` e **`updatedAt`** ficam
como estavam: a lista de atendimentos ordena por `updatedAt`, e mexer nele
faria milhares de tickets antigos pularem para o topo. Contato sem ticket ganha
um `closed` com `importedHistory: true`.

### O 9º dígito é a ÚNICA via de contato duplicado aqui

O índice único de `Contacts` é `(number, companyId)`, então `559233008264` e
`5592933008264` — a mesma pessoa — passam os dois: viram dois contatos e a
conversa racha em duas. É o defeito que obrigou a mesclar 43 pares à mão em
2026-07-17.

`agruparPorIdentidade` junta as duas grafias numa identidade só **antes** de
procurar contato, e a busca no banco pergunta por **todas as grafias**
(`grafiasPossiveis`) — perguntar só pela do arquivo não acha o contato gravado
na outra, e cria um segundo. A regra do 9º dígito não é reescrita: vem de
`helpers/numeroBrasileiro`, a mesma que o `CreateOrUpdateContactService` usa.

> Ela foi **extraída** de `FindContactByNumber` para um arquivo próprio, porque
> aquele importa os models `Contact` e `Ticket` — quem só precisa da regra
> carregaria o Sequelize inteiro. `FindContactByNumber` a reexporta, então os
> cinco arquivos que já a importavam de lá não mudaram.

Medido no backup do Igor - IBTECH: **19 grafias fundidas** dentro do próprio
arquivo (15.904 números → 15.885 identidades), e mais 6 números que só casam
com um contato existente pela variante.

A grafia canônica é a **sem o 9**, e a lista é ordenada antes de agrupar para o
resultado não depender da ordem do arquivo. Não é gosto: 6.396 dos 6.509
contatos daquela empresa já estão gravados assim.

### Oito decisões que não são preferência

1. **A falha do `ack` é `-1` lá e `0` aqui.** O resto da escala é igual (as duas
   descendem do Baileys). Errar isso pinta de entregue mensagem que a operadora
   recusou — o bug de 2026-08-07, de novo.
2. **Grupo é descartado.** O jid vem como `<numero>-<timestamp>`, às vezes com
   `__deleted__<id>` colado pelo CRM de origem. Grupo não existe na Cloud API:
   importar cria contato inalcançável a partir de identificador corrompido.
3. **Mensagem sem `messageId` ganha id determinístico** (hash de empresa,
   ticket, data e corpo). Com `uuid`, cada rodada gravaria todas de novo e
   reimportar duplicaria justamente as linhas mais frágeis.
4. **O corpo NÃO é limpado.** O CRM de origem escrevia a assinatura do atendente
   no começo (`*Gabriel Batista*:` e o texto na linha seguinte) — é a única
   autoria que o arquivo tem. Essas mensagens recebem `origin: "user"`, que o
   selo lê como "respondida por uma pessoa, pelo CRM". **Sem `userId`:** nenhum
   daqueles nomes é usuário deste CRM, e vincular apontaria para a pessoa
   errada.
5. **Mídia que não veio vira `media_placeholder`**, o mesmo que a Coexistência
   já usa — nunca balão vazio, que lê como defeito.
6. **O arquivo vai para a RAIZ de `public/`**, com o hash da URL no nome. O nome
   de origem se repete entre pastas do storage antigo, e sem o hash um arquivo
   sobrescreveria o outro: a imagem de uma conversa apareceria dentro de outra.
7. **A fase de download é retomável**: arquivo que já está no disco não é
   buscado de novo. São gigabytes, e uma queda no meio não pode custar tudo.
8. **As duas grafias do 9º dígito viram um contato só** — ver a seção acima.

### O que o backup do Igor - IBTECH ensinou sobre esses arquivos

Medido em 2026-08-18 (439.259 linhas, 2026-02-21 a 2026-08-15):

| | |
|---|---|
| Importadas | 426.257 |
| Contatos | 15.904 (6.304 já existiam) |
| Mídia baixada | 27.284 arquivos, ~11,3 GB |
| Descartadas: corte / grupo / inválido | 6.434 / 6.553 / 15 |

- **A mídia estava num bucket de TERCEIRO** (Oracle Object Storage do CRM
  antigo), público e ainda vivo. Baixar não foi capricho: no dia em que o
  cliente parar de pagar aquele sistema, some tudo, e não há de onde recuperar.
- **7.744 dos 9.613 "vídeos" eram `text/html`** — páginas de erro que o CRM de
  origem salvou batizando o arquivo pelo `content-type`, com extensão
  `.html-charsetutf-8`. `ehArquivoDeErro` os reconhece e nem tenta baixar;
  baixá-los encheria a conversa de balões de vídeo que não tocam.
- **O `body` contém quebra de linha.** Ler o CSV por linha partiria 51 mil
  mensagens no meio. E a decodificação precisa do `StringDecoder`: um acento em
  cima da fronteira do buffer vira `?`, defeito que só aparece **depois** do
  primeiro megabyte.
- **O backup não traz o nome do contato.** Os novos entram com o número; uma
  segunda passada preenche depois, casando por número, sem refazer nada.

### O storage da origem SEGURA a conexão depois de alguns milhares

Aconteceu na primeira rodada real: passados **~18 mil arquivos**, o Oracle
Object Storage passou a **aceitar a conexão e não responder nada**. As vias
ficaram penduradas, o processo seguia vivo, e nada mais era baixado — travamento
sem erro, o formato mais caro de todos, porque não acusa em log nenhum.

**A causa foi confiar no `timeout` do socket do Node.** `https.get(url, {
timeout })` não disparou o evento nessa situação. Hoje o relógio é nosso e é
**rearmado a cada pedaço que chega** (`SEM_RESPOSTA_MS`, 30s de inatividade), o
request é destruído ao desistir, e há 3 tentativas com espera crescente.

- **Inatividade, e não prazo total.** Um vídeo de 30 MB numa hora ruim é lento
  sem estar travado; um teto absoluto mataria justo os arquivos maiores.
- **4xx não é retentado** (menos 408 e 429): é a origem dizendo que o arquivo
  não está mais lá. O relatório separa `apagados na origem` de `falharam` — as
  duas coisas parecem iguais na tela e pedem reações opostas.
- **Perder o processo não custa o download.** Arquivo já no disco é pulado, e
  foi só por isso que a queda custou minutos em vez de 9 GB.
- O paralelismo caiu de 8 para 6 vias.

**Se travar de novo:** mate o processo e rode o mesmo comando outra vez. Ao
matar, use `pkill -f "[i]mportarConversasDeCsv"` — sem o colchete o padrão casa
com a própria linha do shell que você está usando e derruba a sessão junto.

---

## Relatórios (2026-07-30)

> **Leads qualificados (2026-11-14, Fábio).** O agente (repo do agente, `scripts/resultado/etiquetar.mjs`, toda
> madrugada) põe a etiqueta comum **`QUALIFICADO`** em cada lead novo que quer serviço ou produto; fornecedor,
> amigo e pós-venda ficam sem. O funil de coorte (`ReportService/funilDoPeriodo.ts`) ganhou `qualified`,
> `qualifiedScheduled`, `qualifiedWalkIn`, `qualifiedWon` e as taxas `qualifiedRate` (÷ chegaram),
> `qualifiedScheduledRate` e `qualifiedWonRate` (÷ qualificados), que saem sozinhas em `resumo.funnel` da
> API (`/api/reports/summary`) e no cartão **"Leads qualificados"** do resumo (`Reports/Summary.js`; só aparece
> quando há lead etiquetado no período). A condição é **nome EXATO em maiúsculas e `kanban = 0`** de propósito:
> três empresas têm COLUNA "Qualificado" no Kanban, que não é isto — não trocar por `lower()`. A etiqueta existe
> desde 28/10/2026 (retroativo); período anterior a isso mostra zero qualificados e o cartão some.

Tela `/reports` — lista de **atendimentos** (tickets) com filtro por período,
etiqueta, fila, atendente, conexão e situação, mais um resumo no topo.
Sidebar: item "Relatórios" logo abaixo do Dashboard.

- Backend: `GET /reports/tickets` → `ReportController.tickets` →
  `services/ReportService/TicketsReportService.ts`. **Admin apenas**, mesma
  régua do Dashboard (`dashboard:view` nas regras do frontend); quem não é
  admin leva 403 `ERR_NO_PERMISSION`.
- O período corta pelo `Ticket.createdAt` (abertura do atendimento).
- Filtro de etiquetas tem dois modos: **qualquer uma** (`tagMode=any`) e
  **todas** (`tagMode=all`, `HAVING COUNT(DISTINCT tagId) = N`). O modo aparece
  na tela porque o número muda muito entre um e outro.
- Três gráficos (recharts): atendimentos por dia separando IA de humano,
  atendimentos por etiqueta (10 maiores, e o subtítulo diz quantas ficaram de
  fora) e a mediana do tempo de resposta por dia.

### O tempo NÃO sai do TicketTraking — sai da mensagem

> Vale para o **Dashboard também** (2026-07-30). A conta mora em
> `services/ReportService/messageTimes.ts` e as duas telas a importam — duas
> implementações da mesma métrica divergem, e o sistema mostrando tempos médios
> diferentes em duas telas é pior do que ter uma tela só.

Quem atende nesta operação é um agente de IA. O ticket vira `open` **sem
atendente** e quase nunca é fechado. Conferido na base de produção em
2026-07-30, empresa 3, 392 atendimentos:

| | |
|---|---|
| trakings com `queuedAt` | **2** de 408 → espera sempre vazia |
| trakings com `finishedAt` | **14** → "duração" descrevia 3% dos casos |
| tickets sem atendente humano | **360** de 392 (92%) |
| abertos x fechados | 355 x 5 |

Por isso a métrica principal é **tempo até a 1ª resposta**: da primeira
mensagem do cliente até a primeira `fromMe`. Existe em **254** dos 392 e mede
exatamente o que a IA faz.

**Mediana, não média.** Um único caso de 11 dias levava a média para 4h46
enquanto a mediana real era 12 min. Os cartões de tempo mostram o tamanho da
amostra ao lado do número — uma mediana sobre 5 casos e uma sobre 254 não valem
a mesma coisa.

**"IA" na tela quer dizer `userId IS NULL`.** O banco não registra quem
respondeu; o critério é não ter atendente humano. Cartão, gráfico e coluna
usam o mesmo, para os três não se contradizerem.

### Quatro armadilhas desta consulta

1. **O filtro tem UMA implementação** (`buildWhere`, SQL cru), usada pela
   listagem paginada (via `literal`, dentro do Sequelize) e pela consulta de
   agregados. Duas implementações divergem, e um resumo que não bate com a
   lista embaixo dele é pior do que não ter resumo.
2. **As chaves estrangeiras precisam estar no `attributes` do `Ticket.findAll`.**
   Com `limit` + o include de etiquetas (belongsToMany), o Sequelize pagina numa
   subconsulta e junta por fora; o que não estiver selecionado some da
   subconsulta e o JOIN estoura com _column Ticket.contactId does not exist_.
3. **Os ids, datas e status entram em SQL cru** — passam por `toIds()`,
   `isDate()` e uma lista fixa de status. Não remova nenhum dos três.
4. **Não arredonde os minutos para inteiro no backend.** A mediana de resposta
   da IA fica em torno de 0,4 min (26 s) nos dias bons; inteiro transformaria o
   melhor resultado da operação em "0m". `toMinutes` guarda duas casas e
   `helpers/reports.formatDuration` decide entre "26s", "12m" e "2h 15m".
   Pelo mesmo motivo, `AVG`/`percentile_cont` que voltam NULL viram `null` e
   não `0` — `Number(null)` é 0, e "sem dado" viraria um número errado.

Sem exportação (Excel/PDF) por decisão de 2026-07-30: a tela é para consulta.
`xlsx` já está no `package.json` do frontend se isso mudar.

A página rola inteira (`scrollArea`), diferente das outras telas de listagem
onde só a tabela rola: com filtros, resumo e três gráficos acima dela, uma
tabela de altura fixa sobraria uns poucos pixels. O `MainContainer` não foi
tocado.

### A tabela tem PÁGINAS, e a página 2 não paga o resumo (2026-09-04)

A lista de atendimentos no fim da tela rolava infinito, acumulando
(`[...prev, ...data.tickets]`). Passou a ter páginas, com o rodapé dizendo
**"1–30 de 1.940 atendimentos"** e um seletor de **30 / 50 / 100** — o mesmo
vocabulário da tela de Estoque, que fez a troca em 19/08.

**O motivo de não ser só trocar o rodapé:** medido na produção em 2026-09-04,
na IBTECH em agosto (1.940 atendimentos), a resposta levava **2,4 s em
qualquer página** — porque o serviço recalculava resumo e gráficos toda vez.
Com rolagem infinita isso passava despercebido (a pessoa rola); com páginas ela
clica e espera.

Resumo e gráficos descrevem o **período**, não a página: virar a página não
muda um número deles. A partir da segunda o serviço os devolve **nulos**, e a
tela preserva os que já tem — apagá-los faria o topo piscar em branco a cada
clique.

- **O total continua vindo do servidor**, de um `Ticket.count` sobre o MESMO
  `where` da listagem. A CTE `filtered` do resumo é literalmente
  `FROM "Tickets" AS "Ticket" WHERE ${where}`, com o mesmo alias — os dois
  números são o mesmo por construção, e há teste que trava isso. Divergindo, o
  rodapé diria "de 1.940" numa lista de outro tamanho.
- **`pageSize` tem teto de 100** e o servidor devolve o que VALEU: pedindo
  999999 e recebendo 100, anunciar 999999 seria mentir sobre o que está na
  tela.
- **O fim da faixa usa `rows.length`, não `pageSize`.** A última página quase
  nunca está cheia, e "1.921–1.950 de 1.940" faz desconfiar do relatório
  inteiro.
- **Trocar de página rola de volta ao topo.** Quem clicou em "próxima" está no
  rodapé; sem isso continuaria lá, olhando as últimas linhas da página nova, e
  concluiria que o clique não fez nada.
- **Mudar o tamanho volta para a página 1**: a linha 47 de 30 em 30 não é a
  mesma de 100 em 100.
- **O rodapé não some enquanto carrega** — um rodapé que pisca a cada clique
  faz o botão fugir do dedo.

6 testes em `TicketsReportService.sql.spec.ts`.

### Celular ou CRM: onde a equipe responde (2026-08-19)

Dois cartões (**Respostas pelo celular** e **Respostas pelo CRM**), um gráfico
diário, uma tabela por atendente, a coluna **Respondido por** e o filtro
**Onde respondeu**. Tudo dentro de `/reports`, respeitando os filtros que já
existiam. Regras em `services/ReportService/canalDeResposta.ts`.

**O dado já existia desde 2026-08-07** — `Messages.origin`, `user` para quem
digitou no painel e `phone` para o eco da Coexistência. O que faltava era ler.
Medido no dia, nas respostas dos 30 dias anteriores:

| Empresa | Celular | CRM |
|---|---|---|
| Tupa - Distribuidora | 11.681 | 15 |
| Maycon - Loja Conectados | 5.409 | 174 |
| Vini - MacPhone | 5.037 | 220 |
| Raphael - RaphaTech | 4.759 | 376 |
| Alex Cell, Heisentech, Referência Cell, Ótica Ipês | 9.020 | **0** |

#### Não dá para dizer QUEM respondeu pelo celular

Das 41.210 respostas de celular daquele recorte, **zero** têm `userId`: o eco
não traz identidade — quem fala é o número. E só 566 dos 4.357 atendimentos
tocados pelo aparelho têm dono no CRM (13%), sendo que o dono é quem assumiu no
painel, não necessariamente quem pegou o celular.

Por isso a quebra por pessoa existe **só do lado CRM**, e o painel escreve o
porquê embaixo do gráfico. Creditar o celular ao dono do ticket cobriria 13%
dos casos e apontaria o nome errado nos outros — relatório que aponta a pessoa
errada é pior do que relatório que não aponta nome nenhum.

#### A guarda que impede o gráfico de mentir

`GravarMensagemDoHistorico` grava os 180 dias da Coexistência com
`origin: "phone"` e **não** marca `Messages.importedHistory`. Conferido:
**34.958** dessas mensagens estão penduradas em atendimentos REAIS com data
anterior à abertura do ticket — 11.052 só em julho. Contadas como resposta,
meses de conversa do aparelho entrariam num atendimento aberto ontem.

`GUARDA_DE_ENVIO` tem três condições, e a terceira é a que importa:
**`m."createdAt" >= t."createdAt"` — mensagem anterior à abertura do próprio
ticket é história anexada, não atendimento.** Ela vale sem depender do filtro
de datas da tela. É a mesma armadilha que `messageTimes` documenta, com a
diferença de que lá o filtro por `importedHistory` resolve e aqui não resolve:
a coluna está `false`.

#### "Fora do CRM" existe porque sem ela a tela mentia na maior empresa

Na IBTECH, dos 1.235 atendimentos abertos em agosto, **1.231 têm resposta** — e
só **49** foram respondidos por aqui; o resto veio da importação do export do
agente. Sem essa classe, a tela diria "1.186 sem resposta" para conversas que o
cliente respondeu, e o gestor iria atrás de um problema que não existe. Com
ela: 1.182 "Fora do CRM" e **4** de fato sem resposta.

A resposta importada é contada à parte e **não entra em percentual nenhum** —
senão uma importação antiga mexeria no número do mês.

#### Detalhes que não são preferência

- **A classificação tem UMA implementação** (`CLASSE_SQL`), usada pelo resumo,
  pela coluna da tabela e — via `condicaoDeCanal`, sobre a mesma guarda — pelo
  filtro. Conferido contra a produção: o filtro "só pelo celular" devolve 117
  na Tupã, exatamente o que o cartão mostra.
- **`both` é decidido antes de `phone` e `crm`.** Invertendo, quem começou no
  aparelho e terminou no painel contaria como celular, e a adoção do CRM
  ficaria pessimista justo nos casos que provam que ele está em uso.
- **O denominador dos cartões é o total de respostas HUMANAS**, não o de todas
  as mensagens: a IA responde em quase todo atendimento e faria os dois lados
  parecerem um detalhe ao mesmo tempo. As respostas sem autoria ficam fora do
  denominador e são anunciadas à parte, senão os dois percentuais somariam
  menos de 100% sem a tela explicar por quê.
- **O número grande é de MENSAGENS, e o de atendimentos vai na dica.** Uma
  conversa resolvida em 40 respostas pelo celular e outra em 1 pelo painel
  contam igual por atendimento e muito diferente por mensagem — e é o
  trabalho, não a conversa, que se quer ver migrar para o CRM.
- **O gráfico diário corta pelo dia da RESPOSTA**, não pelo da abertura: a
  pergunta é "quando a equipe usou o painel".
- **A métrica só vale a partir de 08/08/2026.** Antes disso a coluna não
  existia; a cobertura (`msgUnknown`) vai escrita no subtítulo do gráfico, como
  no de motivos de finalização.
- **A coluna "1ª resposta" da tabela ganhou o `NOT importedHistory` que o
  cartão já tinha.** Ela estava sem, e por isso divergia do resumo nas empresas
  com histórico importado.
- Custo medido: 615 ms na IBTECH (446 mil mensagens), 320 ms na RaphaTech.

36 testes em `services/ReportService/__tests__/`.

---

### A origem no tempo: por dia, queda e quem voltou (2026-10-20)

`services/ReportService/origemNoTempo.ts`. O total do período escondia a
parada: na IBTECH, "89 vieram da Meta" de 01 a 20/10 com 95 dos 100 leads
entrando até o dia 6 (os anúncios de WhatsApp pararam em 07/10).

- **Gráfico "Leads por origem, por dia"** (`charts.dailyOrigin`): Meta, Google,
  outras e sem origem, sobre `filtered` + a CTE `origem` (a régua do cartão).
- **Aviso de queda no topo** (`summary.lastLeadByPlatform`, `dropped`): a última
  semana trouxe menos de 1/4 da média semanal das 4 anteriores, com média ≥ 10.
  É da EMPRESA inteira, não do período. "Dias sem lead" não serve: a Meta da
  IBTECH tinha lead de hoje e 4 na semana contra 34 de média. Conta pela data
  de ABERTURA do ticket e pela `PLATAFORMA_SQL` — por `TicketOrigins.createdAt`
  entravam as gravações em lote de regra (1.959 numa semana) e as frases de
  abertura dos anúncios da Meta, que também estão cadastradas como regra.
- **Clientes antigos que voltaram por anúncio** (`summary.returningByPlatform`,
  na dica de "Vieram de campanha"): ticket aberto ANTES do período com
  referral/origem gravado DENTRO dele. O número do cartão corta por abertura e
  os deixa de fora (11 da Meta na IBTECH em 01–20/10).

O relatório da IBTECH de 20 dias leva ~11 s, igual antes desta mudança.

### Origem do lead × motivo do fechamento (2026-08-28)

Cartão **Fecharam, vindos de campanha**, gráfico **Motivo do fechamento, por
origem** e tabela **Fechamento por campanha**. Regras em
`services/ReportService/fechamentoPorOrigem.ts`.

As duas metades já existiam separadas desde 19/08 — a plataforma de origem no
resumo, o motivo de finalização num gráfico próprio — e **nenhuma das duas
responde a pergunta que traz alguém aqui: em qual anúncio pôr mais dinheiro.**
Volume de lead não responde (o canal que traz mais gente pode ser o que menos
fecha) e motivo sozinho não sabe de onde o lead veio.

### O CRM não sabia o que é "fechou", e essa era a peça que faltava

A lista de motivos é livre por empresa — "Aparelho retirado" numa assistência,
"Comprou" numa operação de vendas —, então não há como adivinhar qual deles quer
dizer que o lead virou cliente. Sem isso dá para mostrar a repartição e mais
nada: não existe taxa, porque ninguém sabe o que dividir por quê.

`TicketCloseReasons.outcome` (`ganho` | `perda` | `neutro`), com um seletor na
coluna **Resultado** de Configurações › Motivos de finalização.

**Nasce `neutro` em todas as linhas, e o padrão é o ponto.** Os 29 motivos já
cadastrados vieram de antes da coluna; marcá-los `perda` faria toda empresa abrir
o relatório com **0% de fechamento** — um número errado com cara de medição — e
`ganho` faria 100%. Neutro é o que diz "ninguém classificou ainda", e é ele que
faz a tela PEDIR a classificação em vez de exibir um percentual inventado.

#### `neutro` existe para SAIR do denominador, e não é indecisão

Esta é a decisão que separa uma taxa útil de uma taxa que engana. O denominador
é `ganho + perda`; o neutro fica de fora.

"7 - Pós-venda / Garantia", "10 - Garantia JBL" e "Contato duplicado" **não são
oportunidades de venda que se perderam** — são atendimentos que nunca foram
lead. Contá-los como perda afundaria a taxa de uma campanha que está indo bem, e
o lojista cortaria verba do anúncio errado: exatamente a decisão que este número
existe para informar. Medido na produção com a classificação real da IBTECH: 25
atendimentos saem do denominador por essa regra, e sem ela a Meta cairia de
17,4% para 15,6%.

### Os números que motivaram, medidos ANTES de escrever (2026-08-28)

| plataforma | leads | fechados | com motivo |
|---|---|---|---|
| meta | 1.373 | 863 | 201 |
| google | 621 | 606 | 54 |

E o cruzamento, classificando os motivos da IBTECH como o admin faria:

| | leads | classificados | ganhos | **taxa** |
|---|---|---|---|---|
| Meta | 508 | 167 | 29 | **17,4%** |
| Google | 134 | 40 | 7 | **17,5%** |

No histórico completo a diferença é maior — Google 20,8% contra Meta 16,9%. **O
Google traz um terço do volume e converte igual ou melhor**, que é o tipo de
conclusão que nenhum dos dois gráficos antigos mostrava.

**Só a empresa 9 (IBTECH) tem as duas pontas hoje.** Outras nove têm origem
detectada e **zero** motivo registrado, porque não usam a lista de finalização —
para elas a tela pede a classificação e não mostra taxa nenhuma. Vale saber
antes de estranhar que o cartão nasce vazio em quase toda parte.

### A cobertura vai colada, porque sem ela a taxa mente

Só **201 dos 863** atendimentos fechados vindos da Meta têm motivo registrado
(23%); no Google são 54 de 606 (8,9%). A taxa descreve esse pedaço, não o todo,
e o cartão escreve isso com todas as letras ("sobre 207 de 542 finalizados com
motivo"). Mesma régua do gráfico de motivos e do relatório de Margem.

Por isso `resultado` fica **NULO na CTE quando não há motivo**, em vez de cair em
`neutro`: "ninguém preencheu" e "não é oportunidade de venda" são coisas
diferentes, e colapsá-las esconderia que a taxa fala de um quinto dos casos.

### Uma CTE, e não `FILTER` sobre subconsulta correlacionada

`origemCte` resolve plataforma, campanha e resultado **uma vez por atendimento**.
Não é estilo: este relatório já levou 4,3 s por causa de
`count(*) FILTER (WHERE <EXISTS correlacionado>)`, que o Postgres executa por
linha — três ocorrências custavam 2,5 s sozinhas (ver a seção de desempenho).

Custo medido em produção com a consulta REAL do serviço, empresa 9 em agosto:
**1.347 ms**, contra os 1.399 ms documentados antes do cruzamento existir. O
acréscimo não aparece: a CTE varre algumas centenas de linhas, não as 446 mil
mensagens.

### O pivô é na TELA, e a precedência é do servidor

O servidor entrega uma linha por `(plataforma, motivo)` — formato certo para
somar, errado para desenhar. Quem pivota é o `Charts.js`, porque **a lista de
plataformas é dinâmica**: pivotar no SQL exigiria colunas fixas, e no dia em que
o TikTok aparecesse ele sumiria do gráfico calado.

A precedência **Meta vence o marcador de texto** continua sendo do servidor, e
agora numa implementação só: `PLATAFORMA_SQL` e `ROTULO_SQL` saíram do
`TicketsReportService` para `fechamentoPorOrigem.ts`, e o serviço as importa de
lá. Duas cópias divergiriam, e a divergência apareceria como "filtrei Google e o
gráfico mostrou outro número".

### Detalhes que não são preferência

- **A cor da barra é do DESFECHO, não da plataforma** — verde para ganho,
  vermelho para perda. As plataformas se separam pela pilha e pelo tooltip.
  Colorir por plataforma faria as duas perguntas competirem, e a que importa
  olhando um motivo é "isso é bom ou ruim?".
- **A campanha é TABELA e não gráfico.** São quatro números por linha e o que se
  compara é a TAXA: num gráfico de barras, a campanha com muito volume e pouca
  conversão desenharia a maior barra — exatamente a leitura errada.
- **O `id` do anúncio vai na tabela.** Medido de novo neste deploy: cinco
  `sourceId` diferentes da IBTECH compartilham a primeira linha de criativo
  ("ECONOMIZE NO REPARO..."), com verba própria cada um. O texto não identifica
  a campanha 1-para-1, e é pelo id que se cruza com o Gerenciador de Anúncios.
- **Campanha sem nenhum classificado fica fora da tabela**: uma linha com taxa
  "—" ocupa espaço sem responder nada, e são elas a maioria enquanto a cobertura
  de motivo estiver baixa.
- **A taxa é calculada no SERVIDOR**, inclusive o total — que vem do banco em vez
  de somado na tela. Ela aparece no cartão, na dica, na linha da plataforma e na
  tabela: quatro contas separadas divergiriam no arredondamento, e a tela diria
  "18%" com "16,9% e 20,8%" logo abaixo.
- **Taxa nula, nunca 0%**, quando não há classificado. Zero afirmaria um fracasso
  que não aconteceu — e é sobre este número que alguém corta verba.
- **Reclassificar um motivo vale para trás**, de propósito: corrigir uma
  classificação errada conserta a taxa histórica em vez de deixar dois períodos
  medidos com réguas diferentes. É o oposto de `Tickets.closeReason`, que é
  fotografia — aqui o que se guarda é o VÍNCULO.
- **Valor desconhecido não regrava o `outcome` no update** (`ehResultadoValido`
  antes de gravar). Cair no padrão ali reclassificaria o motivo em silêncio, e o
  admin veria a taxa mudar sozinha depois de salvar outra coisa.
- **`originCloseReason` e `campaignOutcome` saem na API externa**
  (`/api/reports/summary`), pela mesma régua já escrita ali: agregado sim, série
  temporal não. É o que permite ao agente responder "qual anúncio fecha mais".
- **STRING e não ENUM do Postgres.** Acrescentar valor a um tipo enum exige
  `ALTER TYPE`, e o `docker-entrypoint.sh` engole erro de migration — a lista de
  permitidos mora em `helpers/resultadoDoMotivo.ts`, como `TicketOrigins.plataforma`.

Schema e consulta provados contra a produção em transação revertida antes do
deploy: a coluna criada, a classificação aplicada e **a consulta real que o
serviço monta** (435 linhas, capturada do próprio serviço) rodada até o fim.

#### A classificação aplicada no deploy (2026-08-28)

Decisão do Fabio, no dia. Os 29 motivos nasceram `neutro` pela migration e
foram classificados por **id** — não por nome: "1 - Venda concluída / Serviço
futuro" tem acento e barra, e um `LIKE` que erre por um caractere
classificaria o motivo errado sem dizer nada.

| | IBTECH (9) | as outras três |
|---|---|---|
| **ganho** | 1 - Venda concluída | Resolvido |
| **perda** | 2, 3, 4, 5, 6 | Cliente desistiu · Sem resposta · Orçamento recusado · sem soluçao |
| **neutro** | 7 Pós-venda · 8 Fornecedor · 9 Spam · 10 Garantia JBL | Contato duplicado · Outro |

**"Somente consulta / preço" (28 usos) e "Serviço que não realizamos" (71) são
PERDA, e a escolha é deliberada.** Fora da conta, a taxa mediria "dos leads
viáveis, quantos fecharam" — e um anúncio que só traz gente pedindo serviço que
a loja não faz teria taxa BOA, com o problema invisível justamente no número
que existe para achá-lo. Como perda, anúncio mal segmentado aparece.

**O ensaio pegou um erro antes do `COMMIT`:** "Orçamento recusado" da
ShoppingCell (id 20) tinha ficado de fora da lista de perda e cairia em
`neutro` calado. É a razão de o ensaio com `ROLLBACK` não ser formalidade —
o `UPDATE ... WHERE id IN (...)` não reclama de um id que ninguém digitou.

Medido logo depois, na consulta real do serviço: no histórico completo **Google
19,2% e Meta 17,2%**; no recorte de agosto a ordem **inverte** (Meta 17,1%,
Google 15,6%), com o Google em 45 classificados. Amostra pequena vira ruído, e é
por isso que o cartão mostra o tamanho dela ao lado do número — a conclusão
depende do período, e ela agora pode ser olhada em vez de suposta.

29 testes em `helpers/__tests__/resultadoDoMotivo.spec.ts` (12) e
`services/ReportService/__tests__/fechamentoPorOrigem.spec.ts` (17), incluindo os
que olham a **string que chega ao driver** — as duas quebras de SQL cru deste
projeto não apareceram no `tsc` nem em teste com model mockado.

#### De UMA campanha: quais leads, e quais fecharam (2026-09-21)

O cruzamento acima só **agregava**: a tabela dizia "Campanha notebook — 468
leads, 11 fecharam" e não havia como ver QUAIS eram os 11. Pedido do Fabio:
*"metrificar os leads que vieram de certa campanha e filtrar quais fecharam"*.

- **Filtro "Campanha"** (`campaigns`, lista de nomes) e **filtro "Resultado"**
  (`outcome` = `ganho` | `perda` | `neutro` | `sem_motivo`), em
  `buildWhere`. Os dois usam as MESMAS expressões do cartão e da tabela
  (`ROTULO_SQL`, `RESULTADO_SQL` — este extraído da CTE para servir aos três
  lugares). Provado na produção: o filtro e a CTE dão o mesmo 468 / 11 / 23.
- **`GET /reports/campaigns`** (`CampanhasDaEmpresaService`, admin) lista as
  campanhas da base INTEIRA da empresa, sem data: quem abre setembro precisa
  poder escolher a que rodou em julho. Rotula pela mesma `ROTULO_SQL`, então
  a opção escolhida devolve, por construção, o que a linha da tabela soma.
- **Coluna "Origem"** (plataforma · campanha) e o **desfecho** ao lado do
  motivo, por linha (`origemPorTicketSql`, consulta à parte pelos ids da
  página — um `literal` nos `attributes` é o que já quebrou esta listagem).
  Origem NULA = sem origem conhecida, não "outra".
- **Os números da tabela "Fechamento por campanha" viram atalhos**: clicar em
  Leads / Fecharam / Perderam aplica o filtro da campanha (e do resultado) e
  rola até a lista. Interruptor **"Só campanhas com fechamento"**, com a
  contagem antes do corte de 10 linhas. Coluna "Perderam" entrou.
- **O nome da campanha entra no SQL em HEX** (`literalDeTexto`:
  `convert_from(decode('…','hex'),'UTF8')`). É texto livre — a primeira linha
  do anúncio, com emoji, aspas e dois-pontos —, e um `:` cru viraria
  replacement do Sequelize no dia em que alguém passasse `replacements` à
  consulta. O teste afirma que o texto original NÃO chega ao driver.
- **`sem_motivo` exige `status = 'closed'`**: um aberto também não tem motivo,
  e sem a guarda o filtro devolveria a fila inteira. É o maior grupo (662 dos
  863 fechados da Meta em 28/08) e o único jeito de achá-los.
- **Filtro pelo RÓTULO, não pelo `sourceId`**: cinco anúncios da IBTECH
  dividem a mesma primeira linha, e quem escolhe a linha quer os cinco — que
  é o que a tabela soma. Origem confirmada sem nome cai no nome da
  plataforma ("google", 611 leads na IBTECH); o seletor a mostra como "Google
  (sem nome de campanha)", com o id cru.
- Os dois parâmetros também valem em `/api/reports/summary` (a chave do cache
  é o objeto de filtros inteiro, então entram sozinhos).

21 testes novos: 7 em `TicketsReportService.sql.spec.ts`, 10 em
`fechamentoPorOrigem.spec.ts` e 4 em `CampanhasDaEmpresaService.spec.ts`.

---

### Vendas no resumo: quantas, quanto, ticket médio e conversão (2026-09-18)

Quatro cartões — **Vendas**, **Conversão de negócios**, **Ticket médio** e
**Valor de vendas** — na mesma linha do resumo. Regras em
`services/ReportService/vendas.ts`; saem também na API externa
(`/api/reports/summary`, campo `sales`), pelo espalhamento do resumo.

**Venda é valor > 0 E o card na coluna de fechamento do funil** — a MESMA
condição que dispara o `Purchase` para a Meta e para o Google. Valor sozinho
não é venda: `/api/kanban/card` aceita `value` como valor ESTIMADO, e uma
segunda régua divergiria da conversão em silêncio. O funil é o do card, ou o
padrão da empresa (menor `position`), a régua do `getClosedTagId`.

**O zero é o número que engana**, e foi medido antes de escrever: só a
**empresa 1** tem coluna de fechamento configurada no funil, e 4 dos 5 cards
com valor na base inteira estão em empresas sem ela (12, 4 e 21). Para essas,
"0 vendas" seria configuração faltando com cara de medição — por isso
`valueOutsideClosing` vai colado ao cartão ("mais N com valor lançado fora da
coluna de fechamento"). Pedido do Fabio a partir de um print de outro CRM
(Vendas · Conversão · Ticket médio · Valor de vendas · Comissões).

- **O corte é o da tela**, `Ticket.createdAt`: as quatro contas saem da CTE
  `filtered`. É o que faz a conversão ser uma fração de verdade (vendas ÷
  abertos no período). Cortar pela data de entrada na coluna daria algo mais
  parecido com "faturamento do mês", mas a taxa deixaria de ser uma fração.
- **Ticket médio e taxa são do SERVIDOR**, e `null` sem venda / sem
  atendimento — nunca 0. Uma casa na taxa, duas no dinheiro.
- **`TicketTags` entra por `DISTINCT`** antes do JOIN: a tabela não tem índice
  único e uma duplicata contaria a mesma venda duas vezes.
- **Comissões entraram no mesmo dia**, a pedido — ver a subseção logo abaixo.
  A versão de 2026-08-13 (comissão de técnico na O.S., sobre a mão de obra)
  continua retirada; esta é sobre a VENDA do card.

Provado contra a produção antes do deploy, com a consulta real: empresa 1,
115 atendimentos em setembro, **1 venda de R$ 10.000** (o teste do Fabio);
Ritech 0 vendas e **1 fora da coluna**; IBTECH 8.597 atendimentos em 24 ms.

11 testes em `__tests__/vendas.spec.ts` e 3 no
`TicketsReportService.sql.spec.ts`.

#### O dinheiro corta pela DATA DA VENDA; só a taxa é coorte (2026-11-20)

O Fabio viu "Vendas R$ 3.000 · 1 venda" na Empresa 1 com sete vendas no mês. Não
era dado faltando: Vendas, Valor, Ticket médio e Comissões saíam da CTE
`filtered` (atendimentos ABERTOS no período — o "corte é o da tela" acima), e o
atendimento é um por contato e só reabre. Toda venda para lead antigo ou
cliente que volta caía fora. Medido de 01 a 20/11/2026:

| Empresa | Vendido no período | O cartão mostrava |
|---|---|---|
| Empresa 1 | 7 · R$ 19.832 | 1 · R$ 3.000 |
| Infolan (60) | 121 · R$ 94.282 | 59 |
| IBTECH (9) | 101 · R$ 89.765 | 75 |
| Buenos Marmo (75) | 8 · R$ 141.022 | 3 |
| Motocell (85) | 35 · R$ 20.730 | 23 |

- **Duas CTEs, uma por pergunta** (`vendas.ts`): `vendas` (coorte) ficou só com
  o numerador da taxa (`cohortSalesCount` → `sales.cohortCount`) e o
  `valueOutsideClosing`; `vendas_periodo` / `vendas_periodo_base`
  (`vendasNoPeriodoCte`) dão quantidade, valor, ticket médio e comissão.
- **O QUE é venda** continua sendo a `fechadasCte` (valor > 0 na coluna de
  fechamento; venda nova como linha própria). **A DATA** é a coluna nova
  `vendeuEm` dela: `Tickets.valueAt` (a "Data da venda" de quem lançou — a
  mesma do Caixa); a venda nova, no `valueDate` dela; card sem `valueAt`
  (anterior a 2026-10-09), a primeira entrada numa coluna de fechamento
  (`TicketEvents` ou `TicketTags`, a mais antiga).
- **Não é a entrada na coluna** (a antiga `fechouEm` das Metas), e isso foi
  medido: `TicketTags.createdAt` é recriado quando o card sai e volta. Na
  Infolan, ~93 cards reorganizados na noite de 05/11 viraram "venda de
  novembro" — 234 vendas pela entrada, 121 pela data lançada.
- **Metas e relatório de Vendedores foram junto, no mesmo dia** (Fabio: "meta
  do vendedor corrija"): `vendasDoMesSql` e `vendasSql` cortam por `vendeuEm`,
  e a coluna `fechouEm` saiu da `fechadasCte`. As três telas dão o mesmo
  número. Novembro inteiro, antes → depois: Infolan Alessandro 142 (R$ 122.900)
  → 52 (R$ 44.183), Laura 90 → 68; IBTECH Nathalye 89 → 76, Ana Lins 15 → 7.
  Só as empresas 75 e 94 tinham meta cadastrada em novembro, e a 75 não mudou
  (Aline, 8 · R$ 141.022).
- O receio com `valueAt` era "Corrigir o valor" mudar a venda de mês: na base
  inteira, de 85 correções, 78 foram no mesmo dia e nenhuma passou de 30 dias.
- **Os outros filtros da tela valem** (conexão, fila, atendente, etiqueta): a
  venda só entra se o atendimento passa neles (`filaAgora`); só a data sai do
  atendimento e vai para a venda.
- **Conversão de negócios não mudou**: `cohortCount ÷ total`. Com as vendas do
  período no numerador ela deixaria de ser uma fração (7 vendas ÷ 216 abertos).
- **API externa** (`/api/reports/summary`, `sales`): `count`, `value`,
  `averageTicket`, `commission*` passam a ser do período pela data da venda;
  `conversionRate` segue coorte; `cohortCount` é novo. O agente gestor lê
  `count`/`value` como faturamento do período — agora é isso mesmo.
- **O card que fechou e foi para OUTRO funil continua sendo venda** (mesmo
  dia, Fabio: "venda continuar contando quando o card vai de Fechado para outro
  funil"). `FECHOU_E_ESTA_EM_OUTRO_FUNIL_SQL` em `vendasPorFechamento.ts`,
  dentro da `fechadas_base` — vale para Resumo, Metas, Vendedores e para a taxa
  de conversão (a CTE `vendas` consulta `fechadas_base`, por isso as CTEs do
  período vêm ANTES dela na consulta). Regra: há na linha do tempo uma entrada
  numa coluna de fechamento e HOJE o card está no quadro, em nenhuma coluna do
  funil em que fechou. **Não conta**: voltou para coluna anterior do MESMO
  funil (venda desfeita), saiu do quadro, ou fechou e segue no mesmo funil — o
  caso da "Expansão fechada (WIN)", que o sync da carteira devolve para
  "Ativo"; esse continua só em **Fechamentos**. Data: `valueAt` ou, sem ele, a
  primeira entrada (o `/api/kanban/card/update` do sync da carteira grava o
  valor SEM mexer em `valueAt`). Valor: o do card hoje, como em Fechamentos.
  Medido nas 130 primeiras empresas: só a Empresa 1 muda (19 cards,
  R$ 31.665); outubro/2026 dela = 9 vendas, R$ 18.091 (os 7 de Aquisição de
  Fechamentos, R$ 10.891, + 2 ainda em "Fechado"). 5 testes no `vendas.spec.ts`.
- Custo medido: ~150 ms a mais na consulta de agregados da Infolan (1,5 s no
  total). 7 testes novos no `vendas.spec.ts`, 1 no `TicketsReportService.sql.spec.ts`.

### Comissão sobre a venda (2026-09-18, mesmo dia)

Quinto cartão, **Valor de comissões**, ao lado dos quatro de vendas. Regras
puras em `helpers/comissaoDaVenda.ts`; quem grava é
`TicketServices/RegistrarComissaoDaVendaService`. Decisão do Fabio, entre as
três opções oferecidas: **% por atendente com padrão da empresa**, e **congelar
no fechamento**.

| onde | o quê |
|---|---|
| `Users.commissionRate` | o % de cada atendente (campo no cadastro, só admin edita) |
| `Settings.salesCommissionRate` | o % padrão da empresa (Configurações › Opções › COMISSÃO SOBRE VENDAS) |
| `Tickets.commissionRate` / `commissionUserId` | a **fotografia**: o % e o beneficiário no instante em que a venda fechou |
| `Tickets.commissionAmount` | `value × commissionRate`, refeito quando o VALOR do card é corrigido |

**O que congela é o percentual, não o erro de digitação.** Mudar o % de um
atendente amanhã não reescreve a venda de hoje (mesma régua de
`Tickets.closeReason`); corrigir 1.000 para 10.000 no card refaz a comissão
com o % já congelado. Trocar o dono do atendimento depois também não troca o
beneficiário.

- **É chamado dos DOIS lugares por onde um card vira venda** — a troca de
  coluna (`SetTicketKanbanColumnService`, antes do emit, para o card já ir com
  a comissão) e o lançamento do valor (`SetKanbanValueService`). Relê o
  banco a cada chamada; chamar duas vezes pelo mesmo movimento é inofensivo.
- **Card que deixa de ser venda tem os três campos limpos.** A comissão
  descreve uma venda; sem venda não descreve nada. Voltando a fechar,
  congela de novo com o % de então.
- **Sem % em lugar nenhum, nada é gravado — e nada é inventado.** O
  relatório conta essas vendas à parte ("N vendas sem % configurado"), e como
  nada congelou, configurar o % depois alcança a venda na próxima chamada
  (correção de valor ou movimento do card). **Não há backfill automático**:
  venda que já fechou antes de o % existir só ganha comissão se for tocada.
- **Zero do atendente É um percentual** e vence o padrão da empresa — é a
  forma de dizer "este não ganha comissão". Só `null` cai no padrão.
- **Venda sem dono entra com o % padrão e sem nome.** Medido no dia: nenhuma
  das 6 vendas com valor tinha `userId` (o aceite pelo celular não traz
  identidade), então "só por atendente" daria R$ 0 em todas.
- **`commissionUserId` é SET NULL**: apagar o usuário não apaga a comissão
  da venda — o valor continua no mês, só sem o nome. Provado no ensaio.
- **NUNCA lança**: roda no meio do arrastar do card.
- A repartição por beneficiário (`sales.commissionByUser`) sai no resumo e na
  API externa; a tela mostra os três maiores na dica do cartão.
- `percentualAceitavel` recusa fora de 0–100 no cadastro do usuário (400);
  `undefined` não mexe no gravado, porque a tela de Perfil e a troca de foto
  salvam pela mesma rota sem conhecer o campo. O PUT de Settings é genérico,
  então o % padrão é validado na tela e tratado como "não configurado" se
  chegar lixo.

Schema provado contra a produção em transação revertida: as quatro colunas,
a consulta real com a venda de R$ 10.000 a 10% (Empresa 1, 2 vendas, 1 sem
%), e o SET NULL.

32 testes: `helpers/__tests__/comissaoDaVenda.spec.ts` (11),
`TicketServices/__tests__/RegistrarComissaoDaVendaService.spec.ts` (11) e 2
a mais no `vendas.spec.ts`.

### A venda é de quem FECHOU — e não do dono do atendimento (2026-09-25)

Queixa do Fabio: *"quando o vendedor fecha uma venda, o valor não está subindo
no relatório do vendedor"*. Não era o relatório: a venda era creditada a
**ninguém** em praticamente toda a base.

A régua de `vendasPorFechamento.fechadasCte` — a única, compartilhada pelas
Metas e pelo relatório de vendedores — dizia
`coalesce(commissionUserId, userId)`. Medido na produção no dia:

| | |
|---|---|
| Vendas da Empresa 1 no mês | 13 · R$ 33.082 |
| **Com `Tickets.userId`** | **0** |
| **Com `commissionUserId`** | **0** |
| Na base inteira: cards com valor | 54, e **33 sem dono** |
| Empresas com `Settings.salesCommissionRate` | **0** |
| Usuários com `commissionRate` | **0** |

As duas pontas do `coalesce` estavam vazias, e por motivos diferentes:

- **`Tickets.userId` só é preenchido por quem ACEITA o atendimento no painel.**
  Arrastar o card no Kanban não atribui dono — e quem vende trabalha no quadro,
  não na lista de atendimentos.
- **`commissionUserId` só congela onde existe % de comissão**, e nenhuma empresa
  configurou. Um relatório de VENDAS não pode depender disso.

**Quem fechou a venda é quem moveu o card para a coluna de fechamento, e o dado
já existia**: o evento `column_changed` da linha do tempo guarda o autor e o
destino. É o mesmo evento que alimenta a coluna "moveu p/ fechado" do relatório
— ele sabia quem fechou e não usava isso para creditar a venda.

A precedência agora é **comissão congelada → quem fechou → dono do
atendimento**, e o congelamento da comissão passou a usar a mesma pergunta
(`RegistrarComissaoDaVendaService` recebe `actionUserId`), então as duas
primeiras coincidem por construção.

- **O evento mais RECENTE, não o primeiro.** Card que sai e volta à coluna de
  fechamento foi fechado de novo, e a venda é de quem a fechou desta vez. A
  DATA continua sendo a primeira entrada (`min(TicketTags.createdAt)`) — são
  perguntas diferentes.
- **Só evento COM autor.** A API externa e as automações movem card sem pessoa
  por trás; essas vendas continuam em "sem vendedor", que é o que se sabe.
- **`CAST(... AS text)`, nunca `::text`** — o `::` esbarra no `:nome` das
  replacements do Sequelize.

#### O lançamento do valor era o único caminho sem autor

`SetKanbanValueService` não recebia `actionUserId`. Lançar o valor **move** o
card para a coluna de fechamento, e o `column_changed` nascia sem ninguém:
**9 das 13 vendas da Empresa 1 fecharam assim**, e continuam sem vendedor —
não há como descobrir depois quem foi. Daqui para a frente têm.

Provado contra a produção, com a consulta real: antes, 13 vendas em "sem
vendedor"; depois, **4 vendas / R$ 11.749 no nome do Fábio** e 9 sem autor (as
do caminho antigo). 48 ms na Empresa 1; 54 ms num ensaio revertido na IBTECH,
que tem o índice `ticket_events_ticket_created` servindo o subselect.

### A coluna de fechamento era gravada numa chave que NINGUÉM lia (2026-09-25)

O defeito que explica por que quase nenhuma empresa conta venda. São **duas**
telas de "Coluna de fechamento" no Kanban:

| onde | gravava em | é lido? |
|---|---|---|
| ⚙️ **Configurações do pipeline** (ícone ao lado da busca) | `Settings.kanbanClosedTagId` | **não, desde o deploy dos funis** |
| Botão **Funis** → modal | `Pipelines.closedTagId` | sim |

O ⚙️ é o mais visível, e prometia com todas as letras *"Ao lançar o valor de um
negócio pela primeira vez, o card vai sozinho para esta coluna"*. O admin
escolhia, lia **"Configurações do pipeline salvas!"**, e nada acontecia: o card
não era movido, a comissão não congelava, a conversão não ia para a Meta, e as
vendas não contavam no relatório de vendedores nem nas Metas.

Medido em 2026-09-25: **1 das 52 empresas** tinha `Pipelines.closedTagId` (a
Empresa 1). E a **CB CONECT (25)** tinha a chave antiga apontando para a coluna
"Fechado" do funil dela — a prova de que alguém configurou por ali acreditando
que valia.

E o círculo se fechava no aviso: o relatório de vendedores dizia *"Nenhum funil
desta empresa tem coluna de fechamento configurada (Kanban › configurações do
pipeline)"* — mandando justamente para a tela que não funcionava.

- **O ⚙️ passou a ler e gravar `Pipelines.closedTagId`** do funil que está no
  quadro, pela MESMA rota do modal de Funis. Duas vitrines, um dado só: senão
  uma tela diz "Fechado" e a outra diz "nenhuma" para a mesma empresa.
- **O rótulo diz de qual funil é** e o texto diz o que a coluna significa
  ("é o que o sistema entende por venda fechada"), porque ela decide Metas,
  relatório e conversão — não só o movimento do card.
- **A migration `20260925180000` resgata o que ficou na chave velha**, com três
  guardas: só onde o funil está SEM coluna (escolha feita no lugar certo vence),
  a coluna tem de ser do PRÓPRIO funil e `kanban = 1` (a mesma conferência do
  `UpdatePipelineService`), e **a chave antiga não é apagada** — ela é a rede de
  um rollback. Ensaiada contra a produção em transação revertida: **1 UPDATE**,
  a CB CONECT, com a Empresa 1 intacta.

**As outras 50 empresas continuam sem coluna de fechamento**, e isso não é
defeito de código: ninguém escolheu. Para a IBTECH, que tem R$ 23 mil em 30
cards com valor, escolher qual das 14 colunas quer dizer "vendeu" é decisão do
negócio. O que mudou é que agora, quando alguém escolher, funciona — e o aviso
das duas telas manda para o lugar certo.

### Mais de uma coluna de fechamento: o papel 'closed' em toda parte (2026-10-12)

Pedido do Fabio: *"precisamos conseguir adicionar mais de uma coluna como
fechamento"*. O mecanismo já existia desde 09/10: o **papel da coluna**
(`Tags.papel = 'closed'`, em Editar coluna → "Esta coluna significa"), lido pelo
`EH_COLUNA_DE_FECHAMENTO` (a marcada no funil OU papel 'closed' OU nome de
fechamento; 'lost' nunca). Só que metade do sistema ainda olhava apenas para
`Pipelines.closedTagId`, e a mesma venda contava no relatório e não contava na
meta do vendedor.

Passaram para a régua comum:

| onde | como |
|---|---|
| Metas e relatório de vendedores (`fechadasCte`) | CTE `fechamento` = `colunasDeFechamentoSql` (vendasPorFechamento.ts) |
| contagem de "fechamentos" e o aviso "coluna configurada" | idem |
| comissão (`RegistrarComissaoDaVendaService`) | `cardNaColunaDeFechamento` (helpers/colunaDoCard) |
| pergunta "como a venda foi feita" (`TicketController.entrouNoFechamento`) | `colunaEhDeFechamento` |
| flag `fechamento` de `GET /api/kanban/funil` | a mesma regra em JS |

- **`closedTagId` continua sendo a PRINCIPAL**: para onde o card vai ao lançar
  o valor com "Venda fechada". O ⚙️ do quadro a chama assim e ensina a marcar
  as outras pelo papel.
- **Lançar o valor não tira o card de outra coluna de fechamento**
  (`SetKanbanValueService`): em "Serviço finalizado" com papel 'closed' ele já é
  venda.
- **Card numa coluna sem funil (`pipelineId` nulo) conta**, como no
  `colunaDoCard`: a régua não filtra pelo funil do card.
- Houve uma primeira versão com `Pipelines.closingTagIds` (array); foi
  descartada no mesmo dia por duplicar o papel. Ficou no branch local
  `backup/closing-tag-ids`.

### Fechamentos do mês: a venda que sumia quando o card mudava de funil (2026-10-26)

Pedido do Fabio, para a própria Destaque-se: *"quando fecho um cliente levo ele
para Fechado com o valor; o card vai para o pipeline de clientes ativos; preciso
filtrar quantos fecharam em outubro, e o Financeiro tem que bater com isso"*.

O relatório de vendas não respondia, e o motivo é de desenho: `fechadasCte`
conta a venda enquanto o card **está** na coluna de fechamento (`TicketTags`),
e a data é `min(TicketTags.createdAt)`. Levado para "Clientes ativos", o card
deixa de ser venda e a data vai junto. Medido no dia: dos 13 cards que
entraram em "Fechado" em outubro, **1** ainda estava lá.

**`GET /reports/closings?month=AAAA-MM`** (tela **Fechamentos**, menu
Indicadores) e **`GET /api/reports/closings`** (API externa, `tokenAuth` — é
daqui que o Sistema Financeiro lê). `services/ReportService/FechamentosDoMesService.ts`:

- **Um fechamento é a PRIMEIRA entrada do card numa coluna de fechamento, por
  FUNIL.** Primeira porque o card sai e volta (restaurado do Suporte, arrasto
  errado) e isso não é vender de novo; por funil porque o mesmo cliente fecha
  na Aquisição e, meses depois, na Recuperação — dois negócios.
- **A data vem da linha do tempo** (`TicketEvents` `column_changed`, `toTagId`
  numa coluna de fechamento), que sobrevive ao card andar. `TicketTags` entra
  como segunda fonte (`UNION ALL`, a mais antiga vence) para o card anterior a
  2026-08-21 que ainda está na coluna.
- **As colunas são as da régua comum** (`colunasDeFechamentoSql`: marcada no
  funil, papel `closed` ou nome). Para a Recuperação contar, "Recuperado (WIN)"
  precisa do papel `closed`; para a Expansão, o funil de clientes ativos
  precisa de uma coluna de fechamento — hoje não tem nenhuma.
- **Valor zero não é descartado**: aparece como "sem valor", porque é dado
  faltando e é o que o Financeiro precisa ver para cobrar.
- O relatório de Vendas, as Metas e a conversão **não mudaram**: continuam
  pela coluna atual. São duas perguntas ("quanto vendi" × "quem fechou este
  mês"), e a segunda não pode reescrever a primeira sem medir o efeito nas 50
  empresas.

#### Mensalidade × pagamento único é CONFIGURAÇÃO, não campo para todos

`Settings.salesValueKind = enabled` (Configurações › Opções › COMISSÃO SOBRE
VENDAS › "Separar mensalidade de pagamento único"). Ligada, as três telas que
lançam valor (botão da conversa, card do Kanban, Detalhes do card) mostram o
seletor e mandam `valueKind` (`monthly` | `one_time`); `Tickets.valueKind` e
`TicketValueHistories.valueKind` guardam. Desligada — o padrão, e é o que as
outras 50 empresas têm — nada aparece e nada é gravado. Decisão do Fabio:
loja de conserto não tem mensalidade; só a agência liga.

- **`undefined` não mexe no gravado.** A aba com bundle antigo manda o valor
  sem o tipo, e isso não pode apagar o que já estava no card (`tipoDoValorDoCorpo`).
- `PUT /kanban/tickets/:id/value-kind { tipo }` corrige o tipo sem relançar o
  valor (Detalhes do card), `silent` como o canal da venda.
- Migration `20261026120000-add-value-kind-to-tickets`.

Provado contra a produção antes do deploy (consulta real, `valueKind` como
NULL): outubro/2026 da Empresa 1 = 8 entradas em "Fechado" no funil Aquisição
(2 de teste com R$ 1, 2 sem valor, 4 clientes reais somando R$ 7.261,66), com
6 deles já fora da coluna. 14 testes em `__tests__/FechamentosDoMesService.spec.ts`.

### Mais de uma venda no mesmo card, e a O.S. concluída como venda (2026-11-03)

Pedido do Fabio: *"um cliente veio duas vezes; lancei o valor da primeira e,
ao lançar a segunda, o campo estava com o valor da primeira"*. O atendimento é
um por contato por conexão e só reabre, então o cliente que volta cai no MESMO
card, e lançar a segunda venda apagava a primeira.

**Nova venda.** Num card com valor, os três lugares que lançam valor (botão da
conversa, "+ Valor" do Kanban, detalhes do card) perguntam, em
`components/ModoDoValor`: **Nova venda** (o padrão, com o campo VAZIO) ou
**Corrigir o valor já lançado** (preenche com o total). `novaVenda: true` no
`PUT /kanban/tickets/:id/value` soma ao total e grava a linha do histórico
com `TicketValueHistories.isAdditionalSale` (valor desta venda =
`value - previousValue`, data = `valueDate`), numa transação com o total.

- `fechadasCte` (Metas e Vendedores): cada venda nova é uma linha própria, na
  data e no nome de quem lançou; a primeira fica com o total menos as novas.
  Continua valendo só com o card na coluna de fechamento.
- `FechamentosDoMesService`: `vendasNovasDoMesSql` acrescenta as vendas novas
  no mês da data delas (`novaVenda: true`), para card que já passou por coluna
  de fechamento; o fechamento original desconta as novas.
- Relatórios (`vendas.ts`): desde 2026-11-20 o cartão de Vendas corta pela
  data da venda, e a venda nova é uma linha própria na data DELA (ver "O
  dinheiro corta pela DATA DA VENDA"). Só a taxa de conversão continua na
  coorte, onde a venda nova soma na contagem do atendimento aberto no período.
- Num card sem valor, `novaVenda` é o lançamento comum (inclusive move o card).

**O.S. concluída.** `LancarVendaDaOsService`, chamado pelo
`UpdateServiceOrderService` quando o status vira `concluido`: o total da O.S.
vai para o card (o da O.S.; sem ele, o atendimento mais recente do contato) e
o card vai para a coluna de fechamento.

| o card | o que acontece |
|---|---|
| sem valor | o total vira o valor, card fecha |
| com valor FORA da coluna de fechamento | era orçamento: o total SUBSTITUI, card fecha (`forcarFechamento`) |
| com valor NA coluna de fechamento | já é venda: a O.S. entra como venda nova |

- **Uma venda por O.S.**: `TicketValueHistories.serviceOrderId` com índice
  único parcial (migration `20261103150000`). Concluir, reabrir e concluir de
  novo não lança outra. A linha é gravada na mesma transação do valor.
- Total zero ou O.S. sem atendimento não lança (fica `[os-venda]` no log).
- Reabrir a O.S. NÃO desfaz a venda. O.S. concluídas antes do deploy não
  foram lançadas, e editá-las não as lança (`VENDA_DA_OS_DESDE`).
- **Total mudado depois de concluída** (`AjustarVendaDaOsService`, mesmo dia):
  o card passa a valer EXATAMENTE o total da O.S. mais as outras vendas do
  card (pedido do Fabio: "atualizado de fato, não só a diferença"); valor
  mexido à mão no card é sobrescrito. A linha da O.S. passa a valer o total
  novo (venda nova: `previousValue + total`; primeira venda: `total` — ali o
  `previousValue` é o orçamento substituído, e não entra na conta). O.S.
  concluída com total zero que ganha valor depois é lançada nessa hora.
- Nunca lança: roda depois de o status já ter mudado.

21 testes: `SetKanbanValueService.spec.ts` (4 novos),
`LancarVendaDaOsService.spec.ts` (9) e `FechamentosDoMesService.spec.ts`.

### Fechamento do caixa do dia (2026-11-03)

Botão **Fechar caixa** no Caixa (`components/FechamentoDeCaixaModal`), com as
abas **Fechar o dia** e **Histórico do mês**. Pedido do Fabio: bater o caixa
diário com imposto e taxa do cartão e, na última linha, o que sobrou.

- **O sistema sugere, a pessoa confere.** Entradas, recebido em cartão e
  despesas vêm das linhas do Caixa com `paidAt` naquele dia (dinheiro que
  entrou e saiu, não o que venceu); todos editáveis. O que o Caixa tinha fica
  gravado ao lado (`system*`) e a tela mostra "Caixa: R$ X" quando diverge.
- **Cartão é a forma de pagamento que fala de cartão/crédito/débito/
  maquininha** (`ehCartao`, sem acento) — a forma é texto livre.
- **Conta** (`helpers/fechamentoDeCaixa.calcularFechamento`): sobrou = entradas
  − imposto% sobre as entradas − taxa% sobre o cartão − despesas. Refeita no
  servidor ao gravar; a da tela é só prévia. Pode dar negativo. Cartão maior
  que as entradas é recusado.
- **Percentuais padrão por empresa** em `Settings.cashClosingTaxRate` e
  `cashClosingCardFeeRate`; só admin muda ("Usar estes percentuais como
  padrão"). O fechamento guarda os % usados naquele dia (fotografia).
- Tabela `CashClosings`, uma linha por empresa por dia (índice único); fechar
  de novo SUBSTITUI, com o nome de quem fechou por último. Qualquer usuário
  fecha; apagar é admin.
- Rotas `GET|POST /finance/cash-closing`, `GET /finance/cash-closings?month=`,
  `DELETE /finance/cash-closings/:id`, `GET|PUT /finance/cash-closing/settings`
  — antes de `/finance/:id`.

19 testes em `helpers/__tests__/fechamentoDeCaixa.spec.ts`.

### Venda do Kanban entra no Caixa (2026-11-03)

`FinancialServices/SincronizarCaixaDoCardService` (regras em
`helpers/vendasDoCardNoCaixa`). Cada venda do card vira uma receita no Caixa:
**paga** com o card numa coluna de fechamento, **pendente** fora dela (decisão
do Fabio). Chamado depois de lançar valor (`SetKanbanValueService`), de toda
troca de coluna (`SetTicketKanbanColumnService`), de sair do funil
(`SetTicketStageService`) e do ajuste de O.S.; idempotente, nunca lança.

- Uma receita por VENDA: a primeira (total do card menos as vendas novas) e
  cada venda nova (`FinancialEntries.ticketId` + `saleHistoryId`, com índices
  únicos parciais). Categoria "Vendas", data de vencimento = data da venda.
- Pagamento: nasce paga na data da venda se o card já está na coluna; pendente
  que vira paga (card chegou à coluna) ganha a data de HOJE; já paga mantém a
  data e continua paga mesmo se o card SAIR da coluna (correção do Fabio: foi
  para o fechamento, fechou; outra venda entra como venda nova). Valor e data
  acompanham o card; venda
  que some do card (valor zerado) sai do Caixa.
- **Venda de O.S. fica de fora**: a O.S. concluída já lança a receita dela
  (`CreateReceivableFromServiceOrderService`) — contaria duas vezes.
- Venda lançada antes de `CAIXA_DO_CARD_DESDE` (o deploy) não entra, salvo se o
  card entrar na coluna de fechamento depois disso.
- Sem forma de pagamento: a taxa do cartão do fechamento de caixa não a vê
  como cartão até alguém preencher.

- **A régua de cobrança automática NÃO cobra receita de card**
  (`ticketId: null` no `ExecutarReguaDeCobrancaService`, 2026-11-05):
  pendente quer dizer orçamento, não dívida. Antes disso a Empresa 1 (régua
  ligada, etapa D0 por WhatsApp) mandou "Lembrete: R$ 4.500 vence em
  05/11" ao Vitor minutos depois do valor lançado. O botão Cobrar continua
  valendo para elas.

8 testes em `helpers/__tests__/vendasDoCardNoCaixa.spec.ts`.

## Dashboard — o que mudou em 2026-07-30

Os dois cartões de tempo (**T.M. de Conversa** e **T.M. de Espera**) foram
substituídos por **Tempo até a 1ª resposta** e **Tempo até o encerramento**,
ambos medianas vindas de `messageTimes.ts`, com a amostra ao lado.

O que estava errado, medido na produção:

- **O filtro de período cortava por colunas vazias.** `date_from` filtrava
  `tt."queuedAt"` e `date_to` filtrava `tt."finishedAt"` — nulos em 406 e 394
  de 408 trakings. Abrindo o painel no mês corrente, o filtro descartava quase
  tudo: "finalizados" caía de 13 para **2** e os dois tempos vinham nulos.
  Agora o corte é por `t."createdAt"`, a única data que sempre existe.
- **`formatTime(null)` inventava um zero.** Fazia
  `moment().startOf("day").add(null)` e devolvia **"00h 00m"** — os dois
  cartões mostravam isso o tempo todo. Quem formata agora é
  `helpers/reports.formatDuration`, compartilhado com Relatórios, que devolve
  travessão quando não há dado.
- A tabela de atendentes usa a mesma CTE e estava quase vazia pelo mesmo
  motivo; voltou a ter dados.

`avgSupportTime` e `avgWaitTime` continuam no retorno (a tabela de atendentes
depende da CTE), mas **não são mais exibidos**. Não os coloque de volta num
cartão: `avgWaitTime` é estruturalmente nulo nesta operação.

O período vai como literal SQL, não como replacement `?`: a mesma condição
entra em dois pontos da consulta e a ordem posicional dos `?` não sobreviveria
a isso. Os valores passam por `isDate()` e `Number()` antes.

---

## Agenda do Google em Agendamentos (2026-08-03)

Os compromissos da agenda do Google aparecem no calendário da tela
`/schedules`, junto dos disparos. **Somente leitura** — o CRM não cria, edita
nem apaga nada no Google.

Botão **"Conectar agenda do Google"** no cabeçalho da tela (só admin conecta e
desconecta; os demais veem os eventos e mais nada).

- Backend: `services/GoogleCalendarServices/` (`googleCalendarApi.ts` fala com o
  Google via axios; `GoogleCalendarService.ts` tem as regras), controller e
  `routes/googleCalendarRoutes.ts`.
- Tabela `GoogleCredentials`, **índice único em `companyId`**: uma agenda por
  empresa, não por atendente. Numa operação onde a IA atende quase tudo, agenda
  pessoal de atendente não responde "o que a operação tem hoje" e multiplicaria
  o trabalho de renovar token.
- Guardamos o **refresh token**; o de acesso é cache de ~1h, renovado sozinho
  com 60s de margem. O refresh **nunca sai por API**, nem para admin — mesma
  regra do `MetaCredential`.
- Escopos: `calendar.readonly` + `userinfo.email`. **Não peça `calendar`**
  (escrita) para "já deixar pronto": encarece a revisão do Google e um app que
  pede escrita sem usar volta da revisão com pedido de justificativa.

### NUNCA use `include_granted_scopes` aqui (2026-08-03)

Esse parâmetro faz o token **herdar tudo que a conta já concedeu ao mesmo client
ID**. Ele esteve na URL de consentimento por algumas horas em 2026-08-03, e como
o client `381609332181` é compartilhado com outra integração da casa (o conjunto
Gmail + Drive + Calendar sugere n8n/automações), o refresh token do CRM chegou ao
banco com:

```
https://mail.google.com/   .../auth/drive   .../auth/calendar (escrita)
gmail.compose  gmail.modify  gmail.labels  drive.file  drive.metadata
```

Um token que só precisa **ler agenda** podia ler e enviar e-mail. Conferir os
escopos de verdade depois de conectar, com o token do banco:

```bash
curl -s "https://oauth2.googleapis.com/tokeninfo?access_token=$AT" | python3 -c 'import sys,json;print(json.load(sys.stdin)["scope"])'
```

O esperado são só `calendar.readonly`, `userinfo.email` e `openid`.

**O certo é um OAuth client dedicado ao CRM**, não reaproveitar o das
automações: enquanto o client for o mesmo, revogar o acesso do CRM na Conta
Google derruba a outra integração junto, porque a concessão é por (conta,
client).

### Qual agenda (2026-08-03, mesmo dia)

Um seletor no cabeçalho escolhe a agenda; só admin troca. Rotas
`GET /google-calendar/calendars` e `PUT /google-calendar/calendar`.

**Conectar não basta — é preciso escolher a agenda.** A conexão nasce em
`primary`, que nesta operação está vazia.

A conta `destaqueseapi@gmail.com` tem **80 agendas, uma por cliente** ("Lucas -
Smart Case", "Dean - Zero 11 Celulares", "Marcos - Maximus"...). A `primary`
tinha **0 eventos** no mês visível — por isso o primeiro teste conectou certo e
mostrou a tela vazia, **sem nenhum erro no log**. Se aparecer "conectou mas não
mostra nada", o primeiro palpite é agenda errada, não falha de integração.

Por isso o seletor é `Autocomplete` com busca, e não `Select`: rolar 80 itens
sem procurar não é usável. A lista vem **ordenada por nome** do backend, com a
principal no topo.

Como cada cliente tem a própria agenda nessa conta, o `calendarId` por empresa
faz o serviço de "cada empresa do CRM vê a agenda dela" — a mesma conta Google
conectada em empresas diferentes, cada uma apontando para a sua.

A lista vem com `minAccessRole=reader`, e o `PUT` **confere o id contra a lista
da conta antes de gravar**: id que a conta não enxerga entraria no banco calado
e a tela passaria a dar 404 do Google a cada carregamento, longe da causa.

`calendarId` entra nas dependências do efeito que busca os eventos — sem isso,
trocar de agenda só teria efeito depois de navegar de mês.

### Detalhe do compromisso e contagem (2026-08-03)

Clicar no chip abre: compromisso do Google vai para `components/GoogleEventModal`
(somente leitura, com botão para abrir na agenda); disparo do CRM abre a edição.
Antes o clique não fazia nada — os ícones de editar/excluir só aparecem no hover
e são alvos minúsculos.

**A descrição vira TEXTO PURO no backend (`htmlParaTexto`).** O Google devolve a
descrição em HTML porque o editor da agenda é rich text. Injetar isso na tela
seria XSS a partir de um convite de agenda: quem consegue criar evento na agenda
do cliente escreveria script na nossa página. Não troque por
`dangerouslySetInnerHTML`.

**Dia inteiro no Google tem fim EXCLUSIVO**: evento de um dia vem com `end` no
dia seguinte. Sem descontar (`fimRealDeDiaInteiro`), o chip pinta dois dias no
calendário e o modal escreve "3 a 4 de agosto" para um compromisso de um dia.

**O número saiu do título e virou legenda com as duas contagens.** Era
`Agendamentos (N)` contando só os disparos do CRM; com a agenda ligada, um `(0)`
ao lado de dezenas de compromissos na tela lia como defeito. Agora o `subtitle`
diz "0 disparos agendados · 28 compromissos da agenda no período".

### Variáveis (backend apenas — o frontend não ganha build arg novo)

```
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...        # segredo, só no stack file da VPS
GOOGLE_REDIRECT_URI=https://api2.destaqueseagora.com.br/google-calendar/callback
```

O fluxo é todo server-side: o popup vai ao Google, o Google devolve o código ao
**backend** e o backend guarda. Por isso não há `REACT_APP_GOOGLE_*` — diferente
do Facebook, aqui nada precisa ser inlinado no bundle. Sem as três variáveis o
botão aparece desabilitado com a explicação no tooltip, em vez de dar erro.

### A rota de callback é pública, e tem de continuar assim

`GET /google-calendar/callback` **não passa por `isAuth`**: quem chega nela é o
navegador redirecionado pelo Google, sem cabeçalho de sessão. Quem identifica a
empresa é o `state`, um JWT assinado com o `JWT_SECRET` e válido por 10 min.
Não troque o `state` por um `companyId` solto — qualquer um chamaria o callback
com o id de outra empresa e plantaria a própria agenda nela.

### Três armadilhas

1. **`access_type=offline` + `prompt=consent` são obrigatórios.** Sem
   `prompt=consent`, a partir da SEGUNDA autorização da mesma conta o Google
   devolve só o token de acesso, e a conexão morre em 1h — num erro que só
   aparece no dia seguinte. Ainda assim o reconectar pode voltar sem refresh
   token: nesse caso reaproveitamos o que já está no banco, nunca gravamos nulo.
2. **`singleEvents=true` ao listar.** Sem isso uma reunião semanal volta como UM
   evento com regra de recorrência e a tela mostra só a primeira ocorrência —
   parecendo agenda vazia.
3. **O intervalo de datas é guardado como string ISO, e o aviso ao componente
   pai passa por `ref`.** Com objeto `Date` novo ou callback nova a cada render,
   o efeito de busca entra em laço infinito de requisições. É a mesma armadilha
   documentada no `TicketsManagerTabs`.

### O "+N mais" do mês era cortado no fim da célula (2026-09-16)

Print do Fabio: o dia 16 mostrava quatro compromissos e o "+1 mais" pela
metade, atrás da linha seguinte. Não é CSS do link — é **como a biblioteca
decide quantos chips cabem**: o `react-big-calendar` mede a célula UMA vez, no
mount, com um chip fantasma (`&nbsp;`, `line-height: normal`), e só remede no
`resize` da janela ou ao trocar de mês.

Dois furos, os dois em `pages/Schedules`:

1. **A célula muda de altura sem a janela mudar.** O e-mail da conta aparece
   sob o seletor quando a agenda carrega, a sidebar recolhe, o subtítulo ganha
   a contagem — o papel encolhe uns pixels e o limite medido antes fica velho.
   Um `ResizeObserver` no container do calendário dispara o mesmo `resize`
   que a biblioteca já escuta.
2. **O chip real era mais alto que o fantasma** (título com `line-height:
   1.35` e ícones dentro). Uns pixels por linha, que em quatro linhas viram o
   último sobrando. No mês a altura do chip e do "+N mais" é **cravada em
   20px** — fantasma e real medem o mesmo por construção. Só no mês: na
   semana e no dia a altura é a duração do evento.

Sem teste: é medição de layout no navegador.

### O app NÃO está mais em "Teste" (medido em 2026-08-20)

Esta seção dizia que o Google **invalida o refresh token a cada 7 dias** e que a
agenda "para de funcionar sozinha" toda semana. **Não é mais o caso.** Medido:
o refresh token da Smart Case é de **03/08** e renovou normalmente em **20/08**
— 17 dias, muito além da janela de teste. A tela de consentimento foi publicada
em algum momento entre as duas datas.

O aviso continua valendo como diagnóstico: se a agenda voltar a morrer
semanalmente, o primeiro palpite é o app ter caído para "Teste" de novo — o que
acontece quando se **acrescenta um escopo** que ainda não passou pela
verificação.

Também é preciso **ativar a Google Calendar API** no projeto do Google Cloud e
cadastrar o URI de redirecionamento **exato** acima (sem barra no fim), senão o
Google recusa com `redirect_uri_mismatch` antes de chegar no nosso código.

---

## Marcar compromisso na agenda pelo painel (2026-08-20)

Botão **"Novo compromisso"** na tela `/schedules`, ao lado do "Novo". Abre
`components/AppointmentModal` (título, início, término, local, descrição) e o
compromisso vai **direto para a agenda do Google** da empresa. Clicar num
compromisso da agenda abre o detalhe, que agora tem **Editar** e **Excluir**.

### O agente já escrevia; faltava o caminho do PAINEL

Medido antes de escrever, nas 6 empresas com agenda conectada: **todos** os
compromissos de julho e agosto foram criados pelo agente de IA, com a descrição
começando em `"Agendado pelo agente. Cliente: X. Serviço: Y"` e a conta
`destaqueseapi@gmail.com` como criadora.

| Empresa | Eventos jul–ago |
|---|---|
| Igor - IBTECH | 250+ (teto da consulta) |
| Raphael - RaphaTech | 24 |
| Luiz - Jacell Smart | 7 |
| Maycon - Loja Conectados | 6 |
| Lucas - Smart Case | 5 |
| Bruno - Referência Cell | 0 |

Ou seja: **escrever na agenda já acontecia** — só o robô conseguia. Quem atende
no CRM combinava o horário no WhatsApp e não tinha como registrá-lo.

**"Agendamento" no CRM é outra coisa**, e continua sendo: é o **disparo de
mensagem** agendado (`Schedules`, com corpo, contato e `sendAt`). Ele não tem
título, duração nem local, e existiam **5 no banco inteiro**. Compromisso e
disparo dividem o mesmo calendário na tela e nada mais.

### NÃO há cópia do compromisso no banco do CRM

Nenhuma tabela nova, nenhum `googleEventId`. A agenda é a fonte da verdade e o
agente de IA também escreve nela: uma cópia aqui envelheceria em silêncio no dia
em que alguém remarcasse pelo celular, e o CRM passaria a afirmar um horário que
não existe mais. É o mesmo raciocínio do corpo do template buscado na fonte —
**cópia velha mente**.

De quebra não há evento fantasma para reconciliar, nem migration de dados.

### O fuso é DA AGENDA, e não é o mesmo para todo mundo

A armadilha mais cara desta funcionalidade, e ela é invisível. Medido na conta
`destaqueseapi@gmail.com` em 2026-08-20, nas **87 agendas**:

| Fuso | Agendas |
|---|---|
| `America/Sao_Paulo` | 83 |
| `America/Cuiaba` | 2 |
| `America/Campo_Grande` | 1 |
| `America/Boa_Vista` | 1 |

As três últimas são **UTC-4**. Cravar `-03:00`, ou converter pelo fuso do
navegador de quem digitou, marcaria o compromisso **uma hora fora** nesses
clientes — sem erro em log nenhum, e só descoberto pelo cliente que aparece na
loja na hora errada.

Por isso o instante viaja **sem fuso** (`2026-08-21T14:30`, que é exatamente o
que o `datetime-local` produz) e o `timeZone` da agenda vai no campo próprio que
o Google tem para isso. Valor com `Z` ou com offset é **recusado**: ele
significaria um instante absoluto, e aceitá-lo calado produziria justamente o
erro que o formato evita.

`GoogleCredentials.calendarTimeZone` guarda o fuso, gravado **no mesmo ato** em
que a agenda é escolhida — em dois passos haveria uma janela com a agenda nova e
o fuso antigo.

**Ao ler para editar, os 16 primeiros caracteres do `dateTime`.** O Google
devolve a hora no fuso do próprio evento; passar por `moment()` a converteria
para o fuso do navegador, e quem abrisse de São Paulo um compromisso de Cuiabá
veria 15:30 no lugar de 14:30 — e ao salvar **moveria** o compromisso.

### Escopo: os três, e não o `calendar` cheio

```
calendar.events                  ver e editar evento (substitui o calendar.readonly)
calendar.calendarlist.readonly   só a LISTA de agendas, para o seletor
userinfo.email                   qual conta conectou
```

`calendar.events` sozinho **não enxerga `calendarList`**, e sem ela o admin não
escolheria entre as 87 agendas. O `calendar` completo resolveria os dois de uma
vez e daria de brinde ACL, configurações e criação de agendas — permissão que o
CRM nunca precisou e que aparece na tela de consentimento do cliente.

### Token já emitido não ganha escopo novo — e a tela diz isso

`GoogleCredentials.scopes` guarda **o que a conta concedeu**, como
`MetaCredentials.scopes` já fazia para a Meta. Sem isso, a única forma de
descobrir que uma conexão é somente-leitura seria tentar marcar e levar 403 —
longe de quem clicou e sem dizer que a saída é reconectar.

- **Nulo conta como leitura**, nunca como escrita: as 6 conexões anteriores a
  2026-08-20 estão exatamente nesse caso. Não há backfill com palpite — a
  **renovação do token também devolve o `scope`**, então elas se declaram
  sozinhas na primeira renovação.
- O botão "Novo compromisso" **não existe** sem escrita, e no lugar dele o admin
  vê **"Reconectar para marcar compromissos"**. Sem essa frase, o recurso seria
  a ausência de um botão que ninguém nunca viu.
- Os escopos **não saem por API**: a tela recebe só o booleano
  `podeMarcarCompromisso`.

### Detalhes que não são preferência

- **PATCH, nunca PUT.** O `PUT` do Google substitui o evento inteiro:
  participantes, lembretes, anexos e a recorrência que não mandássemos seriam
  **apagados**. Numa agenda em que o agente também escreve, corrigir um horário
  destruiria o resto do compromisso sem dizer nada.
- **`sendUpdates=none`.** O compromisso é do cliente da loja, não um convite:
  sem isto o Google mandaria e-mail em nome da conta conectada para qualquer
  participante herdado.
- **Qualquer atendente marca; admin continua sendo para CONECTAR.** Quem combina
  o horário é quem está na conversa — a mesma régua da ficha do cliente. Exigir
  admin faria o compromisso ser combinado no WhatsApp e nunca chegar à agenda,
  que é o buraco que isto veio fechar.
- **Quem marcou fica na descrição** (`— Marcado por Ana, pelo CRM`), espelhando
  o `"Agendado pelo agente"` que já está lá. Editar **não empilha** uma segunda
  assinatura: a última linha marcada é removida antes de reescrever.
- **Compromisso de DIA INTEIRO não é editável pelo painel.** O formulário tem
  data e hora; salvar por ele converteria um evento de dia inteiro em evento com
  horário, calado. Excluir continua valendo — ali não há ambiguidade.
- **Ocorrência de série avisa que a alteração vale só para aquele dia**
  (`recorrente`, derivado de `recurringEventId`): `singleEvents=true` expande as
  recorrências, e quem acha que está mexendo na série inteira mexeria sem ver
  efeito nas outras.
- **Agenda somente-leitura aparece rotulada no seletor** ("— somente leitura").
  A lista vem com `minAccessRole=reader` e escolher uma delas é legítimo para
  VER; marcar nela daria 403. São 2 das 87.
- **Apagar o que já não existe é sucesso**, não erro: o Google responde 410 (e
  às vezes 404), e tratar isso como falha acusaria erro numa remoção que
  aconteceu.
- **Só a resposta do ÚLTIMO pedido pinta a tela.** Navegar rápido entre meses
  dispara buscas que voltam fora de ordem; o contador substituiu a bandeira de
  "efeito montado" porque agora a busca também é chamada à mão, depois de
  marcar, editar ou excluir.
- **O motivo do erro fica NA TELA do modal**, não só num toast de 2s: ele muda o
  que a pessoa faz em seguida (reconectar a agenda, trocar o horário).
- De passagem, `GoogleEventModal` deixou de ter as cinco cores do modo claro
  cravadas (`#999`, `#3A3A42`, `#6B6B72`) e passou a usar os tokens do tema.

42 testes em `helpers/__tests__/compromissoDoGoogle.spec.ts` (29) e
`services/GoogleCalendarServices/__tests__/CompromissoDoGoogleService.spec.ts`
(13).

### Para subir: um OAuth client DEDICADO, e uma reconexão só

Decisão do Fabio em 2026-08-20. O client `381609332181` é compartilhado com as
automações da casa (n8n), e o CLAUDE.md já recomendava separar — dar **escrita**
na agenda a um client compartilhado seria andar na direção errada.

A boa notícia: **trocar de client e trocar de escopo custam a MESMA reconexão.**
O refresh token é amarrado ao client, então mudar o client já invalidaria os 6
tokens de qualquer jeito — e a mudança de escopo também exige reconectar. Feitas
juntas, cada empresa reconecta **uma vez**.

1. Criar um **OAuth client novo** no Google Cloud, só para o CRM.
2. Cadastrar o redirect **exato**, sem barra no fim:
   `https://api2.destaqueseagora.com.br/google-calendar/callback`
3. Trocar `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` no stack file da VPS. **O
   código não muda** — os nomes das variáveis são os mesmos.
4. `docker stack deploy` (pega as variáveis) **e** `service update --force`
   (pega a imagem) — os dois, como sempre.
5. As 6 empresas reconectam a agenda: 5, 6, 7, 9, 10 e 15.

**NÃO reconecte nenhuma empresa antes do passo 3.** O código subiu em
2026-08-20 pedindo os escopos novos, mas enquanto o `GOOGLE_CLIENT_ID` for o
`381609332181`, reconectar concede **escrita na agenda ao client compartilhado
com as automações** — exatamente o que a decisão de usar client dedicado quis
evitar. Até a troca, o certo é a tela ficar como está: as 6 conexões continuam
lendo normalmente (conferido em produção logo após o deploy:
`conectado=true, podeMarcarCompromisso=false` nas seis) e o botão "Novo
compromisso" simplesmente não aparece.

**O risco a vigiar:** `calendar.events` é escopo **sensível**, e a lista de
escopos da tela de consentimento é do **projeto**, não do client. Acrescentá-lo
pode mandar o app de volta para verificação — e, enquanto isso, a janela de 7
dias do modo "Teste" volta a valer. É o mesmo gargalo do App Review do Instagram
e do `whatsapp_business_manage_events`. Se as agendas começarem a cair
semanalmente depois deste deploy, é isso, e não o código.

**`include_granted_scopes` continua proibido** — foi ele que fez o token da
Agenda herdar Gmail e Drive em 2026-08-03.

---

## Agendar mensagem por TEMPLATE (2026-11-13)

O modal de agendamento (`components/ScheduleModal`: relógio do campo de
mensagem, menu ⋮ da conversa, Kanban e a tela `/schedules`) tem **Texto |
Template**. Mensagem agendada costuma sair com a janela de 24h já fechada, e
texto livre a Meta recusa — template passa.

- Colunas `Schedules.templateName`, `templateLanguage`, `templateVariables`
  (JSON `{ "1": "valor" }`), migration `20261113120000`. Nome nulo = texto.
- Regras puras em `helpers/templateDoAgendamento.ts` (6 testes). Nome em branco
  no corpo do PUT volta o agendamento para texto; ausente não mexe.
- Envio: `ScheduleServices/EnviarTemplateAgendadoService`, chamado pelo job
  `SendScheduledMessages` quando há `templateName`. Pelo `EnviarTemplatePeloCanal`
  (a implementação única). Variáveis aceitam as do contato (`{{firstName}}`),
  resolvidas no envio; variável que fica vazia = ERRO, não envio quebrado.
- **Sem atendimento** (agendado pela tela, só com o contato): sai pela conexão
  da última conversa dele que aceita template; sem nenhuma, pela conexão de
  template da empresa (padrão primeiro), achando/abrindo o atendimento.
- `body` guarda só a PRÉVIA (lista e calendário); o histórico grava o corpo que
  o sender busca na Meta. Anexo não vale com template (o botão some).
- De dentro da conversa o seletor lista só os templates da conexão do
  atendimento (`TemplatePicker` com `whatsappId`, `freeSolo={false}`); na tela
  de Agendamentos, a união de todas as conexões.

## Variáveis de template na automação do Kanban e no funil (2026-11-16)

A ação "Enviar template" da coluna e o passo de template do funil mandavam o
template SEM parâmetros: template com `{{n}}` era recusado pela Meta (132000).
Agora cada variável é configurada uma vez e resolvida no envio, contra o
atendimento (commit `76ff973`).

- **Formato** = o da campanha (`helpers/variaveisDaCampanha`): `{ "1": {origem,
  campo, valor, padrao} }`. Origens: `fixo`, `contato` (nome, primeiroNome,
  numero; nome exige reserva) e a nova **`card`**: `campo` é o NOME de um
  campo personalizado do card (`TicketCustomFields`), ex. "Valor da promoção".
  Maiúscula, espaço e acento não contam (`chaveDoCampoDoCard`).
- Onde mora: Kanban em `actions[].templateVariables` (JSON das ações);
  funil em `MessageFunnelSteps.templateVariables` (TEXT, migration
  `20261116190000`), validado no `SalvarFunilService` por `conferirVariaveis`.
- Envio: `TemplateServices/VariaveisDoTemplateParaOTicketService` lê o contato
  e, só se alguma variável usa `card`, os campos do card; devolve `components`
  (`componentesPorContato`). Variável que ficaria vazia **não envia**: no
  Kanban vira falha na gaveta de execuções com o nome do campo; no funil o
  passo é pulado com WARN `[funil]`. Campo do card vazio usa o "Se vazio"
  (`padrao`) quando existe.
- `GET /kanban-automations/campos-do-card` (`CamposDoCardUsadosEmTemplatesService`):
  nomes de campo do card usados por automações ativas e passos de funil da
  empresa. O detalhe do card (`CardDetailsModal`) mostra os que faltam no card,
  prontos para preencher.
- Tela: `components/TemplateComVariaveis` (seletor + linhas;
  `mostrar="seletor"|"variaveis"` no funil, que separa os dois na grade) e
  `CampaignTemplateVariables` com `permitirCampoDoCard` (a opção só existe
  onde há card — a campanha não tem).
- Campanha e agendamento NÃO mudaram.
- Não testado com envio real no dia do deploy.

5 testes em `helpers/__tests__/variaveisDoCard.spec.ts`.

## O funil da conexão, à vista (2026-11-13)

`Whatsapps.pipelineId` (lido por `pipelineDaConexao`, no `FindOrCreateTicketService`
e no `/api/kanban/card`) já existia, mas o campo ficava no FIM do modal da
conexão e só aparecia com mais de um funil — ninguém achava. Agora:

- O campo **"Funil onde os cards desta conexão são criados"** fica logo abaixo
  do nome; com um funil só aparece desabilitado, dizendo para criar outro em
  Kanban › Funis. Vale para atendimentos NOVOS; os cards existentes não mudam.
- A lista de Conexões tem a coluna **Funil** (sem escolha: "<1º funil> (padrão)").
- **Criar** conexão ignorava o funil (só a edição gravava). Corrigido no
  `CreateWhatsAppService`; criar e editar conferem que o funil é da empresa.
- Conexão criada pelo Embedded Signup nasce no padrão; escolha editando depois.

## A tela branca depois do deploy (2026-08-21)

`components/ChunkErrorBoundary`, montado em `routes/index.js` logo dentro do
`BrowserRouter`. O projeto **não tinha error boundary nenhum** — conferido:
zero `componentDidCatch` em todo o frontend.

### O que produzia a tela branca

As 42 telas internas entram por `lazy`, e o nome de cada arquivo leva um hash
que **muda a cada deploy**. A aba que já estava aberta continua pedindo os
nomes velhos — e o `serve -s`, que é quem serve o build, **não responde 404
para arquivo inexistente: responde 200 com o `index.html`**. Medido em
2026-08-21, minutos depois de um deploy:

```
main.606b9ff9.chunk.js (build anterior) → 200  text/html                 7.799 bytes
main.82940c48.chunk.js (build atual)    → 200  application/javascript  222.830 bytes
```

O webpack busca o chunk por `<script>`; o navegador recebe HTML, o script não
registra o chunk, e a promessa do `lazy` rejeita com `ChunkLoadError`. Sem
limite de erro, o React desmontava a árvore inteira e sobrava a tela branca —
sem nada que a pessoa pudesse fazer além de descobrir sozinha o Ctrl+Shift+R.

**Não é cache mal configurado.** O `index.html` já vai com `Cache-Control:
no-cache` e os assets com `immutable`, que é o certo — por isso um F5 comum
resolve. O que quebra é a aba que ficou aberta atravessando o deploy.

### Duas reações, porque são dois problemas

| | |
|---|---|
| Arquivo que sumiu (deploy novo) | **recarrega sozinho** — é recuperável, e o reload traz o `index.html` novo |
| Qualquer outro erro | **não recarrega**: mostra o que houve e deixa o botão com a pessoa |

Recarregar em erro genérico seria um laço com cara de piscada, e a pessoa nunca
veria a mensagem que explica o problema. Por isso `ehFalhaDeChunk` é uma régua
**apertada**: o `name === "ChunkLoadError"` e as mensagens de "Loading chunk".

### A trava do reload é UMA, compartilhada com o socket

`helpers/recarregarUmaVez` foi **extraído** do `SocketContext`, que já
recarregava a página por outro motivo (token vencido na reconexão). Duas travas
separadas se ignorariam, e dois motivos de recarga na mesma janela produziriam
justamente o laço que cada uma sozinha evita.

São duas travas dentro dele, e a segunda é a que importa: a variável de módulo
morre no reload, e o `sessionStorage` (30s) é o que corta o ciclo entre um
carregamento e o seguinte — a forma que o laço tomou em 2026-08-20. **A chave
continua se chamando `socketRecarregouEm`**, nome histórico mantido de
propósito: trocá-lo abriria uma janela em que a aba velha e a nova não se
enxergam.

`recarregarUmaVez` agora devolve `true` só quando a recarga foi mesmo
agendada. Sem isso, uma recarga suprimida pela trava deixaria a tela dizendo
"Atualizando o painel…" para sempre, e sem o botão.

### Onde ele fica, e por quê

Dentro do `BrowserRouter` e por FORA do `AuthProvider`: ele precisa cobrir os
**dois** `Suspense` — o de fora (telas públicas) e o de dentro (a navegação do
app) —, que é de onde o erro sobe. Um limite abaixo deles não veria nada. E
fica dentro dos `ThemeProvider` (o `App` os monta em volta de `<Routes />`),
então a tela de recuperação nasce no modo certo, claro ou escuro.

A mensagem técnica do erro vai **à vista** na tela, em fonte monoespaçada: é
ela que a pessoa copia para contar o que houve, e sem ela o relato vira "deu
erro". A pilha inteira continua indo para o console.

Sem teste: o frontend não tem infraestrutura de teste neste projeto.

---

## O botão Novo: sem fila, e abre o que já existe (2026-08-21)

`components/NewTicketModal`, o modal do botão **Novo** da lista de
atendimentos (e o mesmo de Contatos e do FlowBuilder).

### O campo de fila saiu

Decisão do Fabio. Ele era um `Select` obrigatório e **sempre vazio**: a tabela
`Queues` não tem uma linha no banco inteiro, porque nesta operação quem atende
primeiro é o agente de IA e o ticket nasce sem fila. Pior, havia isto no
começo do `handleSaveTicket`:

```js
if (selectedQueue === "" && user.profile !== 'admin') {   // saiu
```

Ou seja: **nenhum atendente conseguia criar atendimento pelo Novo** — só
admin. É o mesmo defeito que o modal de transferência tinha até 2026-08-19, no
mesmo formato (campo de fila obrigatório, sem fila cadastrada em lugar nenhum).

O `queueId` continua no contrato do `CreateTicketService` — a API externa e
outras telas podem mandar; o que parou de mandar foi o modal.

### Contato que já tem atendimento aberto: abre, não recusa

`CreateTicketService` chamava `CheckContactOpenTickets`, que lança
`ERR_OTHER_OPEN_TICKET`. Agora ele **procura e devolve** o atendimento em
aberto, e a tela navega para ele — o que o botão Novo quer dizer é "quero
falar com esta pessoa", e a resposta certa, quando a conversa já existe, é
abrir a conversa.

**Nada é tocado no atendimento encontrado** — nem status, nem dono. Ele pode
ser de outro atendente, e reatribuí-lo aqui roubaria a conversa de alguém por
causa de um clique em Novo. Quem quer assumir usa o **Aceitar**.

A régua da busca é a mesma que a guarda usava: **sem conexão escolhida procura
em qualquer uma; com conexão, só naquela.** É o que permite, numa empresa de
dois números (Ritech: Varejo e Atacado), a mesma pessoa ter conversa nos dois.

**`CheckContactOpenTickets` NÃO foi alterado** — ele continua valendo no
`UpdateTicketService`, que é outra pergunta (mover um atendimento para uma
conexão onde o contato já tem outro em aberto). Mudar o helper mexeria nos dois
de uma vez.

### O `catch` fingia que o erro era um ticket

```js
const ticket = err.response.data.error;   // isto é uma STRING
...
onClose(ticket);                          // passada adiante como atendimento
```

O pai (`handleCloseOrOpenTicket`, idêntico nas três telas) só navega quando o
objeto tem `uuid`. Com uma string, o efeito visível era **o modal fechar e nada
acontecer** — e o ramo seguinte ainda leria `ticket.user.name` de uma string.
Hoje o `catch` mostra o motivo e **mantém o modal aberto**.

### Detalhes

- **`jaExistia` é bandeira de RESPOSTA, não coluna** (`setDataValue`, o mesmo
  recurso já usado para o referral e o próximo agendamento). Sem ela a tela
  não teria como dizer que abriu em vez de criar, e quem clicou estranharia
  encontrar mensagens antigas numa conversa que acabou de "criar".
- **A busca ganhou `companyId`**, que a guarda não tinha.
- Saíram junto o `<ShowTicketOpen>` comentado (o componente **não existe** no
  projeto) e as chaves `newTicketModal.selectQueue` e `searchQueueError`, que
  ficaram sem leitor nos três idiomas.

### O contato novo nasce com o 55

`components/ContactModal` — o modal que o "Adicionar «nome»" do Novo abre, e
o mesmo do cadastro pela tela de Contatos. No CADASTRO o campo de telefone já
vem com **55**; na EDIÇÃO ele fica vazio até o contato chegar do servidor,
senão o "55" pisca no lugar do número real.

**Preencher o campo não basta, e é por isso que existe `comDdiDoBrasil`.** Quem
COLA um número por cima apaga o prefixo sem perceber — e colar é o caso mais
comum, porque o número vem de outro lugar. Contato gravado sem DDI não recebe
mensagem, e o defeito só aparece no primeiro envio, longe de quem cadastrou.

A regra só acrescenta o 55 em número com **cara de brasileiro**: 10 dígitos
(fixo ou celular antigo) ou 11 (celular com o 9). Mais curto é digitação pela
metade; mais longo já tem DDI de algum país. Carimbar 55 nos dois inventaria um
telefone que não existe.

**O 9º dígito não é tocado aqui.** Quem trata as duas grafias é o
`helpers/numeroBrasileiro` do backend, e uma segunda régua divergiria dele —
foi esse defeito que obrigou a mesclar 43 contatos à mão em 2026-07-17.

O `SendTemplateModal` também aceita número digitado e **não** passa por isto
ainda; se um contato criado por lá aparecer sem DDI, é o mesmo conserto, com o
helper já exportado.

7 testes em `TicketServices/__tests__/CreateTicketService.spec.ts`.

---

## Aceitar um atendimento abre a conversa (2026-08-18)

Clicar em **Aceitar** deixa o ticket aberto **e pronto para responder**: a
conversa no painel da direita com o campo liberado, e a lista da esquerda na
aba **Atendendo**, onde o ticket foi parar.

São **dois** botões Aceitar, e os dois passam pelo mesmo caminho: o do card na
lista (`TicketListItemCustom`) e o do cabeçalho da conversa
(`TicketActionButtonsCustom`).

### O canal é o `TicketsContext`, e o `code` diz o que aconteceu

`setCurrentTicket({ ...ticket, status: "open", code: "#open" })`. O `code` já
era o canal, e a convenção já existia — só o desktop não a usava:

| quem chama | `code` | o que significa |
|---|---|---|
| `handleSelectTicket` (clique no card) | `uuidv4()` | selecionei um ticket para olhar |
| os dois botões Aceitar | `"#open"` | **acabei de abrir este atendimento** |

O `uuid` é um valor novo a cada clique porque selecionar o **mesmo** ticket
duas vezes precisa disparar o efeito de novo; sem isso, o objeto não muda e
nada reage.

**Os dois sinais precisam continuar distintos.** É o que permite espiar um
pendente sem a lista pular de aba: só aceitar troca.

### Os dois sintomas, que não eram a causa

1. **O botão do card navegava com `history.push` cru.** Como clicar num
   pendente já abre a conversa em modo leitura (desde `4bfdf72`), no fluxo
   normal a URL **já era a mesma** — o push não remontava nada e o painel ficava
   preso no modo leitura: o atendimento aceito, e ainda assim sem deixar
   digitar.
2. **O painel só sabia do novo status pelo socket.** Evento que demora ou se
   perde deixava a tela travada num estado que o próprio usuário acabara de
   mudar. Agora o `Ticket` refaz o `fetch` ao ver o `#open` — quem clicou não
   fica esperando a volta de um evento para ver o efeito do próprio clique.

### O `delete` do socket significa DUAS coisas (a causa raiz)

`UpdateTicketService` emite, a cada troca de status, um `delete` para as salas
do status **antigo**:

```ts
io.to(`company-${companyId}-${oldStatus}`)...emit(..., {
  action: "delete", ticketId, motivo: "mudouDePainel"
});
```

Ele quer dizer **"tire o card DESTA lista"**, não "o ticket foi apagado" — o
ticket segue vivo, e o `update` logo abaixo o entrega já no painel novo.

**Só que quem está com a CONVERSA aberta escuta o mesmo canal.** O componente
`Ticket` lia esse `delete` como remoção e fazia `history.push("/tickets")`:
aceitar um atendimento **expulsava quem aceitou**, a lista ia para Atendendo e
a direita voltava para "Selecione um ticket para começar a conversar".

| payload | o que houve | a conversa aberta |
|---|---|---|
| `delete` **sem** motivo | apagado de verdade (`DELETE /tickets/:id`) | **sai** para `/tickets` |
| `delete` + `motivo: "mudouDePainel"` | só mudou de lista | **fica** |

- **Marcamos o caso específico, não a remoção de verdade.** Os outros
  emissores de `delete` (fechamento por inatividade em `wbotClosedTickets`, e o
  do Baileys) seguem com o comportamento que já tinham; marcar pelo outro lado
  mudaria os três de uma vez.
- **Degrada com segurança:** frontend novo com backend velho não vê o campo e
  volta ao comportamento antigo. Campo desconhecido é ignorado pela lista, que
  só olha `action` e `ticketId`.
- **O `update` NÃO leva motivo** — ele não é anúncio de saída, é o ticket novo.

Esta é a causa raiz do "aceitar não abre a conversa". Os dois sintomas
descritos logo acima — o `history.push` cru do card e o painel preso em modo leitura
— eram reais e foram corrigidos antes, mas nenhum deles era isto: enquanto o
`delete` expulsasse, qualquer correção na navegação seria desfeita meio segundo
depois, por um evento.

4 dos testes em `__tests__/UpdateTicketService.eventos.spec.ts` cobrem isto. O
mock de socket ali **captura** o payload em vez de engoli-lo — é no payload que
mora a diferença, e um mock que só devolve `jest.fn()` deixaria o bug passar
inteiro.

### Detalhes que não são preferência

- **A lista pula para Atendendo porque o ticket sai de Aguardando.** Ficar
  parado ali faria o ticket recém-aceito sumir da vista bem na hora de
  responder.
- **`marcaDeAbertura` sai para uma variável** antes do array de dependências:
  `currentTicket?.code` ali não é checável estaticamente e o lint avisa. Mesma
  armadilha documentada no `KanbanChatDrawer` e na Agenda.
- Saíram duas linhas comentadas que tentavam trocar a aba com
  `handleChangeTab` — aquela função não existe nesse componente.

O `TicketsAdvanced` (mobile) usa o mesmo `#open` para mostrar a conversa, e não
foi tocado.

---

## A saudação do atendente ao aceitar (2026-09-25)

Clicar em **Aceitar** manda ao cliente a apresentação de quem assumiu — "Bom
dia Maria! Meu nome é Hellen e vou prosseguir com seu atendimento". Ligável por
empresa em Configurações › Opções › **SAUDAÇÃO AO ACEITAR**, com um texto
padrão, e um campo **Saudação ao aceitar** no cadastro do usuário para quem
quiser o próprio.

- Regras puras: `helpers/saudacaoAoAceitar.ts`.
- Envio: `TicketServices/EnviarSaudacaoAoAceitarService.ts`, chamado pelo
  `UpdateTicketService` no mesmo `if` do webhook do agente e da linha do tempo.
- Chaves: `Settings.sendGreetingAccepted` (o interruptor, **que já existia**) e
  `Settings.greetingAcceptedMessage` (o texto). Coluna `Users.acceptGreeting`.

### Metade disso já existia, e era pior do que não existir

O atendechat trazia a saudação com o texto **cravado no bundle**, em português,
dentro do `handleAcepptTicket` de `TicketListItemCustom` — ou seja, **um dos
três botões Aceitar**. Ele ainda lia `GET /settings` INTEIRO a cada clique para
descobrir se podia mandar, e `settingIndex[0].value` estourava na empresa que
não tivesse a chave.

Medido em 2026-09-25: **57 das 59 empresas têm a chave, todas `disabled`**, e
**nenhuma tela mostra esse interruptor** — a chave de tradução
(`sendGreetingAccepted.title`) existe nos três idiomas e nenhum componente a
usa. O recurso era inalcançável.

### A dor estava medida, e o formato dela desenhou o recurso

Quatro empresas mantêm a saudação como **resposta rápida digitada à mão** —
**516 mensagens** já enviadas assim:

| empresa | atalhos | envios |
|---|---|---|
| Dionisio - DicaCell | `BD HELLEN`, `BT HELLEN`, `BD BIA`, `BT BIA` | **435** |
| Wellington - AssisTech | — | 78 |
| Renan - Rc Tech | `a02` (Gabriel), `a11` (Adriana), `apr` | — |
| Richardson - Ritech | `SAUDAÇÃO KARINE`, `saudação` (Evillyn) | — |

Repare no que os atalhos dizem: o texto varia **por atendente** e **por
turno**. O turno o `{{ms}}` do Mustache já resolve sozinho; a pessoa é o que a
precedência resolve. Volume de aceites pelo painel em 30 dias, para calibrar:
IBTECH 3.080 · Loja Conectados 1.001 · RC Tech 779 · Ritech 676.

### O texto do ATENDENTE vence o da empresa

Mesma forma de `Users.commissionRate` sobre `Settings.salesCommissionRate`: o
padrão é o que dá saudação à loja inteira sem ninguém configurar nada, e a
sobrescrita atende quem quer texto próprio — que na base medida é quase todo
mundo que já usava resposta rápida.

**Texto em branco no atendente NÃO é "não mandar nada"**, é "não configurei", e
cai no padrão. Um campo vazio lido como proibição seria impossível de
adivinhar, e o caso comum é o atendente que nunca abriu o próprio cadastro.

### `{{atendente}}` não existia, e foi por isso que o texto era cravado

O `helpers/Mustache` conhecia `{{ms}}`, `{{firstName}}`, `{{name}}`,
`{{protocol}}` e `{{hora}}` — todos sobre o CONTATO. O nome de quem responde
não é propriedade do contato, e era por isso que a versão herdada interpolava
o nome do usuário dentro do JavaScript, o que torna o texto impossível de
configurar. Ele ganhou um terceiro parâmetro opcional (`extras`), sem mexer na
assinatura dos quinze chamadores que só passam o contato.

São **dois** nomes, e não um: a RC Tech assina "Gabriel Santos" e a DicaCell
assina "Hellen". `{{atendente}}` e `{{primeiroNomeAtendente}}`. Sem atendente
os dois ficam vazios, nunca com um rótulo inventado — a frase perde o nome e
continua fazendo sentido, enquanto um "(atendente)" no meio lê como defeito.

### A bandeira é opt-in EXPLÍCITO, e não uma dedução

`saudacaoAoAceitar` no `UpdateTicketService`, mandada só pelos três botões
Aceitar do painel (`enviarSaudacao: true` no corpo do `PUT /tickets/:id`).

O mesmo ramo `pending -> open` é alcançado por caminhos em que a apresentação
seria errada:

| caminho | por que NÃO manda |
|---|---|
| `AcceptTicketFromPhoneReply` | o atendente já respondeu pelo aparelho; a saudação chegaria DEPOIS da resposta dele |
| `AssumirTicketAoResponderService` | idem, pelo painel |
| `AssumirTicketAoEnviarTemplateService` | acabou de disparar um template para o mesmo cliente |
| `DistribuirAtendimentoService` | o rateio dá dono na 1ª mensagem, sem nenhum humano ter entrado |
| automação "Vincular Responsável" | ninguém clicou em nada |

Com dedução (por `actionUserId` ou `actionOrigin`), cada caminho novo que
abrisse um atendimento nasceria mandando mensagem ao cliente sem ninguém ter
pedido — e quando alguém nota, ela já chegou. Mesma forma do
`paraFilaDeSuporte` e do `naoPausarAgente`. **Bundle antigo não manda a
bandeira e simplesmente não vê a saudação**, que é o lado certo para degradar.

### `AUTOR_SISTEMA`, e o que isso custa

A mensagem leva o nome da pessoa, mas ela não a escreveu: saiu de uma
configuração. O selo da conversa escreve "Envio automático do sistema", a mesma
família do aviso de O.S. e do encerramento por inatividade.

Creditá-la ao atendente (`origin: "user"`) teria um custo que não é de
vocabulário: o relatório **celular × CRM** conta as respostas humanas por
`origin`, e cada aceite viraria uma "resposta pelo CRM" — o indicador de adoção
do painel subiria sozinho a cada clique.

> **O que isso NÃO evita, e vale saber antes de ligar:** o "Tempo até a 1ª
> resposta" (`messageTimes`, no Dashboard e nos Relatórios) conta a primeira
> mensagem `fromMe` seja qual for a origem. Com a saudação ligada, ele passa a
> medir o tempo até o ACEITE. Nas quatro empresas que já mandavam a saudação
> por resposta rápida isso já acontece hoje; nas outras, a mediana cai no dia
> em que o interruptor for ligado.

### Detalhes que não são preferência

- **Nasce DESLIGADA, e ausente = desligado.** As 57 linhas existentes já estão
  em `disabled`, e as **2 empresas sem a chave** — a DicaCell é uma delas,
  justamente a que mais usa a saudação à mão — ficam de fora por esta regra e
  não por sorte. Isto manda mensagem para o cliente da loja: ligar em 59
  empresas por efeito de um deploy é a surpresa cara que este projeto evita.
- **Só a transição `pending -> open`.** Reabrir um atendimento encerrado passa
  pelo mesmo `status: "open"` e pela mesma bandeira; sem esta guarda, o cliente
  que volta a escrever meses depois receberia de novo a apresentação de alguém
  que ele já conhece.
- **A janela de 24h é conferida ANTES**, e só no canal que tem janela. Aceitar
  quase sempre acontece logo depois de o cliente escrever, mas um pendente
  parado há três dias é texto livre recusado — e a recusa chegaria como erro no
  meio de um aceite que deu certo.
- **Sem atendente não manda**: a frase inteira é sobre quem assumiu.
- **O `companyId` entra na BUSCA do usuário**, não numa conferência depois — o
  nome dele vai DENTRO de uma mensagem para o cliente desta loja.
- **NUNCA lança, e a garantia mora no serviço.** Ele é disparado **sem
  `await`** (esperar a volta da Meta poria o botão Aceitar para pensar), e no
  Node uma promessa solta que rejeita derruba o processo — a mesma armadilha já
  anotada no `retomarAgenteAoSairDaColuna`.
- **Ligado e sem texto é um estado legítimo** (a empresa pode ter posto a
  saudação no cadastro de cada atendente) **e silencioso**. A tela avisa em
  laranja em vez de recusar, senão o admin ligaria o interruptor, não veria
  mensagem nenhuma e procuraria defeito no envio.
- **`Users.acceptGreeting` é TEXT.** A saudação real da DicaCell tem emoji,
  negrito e três linhas; um `VARCHAR(255)` viraria 500 na cara de quem acabou
  de digitar, como já aconteceu com `TicketNotes.note`.
- **O campo do usuário fica no bloco de admin** porque o `PUT /users/:id` já
  exige admin — o atendente comum não salva o próprio cadastro. Na RC Tech são
  3 `user` e 3 `admin`, então lá é o admin quem monta a saudação de cada um.
- Grupo não recebe: não há a quem se apresentar, e a Cloud API não fala com
  grupo.

Schema provado contra a produção em transação revertida antes do deploy: a
coluna criada com os **192 usuários** nascendo sem saudação, o texto com emoji
e quebra de linha lido de volta inteiro, a consulta real das duas chaves (que
devolveu **zero linhas** na DicaCell — é ela que não tem a chave) e a gravação
do texto padrão pela tela.

36 testes em `helpers/__tests__/saudacaoAoAceitar.spec.ts` (22),
`TicketServices/__tests__/EnviarSaudacaoAoAceitarService.spec.ts` (14, nos
quais o mais importante é o do caminho que NÃO manda) e 7 em
`UpdateTicketService.saudacao.spec.ts`.

---

## Pesquisa de satisfação ao finalizar (2026-10-20)

Configurações › Opções › **PESQUISA DE SATISFAÇÃO** (`Settings.pesquisaSatisfacao`,
`pesquisaSatisfacaoPergunta`, `pesquisaSatisfacaoAgradecimento`; **nasce
desligada**). Ligada, quem clica em **Finalizar** dispara para o cliente uma
**lista interativa** do WhatsApp com a nota de 1 a 5 (5 Excelente … 1 Péssimo).
Pedido do Fabio: nota 1–5, sem template (a janela ainda está aberta), o
atendimento fecha na hora.

- Regras puras: `helpers/pesquisaDeSatisfacao.ts` (`lerNota`, escala, textos).
- Envio: `SatisfactionSurveyServices/EnviarPesquisaDeSatisfacaoService`, chamado
  sem `await` no ramo `closed` do `UpdateTicketService`.
- Resposta: `ResponderPesquisaDeSatisfacaoService`, no `HandleOfficialWebhook`
  ANTES do `FindOrCreateTicketService` (que reabriria o ticket).
- Relatório: `GET /reports/satisfaction` (admin) → bloco "Pesquisa de
  satisfação" em `/reports` (só aparece se alguma pesquisa saiu no período).
- Tabela `SatisfactionSurveys`: uma linha por pesquisa ENVIADA (`rate` nulo =
  sem resposta), para a taxa de resposta existir.

### A avaliação herdada do atendechat SAIU

`userRating` + `Whatsapps.ratingMessage` + `handleRating`: o interruptor estava
`disabled` nas 72 empresas e nenhuma tela o mostrava; 0 notas em `UserRatings`.
E era pior que morta: mandava "1 a 3" e **segurava o ticket aberto** até a nota,
que só o Baileys lia — no canal oficial o atendimento nunca fecharia. O ramo saiu
do `UpdateTicketService`; o `handleRating` do Baileys ficou (nunca dispara:
`ratingAt` não é mais preenchido). `UserRatings` continua no banco, sem escritor.

### Regras que não são preferência

- **Só quando uma PESSOA finaliza** (`actionUserId`). Fechamento por
  inatividade, automação de coluna, `/encerrar` e scripts não mandam: uma limpeza
  de 300 parados viraria 300 pesquisas.
- **Só canal `official`** (70 de 82 conexões): é o único em que a resposta é
  lida. Mandar por outro canal reabriria o ticket com um "5" dentro.
- **Só com a janela de 24h aberta**; sem template, por decisão.
- **A lista NÃO é template** — é mensagem de sessão (`sendOfficialList`).
- **Avaliado = o dono ANTES de finalizar** (`oldUserId`), com o nome copiado.
  Nulo = FixIA.
- **Uma pesquisa em aberto por contato**: mandar outra encerra a anterior.
- **A resposta vale 24h e não reabre o atendimento**: é gravada na conversa
  fechada e respondida com o agradecimento. Não vai para o agente de IA (nem a
  pergunta nem a nota) — um `fromMe` nosso depois do `ticket.closed` pausaria o
  robô.
- **Mensagem que não é nota ENCERRA a pesquisa** e segue o caminho normal.
  `lerNota` é apertado: "5 minutos" e "3 parcelas" não são nota.
- A nota é gravada com `UPDATE ... WHERE answeredAt IS NULL`: dois toques não
  gravam duas.

19 testes em `helpers/__tests__/pesquisaDeSatisfacao.spec.ts`,
`SatisfactionSurveyServices/__tests__/` e no `UpdateTicketService.eventos.spec.ts`.

---

## Escolher o atendente ao aceitar — a loja de um computador só (2026-09-28)

Configurações › Opções › ATRIBUIÇÃO DE ATENDIMENTO › **Escolher o atendente ao
aceitar** (`Settings.escolherAtendenteAoAceitar`, `enabled`/`disabled`, **nasce
desligado**). Pedido do Fabio: há lojas com um computador e um login aberto o
dia inteiro, e quem responde varia.

Ligado, os **três** botões Aceitar (card da lista, cabeçalho da conversa e
gaveta do Kanban) abrem **"Quem vai atender?"** com os usuários da empresa. O
atendimento fica no nome de quem foi escolhido — pelo `PUT /tickets/:id` de
sempre, só com outro `userId` —, e daí em diante:

| | de quem é |
|---|---|
| assinatura `*Nome:*` da mensagem | do dono do atendimento (`MessageInputCustom`, prop `ticketUser`) |
| selo de autoria / `Messages.userId` | do dono (`AutorDaRespostaNoPainelService`, no `MessageController.store`) |
| saudação ao aceitar (nome e texto próprio), marcador "aceitou" da linha do tempo, "Atribuído a" | do dono — o `UpdateTicketService` passa `ticket.userId` ANTES do `actionUserId` |

- Hook `hooks/useEscolhaDeAtendente` (`pedirAtendente()` devolve o id ou
  `null` = desistiu) e `components/EscolherAtendenteModal`. Desligado, devolve o
  logado na hora, sem abrir nada.
- **Um clique no nome já escolhe.** O passo se repete em todo aceite; errou,
  o Transferir corrige.
- **O interruptor é lido de `GET /settings` e guardado 60 s por empresa**; a
  tela de Opções o esquece ao salvar, senão quem acabou de ligar não veria o
  seletor.
- **Ligado, a aba Equipe mostra todos** (`showAll`), inclusive para login de
  perfil `user`: com o recorte "os meus", o atendimento aceito em nome de outra
  pessoa sumiria da tela do próprio computador que vai respondê-lo. O backend
  já aceitava `showAll` de qualquer perfil.
- **O crédito da resposta só muda com o interruptor ligado.** Numa loja com um
  computador por pessoa, o supervisor que escreve na conversa de outro escreveu
  ele mesmo.
- **O dono é conferido contra a EMPRESA** (`User.count`): o `PUT /tickets/:id`
  não valida o `userId` do corpo, e sem isso um id solto creditaria as
  mensagens a um usuário de outro cliente do CRM.
- **Nunca lança**: na dúvida, vale quem está logado.
- **A saudação e o marcador de aceite usavam QUEM CLICOU** (`actionUserId`
  primeiro) e foram invertidos no mesmo dia: o login do balcão se apresentaria
  ao cliente no lugar de quem vai atender. No aceite comum os dois são o mesmo,
  então nada muda para quem não usa a opção.
- **Reabrir um encerrado não pergunta** — o pedido é sobre o aceite.
- O `assumirAoResponder` continua atribuindo ao LOGADO (responder um pendente
  sem clicar em Aceitar não passa pelo seletor).

6 testes em `TicketServices/__tests__/AutorDaRespostaNoPainelService.spec.ts`.

---

## Marcar o atendimento como não lido (2026-08-21)

Item **"Marcar como não lida"** no menu ⋮ da conversa. O atendimento volta para
a lista com o contador, para quem leu e não pode tratar agora.
`services/TicketServices/MarcarComoNaoLidoService.ts`,
`POST /tickets/:ticketId/unread`.

### Marcar SAI da conversa, e isso não é enfeite

**Abrir a conversa zera o contador**: o `GET /messages/:ticketId` chama o
`SetTicketMessagesAsRead`. Ficando na tela, a próxima carga da conversa
desfaria a marcação e o botão pareceria não funcionar. Por isso o item marca e
volta para `/tickets` — que é também o que o WhatsApp faz.

Pelo mesmo motivo, reabrir o atendimento zera de novo. É o comportamento
esperado, não defeito.

### O contador é RECONTADO, não cravado em 1

Conta as mensagens do cliente que chegaram **depois da última resposta nossa** —
o número que estava lá antes de alguém abrir a conversa. Numa conversa em que o
cliente mandou seis mensagens seguidas, marcar "1" faria o atendente achar que
perdeu só a última.

Com piso de 1: zero devolveria a lista exatamente como estava, e o clique
pareceria não ter feito nada.

### `Messages.read` NÃO é tocado

Aquela coluna alimenta o `chatModify({ markRead })` do Baileys — ela diz ao
WhatsApp **do cliente** que a mensagem foi vista. Desmarcá-la aqui tentaria
"des-ler" no aparelho dele, que não é o que se quer: **o não lido é um lembrete
nosso, interno**.

### Detalhes

- **Só em atendimento aberto.** Num encerrado o contador não devolve nada para
  ninguém tratar.
- **Reusa o `EmitTicketUpdate`**, então a lista de todo mundo reflete na hora —
  o reducer da tela substitui o ticket inteiro e o badge acompanha.
- **Fica no menu ⋮ e não no card**, por decisão de 2026-08-21: o card já tem
  Aceitar e Finalizar disputando espaço, e o hábito coberto é o de quem abriu,
  leu e quer voltar depois.

---

## Visualizou e não respondeu: o badge de não lida volta (2026-11-18)

Pedido do Fabio. Abrir a conversa zera o contador como sempre; se o cliente
falou por último e ninguém responde (pessoa ou agente de IA) em 10 minutos, o
atendimento volta a não lido sozinho.

- `Tickets.viewedAt` (migration `20261118150000`, nasce nulo — nada reacende no
  deploy). Quem carimba é `SetTicketMessagesAsRead`, e **só quando o contador
  estava aceso** e `lastMessageFromMe === false`: ela roda também na página 2
  da conversa e a cada envio, e religar ali desfaria o "Marcar como lida".
  Última fala nossa (ou desconhecida) apaga o relógio.
- Job `ReacenderNaoLida` (fila `TarefaMonitor`, de minuto em minuto) →
  `ReacenderNaoLidaService`: `open`/`pending`, fora de grupo, `unreadMessages =
  0`, `lastMessageFromMe = false`, `viewedAt` vencido pelo prazo da empresa.
  Recoloca a contagem desde a nossa última resposta (mín. 1,
  `contarNaoLidasDesdeNossaResposta`, extraída do `MarcarComoNaoLidoService`),
  zera `viewedAt` (acende uma vez por visualização), `silent` (o card não pula
  de posição), gravação condicional e `EmitTicketUpdate`. Lote de 300.
- Prazo por empresa: `Settings.unreadAfterViewMinutes` (Opções › "Visualizou e
  não respondeu": desligado, 5, 10, 15, 30, 60). Ausente = 10; "0" desliga;
  lixo = 10 (`helpers/naoLidaAposVisualizar`, a mesma régua no SQL, com CAST).
- **Marcar como lida** no menu ⋮ (só com o cliente por último):
  `POST /tickets/:id/read` → zera o contador e o relógio.

10 testes em `ReacenderNaoLidaService.spec.ts` e `SetTicketMessagesAsRead.spec.ts`.

## A foto do atendente no atendimento (2026-08-19)

Quem aceitou o atendimento aparece **com a cara** — no cabeçalho da conversa e
num selo sobre o avatar do contato, no card da lista.

### O vínculo já existia; o que faltava era mostrar

`Tickets.userId` está no banco desde sempre, e os **três** botões Aceitar
mandam `userId: user.id`: o card da lista (`TicketListItemCustom`), o cabeçalho
da conversa (`TicketActionButtonsCustom`) e a gaveta do Kanban
(`KanbanChatDrawer`). O `UpdateTicketService` persiste. Não foi preciso mexer
em nada disso.

**O que fazia parecer que não vinculava** era o `TicketInfo`: ele montava o
"Atribuído a X" num `useEffect` com dependências `[]`, ou seja, **uma vez, na
montagem**. Aceitar não remonta o componente (o `Ticket` refaz o fetch e passa
o ticket novo por prop), então o nome ficava vazio depois de aceitar — o
vínculo no banco e a tela em branco. Hoje é derivado no render, e não tem como
envelhecer.

O mesmo padrão continua no `TicketListItemCustom` (o estado `ticketUser`), e
**não foi tocado de propósito**: aquele efeito devolve o `cleanup` que zera o
`isMounted`, e mudar as dependências faria o cleanup rodar a cada troca de
ticket, deixando `isMounted.current` falso para sempre e travando os botões. O
selo lê `ticket.user` direto e não depende daquele estado.

### `components/UserAvatar` é a implementação única

Recebe `{ id, name, profilePicUrl }` e devolve a foto — ou as **iniciais**,
quando não há foto.

- **Nunca uma foto genérica de pessoa.** Ela faria todo mundo parecer o mesmo,
  que é o oposto do que um avatar existe para fazer. Sem nome nenhum (dado
  quebrado), aí sim um ícone neutro.
- **A cor sai de `helpers/tagTones`**, a mesma regra das etiquetas: fundo claro
  e escrita escura **do mesmo matiz**, com o texto escurecido em laço até
  4,5:1. Reusar resolve o contraste de graça nos dois modos e mantém o avatar
  falando o vocabulário visual que a interface já usa — uma segunda paleta
  envelheceria separado.
- **12 matizes a 30° um do outro**, não um hash direto para 0–360: num círculo
  de 20px, dois laranjas vizinhos são a mesma cor.
- **A semente é o `id`, não o nome.** Corrigir um erro de digitação no cadastro
  trocaria a cor da pessoa — e a cor é justamente o que se aprende a
  reconhecer sem ler.
- Duas letras (primeiro e último nome) e não três: em 24px a terceira já não é
  legível.

No card, o selo vai **sobre** o avatar do contato, não numa coluna própria: a
fila é uma lista densa e uma coluna a mais roubaria largura do nome e da última
mensagem. O anel do selo usa `palette.superficie` — cravar branco deixaria um
pingo claro no modo escuro. E o `badge` do MUI nasce como pílula de notificação
(altura fixa, fundo colorido, padding): sem zerar isso, o avatar entra
espremido dentro de uma pastilha vermelha.

### Quem redimensiona é o NAVEGADOR

`frontend/src/helpers/redimensionarImagem.js` — canvas, recorte quadrado no
centro, 256×256, JPEG q0.85.

**A imagem `node:20-alpine` não tem `sharp`** (a mesma armadilha do puppeteer,
já documentada acima), então o que for gravado é servido exatamente como
chegou. E a foto do atendente é baixada por **todo mundo que abre a lista de
atendimentos**, não uma vez num PDF: uma foto de celular de 4 MB viraria 4 MB
no carregamento de cada painel, o dia inteiro. O `<canvas>` já está em todo
navegador e não custa dependência nenhuma.

O recorte quadrado é feito no envio e não por CSS: o `<Avatar>` mostra um
círculo, então a borda seria cortada na exibição de qualquer forma — enviar a
foto inteira só gastaria bytes com pedaço que ninguém vê.

O teto no servidor (**512 KB**) é rede de segurança para quem chamar a rota
direto; 256×256 sai com algumas dezenas de KB. Imagem que o navegador não
decodifica (**HEIC do iPhone** é o caso comum) é recusada com o motivo na tela
— o `toastError` genérico diria "erro desconhecido" e a pessoa tentaria o mesmo
arquivo de novo.

### Cada um troca a sua; o admin troca a de qualquer um

Decisão do Fabio em 2026-08-19. A regra mora **num lugar só**
(`UserAvatarService.carregarAlvo`), junto do carregamento do usuário-alvo —
conferir permissão longe do dado é como se confere a empresa errada. O
`companyId` é lido do alvo **no banco**, nunca do que o chamador mandou, mesma
regra do `UpdateUserService`.

Não há guarda de perfil na rota: um `profile !== "admin"` ali impediria o
atendente de trocar a própria foto, que é o caso principal.

**O `UserModal` cobre os dois caminhos sem duplicação**: ele já era usado pelo
menu "Perfil" da barra superior (o próprio) e pela tela de Usuários (o admin
editando qualquer um).

A tela de Usuários ganhou a coluna **Foto**, na frente do ID — é assim que se
lê uma lista de pessoas, e sem ela o admin não veria quem já tem foto sem abrir
o modal de um em um. O rótulo do cabeçalho **não** fica em branco: cabeçalho
vazio não diz nada para o leitor de tela. E as quatro contagens de coluna
subiram juntas — `TableHead`, a linha, o `TableRowSkeleton` e o `colSpan` do
`EmptyState` —, que é a armadilha já documentada no padrão das telas de
listagem.

### Detalhes que não são preferência

- **A coluna guarda só o NOME DO ARQUIVO**; quem monta a URL é o getter do
  model, como `Messages.mediaUrl`. Gravar a URL pronta amarraria a linha ao
  host, e a foto de todo mundo quebraria junto no dia em que o domínio do
  backend mudasse — inclusive na segunda VPS, que serve o mesmo banco.
- **O arquivo vai para a RAIZ de `public/`**, com o id do usuário no nome
  (`avatar-<id>-<ts>.jpg`). O multer usa o nome **original**: dois atendentes
  subindo "foto.jpg" sobrescreveriam um ao outro, e a foto de um apareceria no
  ticket do outro. O timestamp existe para o navegador não servir a imagem
  antiga do cache depois da troca.
- **A foto anterior só é apagada DEPOIS de gravar a nova.** Apagando antes, uma
  falha na atualização deixaria o usuário sem foto nenhuma, com a coluna
  apontando para o vazio.
- **A permissão é conferida antes de mexer em arquivo**, senão cada recusa
  deixaria o upload do multer largado em `public/`.
- **O socket manda o usuário INTEIRO, não só a foto.** O reducer da tela de
  Usuários faz `state[i] = user` — **substitui a linha**. Um payload parcial
  apagaria nome, e-mail e perfil da tabela de quem estivesse com ela aberta, e
  voltaria sozinho no F5: o tipo de defeito impossível de reproduzir para
  reclamar. Pelo mesmo motivo o retorno do `UpdateUserService` ganhou o campo —
  sem ele, salvar qualquer edição faria a foto sumir da tabela.
- **`SerializeUser` também expõe o campo**, senão o atendente abriria o painel
  sem a **própria** foto: a barra superior e o modal de Perfil leem o usuário
  da sessão, não uma consulta à API.
- **A foto sobe num POST próprio, fora do "Salvar" do formulário.** São coisas
  com tempos diferentes: amarradas, quem só quis corrigir o e-mail esperaria o
  upload, e quem só quis trocar a foto passaria pela validação do formulário
  inteiro. Na prática, a foto já vale assim que aparece na prévia.
- **Só na edição**: um usuário que ainda não existe não tem id, e a rota é
  `/users/:userId/avatar`. Guardar o arquivo em memória para enviar depois do
  "Salvar" seria um segundo caminho de upload só para o cadastro.
- **`profilePicUrl` entrou nos quatro includes de ticket** (`ShowTicket`,
  `ShowTicketFromUUID`, `ListTickets`, `ListTicketsKanban`), que pediam
  `["id", "name"]`. Relatórios, Agendamentos e O.S. **não** foram tocados — não
  mostram avatar, e campo a mais em consulta paginada é peso sem uso.

**A pasta das fotos já está no backup**: é a mesma `public/` do bind mount
descrito lá em cima. Um `pg_dump` sem ela restaura o painel com todos os
avatares quebrados — e aí as iniciais aparecem no lugar, que é o
comportamento certo para foto que não existe.

19 testes em `services/UserServices/__tests__/UserAvatarService.spec.ts`.

---

## Por que o atendimento foi finalizado (2026-08-19)

Clicar em **Finalizar** abre um modal que pergunta o motivo. O atendente
escolhe um item da lista da empresa e pode escrever uma observação; o motivo
vira coluna, filtro e gráfico nos Relatórios.

São **dois** botões de finalizar, e os dois passam pelo mesmo modal
(`components/TicketCloseModal`): o vermelho no card da lista
(`TicketListItemCustom`) e o ícone verde de check no cabeçalho da conversa
(`TicketActionButtonsCustom`). O modal **só coleta** — quem manda o
`PUT /tickets/:id` continua sendo cada um deles, porque os corpos são
diferentes de verdade (o do card leva a fila; o do cabeçalho zera a
integração). Um modal que fizesse a requisição sozinho obrigaria a unificar
aqueles dois corpos.

### Lista cadastrada, não texto livre

Decisão do Fabio em 2026-08-19. Texto livre puro não agrupa: vinte jeitos de
escrever "resolvido" não viram número nenhum, e aí o dado é coletado e o
relatório continua sem responder nada. A lista fechada é o que faz somar; a
observação livre fica ao lado, para o que a lista não cobre — e **não entra em
contagem nenhuma**, de propósito.

A lista é **por empresa** (`TicketCloseReasons`) e não fixa no código porque o
vocabulário muda com o ramo: uma assistência fecha por "Orçamento recusado" e
"Aparelho retirado", uma operação de vendas por "Comprou" e "Sem interesse".

Cadastro em **Configurações › Motivos de finalização**
(`components/Settings/CloseReasonsManager`), aba própria e não item novo na
sidebar: é configuração que se toca uma vez, e a aba de Opções já é uma parede
de interruptores. Com a lista vazia há um botão **"Usar motivos sugeridos"** que
cria seis de uma vez — mesma ideia dos modelos de pipeline do Kanban, e pelo
mesmo motivo: cada cliente novo digitaria as mesmas frases à mão.

### A exigência é VAZIA enquanto não houver motivo cadastrado

Exigir nasce **ligado** (`Settings.closeReasonRequired`, ausente = ligado) e o
interruptor por empresa desliga — motivo opcional na prática vira motivo vazio.

Mas a exigência só passa a valer quando existe **ao menos um motivo ativo**.
Sem essa condição, o sistema subiria com o interruptor ligado, nenhuma empresa
com lista montada, e **ninguém conseguiria finalizar atendimento nenhum** — a
fila inteira travada por uma configuração que ainda não existia. Assim que o
admin cadastra o primeiro motivo, a exigência liga sozinha.

Quem decide isso é o servidor, e a rota devolve a lista e o `required` **na
mesma resposta** (`GET /ticket-close-reasons`): a régua tem três partes
(interruptor, lista não vazia, haver uma pessoa por trás da ação) e calcular
isso na tela faria ela existir em dois lugares. No dia em que discordassem, o
atendente veria um botão travado sem saber por quê.

### A exigência só alcança quem apertou o botão

`actionUserId` só existe no `PUT /tickets/:id` vindo do painel. O fechamento
automático por inatividade, o typebot, o webhook de automação e os scripts de
manutenção chamam o `UpdateTicketService` sem ele — exigir motivo deles
derrubaria a limpeza da fila **ticket a ticket**, com o erro no log e a fila
crescendo. Motivo é uma pergunta que só faz sentido para uma pessoa.

### A validação fica FORA do `try` — e esse é o ponto

`ResolverMotivoDeFinalizacaoService` é chamado antes do `try` do
`UpdateTicketService`. Aquele `catch` loga e devolve `undefined`: um `AppError`
que caísse nele viraria um **500 sem explicação** no painel, com o atendimento
não finalizado e ninguém sabendo que faltou o motivo. Fora do `try`, o erro
sobe inteiro e a tela mostra a frase.

Pelo mesmo motivo o modal **não fecha na falha**: os dois botões devolvem se
deu certo, e só o sucesso fecha. Fechando sempre, o atendente veria a tela
mudar e acreditaria ter finalizado um atendimento que continua aberto.

### O motivo é gravado ANTES do resto do ramo de fechamento

Com a avaliação ligada (`userRating`), o `UpdateTicketService` manda a pergunta
ao cliente e **retorna** — o ticket só vira `closed` quando a nota chegar, por
outro caminho (`handleRating`, que usa `ticket.update` cru). Gravando o motivo
junto do status lá embaixo, toda empresa com avaliação perderia o motivo em
silêncio.

### Três colunas, e cada uma responde uma pergunta

| Coluna | O que é |
|---|---|
| `Tickets.closeReasonId` | o vínculo — é por ele que o relatório filtra e agrupa |
| `Tickets.closeReason` | o nome **copiado** no instante do fechamento |
| `Tickets.closeNote` | a observação de quem fechou |

- **Agrupar pelo texto racharia o gráfico.** Corrigir uma digitação no cadastro
  faria a mesma coisa virar duas barras. Agrupando pelo vínculo e rotulando com
  o nome atual, a correção junta o histórico numa linha só.
- **A fotografia existe pela razão oposta**, a mesma de `TicketOrigins`:
  renomear ou desativar o motivo amanhã não pode reescrever o que já foi
  fechado. O atendimento continua legível por si só.
- **A observação não entra em conta nenhuma.** Ela aparece como texto
  secundário na coluna do relatório, nunca como agrupamento.

### Reabrir apaga o motivo (2026-08-20)

Cliente que escreve de novo num atendimento fechado o reabre em `pending`
(`FindOrCreateTicketService`), e ali saem também `closeReasonId`, `closeReason`
e `closeNote`.

O motivo descreve um encerramento **que deixou de valer**. Ficando na linha, um
atendimento EM ABERTO passa a exibir "Cliente não respondeu" no card e no
relatório — e quando ele for fechado de novo, por outro motivo, o primeiro se
perde sem deixar rastro. Medido no mesmo dia em que a lista de motivos entrou
no ar: três atendimentos já estavam nesse estado.

**Os três campos saem juntos** porque são uma fotografia só — o vínculo, o nome
copiado no instante do fechamento e a observação de quem fechou. Limpar um e
deixar os outros produz uma linha meio preenchida, que nenhuma tela sabe ler.

2 testes em `__tests__/FindOrCreateTicketService.reabertura.spec.ts`. **Mocke
`Whatsapp.findOne`, não `findByPk`**: o serviço busca a conexão por
`where: { id }` DEPOIS do ramo da reabertura, e sem esse mock o teste estoura
lá, num ponto que não tem nada a ver com o que ele mede.

### A caixa "Mover o card para a coluna de fechamento" (2026-11-18)

No modal de Finalizar, quando o card tem coluna de fechamento no funil e
ainda não está em nenhuma (`fechamento` em `GET /ticket-close-reasons`,
`ColunaDeFechamentoAoFinalizarService`). Marcada, o card vai para a coluna;
desmarcada, fica onde está. Por isso o diálogo passa a aparecer também em
empresa sem motivo cadastrado, quando há para onde mover.

- Nasce desmarcada e **se marca sozinha ao escolher motivo GANHO** (a regra
  automática de 06/11), até a pessoa mexer nela.
- Vai no mesmo `PUT /tickets/:id` como `moverParaFechamento` (fora do
  `ticketData`, como o `enviarSaudacao`). `true` = `MoverParaFechamentoAoGanharService`
  com `forcar`; `false` = não move nem com ganho; ausente (bundle antigo,
  automação, fechamento por inatividade) = a regra antiga, só o ganho move.
- O destino é o mesmo do ganho: a coluna principal do funil, senão a primeira
  coluna de fechamento do quadro (`colunaDeFechamentoDoCard`).

> **A caixa virou POR EMPRESA e NASCE DESLIGADA (2026-11-19).**
> `Settings.caixaMoverFechamentoAoFinalizar` (`enabled`/`disabled`), em
> Configurações › Opções. A mesma chave manda nos dois lados, por
> `caixaDeFechamentoAtiva(companyId)` em `ColunaDeFechamentoAoFinalizarService`:
> se a caixa aparece no modal (desligada → `fechamento` nulo → o modal não a
> mostra) e se o `moverParaFechamento` que o cliente manda é honrado
> (`UpdateTicketService` o IGNORA quando off — defesa contra bundle antigo e
> chamada direta à API). **Desligada = o comportamento de antes da caixa:**
> finalizar com motivo GANHO ainda move o card sozinho (a regra de 06/11, da
> qual a IBTECH depende). Decisão do Fábio: off em todas, ligada só na **CB
> iPhones (empresa 42)**.

### Não existe apagar motivo — só desativar

Mesma régua de `Products`. Apagar zeraria o `closeReasonId` dos atendimentos já
fechados por ele (a FK é `SET NULL`), e aí o gráfico continuaria mostrando a
barra — o nome está copiado na linha — mas **o filtro devolveria vazio**.
Desativado some do modal de finalizar e continua explicando o passado; o filtro
do relatório carrega os desativados junto (`?all=true`) justamente para a barra
poder ser aberta.

### O gráfico vem com a cobertura colada

"N de M atendimentos finalizados no período têm motivo registrado". Sem isso, a
maior barra se lê como "o que mais acontece" quando pode ser só o pedaço que
alguém preencheu — e tudo que foi fechado antes desta tela existir não tem
motivo nenhum. Mesma régua do aviso de cobertura no relatório de Margem.

### Detalhes que não são preferência

- **O modal zera a cada abertura.** Reaproveitar a escolha anterior carimbaria
  no próximo atendimento o motivo do ticket passado.
- **A opção "Sem motivo" só aparece quando o motivo é opcional.** Numa lista
  obrigatória ela seria uma forma de escolher nada com o campo parecendo
  preenchido.
- **O `companyId` entra na BUSCA do motivo**, não numa checagem depois: sem
  ele, um id solto carimbaria no atendimento o motivo cadastrado por outro
  cliente do CRM.
- **Motivo desativado é recusado na finalização**, senão o admin tira um da
  lista e ele volta a aparecer pela via do id.
- **A observação é cortada em 1000 caracteres, não recusada.** Texto comprido é
  incômodo; atendimento preso por causa de um comentário é pior.
- **Nome repetido é recusado com mensagem, e o índice único é a trava final**:
  dois cliques simultâneos passariam os dois pela consulta. A comparação ignora
  maiúscula e espaço, e é feita em memória — `iLike` trataria `%` e `_` como
  curinga, e um motivo chamado "50% à vista" casaria com meia lista.
- **`components/TicketActionButtons` (sem "Custom") continua morto.** Ele também
  finaliza, mas nenhum arquivo o importa — o `Ticket` importa o Custom com esse
  apelido. Não foi tocado; se um dia voltar a ser usado, precisa do modal.

15 testes em
`services/TicketCloseReasonServices/__tests__/ResolverMotivoDeFinalizacaoService.spec.ts`
e `TicketServices/__tests__/UpdateTicketService.motivo.spec.ts`.

---

## Exportar a conversa em PDF (2026-08-19)

Menu ⋮ do atendimento → **Exportar conversa (PDF)**. Um diálogo com período
opcional (em branco = conversa inteira) e um interruptor para incluir as
imagens; o arquivo baixa direto. `GET /tickets/:ticketId/pdf` →
`services/TicketServices/GerarPdfDaConversaService.ts`.

Quem enxerga o atendimento pode exportá-lo: a régua é a mesma de ler a
conversa, e o `ShowTicketService` já confere a empresa. Uma trava a mais
impediria o atendente de guardar a própria conversa.

### PDFKit, nunca puppeteer

A imagem é `node:20-alpine` e **não tem Chromium**. Mesma decisão já tomada no
PDF da O.S., pelo mesmo motivo — e vale lembrar que `sharp` também não existe
lá.

### O arquivo NÃO é gravado em `public/`

Diferente do PDF da O.S., que vai ao cliente por WhatsApp e por isso precisa de
arquivo com URL, aqui o destino é o download de quem clicou: o documento é
transmitido direto na resposta. Nada fica em disco, então não sobra arquivo
órfão engordando a pasta do bind mount — que é a que entra no backup.

Como o corpo já está em trânsito quando o PDFKit começa a escrever, **os
cabeçalhos só são montados depois** que o serviço validou empresa, ticket e
período: com a resposta iniciada não há como devolver um erro que o navegador
entenda, e a pessoa baixaria um arquivo quebrado. `Content-Disposition` e
`X-Total-Mensagens` vão no `Access-Control-Expose-Headers`, senão o CORS os
esconde do axios e a tela fica sem o nome do arquivo e sem a contagem.

### Emoji: as fontes padrão do PDF não desenham nenhum

`helpers/textoParaPdf.ts` (10 testes). As 14 fontes padrão usam **WinAnsi**:
acento e cedilha saem certos, e nada fora disso. Medido em 2026-08-19:
**64.128 das 703.345 mensagens com texto (9,1%) têm emoji** — uma a cada onze.

Não adianta trocar a fonte: emoji colorido é imagem, e o PDFKit não desenha
nenhuma nem embutindo uma TTF. Então o que não dá para desenhar sai, os sinais
tipográficos do WhatsApp e do Word viram ASCII (`…` → `...`, `“”` → `"`), e
**mensagem que era só emoji vira `[emoji]`** — balão em branco no meio da
conversa lê como defeito do PDF, não como "a pessoa mandou um joinha". É o
mesmo raciocínio do `media_placeholder` da importação de histórico.

A quebra de linha é preservada de propósito: é por ela que o PDFKit quebra
parágrafo, e sem ela uma mensagem de várias linhas viraria um bloco só.

### O que vira imagem e o que vira linha de texto

O PDFKit embute **só JPEG e PNG**. Medido no disco no mesmo dia: 9.843 `.jpeg`
+ 945 `.jpg` + 186 `.png` são embutíveis; os **767 `.webp`** — as figurinhas do
WhatsApp — não, e sem `sharp` não há como converter. Áudio, vídeo e documento
não têm o que desenhar.

Nada disso vira silêncio: cada um sai como uma linha dizendo o que era, e
arquivo que sumiu do servidor **diz que sumiu**. Isso não é caso raro — 94,7%
da mídia anterior ao bind mount de 2026-08-14 se perdeu.

### O cursor do PDFKit NÃO anda depois de uma imagem

Medido nesta versão, e é a armadilha que teria quebrado o layout inteiro:
`doc.image(...)` deixa `doc.y` exatamente onde estava, **com ou sem `x`/`y`
explícitos**. O `if (this.y === y)` que deveria avançar compara contra um `y`
que o próprio método já alterou algumas linhas antes. Sem tratar, cada mensagem
é escrita **por cima da foto anterior**.

A altura real vem de `openImage()` — que não está no `@types/pdfkit`, daí o
cast — e é somada em `doc.y` na mão, com quebra de página quando não cabe.
`doc.text` avança normal; só a imagem não.

### Sem corte silencioso

Não há teto de mensagens nem de imagens. Medido: o maior atendimento tem
**4.633 mensagens**, o recordista de imagens tem **124**, e a imagem média pesa
123 KB — pior caso realista ~15 MB, um download comum. O custo de embutir é de
~16 ms num JPEG e até 0,9 s no PNG mais pesado da base, então não há risco de
timeout. Teto arbitrário produziria um PDF que parece completo e não está, que
é pior do que um arquivo grande. Quem quiser limitar usa o **período**.

### Detalhes que não são preferência

- **A autoria usa o mesmo vocabulário do selo da tela**
  (`components/MessageAuthorBadge`): "Ana (pelo CRM)", "Atendente (pelo
  celular)", "Agente de IA", "Envio automático do sistema". Duas escalas para a
  mesma coluna divergiriam, e o PDF diria uma coisa e a conversa outra.
- **`origin` nulo não é chutado.** Tudo anterior a 2026-08-07 sai como
  "Atendimento" — é tudo que se sabe.
- **Mensagem apagada continua aparecendo**, dizendo que foi apagada: sumir com
  ela deixaria um buraco que ninguém consegue explicar depois.
- **O motivo da falha de envio vai junto**, em vermelho, quando existe.
- **O `basename` do `mediaUrl`** impede que um valor estranho no banco escape da
  pasta de mídia.

21 testes: 10 em `helpers/__tests__/textoParaPdf.spec.ts` e 11 em
`TicketServices/__tests__/GerarPdfDaConversaService.spec.ts`. Os do PDF
conferem o **arquivo produzido** (tamanho, número de páginas), não os argumentos
passados: o PDFKit não lança quando escreve por cima nem quando o texto é
impossível de desenhar — o defeito só aparece abrindo o arquivo.

O PDF **não sai por WhatsApp**, só baixa. Mandar ao cliente exigiria gravar na
raiz de `public/`, e conversa exportada acumulando ali é peso no backup.

---

## A linha do tempo do atendimento, entre as mensagens (2026-08-21)

Aceitar, transferir, devolver para a fila, finalizar e mudar de etapa do
Kanban aparecem como **marcadores centralizados** no meio da conversa, na
ordem em que aconteceram. Ideia trazida pelo Fabio, de outro CRM.

- Tabela `TicketEvents`; model `models/TicketEvent.ts`.
- Escrita: `services/TicketEventServices/RegistrarEventoDoTicketService.ts`.
- Leitura: `ListTicketEventsService` → `GET /tickets/:ticketId/events`.
- Tela: `components/TicketEventMarker`, costurado por `intercalarEventos` no
  `MessagesList`.

### Não existia registro de movimentação nenhum

`Tickets` guarda só o estado ATUAL (status, `userId`, as etiquetas de agora) e
`TicketTraking` guarda quatro carimbos agregados — dos quais `queuedAt` e
`finishedAt` estão vazios em quase toda linha desta operação (2 e 14 de 408,
medidos em 2026-07-30). Quem transferiu, quem devolveu, de qual coluna o card
veio: nada deixava rastro, e "por que este atendimento está assim?" não tinha
resposta em lugar nenhum.

**Uma linha por acontecimento, nunca um estado que se reescreve.** Se fosse um
campo atualizado, a segunda transferência apagaria a primeira — que é
exatamente a informação que se procura quando algo deu errado.

### Escopo: atendimento e etapa, não etiqueta nem automação

Decisão do Fabio em 2026-08-21. Etiquetas e automações do Kanban ficaram de
fora, e são as que mais encheriam a conversa: são **21 automações ativas**, e
cada uma renderia três ou quatro marcadores — o print de origem mostra
"Gatilho: entrada de card", "Ação: adicionar tag" e "Ação: atribuir
responsável" empilhados entre duas frases do cliente.

### Os marcadores penduram nos MESMOS `if` que decidem o webhook

`UpdateTicketService` já distinguia as quatro transições para o agente de IA
(`ticket.accepted`, `ticket.assigned`, `ticket.returned`, `ticket.closed`). A
linha do tempo entra ali, e não numa régua própria: com duas, um dia o agente
seria pausado sem a conversa mostrar por quê — ou o contrário.

É também o que faz a guarda do encerramento valer para os dois: finalizar manda
`userId: <quem clicou>` junto do `status: closed`, e sem o `status !== "closed"`
do ramo de transferência isso viraria uma **transferência que nunca houve**.

### A troca de coluna: um lugar só, e a origem lida ANTES do destroy

Registrada dentro do `SetTicketKanbanColumnService`, a implementação única —
cobre de uma vez o arrastar do card, a API externa e o fechamento automático
por valor. **Sair do funil** (`tagId` nulo) é o único caminho que não passa por
ele (aquele serviço sempre grava uma coluna), e por isso registra no
`SetTicketStageService`.

A coluna de ORIGEM é lida antes do `TicketTag.destroy`: depois dele ela não
existe mais em lugar nenhum, e a linha diria só para onde o card foi — a metade
menos útil de "movido de X para Y".

Só registra quando o card **mudou de fato**; sem isso, soltar o card na mesma
coluna encheria a conversa de "movido de Suporte para Suporte".

### O `payload` é FOTOGRAFIA, nunca join

Nomes copiados no instante do fato — de quem era o atendimento, para quem foi,
o nome da etapa, o motivo da finalização. Renomear uma coluna do Kanban ou
desativar um motivo amanhã não pode reescrever o que a conversa já contou. É a
mesma razão de `Tickets.closeReason` e de `TicketOrigins`.

O nome de AGORA (pelo join com `Users`) tem precedência na tela, e a fotografia
é o fallback: ela sobrevive ao usuário apagado, quando a FK vira nula.

### O que a verificação em produção ensinou, na primeira meia hora

Os **três primeiros eventos gravados**, em três empresas diferentes e em 30
segundos, eram aceites **sem dono nenhum**. Não era defeito: é o atendente
respondendo pelo **celular** (`AcceptTicketFromPhoneReply`), e o eco da
Coexistência não traz identidade — das 41.210 respostas de celular em 30 dias,
**zero** têm `userId`.

O marcador não mentia, mas escondia a única coisa que se sabe: **o meio**. E
faria isso justamente onde mais aparece — na Tupã são 11.681 respostas pelo
aparelho contra 15 pelo CRM.

`actionOrigin` carrega isso até o evento. **Não é palpite sobre quem foi, é o
que se sabe:**

| Origem | O que a conversa escreve |
|---|---|
| `phone` | "Atendimento aceito pelo celular", com ícone de aparelho |
| `ai` | "O agente de IA finalizou o atendimento" |
| `system` | "Atendimento encerrado automaticamente" |

O vocabulário é o do `MessageAuthorBadge`, de propósito: duas escalas para a
mesma coisa se contradiriam, e o atendente veria "pelo celular" num balão e
outra coisa no marcador logo acima.

**O ícone da origem só vence quando não há pessoa a creditar.** Havendo nome, o
que importa é o que aconteceu, não por onde.

### Detalhes que não são preferência

- **O registrador NUNCA lança.** Ele roda no meio de transferir, finalizar e
  arrastar card: um erro ao ANOTAR o que aconteceu não pode desfazer o que
  aconteceu. Falhando, sobra uma linha no log — o inverso trocaria um registro
  perdido por um botão que não funciona.
- **Sem socket, o evento continua gravado.** Script de linha de comando não tem
  `getIO()` inicializado, e quem estiver com a tela aberta vê no F5. Mesma
  armadilha já documentada nos scripts de reclassificação.
- **Autor NULO é caso normal e frequente** — fechamento por inatividade,
  automação do Kanban e API externa não têm pessoa por trás.
- **Quem MOVEU não é nenhum dos dois lados numa transferência**: o supervisor
  passa o atendimento de uma pessoa para outra. Creditar ao destinatário faria
  a conversa dizer que ele pegou o ticket sozinho. Tem teste.
- **A rota de eventos NÃO pagina.** Os acontecimentos de um atendimento se
  contam nos dedos, enquanto as mensagens chegam aos milhares; casar duas
  paginações para intercalar por data seria trabalho para um problema que não
  existe.
- **Marcador anterior à primeira mensagem carregada só aparece quando não há
  mais páginas.** Com conversa faltando acima, ele se empilharia no topo da
  tela longe do trecho a que pertence — o aceite apareceria antes da mensagem
  que o motivou. É a mesma paginação de 20 da seção logo abaixo.
- **Tipo desconhecido não vira chip vazio**: um CRM mais novo que o painel pode
  gravar um evento que a tela ainda não sabe escrever.
- **A FK do ticket é CASCADE**: evento de atendimento apagado não descreve mais
  nada, e o `DELETE /tickets/:id` existe no menu do próprio ticket.

### A linha do tempo COMEÇA no deploy

Não há como reconstruir o que não foi gravado, e inventar evento a partir do
estado atual afirmaria uma hora que ninguém conhece. Atendimento anterior a
2026-08-21 aparece sem movimentação — mesma régua do `Messages.origin` nulo.

Schema provado contra a produção em transação revertida antes do deploy.
Medido nos 10 primeiros minutos no ar: **19 eventos** — aceites com nome
(Jamili, Nathalye), finalizações com o motivo copiado ("1 - Venda concluída /
Serviço futuro") e cartões entrando na coluna Suporte.

15 testes em `TicketEventServices/__tests__/` (5) e
`TicketServices/__tests__/UpdateTicketService.linhaDoTempo.spec.ts` (10).

**Os dois testes de Kanban passaram a mockar o registrador** pelo mesmo motivo
que já mockavam o `EmitTicketUpdate`: ele fala com o socket, e o socket puxa a
configuração de JWT, que não existe no ambiente de teste.

---

## A conversa começava no meio quando cabia na tela (2026-08-21)

`MessagesList` carrega **20 mensagens por vez**, e até aqui o **único** gatilho
para buscar as anteriores era o evento de rolagem (`onScroll`, `scrollTop < 50`).
Numa conversa cuja última página cabe inteira na tela **não há barra de
rolagem** — sem evento, a página 2 nunca era pedida, e não havia nada que a
pessoa pudesse fazer para ver o resto.

Levantado a partir de uma queixa de "não estão aparecendo todas as mensagens
deste contato", no ticket 38257 (empresa 9, 29 mensagens):

| | |
|---|---|
| No banco | 29 |
| A API devolvia na página 1 | 20, com `hasMore: true` |
| **Inalcançáveis** | **as 9 primeiras** |

A conta fecha e é o jeito de reconhecer o defeito: a primeira mensagem visível
era a **10ª**, exatamente o começo da página 1. **Nada tinha se perdido** — a
conversa estava inteira no banco e a página 2 respondia normalmente quando
pedida à mão. O sintoma parecia perda de mensagem e era paginação.

Atingia qualquer atendimento entre 21 e ~40 mensagens, em todas as empresas, e
quanto maior o monitor mais casos — o que fazia parecer intermitente.

### O conserto é medir o container, não melhorar a rolagem

Um `useLayoutEffect` confere, depois de cada carga, se o conteúdo ainda não
enche o container (`scrollHeight <= clientHeight`) e busca a próxima página
enquanto houver. Rolagem não é o gatilho: é uma consequência de haver conteúdo
demais, e era justamente a ausência dela que produzia o defeito.

- **Exige `clientHeight > 0`.** Com o container ainda sem layout, "não rola"
  seria verdade para qualquer conversa e o histórico inteiro viria de uma vez —
  que é o que a paginação existe para evitar.
- **A rolagem volta ao ponto em que a pessoa estava** quando as antigas entram
  no topo (a altura é guardada antes do pedido). Sem isso, quem estava lendo
  salta de lugar a cada página.
- **`setLoading(false)` quando ainda não há ticket.** O `Ticket` renderiza o
  `MessagesList` de cara com `ticket = {}`, ou seja `ticketId` indefinido; o
  fetch saía dali sem desligar o `loading`, e **com ele ligado nem a rolagem nem
  o preenchimento automático carregam nada**.
- **`hasMore` volta a `false` ao trocar de ticket**, senão um atendimento curto
  herda o do anterior e a tela pede uma página que não existe.

Sem teste: o frontend não tem infraestrutura de teste neste projeto. O que
prova o defeito é a API — `GET /messages/38257?pageNumber=2` devolvendo as 9 que
a tela não mostrava.

---

## O menu ⋮ existia em 6% das conversas (2026-08-19)

O botão de três pontinhos do cabeçalho era desenhado **dentro** do ramo
`ticket.status === "open"` em `TicketActionButtonsCustom`. Com isso o menu
inteiro — exportar a conversa em PDF, gerar O.S., excluir — **não existia** em
Resolvidos nem em FixIA.

Medido na produção no dia, nas empresas ativas:

| Situação | Atendimentos | Tinha o ⋮ |
|---|---|---|
| **Resolvidos** (`closed`) | **28.377** | não |
| Equipe (`open`) | 1.817 | sim |
| FixIA (`pending`) | 392 | não |

O menu alcançava **1.817 de 30.586 conversas (6%)** — e o caso mais provável de
alguém querer o PDF, o atendimento já concluído, era justamente o que não tinha
por onde. Não era limite do backend: a rota exporta qualquer atendimento e só
valida empresa e existência.

**Quem decide o que aparece são os ITENS, não o botão que os abre.** O ⋮ saiu
para fora dos ramos de status e cada item se esconde sozinho quando não faz
sentido. Assim acrescentar um item novo não obriga a mexer no cabeçalho — e foi
exatamente esse acoplamento que escondeu três funcionalidades de uma vez.

**Agendar e transferir somem no atendimento encerrado**: agendar dispara uma
mensagem no futuro e transferir decide quem atende **agora**; num ticket fechado
os dois só produziriam confusão, e quem quer retomar reabre primeiro. Exportar
PDF, gerar O.S. e excluir valem em qualquer situação.

`components/TicketActionButtons` (sem o `Custom`) importa o mesmo menu e **é
código morto**: o `Ticket/index.js` importa o `Custom` sob o nome
`TicketActionButtons`, o que faz o arquivo antigo parecer em uso numa busca por
nome. Só o `Custom` foi corrigido.

---

## Transferir atendimento não funcionava para ninguém (2026-08-19)

O `handleSaveTicket` do `TransferTicketModalCustom` começava assim:

```js
if (!selectedQueue || selectedQueue === "") return;   // fila obrigatória
```

**Fila obrigatória, e um `return` mudo**: sem toast, sem log, sem requisição.
Clicar em Transferir não fazia absolutamente nada, e não havia como o usuário
descobrir por quê.

E não havia fila para escolher. Medido no banco em 2026-08-19: a tabela
**`Queues` tem zero linhas no banco inteiro**, `UserQueues` também, e as 12
empresas ativas somam 2.209 atendimentos em aberto — **todos sem fila**. Nesta
operação quem atende primeiro é o agente de IA e o ticket nasce sem fila. O
seletor nascia vazio, `selectedQueue` nunca saía de `""`, e a transferência era
impossível **para todo mundo, em todas as empresas**.

Não era permissão nem backend: `PUT /tickets/:id` só pede `isAuth`, e o
`UpdateTicketService` transfere normalmente **só com `userId`** — o Sequelize
descarta os campos `undefined` antes do update (`_.omitBy` em `model.js:4159`),
então status e fila ficam como estavam.

### O segundo buraco no mesmo botão

O campo do atendente era **`freeSolo`**. Digitar um nome sem clicar na lista
deixava `selectedUser` como **string**; `selectedUser.id` saía `undefined`, o
Sequelize descartava o campo e o `PUT` respondia **200 sem transferir nada**.
Mesmo "clico e não acontece nada", por outro caminho. O `freeSolo` saiu e só
objeto vale como atendente.

### O que passou a valer

- **Obrigatório é o ATENDENTE** — é o que "transferir" quer dizer. A fila virou
  opcional (decisão do Fabio: não se usa fila para transferência).
- **Onde não há fila cadastrada, o campo nem aparece.** Seletor vazio na tela é
  o que fazia parecer que faltava preencher alguma coisa.
- **Fim dos `return` mudos**: sem escolha, o motivo aparece na tela, e o botão
  fica desabilitado até haver alguém.
- **A conexão parou de vir pré-preenchida com a do usuário logado.** Ela não é
  a conexão do ticket: para os **4 usuários (de 38)** que têm conexão padrão,
  transferir **movia a conversa para outro número**, calado. Em branco quer
  dizer "não alterar", e o `whatsappId` só vai no `PUT` se alguém escolher.

A transferência dispara `ticket.assigned`, que **pausa o agente de IA** — era
assim antes e continua sendo.

---

## O card da lista perdeu a etiqueta do atendente e a da fila (2026-08-19)

Decisão do Fabio. Na lista de atendimentos, a faixa de etiquetas de cada card
tem agora só o **nome da conexão** e as **etiquetas do contato**. Saíram três
coisas de `TicketListItemCustom`:

1. **A etiqueta com o NOME do atendente.** Era repetição: o selo sobre o avatar
   do contato já diz de quem é o atendimento, com a foto ou as iniciais, e sem
   gastar uma linha da faixa.
2. **A etiqueta da FILA.**
3. **A faixa colorida da fila**, colada na borda esquerda — ela também mostrava
   a fila, por cor.

### A fila não dizia nada, e isso foi medido

| | |
|---|---|
| Atendimentos em `open` + `pending` | 2.209 |
| **Sem fila** | **2.209 (100%)** |

A etiqueta escrevia **"Sem fila" em todos os cards**, e a faixa era um cinza
fixo `#7C7C7C` em todos. Não é o caso de uma operação com filas mal
configuradas: quem atende primeiro é o agente de IA, e o ticket nasce sem fila.

De quebra, o **marcador roxo do item selecionado** deixou de disputar aqueles
5px da borda esquerda com um cinza fixo — ele agora é a única coisa ali. O
comentário do `Mui-selected` dizia justamente que a faixa concorria pela
atenção; o `zIndex` que existia para passar por cima dela ficou por não custar
nada.

O `paddingLeft: 16` **fica**: ele agora só garante que o marcador do
selecionado não encoste no avatar. Como a faixa era `position: absolute`,
tirá-la não deslocou nada.

### O que ficou, e por quê

- **A fila continua no cabeçalho da conversa e no filtro da lista**, que é onde
  ela é procurada de propósito.
- **`ticketQueueName` e `ticketQueueColor` saíram** — ficaram sem leitor.
- **O estado `ticketUser` FICA.** Ele não é mais desenhado, mas o
  `renderTicketInfo` o usa para decidir o ícone do chatbot. E o efeito que o
  preenche **não foi tocado**: ele devolve o `cleanup` que zera o `isMounted`,
  e mexer nas dependências dele faria o cleanup rodar a cada troca de ticket,
  deixando `isMounted.current` falso para sempre e travando os botões — a
  armadilha já anotada na seção da foto do atendente.

---

## Filtrar a lista por atendente (2026-08-19)

O seletor de atendente fica numa faixa abaixo da barra de opções da lista de
atendimentos, e vale para **todas** as abas ao mesmo tempo — Equipe, FixIA,
Suporte, Resolvidos e Grupos.

### Ele já existia; morava no lugar errado

`components/UsersFilter` e toda a canalização (`TicketsListCustom` manda
`users`, o `TicketController` parseia o JSON, o `ListTicketsService` filtra)
estavam prontos desde o atendechat. Só que o componente era renderizado
**dentro da aba de Busca**, então não respondia a pergunta que se faz todo dia
— "o que está com o Fulano agora?" —, porque exigia ir para a busca e digitar
alguma coisa antes.

Subiu para fora dos `TabPanel`, e a instância da Busca **saiu**. Uma instância
só, de propósito: duas escreveriam no mesmo `selectedUsers`, mas cada
`Autocomplete` guarda a seleção em estado próprio e zera ao montar — trocar de
aba mostraria o campo vazio filtrando mesmo assim.

**Faixa própria, não dentro da barra de opções.** O campo é múltiplo e cresce
em altura conforme as fichas entram; espremido ao lado do botão "Novo ticket" e
do interruptor "Mostrar todos", empurraria os dois para fora no segundo
atendente.

**Só admin, a mesma régua do "Mostrar todos"** (`tickets-manager:showall`).
Para quem não é, a lista já vem restrita a `meus OU pendentes`, e filtrar por
outra pessoa devolveria um recorte sem sentido — só os pendentes, que não são
dela.

**Grupos entrou junto.** Com o filtro fora dos painéis, uma aba que o ignorasse
mostraria lista cheia com o campo preenchido, o que se lê como filtro quebrado.

### O filtro era E, e um ticket tem UM dono

Este é o defeito que a mudança obrigou a corrigir: expor o filtro sem mexer no
backend entregaria um campo que devolve lista vazia.

```ts
const ticketsIntersection = intersection(...ticketsUserFilter);   // errado
```

Era uma **interseção** dos ids de cada atendente, copiada do filtro de
etiquetas logo acima. Para etiqueta aquilo faz sentido: um ticket tem várias, e
cruzar responde "tem todas estas". Para atendente não existe interseção
possível — os conjuntos são **disjuntos por definição** —, então escolher duas
pessoas devolvia **sempre** lista vazia. Passava despercebido porque o filtro
só existia na aba de Busca, onde quase ninguém marcava mais de um.

A consulta que montava aquilo também era cara e larga: um `findAll` **por
atendente**, sem `companyId` e sem `attributes`, trazia a linha inteira de
todos os tickets daquele usuário **em qualquer empresa** para dentro do Node.
Não vazava (o `companyId` do where principal filtrava depois), mas na base do
Igor são dezenas de milhares de linhas por clique.

Hoje é uma condição só, sem consulta extra:

```ts
whereCondition = {
  ...whereCondition,
  [Op.and]: [ ...(whereCondition[Op.and] || []), { userId: { [Op.in]: users } } ]
};
```

- **`Op.and` e não `userId` na raiz.** O where base já traz um `Op.or`
  (`meus OU pendentes`) e a exclusão por etiqueta acima também empilha em
  `Op.and`. Assim os três convivem em qualquer ordem, e o recorte base é
  **restringido**, nunca substituído.
- **De quebra, etiqueta + atendente juntos passaram a funcionar.** Antes os
  dois sobrescreviam a mesma chave `id`, e o último a rodar apagava o anterior.
- O `intersection` do lodash **continua importado** — o filtro de etiquetas
  ainda o usa, e lá está certo.

7 testes em
`TicketServices/__tests__/ListTicketsService.filtroDeAtendente.spec.ts`,
incluindo o caso de dois atendentes e a ausência do `findAll` extra.

O rótulo virou **"Filtrar por atendente"** (era "Filtro por usuários"): fora da
tela de Busca, "usuário" se confunde com o cliente do outro lado da conversa.

---

## Filtrar a lista por conexão (2026-08-21)

Seletor **"Filtrar por conexões"** na mesma faixa do filtro de atendente, logo
abaixo da barra de opções. Vale para **todas as abas ao mesmo tempo** — Equipe,
FixIA, Suporte, Resolvidos e Grupos —, pela mesma razão descrita na seção
acima: dentro de um `TabPanel` ele responderia só à aba aberta.

### Ele só aparece onde há mais de uma conexão

Medido em 2026-08-21, antes de escrever: das **16 empresas com conexão, 15 têm
uma só**. A **Ritech (empresa 21)** é a única com duas — `Varejo` (33) e
`Atacado` (34), as mesmas duas que já obrigaram o webhook de automação a virar
uma tabela por conexão.

| Conexão | Atendimentos |
|---|---|
| Varejo | 1.323 |
| Atacado | 1.772 |

Num painel de conexão única o seletor teria **uma opção que não separa nada**, e
ainda roubaria altura de uma lista que é uma coluna alta e estreita. Por isso a
condição é `whatsApps.length > 1` — a mesma régua que já esconde o campo de fila
onde não há fila cadastrada.

### A lista de conexões NÃO custa requisição

Ela sai do `WhatsAppsContext`, que o `WhatsAppsProvider` já carrega uma vez para
a sessão inteira (ele envolve todas as rotas logadas). Buscar aqui custaria uma
chamada a `/whatsapp` a cada abertura da tela de atendimentos — e aquela rota
devolve a **linha inteira** da conexão, `session` e tokens inclusive, para
qualquer usuário logado. O componente copia só `{ id, name }`.

### Detalhes que não são preferência

- **É OU, com `Op.in`, empilhado em `Op.and`.** Um ticket pertence a UMA
  conexão: cruzar duas devolveria sempre lista vazia — o defeito exato que o
  filtro de atendente teve até 2026-08-19. E `Op.and` porque o where base traz
  um `Op.or` (`meus OU pendentes`) que precisa ser **restringido**, nunca
  substituído; escrito na raiz, brigaria com a exclusão por etiqueta e com o
  filtro de atendente, que também empilham ali.
- **Sem consulta extra.** É uma condição a mais no mesmo `where` — não um
  `findAll` por item, como o filtro de atendente fazia.
- **Vale para TODOS os perfis**, e a diferença para o de atendente (só admin)
  não é descuido: este apenas **restringe** o que a pessoa já podia ver, sem
  revelar atendimento de mais ninguém. Quem responde Varejo e Atacado no mesmo
  painel precisa separar, seja admin ou não.
- **O tempo real respeita o filtro** (`pertenceAoFiltroDeConexao`, aplicada no
  `shouldUpdateTicket` e na mensagem nova). Sem isso, um atendimento da outra
  conexão entraria na lista pelo socket e ficaria lá até o F5.
- **Com filtro ativo a regra é ESTRITA**: atendimento sem conexão não aparece.
  De propósito **não** copia a do filtro de fila logo ao lado, onde "sem fila"
  aparece sempre — lá o nulo é o caso normal (2.209 de 2.209 em aberto) e o
  estrito esvaziaria a tela. Aqui são **298 órfãos no banco inteiro** (297 na
  empresa 10 e 1 na empresa 1), todos em empresas de uma conexão só, onde o
  filtro nem aparece.
- **O estado guarda IDS**, como o de etiquetas e o de atendente. Objeto chegaria
  ao `Op.in` como `[{id, name}]` e não casaria com ticket nenhum.
- **Mesmo nome de parâmetro dos Relatórios** (`whatsapps`), que já filtram por
  conexão: um vocabulário só entre as duas telas.
- **`check` passou a ser exportado do `Can`.** A faixa precisa saber se terá
  algum campo **antes** de se desenhar, senão sobra uma faixa em branco para
  quem não tem nenhum dos dois filtros. Um `profile === "admin"` escrito ali
  seria uma segunda implementação da permissão.

Conferido em produção logo após o deploy, na Ritech: sem filtro 3.086; só
Varejo 1.316; só Atacado 1.770; os dois **3.086** — a soma exata, que é o
sinal de que devolve a união e não a interseção.

6 testes em
`TicketServices/__tests__/ListTicketsService.filtroDeConexao.spec.ts`.

---

## A resposta rápida é da EQUIPE, não de quem digitou (2026-08-27)

Todos da empresa veem, usam, **editam e excluem** qualquer resposta rápida —
no atalho `/` do campo de mensagem e na tela de gerenciamento. A régua de
permissão foi escolha do Fabio, contra a alternativa "dono + admin editam": a
resposta rápida é patrimônio da equipe.

### O preço da lista separada estava medido

`FindService` e `ListService` filtravam por `userId`, e cada atendente só
enxergava o que ele mesmo tinha escrito. Na **Loja Conectados (empresa 15)**,
10 dos 11 atalhos da segunda atendente eram cópias dos da primeira — `tela`,
`ssd`, `catalogo`, `endereço`, `conector`, `impressoes`, `musicas`,
`peliculas`, `pedrive`, `curriculo` —, redigitados um a um porque não havia
como ver os da colega.

**Sete desses dez pares têm texto DIFERENTE.** Ou seja: a cópia não era nem
fiel, e o que o cliente recebia dependia de quem estava no plantão.

Os pares **não foram apagados**. Escolher qual fica é decisão de quem conhece
o negócio, e por isso a tela ganhou a coluna **Criado por** — é ela que diz a
quem perguntar antes de mexer na frase de um colega.

### O `userId` sobrevive como AUTORIA, e editar não o troca

O `UpdateService` gravava `userId: req.user.id` por cima do criador.
Inofensivo enquanto cada um só via as próprias; com a lista compartilhada,
faria a coluna "Criado por" mudar de nome a cada correção — e ela existe
justamente para o contrário.

### O `companyId` vinha da QUERY STRING

`GET /quick-messages/list` lia a empresa do que o chamador mandasse. Como a
rota só pede `isAuth`, **qualquer usuário logado de qualquer cliente do CRM
lia as respostas rápidas de outra empresa trocando um número na URL** — com o
preço, o endereço e a condição comercial que elas carregam. Não há como saber
se alguém usou: a rota não logava. Hoje sai do token, como o resto do sistema.

### O tempo real dessa tela NUNCA funcionou

O backend emite `company-<id>-quickmessage` e a tela escutava
`company<id>-quickemessage` — um hífen a menos e um "e" a mais. Não incomodava
enquanto cada um via só as suas; agora é por esse evento que a resposta criada
por um colega aparece sem F5.

### A lista recarrega a cada troca de conversa

`MessageInputCustom` **não é remontado** ao trocar de ticket — fica na mesma
posição da árvore recebendo `ticketId` novo por prop. Com `[]` nas
dependências, a lista era buscada uma vez por sessão.

O gatilho é a conversa e **não um socket**: o padrão desta base faz
`socket.disconnect()` no cleanup, e a mesma conexão serve a lista de
atendimentos — derrubá-la a cada troca de ticket custaria muito mais do que os
segundos de atraso que evitaria. A lista é minúscula: 23 respostas na maior
empresa do sistema, 50 no banco inteiro.

`QuickMessageController_OLD.ts` saiu: código morto que nenhum arquivo importa
e que esta mudança deixou sem compilar.

7 testes em `QuickMessageService/__tests__/RespostasDaEquipe.spec.ts`.

---

## Roleta premiada: o QR do balcão vira lead no funil (2026-08-27)

O cliente da loja escaneia um QR code no balcão, cai numa página pública,
preenche nome, telefone e e-mail, gira uma roleta e ganha brinde, desconto ou
cupom. O dado vira contato, atendimento e **card no funil** do Kanban.

Pedido pelo Fabio a partir da [Cannoli](https://www.cannoli.food/) — os dois
links que o cliente mandou (`share.google/10iyWzhVvMVyWvqi9` e o
`#plataforma`) apontam para o **mesmo lugar**, e a página é SPA sem conteúdo no
HTML. Não há nada de específico a copiar de lá: a descrição do cliente é a
especificação.

- Tela pública: `pages/PublicRoulette` (`/roleta/:token`) + `Roda.js`.
- Painel: `pages/Roulettes` (Administração), `components/RouletteModal`,
  `components/RouletteQrModal`.
- Backend: `services/RouletteServices/` — `GirarRoletaService` (o núcleo),
  `ShowPublicRouletteService`, `CupomServices`, `RouletteAdminServices`.
- Regras puras: `helpers/sorteioDaRoleta.ts`, `helpers/codigoDeCupom.ts`.
- Tabelas `Roulettes`, `RoulettePrizes`, `RouletteSpins`.

### O WhatsApp não pode mandar o cupom — e é isso que desenha o fluxo

Quem acabou de girar **nunca escreveu para a loja**: a janela de 24h da Meta
está fechada e só sai template aprovado. Não é limitação nossa e não tem
contorno.

Por isso a tela do prêmio abre um botão **"Resgatar no WhatsApp"** com o
`wa.me` da loja e a frase já escrita (`Ganhei o cupom AB7K-M3PQ`). O cliente
aperta enviar, e com um toque: abre a janela de 24h, o ticket reabre em
`pending` com a conversa real, o agente de IA entra normalmente — **e** o
detector de origem que já existe (`LeadOriginRules`) reconhece a frase repetida
e atribui a campanha sozinho, sem código novo.

**O código aparece na tela ANTES do botão, e vale sozinho no balcão.** A
internet da loja cai; um prêmio que só existisse dentro de uma mensagem enviada
seria um prêmio perdido.

### Uma roleta é uma CAMPANHA, não uma configuração da empresa

A mesma loja tem mais de uma ao mesmo tempo — o balcão, a sacola do delivery, o
Instagram —, cada uma com prêmio, coluna de funil e número próprios. Em
`Settings` haveria uma por empresa, e desligar a do balcão desligaria as três.

O `token` (128 bits, não enumerável) identifica a **campanha**: revogar a da
sacola não derruba a do balcão, e um cartaz antigo circulando não alimenta a
campanha nova.

**Não reaproveita a `leadOriginPublicKey`**, que seria o caminho óbvio por já
existir. Aquela chave é por EMPRESA, e o comentário dela é explícito sobre o
tamanho do estrago que permite: gravar um clique que expira em 30 dias. Esta
página **cria contato e card no funil** — privilégio maior, e que precisa poder
ser cortado campanha a campanha.

### O sorteio é do SERVIDOR, e é ponderado

A tentação é a página sortear e só avisar o resultado — a animação fica mais
simples. Mas o código de uma página pública está à vista de qualquer visitante,
e quem abrisse o DevTools escolheria o próprio prêmio. O servidor sorteia,
grava, e devolve à página apenas o **índice da fatia** para a roda parar no
lugar certo.

**O peso é o que separa uma roleta de uma promessa de prejuízo.** Fatias iguais
fazem o prêmio caro sair 1 em 6. `weight` é inteiro relativo, não porcentagem:
porcentagem obriga a somar 100 na tela, e a soma que não fecha vira um estado
inválido que alguém salva sem perceber. **O modal mostra a chance calculada ao
lado de cada peso** — "peso 5" não responde "de quantos em quantos clientes eu
entrego este brinde?", e a porcentagem responde.

`fatiasVisiveis` é a **lista única**: a mesma que a página desenha e sobre a
qual o índice é calculado. Com duas ordenações a animação apontaria para um
prêmio e o cupom diria outro — sem erro em lugar nenhum e sem ninguém
conseguir reproduzir.

### A transação tranca a LINHA DA ROLETA, e isso resolve duas corridas

Dois clientes girando pelo último brinde, e a mesma pessoa mandando o
formulário duas vezes (o duplo toque no celular é o caso comum, não o
exótico). Sem a trava, as duas leituras passam pela conferência antes de
qualquer escrita — e o preço é brinde a mais entregue, que é dinheiro do
lojista.

Trancar a roleta serializa os giros daquela campanha e só dela. Num balcão os
giros são separados por segundos: o custo é zero e a garantia é total. Uma
trava mais fina (por fatia) deixaria a trava de repetição de fora, que é
justamente a que protege contra o duplo toque.

A baixa do estoque é **condicional** (`WHERE stockUsed < stock`), no mesmo
formato do `MoveStockService`.

### A trava de repetição pergunta por TODAS as grafias do número

**1 giro por telefone, para sempre** é o padrão (decisão do Fabio em
2026-08-27): é o mais simples de explicar no balcão e o que menos sangra
brinde. `cooldownHours` existe para a padaria que quer o cliente voltando —
24 ali resolve, sem mexer em código. **Nulo = uma vez só**, e é diferente de
zero, que seria "sem espera nenhuma".

A busca usa `brazilianNumberVariants`. Sem isso, quem digitasse
`5511987654321` numa vez e `551187654321` na outra seria duas pessoas para o
banco e giraria duas vezes — o defeito que já obrigou a mesclar 43 contatos à
mão em 2026-07-17.

### O lead nasce como card, com o atendimento FECHADO

Decisão do Fabio. O card aparece no funil, mas **não entra na aba FixIA**: quem
preencheu um formulário não está esperando resposta, e misturá-lo com quem
escreveu inflaria justamente a fila que a equipe usa para se organizar. Quando
a pessoa mandar o WhatsApp pelo botão de resgate, o `FindOrCreateTicketService`
reabre em `pending` sozinho, com a conversa. É o mesmo caminho da importação de
histórico.

Atendimento que já existe é **reaproveitado sem nada ser tocado** — nem status,
nem dono, nem `updatedAt`. Um cliente antigo girando a roleta não pode fazer a
conversa dele pular para o topo da fila de todo mundo.

Quem move o card é o `SetTicketKanbanColumnService`, a implementação única de
trocar de coluna — uma escrita direta em `TicketTag` deixaria o card em duas
colunas e sem funil.

### `RouletteSpins` é o registro do lead; o contato é a projeção

O sorteio e o cupom são gravados **antes** de o CRM ser tocado, e a criação do
contato roda fora da transação, dentro de um `try` que **nunca derruba o giro**.

Se o CRM engasgar, a pessoa recebe o prêmio que ganhou, o cupom continua
válido, e nome/telefone/e-mail continuam gravados — dá para reprojetar depois.
O contrário seria negar o prêmio na frente do cliente por um problema que não é
dele.

### O e-mail: o CRM não manda e-mail nenhum

Medido em 2026-08-27: **0 dos 93.697 contatos** têm e-mail preenchido. A coluna
existe desde sempre e nunca foi usada. Este campo é a primeira coisa a
alimentá-la, e serve para **exportar/remarketing fora daqui** — não é promessa
de envio. Fica ligado por padrão porque foi pedido, e desligável porque cada
campo a mais no balcão custa cadastro.

### O código do cupom é DITADO em voz alta

Alfabeto sem `O`, `0`, `I`, `1`, `L`, `S`, `5`, `U`, `V` — os pares que somem
numa fonte qualquer ou ao telefone. Um alfabeto "completo" faria o atendente
digitar `0` onde estava `O` e o cupom válido dar recusado, com o cliente na
frente. Formato `AB7K-M3PQ`: blocos de quatro, pela mesma razão de cartão e
boleto.

A normalização aceita minúscula, espaço e hífen esquecido, mas **não conserta
caractere ambíguo**: o alfabeto não tem `0` nem `1`, então um deles digitado é
erro de leitura de outra coisa, e adivinhar qual poderia validar um cupom que
não existe.

`crypto.randomInt`, não `Math.random`: o código vale um brinde. Quem GARANTE
unicidade é o índice único parcial da tabela — gerador é probabilidade, índice
é garantia.

### Consultar e resgatar são DUAS operações

No balcão o atendente digita o código para ver **o que é** antes de entregar o
brinde. Se olhar já marcasse como resgatado, um cliente que desistisse — ou um
código digitado errado que casasse com outro — queimaria um cupom que ninguém
usou, sem volta.

O resgate é `UPDATE ... WHERE status = 'pendente'`: zero linhas afetadas quer
dizer que alguém já resgatou entre a consulta e o clique, que é o cenário de
uma loja com dois caixas.

**O vencimento é conferido no instante do uso, não por um job.** `status`
continua `pendente` num cupom vencido de propósito: um job noturno seria mais
um processo para manter vivo, e no minuto seguinte à virada do dia ainda não
teria rodado.

### Detalhes que não são preferência

- **Só admin monta campanha; qualquer atendente RESGATA.** Quem está no balcão
  com o cliente na frente é o atendente — exigir admin faria o cupom ser
  validado no olho. Mesma régua que deixa qualquer atendente marcar compromisso
  na agenda enquanto só o admin conecta a conta.
- **`redeemPhone` fica na campanha e não é lido da conexão**, porque **a conexão
  não guarda número nenhum**: no canal oficial existe só o
  `officialPhoneNumberId`, e o número real sai de uma consulta à Graph API — que
  uma rota pública, no caminho do cliente esperando a roda girar, não pode
  pagar. E é decisão de negócio: a loja pode querer o resgate num número
  diferente.
- **A resposta pública é montada por INCLUSÃO.** Ficam de fora `weight` (a
  chance de cada prêmio, que fora de contexto vira reclamação no balcão),
  `stock`/`stockUsed` (quantos brindes a loja tem é de dentro; sai só o booleano
  `esgotado`), o token, a coluna e o `cooldownHours`.
- **Fatia DESATIVADA some do desenho; fatia ESGOTADA continua**, apagada.
  Desativar é o lojista tirando do cartaz; esgotar é o brinde acabando no meio
  do dia — e a roda mudando de forma entre um cliente e o outro, na frente da
  fila, lê como defeito.
- **"Não foi dessa vez" não é prêmio de rótulo triste**: não gera cupom, não
  desconta estoque e não vira promessa. Tratá-la como prêmio faria a loja
  receber gente no balcão pedindo para resgatar o nada. Ela também **não
  concorre com peso** — só sai quando nenhum prêmio está disponível.
- **Apagar a campanha não apaga os giros** (`rouletteId` é SET NULL e o
  `prizeLabel` está copiado na linha). Um cupom no bolso de alguém não pode
  deixar de valer porque a loja arrumou a lista de campanhas. O que se perde são
  os QR impressos, e é isso que o aviso de exclusão diz — para pausar sem
  quebrar cartaz, **desative**.
- **O consentimento é o ATO DE GIRAR**, não uma caixa a mais. Girar é ação
  afirmativa e inequívoca, que é o que a LGPD pede, e cada toque a mais no
  balcão custa cadastro. O texto é editável pela loja, porque quem responde pelo
  dado é ela.
- **O QR usa `window.location.origin`**, não uma `REACT_APP_*`. É o mesmo painel
  de onde o admin está lendo, então o endereço está certo por construção —
  inclusive na segunda VPS. Uma variável esquecida no build sairia como
  `undefined` dentro do QR, e o cartaz iria para a parede sem ninguém notar.
  Nível de correção **M** e não L: o papel amassa e desbota no balcão.
- **A impressão abre uma janela nova.** `window.print()` na página levaria
  sidebar, barra superior e o diálogo junto, com o QR pequeno num canto.
- **`comDdiDoBrasil` foi extraída** de `ContactModal` para
  `helpers/numeroBrasileiro.js`, e agora existe também no BACKEND
  (`helpers/numeroBrasileiro.ts`). A do navegador conserta o campo à vista; a
  que MANDA é a do servidor — regra que mora só no navegador não é regra, basta
  a aba estar com bundle antigo ou a rota ser chamada direto. O `ContactModal`
  reexporta, então as telas que já a importavam não mudaram.
- **A rota pública NÃO tem CORS próprio**, ao contrário de `/public/clique`. Lá
  a origem é o site do cliente, que muda a cada empresa; aqui quem chama é a
  nossa própria página, servida pelo mesmo domínio. Abrir para qualquer origem
  daria a qualquer site a capacidade de criar contatos e cards no funil.
- **`/roulettes/spins` e `/roulettes/coupons/:code` vêm ANTES de
  `/roulettes/:rouletteId`**, senão "spins" vira um id — a armadilha de
  "notifications", "logo", "board" e "painel".

### O que este caminho NÃO faz

- **Não manda o cupom sozinho.** Depende de o cliente apertar o botão, pela
  janela de 24h descrita acima. Fazer o CRM enviar exigiria template aprovado na
  WABA de cada loja e custo por conversa iniciada pela empresa — e template não
  aprovado significa cupom que não sai, com o cliente sem nada.
- **Não sorteia entre quem girou** ("sorteio de fim de mês"). É roleta
  instantânea: o prêmio sai no ato.
- **Não valida CPF nem impede telefone inventado.** Quem digitar um número falso
  gira e recebe um código — e não recebe o WhatsApp, que é o que a loja quer. A
  trava real é o balcão: o brinde é entregue presencialmente.

19 testes em `helpers/__tests__/sorteioDaRoleta.spec.ts` (10) e
`helpers/__tests__/codigoDeCupom.spec.ts` (9).

Schema provado contra a produção em transação revertida antes do deploy: cupom
repetido recusado pelo índice, dois giros sem cupom convivendo (o índice é
parcial), a baixa condicional parando no limite, e os giros sobrevivendo à
campanha apagada ainda sabendo o nome do prêmio.

### A avaliação do Google antes do cadastro (2026-08-27)

Interruptor por CAMPANHA, ao lado de "Pedir e-mail". Ligado, o cliente vê
primeiro um convite para avaliar a loja no Google; o toque no botão abre o
perfil numa aba nova e **libera o formulário no mesmo gesto**. Desligado, cai
direto no cadastro.

**Não há como verificar que a pessoa avaliou.** O Google não devolve nada a
quem a mandou até lá — sem callback, sem webhook, sem endpoint para perguntar
depois. Por isso o passo é de EXPERIÊNCIA e não de permissão, e o
`GirarRoletaService` não sabe que ele existe: uma trava no servidor não
travaria nada (bastaria chamar a rota direto) e ainda quebraria a página de
quem estivesse com bundle antigo.

Pelo mesmo motivo o "já avaliei" ficou de fora: um segundo toque encenaria uma
conferência inexistente e custaria cadastro no balcão.

**O prêmio NÃO fica condicionado à avaliação** — quem sai para o Google e não
avalia gira do mesmo jeito, porque o formulário já está liberado quando volta.
É de propósito: a política do Business Profile **proíbe recompensa em troca de
avaliação**, e avaliação obtida assim pode ser removida junto com penalidade no
perfil da loja.

- **Ligado sem link não liga.** `helpers/avaliacaoDoGoogle.deveMostrarAvaliacao`
  exige as duas coisas, e a gravação recusa com o motivo na tela. O interruptor
  sozinho poria um botão sem destino na frente do cadastro — e, como o
  formulário fica atrás dele, a campanha pararia de receber lead sem nada
  dizendo por quê, com o cartaz já colado na parede. A conferência é sobre o
  valor FINAL: na edição, ligar sem mandar link é o caso comum.
- **O host não é restrito ao Google.** Medido nas mensagens em produção, as
  lojas usam pelo menos três formatos — `g.page/r/<id>/review`,
  `search.google.com/local/writereview?placeid=…` e links de mapa. Uma lista
  fechada recusaria o quarto em silêncio. O que é barrado é `javascript:`,
  `data:` e afins; link colado sem esquema ganha `https://`, que é como ele sai
  do painel do Google.
- **A rota pública devolve `googleReviewUrl` já resolvido**, e o
  `googleReviewEnabled` cru **não sai**: a página precisa saber se HÁ passo, não
  o estado do interruptor — assim ela não tem como ligar um passo sem destino.
- `googleReviewEnabled` nasce FALSE: roleta no ar não ganha um passo a mais
  entre o QR e o cadastro por causa de um deploy.

16 testes em `helpers/__tests__/avaliacaoDoGoogle.spec.ts` (10) e
`RouletteServices/__tests__/ShowPublicRouletteService.spec.ts` (6) — este
último falha se algum campo sensível voltar a sair pela rota pública.

### Escolher o FUNIL, e não só a coluna (2026-08-27)

Dois seletores no modal: **Funil** e, abaixo, **Coluna do funil** filtrada por
ele. O seletor marca qual funil é o padrão e avisa quando um está sem colunas.

A campanha escolhia só a COLUNA, e o funil vinha de carona — o
`SetTicketKanbanColumnService` carimba no ticket o funil da coluna de destino.
Isso não cobre o caso real: a **Empresa 1** tem os funis "Principal" e
"Roleta", e o "Roleta" — criado justamente para receber estes leads — está
**VAZIO**. Sem coluna para escolher, não havia como apontar para lá. E o
seletor de coluna vinha com a lista inteira, de todos os funis, sem dizer de
qual é cada uma.

- **Havendo coluna, quem manda é a coluna.** O campo novo decide sozinho só
  quando não há coluna, e aí o ticket recebe o `pipelineId` direto — `silent`,
  porque a lista ordena por `updatedAt` e um cliente antigo girando de novo não
  pode pular para o topo da fila de todo mundo.
- **A coluna tem de ser DO funil escolhido**, conferido sobre o valor FINAL.
  Sem isso os dois campos discordam em silêncio: o lead apareceria num quadro e
  o painel diria outro.
- **SET NULL, nunca CASCADE.** Apagar um funil não pode levar a campanha junto:
  o QR já está impresso. Sem funil, o lead volta ao quadro padrão. Provado no
  banco em transação revertida.

5 testes em `RouletteServices/__tests__/FunilDaRoleta.spec.ts`.

### O consentimento nomeia o uso publicitário (2026-08-27)

O texto padrão dizia *"seus dados não são vendidos a terceiros"* e falava só em
WhatsApp. Enviar o telefone para um público personalizado da Meta **não é
venda, mas É compartilhamento com terceiro para publicidade** — o texto não
cobria isso e chegava a sugerir o contrário. Coletar dizendo uma coisa e usar
para outra é o defeito, não a palavra escolhida.

O "não vendemos" ficou, porque continua verdade e é o que a pessoa quer saber;
o que entrou foi o uso real, com nome: anúncios na Meta e no Google, de forma
criptografada. A roleta que já existia foi atualizada no banco no mesmo deploy
— o texto padrão sozinho só alcança campanha nova.

---

## Painel "Ao vivo": quem está com o quê, agora (2026-08-25)

Tela `/painel`, item **Ao vivo** na sidebar logo abaixo do Dashboard. Uma
coluna por atendente, mais **Pendentes** e **Sem atendente**, com os
atendimentos em andamento repartidos entre elas.

- Backend: `services/TicketServices/PainelAoVivoService.ts` →
  `GET /tickets/painel` (`TicketController.painel`). **Admin apenas**, mesma
  régua do Dashboard e dos Relatórios: ele mostra o atendimento da empresa
  inteira, que é exatamente o que a aba Equipe esconde de quem não é admin (o
  interruptor "Mostrar todos" já é `tickets-manager:showall`).
- Tela: `pages/Painel`, `components/PainelTicketCard`,
  `context/Painel/TiqueDoPainel`.
- A rota é declarada **antes** de `/tickets/:ticketId`, senão "painel" vira um
  id — a mesma armadilha de "notifications", "logo" e "board".

Ele responde a pergunta que nenhuma outra tela responde: a lista de
atendimentos mostra a fila, o Kanban mostra a etapa do funil, os Relatórios
mostram o passado. Nenhum deles mostra **a repartição atual do trabalho entre
as pessoas**.

### É de LEITURA, e isso não é falta de tempo

Clicar num card abre a conversa (`/tickets/<uuid>`, nunca o id numérico — a
rota é por uuid e o id levaria a uma tela que não acha o atendimento). Quem
**move** atendimento continua sendo o Aceitar e o Transferir, que passam pelo
`UpdateTicketService`: é ele que pausa o agente de IA (`ticket.accepted` /
`ticket.assigned`), emite o `delete` da sala antiga e o `update` da nova, e
carimba a linha do tempo. Arrastar card aqui seria um **segundo caminho para a
mesma coisa**, e os dois divergiriam justamente no silêncio — é a mesma razão
que fez a troca de coluna do Kanban ter uma implementação só.

### A coluna "Sem atendente" é a maior do sistema

Medido em 2026-08-25, nos **3.070** atendimentos em `pending`/`open`:

| Empresa | Pendentes | `open` sem dono | `open` com dono | Total |
|---|---|---|---|---|
| Elvis - Heisentech | 95 | **385** | 1 | 481 |
| Bruno - Referência Cell | 97 | **366** | 1 | 464 |
| Eder - Ótica Ipês | 56 | 309 | 6 | 371 |
| Luiz - Jacell Smart | 44 | 249 | 20 | 313 |
| Raphael - RaphaTech | 58 | 176 | 75 | 309 |
| Igor - IBTECH | 105 | **0** | 145 | 250 |
| Alex - AlexCell | 7 | 229 | 9 | 245 |
| Richardson - Ritech | 1 | 48 | 68 | 117 |

**2.054 dos 3.070 (67%) são `open` sem `userId`**, porque quem aceita é o eco
da Coexistência (`AcceptTicketFromPhoneReply`) e o eco **não traz identidade** —
das 41.210 respostas de celular em 30 dias, zero têm `userId`. Sem esta coluna
o painel mostraria uma fileira de colunas vazias e esconderia dois terços do
trabalho.

**A IBTECH é a exceção que explica a regra:** ela tem **0** nessa coluna porque
é a única empresa com `Settings.assumirAoResponder = enabled` (conferido no
banco). Onde aquele ajuste está ligado, responder já vincula o atendente — e a
coluna "Sem atendente" esvazia sozinha. Se um dia ela encolher em outra
empresa, olhe aquele setting antes de procurar defeito aqui.

**Cuidado ao ler o número de colunas:** a Heisentech aparece com **3** e a
Referência Cell com **4**, porque elas têm um e dois usuários cadastrados. Nessas
empresas o painel é quase inteiro "Sem atendente", e isso é o retrato correto da
operação, não uma tela pela metade.

### Não existe modo "Departamentos"

O CRM que serviu de referência tem um seletor **Usuários / Departamentos**.
Aqui ele mostraria **uma coluna só, com tudo dentro**: `Queues` tem **zero
linhas no banco inteiro** (conferido em 2026-08-25), porque quem atende
primeiro é o agente de IA e o ticket nasce sem fila. É a mesma medição que já
tirou o campo de fila do modal de transferência e do botão Novo.

### Uma consulta só, sem paginação no servidor

O painel é um retrato do **todo**: uma contagem de coluna que só contasse o que
foi baixado não seria lenta, seria **errada**. Quem pagina é a tela.

`pending` e `open` apenas — resolvido não é trabalho em andamento. Não há
filtro de `importedHistory` nem de `isGroup` porque o status já os descarta
(conferido: zero em `pending`/`open`).

**O instante da última mensagem do cliente vem em LOTE**, num `findAll` com
`MAX(createdAt)` agrupado por ticket. O `ShowTicketFromUUIDService` faz um
`findOne` por ticket, o que é certo para UM atendimento e seriam centenas de
consultas aqui. O `companyId` entra no `where` de propósito: ele é a primeira
coluna do índice `idx_ms_company_id_ticket_id`.

Custo medido em produção, com o modelo já aquecido:

| Empresa | Atendimentos | Maior coluna | Tempo |
|---|---|---|---|
| Heisentech | 481 | 385 | **68 ms** |
| Referência Cell | 464 | 366 | 46 ms |
| IBTECH | 250 | 115 | 50 ms |

A **primeira** chamada depois do deploy custou 221 ms — vale saber antes de
achar que uma medição está errada.

### A tela monta 20 cards por coluna, e a grade quebra em linhas

`CARDS_POR_PAGINA = 20`, crescendo conforme se rola dentro da coluna (o mesmo
número do Kanban, e pelo mesmo motivo: a coluna precisa nascer com barra de
rolagem para haver o que rolar). Os tickets já estão todos em memória — rolar
não faz requisição nenhuma, só transforma mais um pedaço da lista em card.

O quadro é uma **grade que quebra**
(`repeat(auto-fill, minmax(270px, 1fr))`), com a página rolando na vertical.
Numa faixa horizontal, quem está na ponta direita só existe depois de arrastar,
e "quem está livre agora" — metade da pergunta que traz alguém aqui — fica fora
da tela.

**Cada coluna tem altura FIXA (340px), e isso é obrigatório na grade:** a linha
inteira assume a altura da célula mais alta, então a coluna de 385 cards
empurraria as quatro vizinhas vazias para fora da tela e desfaria justamente o
ganho da grade.

### Detalhes que não são preferência

- **`pending` é decidido ANTES do dono.** Um atendimento em espera é da fila,
  não de quem por acaso está gravado em `userId`; invertendo, o pendente que
  carrega o nome de alguém sumiria da fila e apareceria na coluna daquela
  pessoa, como se já estivesse sendo tratado.
- **Dono que não é usuário da empresa cai em "Sem atendente"** — inventar uma
  coluna para um id sem nome não ajudaria ninguém.
- **Todos os usuários viram coluna, inclusive quem não tem atendimento.** Coluna
  vazia não é sobra: ela responde "quem está livre agora".
- **A prévia é cortada no SERVIDOR, em 120 caracteres.** Medido nos
  atendimentos ativos: média **57**, maior **1.525** — e o card mostra uma
  linha. Mandar o corpo inteiro seria pagar por texto que ninguém lê.
- **O contador do cabeçalho é o TOTAL da coluna**, não o que foi montado nem o
  que a busca deixou passar: um número que encolhe ao rolar ou ao digitar
  deixaria de responder "quanto trabalho está aqui".
- **A contagem regressiva da janela de 24h sai de UM relógio só**
  (`TiqueDoPainelProvider`, 1s). Um `setInterval` por card seriam centenas de
  temporizadores, e um `now` lido pelo card inteiro re-renderizaria nome,
  mensagem e etiquetas a cada segundo. A **cor** do fio, essa, vem de um
  relógio grosso de 1 min — ela muda no máximo duas vezes na vida de um card.
- **A janela só aparece no canal `official`.** Nos outros não existe janela, e
  uma contagem ali afirmaria um bloqueio que não há. Mesma régua do
  `components/ConversationWindow`.
- **O glifo do canal do `hub` é NEUTRO.** Ele é o intermediário NotificaMe e
  pode ser Telegram ou Facebook; o canal real está em `hubChannel`, que o
  painel não carrega. Desenhar o WhatsApp ali inventaria a origem.
- **O socket RECARREGA, não remenda o estado local.** O painel agrupa por dono e
  por status — as duas coisas que `company-<id>-ticket` e
  `company-<id>-appMessage` mudam —, então aplicar o payload à mão significaria
  reimplementar aqui a repartição que o servidor já faz, e a divergência
  apareceria como "o card está na coluna errada". Com piso de **5 s** entre
  leituras (numa empresa movimentada o socket avisa várias vezes por minuto) e
  uma recarga de **60 s** como rede de segurança.
- **Falha de leitura não apaga o que está na tela.** Uma instabilidade trocaria
  um painel possivelmente desatualizado por um vazio, que se lê como
  travamento. Mesma decisão do cache do Kanban.
- **O card é um `<button>`**, não uma `<div>` com `onClick`: o painel é
  navegável por teclado e um `<div>` clicável não é alcançável por Tab nem
  anunciado pelo leitor de tela.
- **Campos sensíveis da conexão ficam fora.** O include de `Whatsapp` pede só
  `id`, `name` e `channel` — `session` e token não passam perto.

### O que o print de referência tinha e aqui não tem

Alfinete de "fixar atendimento" (não existe esse conceito no CRM), ícone de
"foi transferido" (existe em `TicketEvents`, mas custaria uma consulta a mais
por card num payload que já carrega os atendimentos ativos inteiros) e o emoji
de etiqueta ao lado do nome (a regra do projeto é nenhum emoji na interface; as
etiquetas já aparecem na faixa do card).

13 testes em
`services/TicketServices/__tests__/PainelAoVivoService.spec.ts`.

---

## Kanban — a raia "Em aberto" tem nome, cor e automações (2026-09-15)

Menu ⋮ no cabeçalho da raia → **Editar coluna** abre o mesmo
`ColumnConfigModal` das outras, com nome, cor e a aba Automações. Decisão do
Fabio, entre três opções: ela **continua não sendo etiqueta** — é onde fica o
card sem coluna (`tagId` nulo em toda parte) —, mas cada funil pode dar-lhe
nome, cor e automação "ao entrar"/"ao sair".

Virar etiqueta de verdade foi descartado: obrigaria a vincular os ~39 mil
atendimentos sem coluna, a fazer todo ticket novo nascer com a tag, e a
reescrever cada ponto que entende "sem coluna" (quadro, APIs, roleta, guarda
dos fechados sem mensagem). Trabalho grande, risco alto, ganho só na
exclusão/reordenação — que a raia não precisa ter.

- `Pipelines.defaultLaneName` / `defaultLaneColor` (nulo = o padrão da tela;
  sem backfill, os funis continuam como aparecem). Gravado por
  `PUT /pipelines/:id`; a lista (`ListPipelinesService`) é montada por
  inclusão e precisou dos dois campos.
- `KanbanAutomations.tagId` aceita **nulo**, e `pipelineId` (CASCADE) diz de
  qual funil é a raia. `GET /kanban-automations?raia=1&pipelineId=` lista;
  `POST` sem `tagId` exige `pipelineId` conferido contra a empresa.
- `RunEnterAutomationsService({ tagId: null, pipelineId, nomeDaRaia })` —
  **`tagId` nulo sem funil não consulta nada**: casaria com a raia de todos os
  quadros da empresa. O nome vai por parâmetro porque não há Tag para incluir.
- `raiaDoFunil(companyId, ticket.pipelineId)` em `ResolverPipelineService`:
  a régua é a mesma de `pipelineDoTicket` (nulo = o padrão).

### Quando a automação da raia dispara

| caminho | evento |
|---|---|
| card mandado para a raia (arrastar, `/move`, `/card`, lote) — `SetTicketStageService` null | `on_enter` da raia |
| card sai da raia para uma coluna (`sourceTagId` nulo) | `on_leave` da raia |
| card **novo** nascendo sem coluna pelo `/api/kanban/card` | `on_enter` da raia |

**Não dispara** para o atendimento que nasce de uma mensagem recebida
(`FindOrCreateTicketService`): seria uma automação em TODA primeira mensagem
de todo número novo da empresa, e o caminho de entrada já tem o webhook do
agente. Nem para as automações **por tempo** (`idle`): elas varrem
`TicketTags` por coluna, e a raia não tem linha ali.

### Na tela

- `pipelineAtual`/`raia` no `pages/Kanban`; o cabeçalho lê `raiaRef` (é
  criado uma vez, `useMemo` com `[]`). `pipelines` entrou nas dependências
  do `popularCards` porque nome e cor saem do funil.
- Automações por coluna: a raia entra pela chave `raia:<pipelineId>` no mapa
  do raio; a gaveta de execuções abre com `{ id: "raia" }`, que o
  `ListAutomationRunsService` lê como `tagId IS NULL`.
- O modal recebe um pseudo-tag `{ id: "lane0", raia: true, pipelineId, name,
  color }`: sem "Excluir", sem a trava do agente (é por etiqueta), salva no
  funil. "Duplicar" some do menu da raia; "Baixar CSV" lista os sem coluna.
- `KanbanAutomationsPanel` e `AutomationBuilderModal` ganharam `raia`
  (o id do funil); o builder grava `tagId: null, pipelineId`.

3 testes em `KanbanAutomationServices/__tests__/RunEnterAutomationsService.raia.spec.ts`
e 2 acrescentados ao `CriarCardNoKanbanService.spec.ts`.

## Kanban — mover ou excluir vários cards de uma vez (2026-09-15)

Botão **Selecionar** na barra do quadro. Liga o modo de seleção: caixa em cada
card (e clicar no card MARCA, em vez de abrir os detalhes), "marcar todos" no
cabeçalho de cada coluna, e uma faixa com **N selecionados · Mover para
[coluna] · Excluir · Cancelar**. Pedido do Fabio.

- Backend: `POST /kanban/tickets/lote` `{ acao: "mover"|"excluir", ticketIds,
  tagId? }` → `TicketController.kanbanLote` →
  `TicketServices/AcaoEmLoteNoKanbanService`. Declarada antes de
  `/kanban/tickets/:ticketId`, senão "lote" vira id.
- Tela: `SelecaoContext`, `CheckDoCard` e `CheckDaColuna` em `pages/Kanban`.

### Não é uma segunda implementação de nada

Cada card passa pelo MESMO caminho do arrastar (`SetTicketStageService` —
linha do tempo, automação de entrada e saída, `tagId` nulo = raia "Em
aberto") e do excluir (`DeleteTicketService` + o mesmo socket `delete` do
`TicketController.remove`). Um `UPDATE ... WHERE id IN (...)` seria dez vezes
mais rápido e deixaria 300 cards sem linha do tempo, sem automação e sem a
tela de ninguém saber.

**Em SÉRIE, não `Promise.all`.** Mover dispara automação (template, webhook
do agente) e emite socket para todo mundo com o quadro aberto: quarenta em
paralelo seriam quarenta templates no mesmo segundo e o quadro de cada
atendente redesenhando quarenta vezes. Tem teste que afirma a ordem.

### O resultado diz o que aconteceu, item a item

`{ ok, semMudanca, falhas: [{ticketId, motivo}] }`. Uma falha não derruba o
resto, e a tela relata os três números — "12 movidos · 3 já estavam lá · 2
falharam: #41 (coluna travada)". "Pronto!" depois de metade ter falhado é o
pior resultado possível aqui.

- **Coluna de destino é conferida UMA vez, antes de tocar em card** — errada,
  nenhum se move, em vez de N falhas iguais.
- **Os ids vêm do corpo e são conferidos contra a empresa NUMA consulta**; id
  de outra empresa vira "não encontrado" — nem se move, nem se apaga, nem se
  revela que existe.
- **Teto de 500 por chamada**; acima disso é migração, não seleção.
- **Excluir em lote é de ADMIN no servidor**, não só no botão. O excluir de um
  card só (`DELETE /tickets/:id`) vale para qualquer logado e só a tela o
  esconde; aqui o alcance é uma coluna inteira num clique. Mover continua
  sendo de todos, como o arrastar.

### A seleção vive num CONTEXTO, e o motivo é medido

Os cards são construídos por `popularCards`, que faz `setFile` e devolve
cada coluna aos 20 primeiros cards. Se marcar uma caixa reconstruísse o
quadro, o card nº 35 sumiria no clique — a coluna voltaria ao começo. Com o
contexto só a caixa e a faixa redesenham; o `Board` recebe o mesmo `file` e
não recarrega (o react-trello compara por `isEqual`).

- **O onClick do card lê `selecaoRef`, não o estado.** `construirCard` é ref e
  o card é construído uma vez: o closure fecharia sobre a seleção do primeiro
  render.
- **"Marcar todos" alcança a coluna INTEIRA** (`ticketsPorColuna.current`),
  não só os 20 montados — o número está no cabeçalho, e a confirmação repete
  quantos vão. É a decisão OPOSTA à do "selecionar todos" do Estoque (só o
  carregado), e de propósito: lá o alcance da tela é uma página de 20 sobre
  5.000; aqui a coluna é a unidade que a pessoa vê e conta. Com busca ativa,
  alcança só o que a busca deixou.
- **Sair do modo limpa a seleção.** Uma seleção invisível que sobrevivesse
  ao Cancelar voltaria na próxima entrada com cards que ninguém lembra ter
  marcado.
- **A faixa fica FORA da barra de ferramentas**: seletor de coluna mais três
  botões não cabem ao lado da busca.

O que a exclusão leva: a conversa inteira (mensagens, linha do tempo, campos
do card) — a confirmação diz isso com todas as letras. O contato fica.

11 testes em `TicketServices/__tests__/AcaoEmLoteNoKanbanService.spec.ts`.

## Kanban — o funil da coluna, e o card que sumia (2026-08-27)

Dois defeitos levantados no mesmo dia, com sintomas que enganam.

### "Criei uma coluna no funil Roleta e ela apareceu no Principal"

Eram DUAS causas, e nenhuma dava erro.

1. **A tela nunca mandava o funil.** As duas criações de coluna do Kanban — o
   botão "Nova coluna" e o "duplicar coluna" do menu — postavam só nome, cor e
   `kanban: 1`. O servidor caía no funil padrão da empresa: criar dentro do
   quadro "Roleta" punha a coluna no "Principal", e ela sumia de onde foi
   criada. A cópia sofria o mesmo, e por isso agora ela **herda o funil da
   ORIGINAL** — que é o que "duplicar" quer dizer.
2. **O `findOrCreate` buscava por nome+cor em toda a empresa, sem o funil.**
   Este é o que produziu o caso relatado: ele **DEVOLVIA a coluna homônima do
   outro quadro**, sem criar nada. Conferido no banco no mesmo dia — não havia
   nenhuma coluna criada, e o que voltou para a tela foi a "Suporte" que já
   existia no Principal desde o modelo de 24/08.

Isso negava um requisito óbvio: dois funis precisam poder ter "Fechado",
"Suporte" e "Perdido", que são etapas de qualquer pipeline. O modelo de
pipeline (`ApplyKanbanTemplateService`) já escopava por funil desde sempre; era
só esta criação avulsa que discordava. `Tags` **não tem índice único por
nome** — a trava era só do serviço, e isso foi provado inserindo "Suporte" nos
dois funis dentro de uma transação revertida.

A busca da etiqueta comum passou a procurar por funil **NULO** pelo mesmo
motivo: sem isso ela casaria com uma coluna de Kanban de mesmo nome e cor.

5 testes em `TagServices/__tests__/CreateService.funil.spec.ts`.

### O lead que nasce fechado e sem mensagem sumia do quadro

O Kanban esconde atendimento `closed` que **nunca teve uma única mensagem** —
guarda de 2026-08-14, contra lista importada em massa (uma empresa tinha 5.986
assim, 95,6% do quadro dela).

A roleta premiada criou o caso que ela não previa: o lead nasce `closed` de
propósito — quem preencheu um formulário não está esperando resposta — e,
tendo só preenchido o formulário, **não tem mensagem nenhuma**. O card sumia, e
o lojista lia isso como "a campanha não cadastrou no funil que eu selecionei".
O ticket estava correto no banco o tempo todo, com `pipelineId` e coluna.

O que separa um do outro é a INTENÇÃO, e o `pipelineId` a registra: alguém, ou
uma campanha, pôs aquele card naquele quadro. Medido na base inteira no dia: 6
atendimentos fechados sem mensagem, e só 1 com funil — o lead da roleta. Os
outros 5 seguem escondidos.

**A coluna ficou de fora da conta, e isso foi medido antes de subir.** Um
`EXISTS` sobre `TicketTags` cobriria o ticket que tem coluna e não tem funil —
existem **494** assim, legado de antes dos funis —, mas entre os fechados SEM
mensagem, que é o único caso que a guarda decide, são **zero**. E custava dez
vezes mais: na empresa 9 a consulta foi de **25 ms para 251 ms**, no caminho
mais pesado do quadro. Sem ele, 23 ms. Daqui para a frente o buraco não se
abre: quem atribui coluna é o `SetTicketKanbanColumnService`, que carimba o
funil dela, e as 107 colunas da base têm funil.

> **Ao medir isto, lembre do `showAll`.** O quadro filtra por
> `meus OU pendentes` para quem não é admin, então um lead `closed` e sem dono
> não aparece para atendente comum — comportamento antigo do Kanban, não
> relacionado a esta guarda. Chamar o serviço sem `showAll: "true"` faz o card
> sumir por outro motivo e manda a investigação para o lugar errado.

5 testes em
`TicketServices/__tests__/ListTicketsServiceKanban.leadSemMensagem.spec.ts`,
que olham a **string que chega ao driver** — as duas quebras de SQL cru deste
projeto não apareceram no `tsc` nem em teste com model mockado.

---

## Kanban: a coluna monta 20 cards por vez (2026-08-18)

`GET /ticket/kanban` **não pagina, de propósito** — o quadro precisa de todos os
cards para distribuí-los nas colunas, e uma contagem de coluna que só conta o
que foi baixado seria pior do que lenta: seria errada. Quem pagina é a TELA.

### O que foi medido, na IBTECH (empresa 9)

| | |
|---|---|
| Cards na resposta | **6.522** |
| Desses, em alguma coluna do pipeline | **485** |
| Fechados **sem** coluna, empilhados na coluna padrão | **5.502** (84%) |
| Tempo do banco | **31 ms** |
| Payload (campos do card + contato) | ~1,8 MB, já comprimido pelo `compression()` |

**O banco não é o gargalo e a rede já está comprimida.** O custo é montar 6.522
componentes de card, cada um com a fiação de arrastar-e-soltar do `smooth-dnd`,
antes de a tela aparecer.

### Duas camadas diferentes, e as duas são necessárias

1. **`CardSobRolagem`** adia o CONTEÚDO do card (IntersectionObserver, 300px de
   margem). Já existia.
2. **`onLaneScroll`** (novo) adia o CARD. O `react-trello` aceita
   `onLaneScroll(page, laneId)`, anexa o que a promessa devolver e avança a
   página da coluna sozinho (`paginateLane`).

A primeira não resolve a segunda: mesmo com o conteúdo adiado, a biblioteca
montava um componente por ticket. Com `CARDS_POR_PAGINA = 20`, o quadro nasce
com ~20 cards por coluna em vez de 5.502 numa só.

### Nada é escondido

Foi a decisão do Fabio quando perguntei se dava para cortar os 5.502 fechados
sem coluna: **não mexer no que aparece**. Então:

- os tickets já estão **todos em memória** — `onLaneScroll` não faz requisição
  nenhuma, só transforma mais um pedaço da lista em card;
- a **contagem no cabeçalho e a soma de valores são as do total**, não as do
  que foi montado;
- a **busca continua varrendo a lista inteira** (ela é local, sobre os cards
  carregados) e refaz as colunas com o resultado.

### Voltar ao Kanban não recarrega do zero

Sair da tela desmonta o componente e leva o estado junto. Ao voltar, o quadro
nascia com `lanes: []` e ficava vazio até as duas requisições retornarem — na
IBTECH, o tempo de baixar 6.522 cards. **Quadro vazio e quadro carregando têm a
mesma cara**, então isso se lia como travamento.

`ultimoQuadro` guarda tags e tickets **fora do componente** (módulo, não
contexto: é cache, ninguém precisa reagir a ele). Ao voltar, a tela nasce com o
quadro anterior e revalida em segundo plano.

- **A chave é empresa + usuário.** O `ListTicketsServiceKanban` filtra por
  `userId` para quem não é admin, então cachear só por empresa faria um
  atendente ver por um instante o quadro do colega — e se corrigir sozinho
  depois, que é o tipo de piscada impossível de reproduzir para reclamar.
- **Espera só na PRIMEIRA carga** (`ContentLoading`). Havendo cache, trocar o
  quadro por um spinner desfaria exatamente o que o cache resolve.
- **Falha na revalidação não apaga o que está na tela.** Antes o `catch` fazia
  `setTickets([])`: uma instabilidade trocava um quadro possivelmente
  desatualizado por um vazio. Agora avisa e preserva.
- **A reordenação de colunas também escreve no cache**, senão sair e voltar
  mostraria a ordem antiga por um instante — parecendo que a gravação não pegou.

### Detalhes que não são preferência

- **20 e não 10**: a coluna precisa nascer com rolagem para o `onLaneScroll`
  ter o que disparar. E não 50, senão a coluna padrão da IBTECH volta a montar
  centenas de cards no primeiro quadro.
- **`ticketsPorColuna` e `construirCard` são `ref`, não estado.** Mudá-los não
  deve redesenhar o quadro — quem redesenha é o `setFile`. Em estado, cada
  reconstrução custaria um segundo render.
- **`currentPage: 1` explícito em cada coluna**: o `Lane` do react-trello lê a
  página das props, e sem ela a primeira rolagem pediria a página errada.
- **A altura da coluna vem do QUADRO** (`boardWrapRef`), não do conteúdo — por
  isso montar menos cards não encolhe a coluna nem provoca laço de "encolheu,
  carregou mais, cresceu".
- `onLaneScroll` devolvendo `[]` é o fim da coluna. A biblioteca não avança a
  página nesse caso, então ela pode repetir o pedido numa rolagem seguinte —
  inofensivo, porque não há requisição por trás.

## Criar card no Kanban pela API (2026-09-15)

```
POST /api/kanban/card
Authorization: Bearer <token da CONEXÃO>
{ "number": "92 99401-3297", "name": "Maria", "email": "…",
  "column": "Novo lead" | "tagId": 40,
  "pipeline": "Vendas" | "pipelineId": 12,
  "value": 1500, "fields": { "Origem": "Site" } }
→ 201 { ticketId, uuid, contactId, jaExistia: false, column, pipelineId }
→ 200 { …, jaExistia: true }   quando o atendimento já existia nesta conexão
```

`services/TicketServices/CriarCardNoKanbanService.ts`,
`KanbanMoveController.createViaApi`. Serve para site, formulário, n8n e o
agente de IA porem um lead no funil **antes** de ele escrever.

Até aqui a API externa só sabia `/api/kanban/move`, que exige contato e
atendimento já criados — responde 404 para o lead que ainda não mandou
mensagem. A roleta premiada fazia o caminho inteiro por dentro
(`GirarRoletaService`: contato → atendimento → coluna); isto é a mesma
mecânica exposta como rota.

- **O atendimento nasce FECHADO**, a mesma decisão da roleta: o card aparece no
  funil e **não** entra na FixIA — quem chegou por um cadastro não está
  esperando resposta. Quando a pessoa escrever, o `FindOrCreateTicketService`
  reabre em `pending` sozinho.
- **O card sempre ganha um funil.** O Kanban esconde `closed` sem mensagem e
  sem `pipelineId` (a guarda contra importação em massa). Sem coluna, o serviço
  carimba o funil pedido ou o da conexão (`pipelineDaConexao`) — senão a rota
  responderia 201 e o card não apareceria em lugar nenhum.
- **Chamar duas vezes não cria dois cards.** Contato pelas grafias do 9º dígito
  (`CreateOrUpdateContactService`), atendimento reaproveitado **sem tocar em
  nada** (nem status, nem dono, nem `updatedAt`). O n8n reenvia quando não
  recebe resposta a tempo.
- **A automação da coluna só dispara quando o card MUDOU de coluna** — ao
  contrário do `/move`, que dispara sempre. Aqui a segunda chamada é quase
  sempre reenvio, e o template sairia em dobro.
- **O número passa pela régua do template** (`numeroDeDestino`): 55 em 10/11
  dígitos, e abaixo de 12 é recusado — falta o DDD, e adivinhá-lo criaria o
  contato-fantasma de 2026-08-31. Grupo (`-<timestamp>` ou `@g.us`) é recusado
  ANTES de normalizar, senão o jid vira um telefone comprido; o hífen sozinho
  não denuncia, porque "99401-3297" é digitação legítima.
- **O nome só entra em contato novo ou sem nome de gente** — a trava do
  `SetContactNameFromAgentService`. Nome posto por atendente não é
  sobrescrito por um cadastro.
- **Com funil informado, a coluna é procurada DENTRO dele.** Dois funis podem
  ter "Suporte"; sem o escopo o card iria para a homônima do outro quadro.
  Coluna de um funil e `pipelineId` de outro é recusado (400).
- **O valor NÃO passa pelo `SetKanbanValueService`**: aquele move o card para a
  coluna de fechamento quando o valor sai de zero, e um lead com "valor
  estimado" no cadastro não é negócio fechado. Vai direto, `silent`.
- **Tudo que pode ser recusado é conferido antes de gravar.** O teste pegou o
  valor inválido sendo recusado DEPOIS de o contato existir — a chamada
  respondia 400 e deixava contato e atendimento criados.

- **"Em aberto" NÃO é etiqueta, e a API aceita o nome mesmo assim.** É a
  raia padrão do quadro (`lane0`), onde fica o card sem coluna — não há
  linha em `Tags` com esse nome em empresa nenhuma. No primeiro dia da rota
  o Fabio mandou `column: "Em aberto"` e levou 404 para a primeira coluna
  que ele via no quadro. `helpers/raiaPadraoDoKanban` reconhece o nome nos
  três idiomas (sem acento, sem maiúscula) e o serviço o trata como "sem
  coluna": card novo nasce na raia, card que já estava numa coluna SAI dela
  pelo `SetTicketStageService({ tagId: null })` — a implementação única de
  sair do funil, que carimba a linha do tempo e solta o agente se a coluna o
  segurava. `tagId` continua exigindo etiqueta real.

  **O `/api/kanban/move` aceita o mesmo nome desde o mesmo dia**: vira
  `SetTicketStageService({ tagId: null })` — sai do funil, com automação de
  SAÍDA da coluna de origem e sem "ao entrar" (a raia não é coluna). A
  resposta volta com `column: null`. 3 testes a mais em
  `MoveKanbanCardService.spec.ts`.

15 testes em `TicketServices/__tests__/CriarCardNoKanbanService.spec.ts`.

## Tokens de API da empresa, criados na aba API (2026-09-15)

Cartão **Tokens de API** no topo da aba API (`components/ApiTokensCard`, só
admin): nome, conexão opcional, **Criar token**. O token aparece **uma vez**;
depois só o hash existe. Revogar carimba `revokedAt`.

- Tabela `ApiTokens`; model `models/ApiToken.ts`; regras puras em
  `helpers/tokenDeApi.ts`; serviço `ApiTokenServices/ApiTokenService.ts`.
- Rotas do painel `GET|POST /api-tokens`, `DELETE /api-tokens/:id` (`isAuth`
  + admin no controller). Com hífen de propósito: `/api/...` é o espaço das
  rotas EXTERNAS.

### Por que existe, além do token da conexão

A API externa só autenticava pelo `Whatsapps.token` — a credencial de ENVIO
daquele número, copiada do menu Conexões. Quem quer usar o CRM **sem passar
por conexão** (site criando card, BI lendo relatório) não tinha credencial
própria, e revogar o acesso de um integrador exigia trocar o token da conexão
inteira, derrubando o agente de IA junto.

### O `tokenAuth` aceita os dois, e os dois terminam num `whatsappId`

| token | reconhecido por | vale por |
|---|---|---|
| da conexão (UUID) | não começa com `crm_` | aquela conexão |
| de API (`crm_` + 32 hex) | o prefixo | a conexão amarrada, ou a **padrão da empresa** |

Decisão do Fabio em 2026-09-15: o token da aba API vale para **todas** as 18
rotas externas, inclusive as que precisam de conexão (enviar, criar card).
Todo serviço externo deriva a empresa de `Whatsapp.findByPk(whatsappId)`;
resolvendo a conexão no middleware, **nenhum dos serviços mudou**. O prefixo
é o que evita consultar as duas tabelas a cada chamada — são milhares por dia
só do agente.

- **A padrão NÃO exige `CONNECTED`** (o `GetDefaultWhatsApp` exige): relatório
  e Kanban não precisam de conexão viva, e recusar derrubaria a leitura de uma
  empresa cujo número caiu por um dia. `isDefault DESC, id ASC`.
- **Conexão amarrada é `SET NULL`**: apagar o número não revoga o token — ele
  passa a valer pela padrão. Revogar é ato explícito.
- **Só o SHA-256 no banco.** Não é bcrypt de propósito: o token já tem 128
  bits de entropia, não há dicionário a atacar, e bcrypt custaria ~100 ms em
  toda chamada externa.
- **Inexistente e revogado dão o mesmo 401**, o mesmo do token de conexão
  errado — distinguir contaria a quem tenta adivinhar que chegou perto.
- **`lastUsedAt` sobe no máximo a cada minuto, sem `await`**: o carimbo não
  segura nem derruba a chamada.
- **Admin inclusive para LER** e o `check` decide o fetch, não só o desenho —
  a rota é de admin e um atendente levaria 403 de um cartão que nem vê.
- **Teto de 20 ativos por empresa.** A conexão amarrada entra na busca
  escopada pela empresa: um id solto amarraria o token ao número de outro
  cliente do CRM.

18 testes em `ApiTokenServices/__tests__/ApiTokenService.spec.ts` (14) e
`middleware/__tests__/tokenAuth.spec.ts` (4).

### O guia "Como usar a API", na mesma aba (2026-09-15)

`components/ApiGuia`, montado em `pages/MessagesAPI` logo abaixo do cartão de
tokens. A aba abre assim: **Tokens de API → Como usar a API → a documentação
rota a rota com testador**.

A abertura antiga ("Métodos de Envio: 1. texto 2. mídia" e "Instruções:
cadastre o token no menu Conexões") era de quando a API só enviava mensagem.
Ela dava a entender que a API era isso, e mandava o integrador buscar o token
num lugar de onde ele não precisa mais vir. Os dois blocos SAÍRAM; as chaves
`messagesAPI.labels.method/instructions/before1/before2/...` continuam nos
três idiomas sem leitor.

O guia tem seis passos e um índice:

1. **Endereço** — `REACT_APP_BACKEND_URL`, só HTTPS.
2. **Autenticação** — `Authorization: Bearer …`; os dois tokens, qual usar
   para quê (API para site/n8n/BI, conexão para o agente), e que não é o
   login. Token errado, revogado ou ausente = 401.
3. **Formato** — JSON, exceto arquivo (multipart). **Telefone completo, com
   55 e DDD, sem máscara** — e a ressalva, conferida no código antes de
   escrever: só `/api/kanban/card` e o envio de template passam pelo
   `numeroDeDestino` (completam o 55, aceitam máscara); `/api/messages/send`
   e `/api/tags/*` fazem `replace(/\D/g,"")` e nada mais. A primeira versão
   do guia prometia "o 55 entra sozinho" para todas — mentiria em metade.
4. **Um exemplo inteiro** — `curl` criando um card, com botão de copiar
   (`helpers/copiarTexto`), e a resposta que volta com `uuid` →
   `/tickets/<uuid>`.
5. **Respostas e erros** — 200/201, 400 (o `error` diz o quê), 401, 404 (a
   rota existe; contato/coluna/funil não), 500.
6. **Duas dicas que evitam chamado** — reenvio não duplica (`/card` e
   `/tags/add` são idempotentes, pode ligar retentativa no n8n); texto vai
   como JSON e não como multipart (o `if (medias)` de 2026-09-10).

**O índice lista as 18 rotas com âncora** (`id="api-..."` nos títulos das
seções da página). Seis não têm seção própria na aba e aparecem só no índice:
`/api/contacts/nome`, `/api/service-orders`, e as quatro de `/api/charges`. Os
caminhos foram lidos das rotas do backend, não de memória — os de template são
`/api/message-template` e `/api/message-template/send`, não
`official-templates` como o nome do arquivo sugere.

Ao criar rota externa nova: acrescentar em `ROTAS` do `ApiGuia` **e** dar
`id` ao título da seção na página, senão o índice aponta para o nada.

## Kanban — "excluir os cards" sem apagar a conversa (2026-11-12)

Quando o pedido é "excluir os cards do Kanban" de uma empresa (ou de algumas
colunas), o procedimento é **marcar `Tickets.importedHistory = true`** por SQL,
em transação, com a lista de ids salva antes em `/root/backups/`. **Não** se
cria coluna "Arquivados" e **não** se apaga pelo serviço (o `DeleteTicketService`
leva as mensagens junto).

- O `ListTicketsServiceKanban` esconde o que tem a marca; a conversa fica inteira.
- Cliente que volta a escrever: o `FindOrCreateTicketService` desmarca e o card
  volta sozinho.
- Não mexer no `updatedAt`.
- Efeito colateral: Relatórios e Dashboard deixam de contar esses atendimentos.
- Desfazer: `UPDATE "Tickets" SET "importedHistory"=false WHERE id IN (<lista do backup>)`.
- SQL de produção vai por `scp` + `psql -f` (o `$$` vira PID pelo ssh).

| Quando | Empresa | Recorte | Cards | Backup |
|---|---|---|---|---|
| 2026-10-01 | 9 IBTECH | quadro inteiro | 9.176 | `kanban-marcados-ibtech-*.csv` |
| 2026-10-22 | 7 Jacell | "Em aberto" com janela fechada | 1.147 | `jacell-em-aberto-marcados-*.csv` |
| 2026-11-12 | 7 Jacell | **tudo menos a coluna Fechado** (tag 791) | 619 | `jacell-todas-menos-fechado-20261112-163959.csv` |

Na Jacell em 12/11 ficaram 109 cards (os de Fechado). O recorte excluiu todo
ticket que tivesse a etiqueta Fechado, mesmo se estivesse em outra coluna
também, e deixou grupos de fora.

## Kanban — conversar com o lead sem sair do quadro (2026-08-13)

Botão **"Conversar"** no card (e no modal de detalhes) abre
`components/KanbanChatDrawer`: uma gaveta à direita com a conversa daquele
lead, onde dá para responder — sem ir para Atendimentos.

**Não reimplementa nada.** A lista é o `MessagesList` de sempre e o envio é o
`MessageInputCustom` de sempre — os mesmos da tela de Atendimentos. Uma segunda
implementação de renderizar ou enviar divergiria em anexo, áudio, resposta
citada, `ack` e autoria, e a divergência apareceria como "pelo Kanban a
mensagem sai diferente". O que existe de novo é só a casca: gaveta,
carregamento do ticket e socket.

**Gaveta, e não modal:** o quadro continua visível ao lado. Quem responde um
lead no Kanban está olhando a coluna em que ele está; cobrir tudo com um
diálogo tiraria o contexto que motivou abrir a conversa.

**`TicketMessagesDialog` continua somente leitura, e não foi tocado.** Ele é o
"espiar" da lista de atendimentos (ícone de olho), usado para ver conversa que
não é sua. Acrescentar o campo de digitar ali mudaria o comportamento daquela
tela — são intenções diferentes com as mesmas peças.

Três detalhes:

1. **`joinChatBox` é obrigatório** no socket, senão a conversa só atualiza ao
   reabrir a gaveta.
2. **Fora de `open`, o campo se desabilita sozinho** — mas campo cinza sem
   explicação é o pior dos mundos. A gaveta escreve o motivo: "aguardando"
   ganha o botão **"Aceitar e responder"** (`PUT /tickets/:id` com
   `status: open` + `userId`, o mesmo do botão Aceitar da lista); "encerrado"
   manda reabrir em Atendimentos.
3. **No canal oficial a gaveta mostra o `ConversationWindow`** (a janela de
   24h). Sem ele o atendente digita e só descobre o bloqueio no erro.

O id do ticket sai para uma variável (`ticketAberto`) antes do array de
dependências: `ticket?.id` ali não é checável estaticamente e reassinaria o
socket a cada atualização do objeto — inclusive as que o próprio socket
provoca. Mesma armadilha de laço infinito do `TicketsManagerTabs` e da Agenda.

## Kanban — modelos de pipeline (2026-08-13)

Botão **"Usar um modelo"** na barra do Kanban (só admin): um clique cria as
colunas do modelo. Catálogo em
`services/KanbanServices/kanbanTemplates.ts`; quem aplica é
`ApplyKanbanTemplateService`. Rotas `GET /kanban/templates` e
`POST /kanban/templates/:templateId/apply`.

**Por que existe, medido na produção em 2026-08-13:** das 11 empresas com
quadro montado, **10 tinham o mesmo pipeline** —
`Suporte > Agendado > Não compareceu > Serviço finalizado > Fechado` —
digitado à mão, uma coluna por vez, a cada cliente novo. Os nomes se repetiam;
a **cor não**, porque saía do seletor toda vez: havia **11 verdes diferentes
para "Fechado"** e 10 laranjas para "Suporte". O modelo padroniza as duas
coisas.

São dois: **Assistência técnica** (o pipeline real acima) e **Funil de vendas**
(genérico, nenhuma empresa da base usa — entrou a pedido, para outros ramos).

- **O catálogo mora no backend**, não no frontend. Quem aplica é o servidor —
  é lá que se decide a posição de cada coluna e o que já existe. Catálogo na
  tela obrigaria a mandar a lista de volta, e duas cópias divergem.
- **Acrescenta, nunca apaga.** Coluna cujo nome já existe é pulada. Aplicar
  duas vezes não duplica, e quem tem meio pipeline completa o resto num
  clique. Excluir coluna faz os cards perderem a etapa, e isso não tem volta —
  não é efeito aceitável para um botão de "ganhar tempo".
- **O `position` é gravado na mão.** `Tag.position` tem default 0, e quadros
  montados antes da reordenação existir têm todas as colunas em 0 (a ordem cai
  no `id`). Sem gravar, as colunas do modelo nasceriam todas em 0 e se
  embaralhariam com as antigas. As novas entram depois da maior posição
  existente.
- **A resposta diz `criadas` E `puladas`**, e a tela relata o que aconteceu de
  verdade. Um "modelo aplicado!" depois de não criar nada — porque o quadro já
  tinha tudo — leria como sucesso e deixaria o usuário procurando o que mudou.
- **Maiúscula e espaço não contam; acento conta.** "Nao compareceu" e "Não
  compareceu" são colunas diferentes na tela; tratá-las como iguais faria o
  modelo pular uma coluna que o usuário não tem, deixando o quadro incompleto
  sem dizer por quê.
- **Não cria automações**, por decisão de 2026-08-13. Cinco empresas têm as
  mesmas 3 (`Fechado → avaliacao_google`, `Não compareceu →
  follow_nao_compareceu_1`, `Serviço finalizado → pronto_retirada`, todas
  `on_enter` com 30s), byte a byte idênticas — mas elas disparam **templates da
  Meta que precisam estar aprovados na WABA daquele cliente**. Criar
  automação apontando para template inexistente falharia no primeiro envio,
  longe de quem clicou.
- A previsualização no modal mostra as colunas na cor e na ordem em que vão
  nascer, e **apaga as que o quadro já tem** — o usuário vê o que vai acontecer
  antes de acontecer.

17 testes em `__tests__/ApplyKanbanTemplateService.spec.ts`, incluindo o
pipeline real como valor esperado: se alguém mudar aquela sequência, que seja
de propósito.

**`toThrow(AppError)` não funciona neste projeto.** O `AppError` não estende
`Error`, e o jest não casa a classe de um lançado que não seja Error — ele
relata _"did not throw"_ mesmo com a promessa rejeitada, que é o oposto do que
aconteceu. Use `.catch(e => e)` + `toBeInstanceOf`.

## Funis de mensagem: a sequência que uma coluna dispara (2026-09-02)

Tela `/funnels` ("Funis de mensagem", na Administração, **só admin**). Cadastra
uma sequência NOMEADA — passo, canal, tempo, texto, **imagem ou áudio** — e a
automação da coluna do Kanban aponta para ela: o card entra, e aquele lead
recebe o funil.

- Regras puras: `helpers/statusDoFunil.ts`, `helpers/midiaDaBiblioteca.ts`.
- Motor: `MessageFunnelServices/AgendarFunilService` (enfileira) e
  `DispararPassoDoFunilService` (dispara um passo).
- Cadastro: `SalvarFunilService`, `ListarFunisService`, `ApagarFunilService`.
- Biblioteca de mídia: `MediaAssetServices/`, `models/MediaAsset`.
- Fila: `libs/funilQueue` (era `cadenciaQueue`), consumida em `queues.ts`.
- Tela: `pages/MessageFunnels`, `components/MessageFunnelModal`,
  `components/MediaAssetPicker`.
- Tabelas `MediaAssets`, `MessageFunnels`, `MessageFunnelSteps`,
  `MessageFunnelRuns`.

### Substituiu a ação `cadence`, e não havia o que migrar

Já existia uma "Cadência multicanal" com os passos dentro do JSON de
`KanbanAutomations.actions`. Ela resolvia o mais difícil — atraso de verdade por
fila Bull, parada quando o cliente responde — e tinha três defeitos que só
aparecem com uso:

1. **Não dava para reusar.** Medido em 2026-09-02: 8 empresas repetem as mesmas
   3 automações digitadas à mão, uma coluna por vez.
2. **Um passo por canal.** `normalizarCanais` deduplica por canal, então "quatro
   mensagens no WhatsApp" era impossível de escrever.
3. **Os passos viviam só nos jobs do Redis.** Redis reiniciado = etapas perdidas,
   sem uma linha em lugar nenhum dizendo que sumiram.

**Zero automações usavam `cadence`** quando ela saiu (as 30 em produção são 27
`template`, 1 `sms`, 1 `notify`+`agent_pause` e 1 `assign_user`). Duas formas de
escrever "sequência de mensagens" no mesmo builder seria a divergência que este
projeto evita em toda parte.

### A janela de 24h ENCERRA o funil, e o número diz por que isso cabe

Decisão do Fabio: passo de WhatsApp sem template com a janela fechada **para a
sequência inteira**, em vez de pular o passo. Mandar o passo 4 para quem nunca
recebeu o 2 é pior do que não mandar nada.

Isso só é aceitável por causa da medição, feita antes de escrever, nas **2.304
movimentações de coluna dos 30 dias anteriores**:

| | |
|---|---|
| Com a janela **aberta** no instante em que o card entrou | **2.175 (94,4%)** |
| **Mediana de janela restante** | **24,0 h** |
| Com 23h+ de sobra | 2.009 (92%) |

O card é movido praticamente no instante em que o cliente escreveu. Ou seja: o
passo 1 pode ser mídia livre, e passos até ~23h continuam dentro da janela.
Passo em D+1 ou D+2 cai fora — e aí ou tem template, ou o funil encerra dizendo
isso.

**Quem configurou template escapa da guarda de propósito**: escolher um é dizer
"este passo sai de qualquer jeito".

### `MessageFunnelRuns` é o que permite parar no meio

Os passos já estão na fila do Redis, cada um com o próprio `delay`. Cancelar job
agendado é frágil (id, retentativa, fila reiniciada). Uma linha de estado
resolve sem depender disso: **cada passo lê a execução antes de disparar** e
desiste se ela não estiver mais `andando`. Quem para escreve o motivo, e todos
os passos seguintes morrem sozinhos.

De quebra é ela que responde "este lead já entrou no funil?" e "por que ele
parou no passo 2?" — as duas perguntas que antes só o log do container
respondia, e o log some.

### As três guardas, e elas rodam NA HORA DO DISPARO

Uma sequência agendada não sabe o que aconteceu depois que foi agendada, e o que
costuma acontecer é alguém responder. Há um caso real no repositório do agente
(Claudio/iC Store, 31/07) em que o follow-up cutucou o cliente três vezes por
cima do atendente.

| guarda | o que faz |
|---|---|
| o card saiu da coluna | para — arrastar o card é o botão de cancelar que já existe |
| o cliente respondeu | para, se `stopOnReply` (nasce ligado) |
| a janela de 24h fechou | para, salvo passo com template |

**O "cliente respondeu" mudou duas vezes (28/10 e 03/11).** Desde 28/10 a resposta só PAUSA quando a loja
falou por último: o silêncio recomeça da última fala da loja. Isso cobrava quem já tinha aprovado (cliente
"Pode realizar o serviço." → loja "pode sim, em até 3x" → 3 cobranças; Cellphone, ticket 214652). Desde
03/11 (`29e568f`) a sequência PARA quando, depois do início, o cliente **aceitou ou recusou**
(`helpers/decisaoDoCliente.ts`, régua espelhada em `falaDeAceite`, `lib/orcamento.ts` do agente — mudou um,
mude o outro) ou quando o **ticket está fechado e o cliente respondeu**. Ticket fechado logo depois de orçar,
sem resposta, segue com a recuperação. Replay 28/10–02/11: 66 execuções em 20 empresas, 48 cutucadas a menos.

**18/11 (`a873562`): "Ok, obrigada" não para.** Cliente falando por último ainda PARA — salvo quando tudo o que ele
disse depois da última fala da loja é recibo ("Ok", "Obrigada!", "Entendi", "Blz", "👍", "vou ver e te aviso",
`helpers/respostaNeutra.ts`): aí vale como silêncio contado desse recibo. Pergunta, número, link, mídia, "sim" sozinho
ou qualquer palavra fora da lista seguem parando. Caso: LordFix (Isabelle), orçamento → "Ok! Obrigada." e a recuperação
morria no passo 0. Medido 14 dias: 86 das 816 paradas por "respondeu" eram só recibo (23 empresas); em 63 a loja não
falou mais nada. Rollback: `crm-destaquese-backend:rollback-20261118-194214`.

### Mídia: a biblioteca é nova, e as cinco que já existiam não serviam

`QuickMessages.mediaPath` e `Campaigns.mediaPath` são um arquivo preso a uma
linha; `Files`/`FilesOptions` é "lista com N arquivos para mandar de uma vez" (e
está vazia desde que nasceu); `FlowImgs`/`FlowAudios` é partida em duas tabelas
por TIPO e guarda só um `name`. Faltava um cadastro **por empresa**, com nome de
exibição, que qualquer coisa referencie por FK.

- **O arquivo mora na RAIZ de `public/`** e a coluna guarda **só o nome** — quem
  monta a URL é o getter, como `Messages.mediaUrl`.
- **O nome do arquivo é o hash do conteúdo** (`deduplicarUpload`), então dois
  cadastros da mesma arte dividem o mesmo inode. Por isso apagar um da biblioteca
  **conta quem mais usa aquele arquivo antes de tocar no disco**, e **na dúvida
  não apaga**: falha ao contar preserva. Mesma decisão de
  `limparMidiaDoEnvioFalho`.
- **`mediaId` é SET NULL**: apagar a arte não apaga o passo. O passo mudo é
  visível na tela; o passo que some não é.

#### O áudio é convertido no CADASTRO, e isso evita destruir a biblioteca

Áudio de funil tem de chegar como **nota de voz**, senão soa como documento
anexado. Quem converte no sender é o ramo do gravador do painel — e ele **apaga
o arquivo de origem** logo depois (`fs.unlinkSync`), porque o `.mp3` do gravador
não serve para mais nada. Deixar a biblioteca cair nesse ramo destruiria o
arquivo no primeiro envio, e o passo seguinte sairia mudo.

Convertendo uma vez no cadastro, o arquivo já nasce Ogg/Opus e o sender
reconhece (`ehNotaDeVozPronta`), marca `voice: true` e **não converte nem apaga
nada**. `SendWhatsAppMedia` e `SendMediaMessageOfficial` ganharam
`comoNotaDeVoz`, dito com todas as letras em vez de deduzido do nome do arquivo.

> De quebra conserta um desperdício antigo: o Firefox grava Ogg/Opus, e a nota
> de voz gravada nele estava sendo re-codificada à toa.

`corpoDaMidia` ganhou o mesmo terceiro argumento. Sem ele, um passo de áudio sem
legenda voltaria a escrever o nome do arquivo embaixo do player — o defeito
corrigido em 2026-08-21, entrando por uma porta nova.

### Detalhes que não são preferência

- **`delayMinutes` é contado do INÍCIO do funil**, não do passo anterior. É o que
  permite enfileirar tudo de uma vez; relativo ao anterior faria um passo que
  falha travar o resto da sequência para sempre.
- **O mesmo funil não recomeça enquanto o anterior anda.** Um card arrastado para
  fora e de volta dispararia tudo em dobro, com os dois conjuntos de jobs na fila
  e nenhuma forma de saber qual cancelar.
- **Nenhum passo alcança o contato ⇒ a execução termina DIZENDO isso**, em vez de
  ficar "andando" para sempre.
- **Passo apagado ou desligado no meio da execução é pulado, não para o funil**:
  quem editou quis mudar o futuro, não cancelar o que já rodava.
- **A lista de passos é gravada INTEIRA, numa transação, validada ANTES de
  apagar.** Sem isso uma falha depois do `destroy` deixaria o funil sem passo
  nenhum — ele continuaria sendo disparado e não mandaria nada. Mesma decisão do
  `AutomationWebhooks` e da régua de cobrança.
- **A `position` é gravada pelo índice do array**, nunca vinda do corpo: duas
  iguais fariam a ordem da sequência depender do plano de execução do Postgres.
- **Todos os erros de validação voltam de uma vez**, senão a pessoa salva quatro
  vezes para achar os quatro.
- **As mídias são conferidas contra a EMPRESA numa consulta só**: um id solto
  penduraria no passo o arquivo de outro cliente do CRM, e ele sairia para o
  cliente deste.
- **Template vence o anexo, e o log diz que venceu.** A Meta só carrega imagem em
  template com header de mídia aprovado, e não aceita áudio em template de forma
  nenhuma — a mídia sumir calada seria pior.
- **Anexo e template só existem no WhatsApp**; trocar o canal na tela limpa os
  dois, senão fica um vínculo invisível que o servidor recusa ao salvar.
- **Teto de 12 passos.** Acima disso deixa de ser sequência e vira perseguição, e
  cada passo custa uma mensagem.
- **Apagar um funil ENCERRA as execuções em andamento.** Sem isso, os passos já
  agendados leriam uma execução ainda "andando" cujo funil não existe — e funil
  nulo é tratado como "para se responder", o que faria o passo tentar sair.

45 testes em `helpers/__tests__/statusDoFunil.spec.ts` (8),
`midiaDaBiblioteca.spec.ts` (13) e
`MessageFunnelServices/__tests__/DispararPassoDoFunilService.spec.ts` (16), mais
os que já existiam e continuaram passando.

Schema provado contra a produção em transação revertida antes do deploy: nome de
mídia repetido na mesma empresa recusado, o mesmo nome em outra empresa aceito,
duas etapas na mesma posição recusadas, mídia apagada deixando o passo vivo sem
anexo, e o funil apagado levando os passos junto (CASCADE) mas deixando a
execução com o `funnelName` guardado (SET NULL).

---

## Modelo de funil "Reagendamento" na coluna Não compareceu (2026-11-18)

Pedido do Fabio, a partir do funil que ele montou na IBTECH (funil 45). Regras
em `MessageFunnelServices/modeloReagendamento.ts`; quem instala é
`InstalarFunilDeReagendamentoService` (idempotente, nunca lança).

- **3 templates** com botões Manhã/Tarde: `nao_compareceu`,
  `follow_reagendamento_1` (UTILITY) e `follow_reagendamento_2` (MARKETING,
  "Oi, {{1}}!"). Funil "Reagendamento": na hora, +1 h, +4 h, para quando o
  cliente responde. O `{{1}}` é o primeiro nome com reserva "tudo bem".
- **Nasce com a conexão oficial** (`CreateWhatsAppService`, sem esperar) e com o
  modelo de Kanban "Assistência técnica" (`ApplyKanbanTemplateService`), que
  deixou de criar a automação/template `follow_nao_compareceu_1`. A coluna
  "Não compareceu" FAZ PARTE desse modelo (`kanbanTemplates.ts`, entre
  "Recuperar orçamento" e "Compareceu/Não fechou"): aplicar o modelo cria a
  coluna, liga o funil a ela e cria os 3 templates na WABA da empresa.
- Na coluna "Não compareceu" (nome exato, sem acento/maiúscula), a automação
  ANTIGA que só manda `follow_nao_compareceu*` é **desativada** (não apagada) e
  entra a de funil. Coluna que já tem ação de funil não é tocada.
- Backfill em 18/11: `node dist/scripts/instalarFunilDeReagendamento.js --todas
  --pular=9,43` — 78 empresas, 216 templates, 55 automações, 45 desativadas.
  Pulados: IBTECH (já tinha, com `folow_reagendamento_1` e o texto da "Bia") e
  Clínica Vital Vet (o texto fala de aparelho). Onteck (49) sem templates: o
  token não lê a WABA. Backup das automações em
  `/root/backups/kanban-automations-antes-reagendamento-20261118.csv`.
- **O 3º passo da IBTECH nunca tinha saído** (07–18/11, 3 envios contra 652 do
  1º): o template tem `{{1}}` e o passo não tinha `templateVariables`. Corrigido
  por SQL no passo 133 (backup `funil45-passo133-antes-20261118.csv`).
- Enquanto um template está PENDING, o passo falha e o funil segue.

## Pedidos da Mac Fix (empresa 94, 2026-11-18)

- **Follow-up num horário fixo.** O gatilho "Tempo na Coluna" ganhou o modo
  "Num horário fixo": `atTime` ("HH:MM") + `afterDays` (1–30) no gatilho —
  roda no N-ésimo dia de calendário depois da ENTRADA na coluna, naquela hora,
  no fuso do Brasil (`prazoDaColuna.janelaPorHorario`, 6 testes com TZ=UTC).
  Com `atTime`, os minutos não são lidos. A janela do `alertaValidoDesde` vale
  igual: card cujo horário já passou antes de salvar não dispara. A Mac Fix já
  tinha montado as colunas e automações de follow-up (Follow-Up, Follow-Up 2º
  Dia, "Cancelar Follow-up" por `message_received`, Perdido); falta só trocar
  os gatilhos para o horário fixo e pôr "Finalizar atendimento" com motivo no
  último passo. **As mensagens dela são texto livre**: só funcionam na conexão
  uazapi; na oficial, fora das 24h, precisam de template.
- **Devolver ao agente em minutos.** `Settings.despausarAgenteMinutos` (5 a
  10080) vence o `despausarAgenteHoras`; a tela tem número + unidade. O job
  passou de `*/10` para `*/2` (**remover o repeatable antigo `*/10` depois do
  deploy** — o Bull não substitui). `despausarAgenteSoClienteEsperando`: só
  devolve quando o cliente falou por último (`lastMessageFromMe = false`) —
  sem isso, com 10 min, o atendimento sairia do vendedor quando é o CLIENTE
  que demora. O agente responde o pendente na devolução
  (`responderPendenteNaDevolucao`, no repo do agente).
- **Vendedor tem 1 min antes da IA** (repo do agente, `lib/esperar-vendedor.ts`,
  commit `46d071d`): `esperarVendedorNovoLeadSeg` na config do agente (aba de
  ritmo). Conversa sem nenhuma resposta ainda → a 1ª resposta da IA espera esse
  tempo; se a equipe responder antes, o lead pausa e o job cai fora no worker.
  Nasce 0 (desligado). Só com a fila QStash ligada.
- **Aparelhos usados para MacBook.** `UsedDevices.deviceType` (celular, tablet,
  notebook, relógio, outro; os antigos = celular) e `batteryCycles` (migration
  `20261118190000`). Para notebook/relógio/outro, `imei1` guarda o **número de
  série** — busca, trava de duplicidade e termo continuam usando a coluna.
  Notebook troca Câmeras/Face ID por Teclado, Trackpad e Portas, e o termo em
  PDF segue o tipo.
- **Apagar/editar mensagem na API oficial: não existe.** A Meta só avisa quando
  o próprio celular apaga/edita (Coexistência).
- **Apagar/editar na uazapi: feito** (commit `f5ac898`). Menu da mensagem →
  "Editar" e "Apagar para todos", só com `ticket.whatsapp.channel === "uazapi"`
  e só em mensagem `fromMe`. `UazapiServices/ApagarOuEditarMensagemUazapi`;
  `DELETE /messages/:id` desvia para a uazapi quando o canal é uazapi (o resto
  segue no caminho antigo, só Baileys); `PUT /messages/:id { body }` edita.
  O id que a uazapi recebe é `numero:messageid` e vem do `POST /message/find`
  (o CRM grava só o messageid) — nunca montado à mão. Editar: só texto
  (`conversation`), até 15 min (regra do WhatsApp; recusamos antes), e a
  assinatura `*Nome:*` do painel é recolocada. Rotas provadas na instância real
  (id inventado = "Message not found"); **apagar/editar de verdade ainda não foi
  testado com mensagem real**.
- **IA mandar foto/vídeo/áudio pelo contexto: já existe no agente** — a
  biblioteca de mídias por cliente (`lib/biblioteca.ts`, config
  `midias:<cliente>`: apelido, URL, descrição de QUANDO enviar, legenda). O
  modelo lê a lista em todo turno e decide. Falta só a Mac Fix mandar as
  mídias e as descrições.

### O que foi configurado na Mac Fix (18/11, por SQL, backup em `/root/backups/mf-*-20261118.csv`)

| Coluna | Automação |
|---|---|
| Follow-Up (dia 1) | 362: dia seguinte 08:00 → mensagem do dia 1 + move para 2º Dia (a 367, que movia em 33 h, desativada) |
| Follow-Up 2º Dia | 363: dia seguinte 08:00 → texto novo "passando aqui de novo…" + move para 3º Dia |
| **Follow-Up 3º Dia** (coluna nova, posição 7) | 428: dia seguinte 08:00 → o encerramento "vou encerrar as tratativas" (era o do dia 2); 368: dois dias depois 08:00 → move para Perdido + Finalizar com o motivo 216 "Sem resposta do cliente" |
| as três | "Cancelar Follow-Up" (`message_received`) → volta para "Em contato" (429 é a da coluna nova) |

- `respectBusinessHours: false` (sai às 8h em ponto). `alertaValidoDesde = now()`:
  os **33 cards que já estavam** nas colunas (20 + 13) não andam sozinhos.
- Finalizar não manda nada ao cliente (as duas conexões estão sem mensagem de
  encerramento e sem avaliação; pesquisa de satisfação desligada).
- Settings: `despausarAgenteMinutos=10`, `despausarAgenteSoClienteEsperando=enabled`.
  O repeatable antigo `*/10` do `AgenteInativoMonitor` foi removido no deploy.
- Agente (Supabase, `config` id `agent:luiz-mac-fix`):
  `esperarVendedorNovoLeadSeg=60`; o resto da config intacto.
- **Os follow-ups são texto livre**: na conexão oficial (+55 31 9558-2802) a
  Meta recusa depois de 24 h. Na uazapi (31 99632-7018, ~60% dos atendimentos)
  saem normalmente.

## O agente consulta as O.S. do CRM: `GET /api/os` (2026-09-18)

Pergunta do Fabio: *"quando o cliente perguntar como está a O.S. de número X,
o agente consegue pesquisar aqui dentro do CRM?"* Não conseguia. A rota do
agente que existia (`GET /api/service-orders`, `MaposController`) consulta o
**InforOS** — e só na RaphaTech, a única com essa integração. As O.S. criadas
NO CRM (65 na Leo Cell, 21 na empresa 46) nenhuma rota do agente enxergava: o
agente respondia "a loja não conectou o InforOS".

**É uma integração À PARTE, por decisão do Fabio: a da RaphaTech não foi
tocada.** `routes/osApiRoutes.ts` → `OsApiController.consultarViaApi` →
`ServiceOrderServices/ConsultarOsDoCrmService`.

```
GET /api/os?telefone=5583987143679[&numero=12]
Authorization: Bearer <token da conexão ou token de API>
→ { ok: true, os: {...} }                     com número
→ { ok: true, lista: [...5], total: N }       sem número
→ { ok: false, motivo, mensagem }             telefone_obrigatorio · nao_encontrada · sem_os_no_telefone
```

- **O contrato da resposta é o MESMO da consulta ao InforOS** (`ok`/`os`/
  `lista`/`total`/`motivo`/`mensagem`, campos `numero`, `status`,
  `equipamento`, `aberturaEm`, `prazoEm`, `conclusaoEm`, `valorTotal`), mais
  `problema` (o cliente relatou) e `link` (a página pública de acompanhamento,
  que o InforOS não tem). O agente não precisa de um segundo vocabulário.
- **A regra de dono é a mesma e é a que não afrouxa.** O número é sequencial
  por empresa; o telefone é obrigatório e é o CRITÉRIO — a busca acontece
  DENTRO do conjunto de O.S. daquele telefone. `nao_encontrada` cobre "não
  existe" e "é de outro" com a mesma frase, de propósito: distinguir viraria
  um confirmador de números.
- **"Do telefone" tem duas portas**: `contactId` (amarrado na criação/envio,
  tolerante ao 9º dígito) e o `customerPhone` digitado no balcão — 55 das
  138 O.S. da base seguem sem contato. O SQL do telefone leva `'\\D'` com
  duas barras; tem teste na string que chega ao driver.
- Montada por inclusão: fora `internalNotes`, `diagnosis`/`solution`,
  `devicePassword`, documento e endereço.

### Onde a empresa escolhe: "Consulta pelo agente", na tela de O.S. (mesmo dia)

Pergunta seguinte do Fabio: *"isso quebra a RaphaTech? onde altero qual
sistema de busca o cliente vai usar?"* Não quebra — `/api/service-orders`
segue intocada —, e a escolha não existia: era qual rota o agente chamava.

`Settings.consultaDeOsPeloAgente` = `crm` | `inforos`, por empresa, em
`ServiceOrderServices/fonteDaConsultaDeOs.ts`. **`/api/os` despacha pela
fonte**: `inforos` → `BuscarOsService` (o serviço do MapOS, sem uma linha
alterada); `crm` → `ConsultarOsDoCrmService`. A resposta traz `fonte`.

- **O padrão é o que deixa a RaphaTech como está sem ninguém tocar em nada:**
  InforOS se a empresa tem a integração ATIVA, CRM caso contrário. Fixo em
  `crm`, a RaphaTech responderia "sem O.S." no dia em que o agente migrasse
  para `/api/os`; fixo em `inforos`, as outras 30 responderiam "a loja não
  conectou o InforOS".
- Rotas de painel `GET|PUT /os-consulta/fonte` (só admin; `null` volta ao
  padrão; valor fora da lista é recusado, não gravado — gravado, cairia no
  padrão calado na leitura e a tela diria uma coisa e o agente faria outra).
- Na tela: o botão **InforOS** da página de O.S. virou **"Consulta pelo
  agente"**, e o modal (`MaposIntegrationModal`) ganhou o seletor no topo. Com
  o CRM escolhido o formulário do InforOS some — não há credencial a gravar.
  Ligar/desligar a integração recarrega o padrão mostrado.

**Do lado do agente** (`agente-atendimento-whatsapp`, commit `1bee97e`, na
Vercel desde 2026-09-18): a ferramenta `consultar_os` passou a chamar
**`/api/os`** — uma rota só, e o CRM decide onde procurar —, com o telefone
vindo do `ctx.telefone` como já era. A RaphaTech cai no InforOS pelo padrão
da fonte; `problema` e `link` entram na descrição que o agente lê quando a
O.S. é do CRM. `tests/os-api.test.ts` trava a URL.

**A ferramenta só existe para o cliente que a ligou no painel do agente**
(aba CRM → "Consulta de Ordem de Serviço", config `os.ativo`). Desligada, o
modelo nem sabe que ela existe — é o que impede o agente de aprender a
desistir de uma ferramenta que sempre responde "não conectou". Para uma loja
com O.S. no CRM começar a responder, é ligar ali; nada muda no CRM.

20 testes em `ServiceOrderServices/__tests__/ConsultarOsDoCrmService.spec.ts`
(8) e `controllers/__tests__/OsApiController.spec.ts` (12).

## GestãoClick: O.S. para o agente e cadastro do lead (2026-10-15)

Terceira fonte da **"Consulta pelo agente"** (tela de O.S.): `crm` | `inforos`
| **`gestaoclick`**. A config fica no CRM (tokens no mesmo modal) e o agente
**não mudou**: ele chama `/api/os`, que despacha para
`GestaoClickServices/ConsultarOsGestaoClickService` no mesmo contrato.

- Tabela `GestaoClickIntegrations` (uma por empresa): `baseUrl` (padrão
  `https://api.beteltecnologia.com`, editável), `accessToken`, `secretToken`
  **cifrado** (`segredoDeIntegracao`), `active`, `cadastrarLeads` (nasce
  desligado). Cabeçalhos `access-token` / `secret-access-token`. Rotas
  `GET|PUT|DELETE /gestaoclick-integration` e `/test` (admin; o teste só lê 1
  cliente e 1 O.S.).
- `Contacts.gestaoClickClienteId`: o vínculo contato ↔ cliente de lá. Evita
  cadastro duplicado e poupa a busca (a API tem limite de requisições).
- **Achar o cliente pelo telefone** (`helpers/gestaoClick.grafiasDoTelefone`):
  medido na conta real da Rei do Celular (empresa 87, 18.853 O.S., 11.920
  clientes): o filtro `telefone` compara DÍGITOS — "(11)99521-9399" e
  "11995219399" acham o mesmo cliente —, mas **com o 55 na frente não acha
  nada**. Vai DDD + número, com e sem o 9; quem confirma é `ehDoCliente`. A
  loja grava o celular como `(11)99521-9399` (sem espaço), e o cadastro novo
  segue esse formato. A O.S. real vem com `data_entrada`/`data_saida`, não o
  `data` da documentação.
- Regra de dono igual às outras fontes: O.S. de outro cliente pelo código
  responde `nao_encontrada`. Número da O.S. = `codigo`. Sai por inclusão
  (`osParaOAgente`): sem custo, `observacoes_interna`, laudo, solução, nomes.
- **Cadastro de todo lead novo** (decisão do Fabio): `cadastrarLeadNoGestaoClick`,
  disparado sem await no `FindOrCreateTicketService` quando o ticket NASCE e no
  `SetContactNameFromAgentService`. Só com nome de verdade (`ehNomeDeVerdade`)
  e telefone brasileiro; procura pelo telefone antes de criar (`POST /clientes`
  com `tipo_pessoa: PF`, `nome`, `celular`, `email`). Nunca lança; a falha vai
  para `lastError` da integração.

13 testes em `helpers/__tests__/gestaoClick.spec.ts` e
`GestaoClickServices/__tests__/ConsultarOsGestaoClickService.spec.ts`.

### Saldo que vale POR PRODUTO: `stockGroups` + `Products.tracksStock` (2026-11-09, Rei do Celular)

A busca do agente decidia "controla estoque" por EMPRESA: um saldo positivo e todo zerado vira "em falta". A Rei do
Celular mistura peça por encomenda (saldo 0/negativo, desligado desde 03/11) com acessório de prateleira (saldo certo
no GestãoClick: Película 3D 325, JBL 510 2…). Migration `20261109180000`:
- `StockIntegrations.stockGroups` (JSONB, `null` = desligado): grupos (`nome_grupo`) do GestãoClick com saldo real.
  Sem tela; gravar por SQL: `update "StockIntegrations" set "stockGroups"='["Acessório"]' where "companyId"=87 and provider='gestaoclick';`
- A sincronização traz o `estoque` só desses grupos e grava `Products.tracksStock` (`true` nos grupos, `false` no resto).
- `SearchProductsForAgentService`: `true` = zerado é "em falta" (sai `quantity`); `false` = desconhecido;
  `null` = regra da empresa, que agora só olha os produtos nulos. Loja sem `stockGroups` não muda nada.
- `StockIntegrations.stockCodes` (migration `20261109200000`): o mesmo por `codigo_interno` — grupo OU código. Na Rei do
  Celular 37 dos acessórios estavam sem grupo; a lista é a que a loja mandou (59 códigos). Acessório novo sem grupo
  só ganha saldo quando o código entra na lista (SQL, sem tela).
Testes em `SearchProductsForAgentService.spec.ts`, `SincronizarEstoqueService.spec.ts` e `SincronizarComGestaoClickService.spec.ts`.

### A aba GestãoClick no Estoque (2026-11-11)

Estoque › Alimentar estoque › **GestãoClick** (`StockImportModal`, aba 4; rotas
`/products/integration/gestaoclick` GET/PUT/DELETE, `/test`, `/sync`, admin;
`StockServices/EstoqueGestaoClickService`). Até aqui o catálogo só se ligava por
SQL e os tokens só entravam pela tela de O.S., atrás da escolha "onde o agente
procura a O.S.".

- **Os tokens são os MESMOS** (`GestaoClickIntegrations`, gravados pelo
  `GestaoClickIntegrationService.salvar`, que confere o par antes). A linha
  `StockIntegrations` `gestaoclick` é só o interruptor, as opções e
  `stockGroups`/`stockCodes` (que agora têm tela).
- **Conectar pelo Estoque não muda a consulta de O.S. do agente.** `fontePadrao`
  vira `gestaoclick` com integração ativa; por isso, se a empresa não tinha
  escolha gravada, a fonte que valia antes é gravada em
  `Settings.consultaDeOsPeloAgente`.
- O DELETE desliga só o catálogo; os tokens saem pela tela de O.S.
- 8 testes em `StockServices/__tests__/EstoqueGestaoClickService.spec.ts`.

## VIRABC: a tabela de preços e de prazos de SERVIÇO (2026-11-11, empresa 91)

Sétima origem do estoque: Estoque › Alimentar estoque › **VIRABC (preços e
prazos)**; rotas `/products/integration/virabc` GET/PUT/DELETE, `/test`,
`/sync` (admin); entra na rodada das 2h. `StockServices/virabcApi.ts` (formato e
regras), `SincronizarComVirabcService.ts`.

- **Duas APIs, um token cada** (`GET .../api/crm-precos.php` e
  `.../api/crm-prazos.php`, `Authorization: Bearer`). Token de preços em
  `StockIntegrations.token`, de prazos em `apiKeySecret`, os dois cifrados.
- **Não é catálogo de peça**: é preço de serviço por modelo (1.676 itens em
  11/11). Cada item vira produto `type: "servico"` (sempre disponível, sem
  saldo), código = `id` deles, nome = serviço + modelo ("CONECTOR DE CARGA
  iPhone XS"; "Serviços gerais" fica só o serviço). `priceCents` em centavos.
- **Sem preço (254)** — decisão do Fabio: ficam ATIVOS, preço 0, e o texto da
  loja ("CONSULTAR", "NÃO TEM", "Sem estoque") vai em `Products.priceText`.
- **Prazo** em `Products.leadTime`. A tabela de prazos é GENÉRICA (51 linhas,
  por tipo de aparelho e serviço) e os nomes não batem: o casamento é a tabela
  `REGRAS_DE_PRAZO`, explícita, nunca semelhança de texto. Sem regra = sem
  prazo: 1.067 dos 1.676 ganharam prazo em 11/11 (vidro, lente, Apple Watch,
  smartwatch, auricular e Face ID ficam sem). Os prazos vêm com `amount` +
  `unit` (o `duration` da doc quase nunca vem). Tabela de prazos fora do ar não
  apaga os prazos já gravados.
- **A busca do agente** (`/api/products/search`) devolve `priceText` e
  `leadTime` só quando existem; o agente (`lib/produtos-api.ts`) põe o texto no
  `precoTexto` e o prazo em "Prazo estimado", com o aviso de confirmar a peça.
- Migration `20261111200000-add-lead-time-and-price-text-to-products`.
- 15 testes em `StockServices/__tests__/virabcApi.spec.ts`.

### O agente cadastra o cliente e ABRE a O.S. (2026-10-20, Rei do Celular)

`GestaoClickServices/AbrirOsGestaoClickService.ts`; rotas `POST /api/os` (abre
a O.S.) e `POST /api/os/cliente` (cadastra ou acha o cliente), `tokenAuth`,
corpo com o `telefone` DA CONVERSA. No agente: ferramentas `abrir_os` e
`cadastrar_cliente` (config `os.abrir`, aba CRM do painel do agente).

- **Duas chaves, as duas nascem desligadas**: `GestaoClickIntegrations.abrirOs`
  no CRM (com `osSituacaoInicialId` obrigatório e `osVendedorId` opcional, lidos
  de `GET /gestaoclick-integration/opcoes`) e `os.abrir` no agente.
- **Sem situação padrão**: a Rei do Celular tem três situações "Em aberto".
- **O corpo da O.S.**: `cliente_id`, `situacao_id`, `data_entrada` (dia do
  Brasil), `vendedor_id?`, `observacoes`, `equipamentos[{equipamento:{equipamento,
  marca, modelo, serie, condicoes, defeitos, acessorios}}]` — o formato da O.S.
  real 19846 lida pela API.
- **Uma O.S. por telefone a cada 2 h** (Redis `gestaoclick:os-aberta:*`): a
  segunda chamada devolve a mesma.
- **Cadastro existente nunca é alterado**; sem nome de verdade não cadastra.
- **O GestãoClick manda aviso PHP em HTML ANTES do JSON** quando falta campo
  (`<pre class="cake-error">…{"code":400,…}`). `jsonDaResposta` tira o JSON do
  fim; antes o erro era lido como "não é a API".
- **A primeira O.S. de verdade ainda não foi aberta** (20/10): o POST só foi
  testado sem `cliente_id`, que o GestãoClick recusa. Com cliente ele cria.

O cadastro automático de lead (acima) deixa de fora quem nasceu da importação
do histórico (o ticket não "nasce" ao vivo): 10 dos 36 contatos novos da Rei do
Celular entre 15 e 20/10.

## Kanban — puxar só os leads de um período (2026-09-25)

Ícone de **funil** na barra do quadro abre o painel de filtros: Período (Hoje,
Ontem, 7/14/30/90 dias, Este mês, Mês anterior, ou datas à mão) e por qual data
contar. Pedido de um cliente, via Fabio: *"puxar leads apenas de um período
determinado no canbam"*; o ícone e o painel vieram de um print do CRM que ele
usa como referência.

- Backend: `ListTicketsServiceKanban` (`dateFrom`, `dateTo`, `campoDeData`), o
  atalho resolvido pelo `resolverPeriodo` no `TicketController.kanban`.
- O corte em instante: `inicioDoDia`/`fimDoDia` em
  `helpers/periodoDoRelatorio.ts`.
- Tela: o ícone com o painel (`Popover`) e a **faixa tingida** abaixo da barra.

### Atrás de um ÍCONE, e o painel trabalha num RASCUNHO

A barra já tinha sete controles e o campo de busca; mais um seletor de 175px a
empurrava para a segunda linha. Atrás do funil cabe o que vier depois (etiqueta,
atendente, conexão) sem a barra crescer de novo.

O painel mexe numa CÓPIA e só o **Aplicar** refaz o quadro. Aplicando a cada
toque, escolher "datas à mão" e preencher as duas pontas dispararia três
consultas — duas delas de um recorte que ninguém pediu ("de 01/09 até nada").

**Painel fechado esconde o que está valendo**, e essa é a metade cara do
recurso. Por isso o ícone leva um ponto e fica na cor da marca quando há
recorte, e a faixa abaixo da barra escreve o período por extenso.

**As duas datas ficam SEMPRE à vista**, e não atrás da opção "datas escolhidas"
do seletor: escolher um intervalo é o pedido original, e obrigar a achar a opção
certa num seletor de dez linhas antes de ver o calendário esconde o caminho
principal. Os dois campos e o seletor são a MESMA escolha dita de dois jeitos, e
eles se mantêm coerentes: digitar uma data muda o seletor para "datas
escolhidas", e escolher um atalho APAGA as datas — senão elas ficariam escritas
embaixo de "Este mês", contando uma história que o recorte não conta.

### É o SERVIDOR que resolve o atalho, e recorta

Os atalhos são os MESMOS da API dos Relatórios — a tela manda o NOME (`periodo=mes`)
e recebe as datas de volta. **O dia civil que vale é o do Brasil**, e o navegador
de quem olha pode estar em outro fuso ou com o relógio errado; é a mesma decisão
já tomada na API de relatórios.

Recortar no servidor, e não filtrar na tela, é o que cumpre o "puxar": o quadro
**não pagina** e o payload da IBTECH tem ~1,8 MB. A faixa mostra o total do
recorte, e o CSV da coluna sai recortado de graça.

- **Sem período pedido, nada é filtrado.** O `resolverPeriodo` cai em "30 dias"
  quando não recebe nada — e aqui isso truncaria o quadro de 40 empresas no dia
  do deploy, lido como "meus leads sumiram". Ele só é chamado quando alguém
  pediu; `periodo=tudo` continua dizendo "o quadro inteiro" com todas as letras.
- **Data no formato errado é 400 com o motivo**, não um recorte silencioso:
  `2026/09/01` é o erro de digitação mais comum.

### Duas datas, porque o atendimento REABRE

`campoDeData`: **entrada do lead** (`Ticket.createdAt`, o padrão e a régua dos
Relatórios) ou **última movimentação** (`updatedAt`). Aqui o atendimento é um por
contato por conexão e **reabre** em vez de nascer de novo: o `createdAt` é a data
da primeira conversa com aquela pessoa, não a da vez em que ela voltou. "Leads
que entraram em setembro" e "o que se moveu em setembro" são perguntas
diferentes, e o cliente faz as duas. O campo só aparece com período escolhido:
sem recorte ele não decide nada, e um campo que às vezes faz efeito é pior do
que um que aparece quando serve.

### O recorte FICA GUARDADO — e é por isso que a faixa existe

Ele persiste por empresa e usuário (`localStorage`), como a escolha do funil e a
da ordem: sem isso, abrir uma conversa e voltar perderia o filtro. O preço é
estado escondido, e filtro que esconde card sem se anunciar vira "meus leads
sumiram" — o chamado chega dias depois de alguém ter escolhido o período. A
**faixa tingida** logo abaixo da barra diz o que está valendo, com as datas
resolvidas pelo servidor, o total de cards e o botão **Limpar**.

### Três armadilhas que já estavam montadas

1. **O `where` era SUBSTITUÍDO, não composto.** Os dois filtros de um dia que já
   existiam (`date`, `updatedAt`, mortos — nenhuma tela os mandava) faziam
   `whereCondition = { createdAt: ... }` e levavam embora, de uma vez, o recorte
   do atendente, o `status`, o `importedHistory` e a guarda do fechado sem
   mensagem. **Um atendente com data escolhida passaria a ver o quadro da
   empresa inteira**, e o lixo importado voltaria. O defeito nunca apareceu
   porque ninguém chamava — e é assim que ele estrearia. Hoje tudo empilha em
   `Op.and`, e o bloco fica DEPOIS do ramo de "só não lidos", que ainda
   substitui.
2. **O fuso.** `startOfDay(parseISO(dia))` usa o fuso do PROCESSO, que em
   produção é UTC: a meia-noite calculada assim cai às 21h do dia anterior no
   Brasil. O corte é `-03:00` cravado, e o teste roda com `TZ=UTC` de propósito
   — a 12:00 de qualquer fuso ele passaria com a implementação errada.
3. **A closure do socket.** O efeito do socket é montado com `[socketManager]`,
   então o `fetchTickets` que ele guarda é o do PRIMEIRO render: uma mensagem
   qualquer recarregaria o quadro com o funil e o período de quando a tela abriu,
   desfazendo a escolha um segundo e meio depois. Os parâmetros saem de um
   `consultaRef` — a mesma armadilha que o `selecaoRef` e o `construirCard` já
   resolvem. **Isso conserta de carona o funil**, que tinha o mesmo defeito.

### Detalhes

- **O período entra na chave do cache do quadro.** O quadro filtrado é outro
  quadro: sem isso, voltar à tela mostraria o recorte da visita anterior.
- **Uma ponta só é aceita** — "de 01/09 até hoje" é pergunta legítima —, e por
  isso são duas condições e não um `Op.between`. Os campos de data levam
  `min`/`max`, então o navegador já impede o intervalo invertido (que devolveria
  quadro vazio sem dizer por quê).
- **Trocar o período não mostra spinner**: o quadro anterior fica na tela até o
  novo chegar. As colunas vêm de carona na mesma ida (as duas buscas já saem em
  paralelo).
- **A faixa formata a data fatiando a string**, nunca por `new Date(dia)` —
  aquilo é meia-noite UTC e viraria o dia anterior.

12 testes em
`TicketServices/__tests__/ListTicketsServiceKanban.periodo.spec.ts`.

## Kanban — filtro por etiqueta (2026-10-21)

Campo **Etiquetas** no painel Filtros (ícone de funil). Decisões do Fabio: o card
aparece se tiver **qualquer uma** das escolhidas, e a lista traz **só etiquetas
comuns** (`/tags/list` com `kanban` falso) — coluna de funil fica fora, filtrar
por ela é o mesmo que olhar a coluna.

- **Na tela, não no servidor**: o quadro já vem inteiro com as etiquetas de cada
  card, então é instantâneo e não muda a chave do cache.
- **Guardado por funil** (`kanbanEtiquetas:<empresa>:<usuário>:<funil>`).
- Contagem/valor das colunas, busca e CSV da coluna acompanham. Faixa própria
  abaixo da barra (como a do período) com Alterar/Limpar; o "Limpar" da faixa do
  período não mexe nas etiquetas, o do painel limpa tudo.
- Etiqueta guardada que foi apagada (ou virou coluna) sai do filtro sozinha —
  senão o quadro ficaria vazio sem dizer por quê.

## Kanban — notas dentro do card (2026-09-18)

Pedido de um cliente, via Fabio: *"um campo de anotações dentro do card, com
um campo para escrever e um histórico das notas já registradas"* — as
tentativas de contato ("liguei 14h, caixa postal; pediu retorno amanhã").

- **Detalhes › Notas** no modal do card (`components/TicketNotes`, montado
  no `CardDetailsModal` logo abaixo do resumo): campo de texto (Ctrl+Enter
  salva), botão Salvar e o histórico com autor, data e lixeira.
- **A nota mais recente aparece no card**, cortada em 80, com `+N` quando há
  mais — chave `notes` em "Configurações do pipeline", nasce ligada; a linha
  só existe nos cards que têm nota.

### São as MESMAS notas da conversa

A tabela é `TicketNotes` — as "Observações" da gaveta do contato, que existem
desde o atendechat (36 na base em 2026-09-18). Uma tabela nova seria um
segundo histórico que ninguém consulta junto: a anotação feita no quadro tem
de aparecer na conversa, e vice-versa.

O que mudou no caminho antigo, e não é detalhe:

- **`GET /ticket-notes/list` NÃO escopava por empresa.** Qualquer usuário
  logado de qualquer cliente do CRM lia as observações de um atendimento
  alheio trocando dois números na query. Passou a exigir `ticketId` e a
  escopar pelo JOIN com o ticket (`companyId` do token); `contactId` virou
  opcional — o card só tem o ticket em mãos.
- **`POST /ticket-notes` procura o ticket NA EMPRESA e tira o contato dele**,
  nunca do corpo: um `ticketId` de outro cliente penduraria uma nota num
  atendimento que não é desta empresa. Devolve a nota **com o autor**, para
  a tela acrescentar à lista sem recarregar.
- **Quem escreveu apaga a própria nota; admin apaga qualquer uma.** Era só
  admin — no card isso vira um atendente sem como corrigir o que acabou de
  errar. Sem edição: nota é registro de quem a fez, na hora em que fez.
- **`TicketNotes.note` era `VARCHAR(255)`** e virou TEXT (migration
  `20260918150000`): anotação de ligação passa de 255 com facilidade, e o
  estouro seria um 500 na cara de quem acabou de digitar. Mesma decisão de
  `Contacts.profilePicUrl`.
- No `ListTicketsServiceKanban`, `ticket.notas = { total, ultima }` vem de
  uma consulta em lote pelos ids da página, como os campos personalizados.

8 testes em `controllers/__tests__/TicketNoteController.notasDoCard.spec.ts`.

## Tarefas: prazo, aviso e vínculo com o lead (2026-09-21)

A aba **Tarefas** (`/todolist`) era um `localStorage` no navegador de cada
pessoa — nada no banco, nada que um colega visse, nada que apitasse. Pedido
do Fabio: aviso, dia e hora, e a tarefa do lead aparecendo no card do Kanban
e na conversa, com criação de dentro dos dois.

- Tabela `Tasks`; model `models/Task.ts`; regras puras em
  `helpers/tarefa.ts` (10 testes); serviços em `TaskServices/`; rotas
  `GET|POST /tasks`, `PUT|DELETE /tasks/:id`, `GET /tasks/resumo` (declarada
  ANTES de `/tasks/:id`, senão "resumo" vira id).
- Tela: `pages/ToDoList` (filtros Minhas/Da equipe × Pendentes/Vencidas/
  Hoje/Concluídas, agrupada por situação), `components/TaskModal`,
  `TaskItem`, `TicketTasks` (a lista de UM atendimento) e
  `TicketContextPanel` — o painel ao lado da conversa, que era só de O.S. e
  passou a juntar O.S. em andamento e tarefas pendentes.
- **Criar de dentro do lead**: item **Nova tarefa** no ⋮ da conversa, e a
  seção **Tarefas** no detalhe do card do Kanban (logo abaixo das Notas).
  A tarefa nasce com `ticketId` e `contactId` — o ticket é procurado NA
  EMPRESA do token e o contato vem dele, nunca do corpo (régua do
  `POST /ticket-notes`).
- **Pela aba Tarefas, o vínculo é pelo CLIENTE** (mesmo dia, segunda
  rodada — o Fabio apontou que a aba não tinha como amarrar a tarefa a um
  atendimento): campo **Cliente** de busca no modal (as mesmas 3 letras do
  botão Novo), e `vinculoDaTarefa.resolverVinculo` amarra ao atendimento
  **mais recente** daquele contato, em qualquer situação. A pessoa não
  conhece id de ticket; conhece o cliente. Sem atendimento, fica só o
  contato (a tarefa mostra o nome, não aparece em card). Na edição pela
  aba, o `contactId` só é reenviado se MUDOU — reenviar o mesmo reapontaria
  para o atendimento mais recente, que na Ritech (dois números) pode não ser
  a conversa de onde a tarefa nasceu. 6 testes em `vinculoDaTarefa.spec.ts`.
- **No card do Kanban**: a pendente mais próxima do prazo, pintada pela
  situação, chave `tasks` em "Configurações do pipeline" (nasce ligada);
  `ticket.tarefas = {total, proxima}` vem de `TarefasPendentesPorContatoService`,
  uma consulta em lote pelos CONTATOS da página — o mesmo caminho das notas.
- **A exibição é pelo CONTATO, não pelo ticket** (terceira rodada do mesmo
  dia). A primeira tarefa real ficou "sem aparecer": criada pela aba para
  um cliente com card no Roleta e no Principal, ela amarrou ao atendimento
  mais recente (Roleta) e o Fabio olhava o Principal. A tarefa é sobre a
  PESSOA ("ligar para a Maria"), então aparece em todo card dela, no
  detalhe e no painel da conversa — a mesma régua do chip de O.S. no
  atendimento. O `ticketId` continua gravado: é onde a tarefa NASCEU, e é
  para lá que o botão "Abrir conversa" leva.
- **Não há chip na lista de atendimentos**: a conversa tem o painel e o
  card da lista já disputa espaço com O.S. e etiquetas. Se entrar, é o
  mesmo serviço pendurado no `ListTicketsService`, pelo contato.

### O aviso: `notifyAt` gravado, job de minuto em minuto, sala do responsável

`notifyAt = dueAt − remindMinutesBefore`, calculado na GRAVAÇÃO e guardado
em coluna com índice parcial — é por ele que o `tarefaMonitor` (`queues.ts`,
cron `* * * * *`) procura. Recalcular a cada rodada sobre todas as pendentes
seria uma varredura por minuto, para sempre.

`AvisarTarefasVencendoService` (6 testes):

- **Marca `notifiedAt` ANTES de emitir, com `UPDATE ... WHERE notifiedAt IS
  NULL`.** É o que impede a mesma tarefa de apitar a cada minuto e o que
  serializa dois backends na mesma rodada (o deploy é start-first: há dois
  por ~30 s). Um aviso perdido custa olhar a aba; um repetido vira ruído que
  se aprende a ignorar.
- **Emite `company-<id>-taskDue` na sala `user-<id>`** do responsável (sem
  responsável, quem criou) — nunca no canal da empresa: o payload leva o
  nome do contato.
- **Mudar o prazo ou o lembrete REARMA o aviso** (`notifiedAt` volta a
  nulo), e reabrir também. Adiar é justamente o caso em que a pessoa quer
  ser lembrada de novo.
- **O aviso é ao vivo**, como o de atribuição: quem está com o painel
  fechado na hora não recebe nada depois. O que fica é a tarefa vencida em
  vermelho na aba e o **contador no item do menu** (`GET /tasks/resumo`,
  relido pelo socket e de 5 em 5 min, porque uma tarefa vira vencida com o
  relógio, sem evento).
- Na tela é o quarto tipo da faixa `TicketAssignedAlert` (`tarefa`), com a
  notificação do sistema quando a aba está em segundo plano; o botão abre a
  conversa quando há ticket, senão a aba Tarefas.

### Detalhes que não são preferência

- **Tarefa é da EQUIPE** (como a resposta rápida): todos veem, e o socket
  `company-<id>-task` vai para o canal da empresa. "Minhas" (o padrão da
  aba) = sou o responsável, ou criei e ela não tem dono. Apagar: quem criou,
  o responsável ou admin.
- **`ticketId`, `userId` e `createdBy` são SET NULL.** Apagar o atendimento
  ou o usuário não apaga a tarefa de quem a marcou — ela continua na aba,
  sem o vínculo. `companyId` é CASCADE.
- **"Vencida" é pendente com prazo no passado.** Concluída com atraso não é
  vencida (a régua do "vencido" do Caixa). "Hoje" no servidor é o dia civil
  do BRASIL (`-03:00` cravado, como `periodoDoRelatorio`): o container roda
  em UTC e das 21h à meia-noite o processo já está em amanhã.
- **`datetime-local` não passa por `toISOString()` direto**: `helpers/
  tarefas.js` converte nos dois sentidos, senão a tarefa das 14h apareceria
  às 17h. Data ilegível é ERRO (400), não "sem prazo" — "marquei e não
  apitou" seria o sintoma.
- **Campo ausente no `PUT` não mexe no gravado**: o botão de concluir manda
  só `status`. `null` explícito limpa (tira o prazo, tira o responsável).
- **Lembrete sem prazo cai em zero** em vez de recusar: a tela manda o
  padrão do seletor com o prazo desligado. Teto de uma semana.
- **O `TicketContextPanel` monta as DUAS seções sempre** e só aparece quando
  uma tem conteúdo (`onCarregou`); um painel dizendo "nenhuma O.S., nenhuma
  tarefa" roubaria 264px de todo atendimento para dizer nada. A seção de
  O.S. continua sendo `TicketServiceOrderPanel`, sem o `<aside>`.

20 testes em `helpers/__tests__/tarefa.spec.ts` (14) e
`TaskServices/__tests__/AvisarTarefasVencendoService.spec.ts` (6).

### Tarefa recorrente (2026-10-30)

Campo **Repetir** no modal (só com dia e hora): não repetir · todo dia · seg a
sex · dias escolhidos · todo mês no mesmo dia. Pedido do Fabio: "todo dia às
17h, lembrar de responder quem está no Suporte". Regras em
`helpers/recorrenciaDaTarefa.ts`; coluna `Tasks.recurrence` (JSONB, nulo =
tarefa única), migration `20261030120000`.

- **Uma linha por tarefa, não uma por ocorrência**: ela é a ocorrência da vez
  (`dueAt`). A hora vem do próprio prazo. Calendário do Brasil (`-03:00`).
- **Concluir = "feito por esta vez"** (`AtualizarTarefaService`): continua
  `pendente`, anda para a próxima depois de agora, rearma o aviso, grava
  `completedAt`. Nunca aparece em "Concluídas". Para parar: "Não repetir" ou
  excluir.
- **Ninguém concluiu**: `AndarRecorrentesAtrasadas`, no início do job de
  minuto, anda a tarefa quando o aviso da PRÓXIMA chega — pula de uma vez as
  perdidas (um aviso só) — e o mesmo passe avisa. Gravação condicional ao
  prazo antigo (dois backends no deploy).
- **Criar/editar reposiciona** para a primeira ocorrência que ainda não passou
  — mas só se a regra ou o prazo MUDARAM (`mesmaRecorrencia`, por valor: o
  JSONB devolve as chaves em outra ordem). O modal reenvia o prazo em toda
  edição.
- Mensal no dia 31 cai no último dia do mês curto.

25 testes em `helpers/__tests__/recorrenciaDaTarefa.spec.ts` e 2 no
`AvisarTarefasVencendoService.spec.ts`.

### Detalhes do cliente e a próxima atividade (2026-11-10)

Pedido de um atendente, via Fabio: abrir os detalhes do cliente de dentro da
tarefa, ver o cliente ANTES de criar a tarefa e, ao concluir, criar a próxima.
Só frontend (commits `176b51b`, `bb1fcf2`, `411e3e2`, `d0f1afd`).

- **Ícone "Detalhes do cliente" na linha da tarefa** (`components/TaskItem`,
  fora do `compacto`): com atendimento abre o `CardDetailsModal` — o mesmo do
  card do Kanban (etapa, valor, etiquetas, ficha, notas, tarefas, histórico,
  Ligar, Abrir atendimento); sem atendimento, o `ContactModal`. Os ícones de
  ação passaram de opacidade 0.35 para 0.6 — o de pessoa existia desde 05/11 e
  ninguém o via.
- **`CardDetailsModal` entra por `lazy`, e a declaração fica DEPOIS de todos os
  imports.** Import direto fecharia o ciclo CardDetailsModal → TicketTasks →
  TaskItem → CardDetailsModal. E o `lazy` no meio dos imports quebra o build
  do CRA (`import/first`) — foi o primeiro build desse dia.
- **Resumo do cliente no modal da tarefa** (`components/ClientSummary`), assim
  que o cliente é escolhido no campo (só sem vínculo fixo — vindo da conversa
  ou do card ele é redundante): nome, número e e-mail; etapa, valor, dono e
  etiquetas; campos preenchidos da ficha; O.S. em andamento; tarefas
  pendentes; a última nota; e "Ver detalhes completos" (o `CardDetailsModal`).
  Lê `GET /extensao/conversa?contactId=` — a rota da extensão do Chrome, que
  junta tudo numa ida e escopa pela empresa do token. Sem atendimento, diz que
  a tarefa fica só com o contato.
- **Concluir abre a próxima atividade NO CENTRO da tela** (`TaskModal` com
  `proximaDe`): título "Tarefa concluída — qual a próxima atividade?", o mesmo
  cliente, o mesmo atendimento e o mesmo responsável, título em branco,
  botões "Criar próxima" e "Não criar agora". Vale na aba Tarefas, na conversa
  e no card. Nasceu como toast com botão (10 s) e foi trocada no mesmo dia:
  no canto da tela passava despercebido.
  - **Só tarefa ÚNICA** (`data.status === "concluida"` na volta do PUT). A
    recorrente volta como `pendente` com a próxima vez já marcada; abrir a
    janela a cada repetição seria perseguição. Reabrir também não abre.
  - **A próxima fica no MESMO atendimento** da anterior (`ticketId` dela),
    enquanto o cliente não for trocado no campo. Mandar só o `contactId`
    faria o servidor escolher o atendimento mais recente do contato, que na
    empresa com dois números pode ser outra conversa.

## Kanban — executar a automação nos cards que JÁ estão na coluna (2026-09-18)

O interruptor **"Executar retroativamente (em breve)"** do builder existia
desde 2026-07-09 gravando `settings.retroactive` — e **nenhuma linha do
backend lia**, o mesmo defeito do "Intervalo entre Execuções" que saiu em
17/09. Quem criava a automação numa coluna já cheia esperava alcançar os
cards de lá, e nada acontecia. Pedido do Fabio: fazê-lo funcionar.

Virou **"Executar ao salvar nos N card(s) que já estão nesta coluna"**, com o
N contado pelo servidor ao abrir o modal.

- `KanbanAutomationServices/ExecutarRetroativamenteService.ts`;
  `GET /kanban-automations/retroactive-count?tagId=|pipelineId=` (o N) e
  `POST /kanban-automations/:id/run-retroactive`.
- O modal salva, depois dispara; o servidor **responde na hora e roda em
  segundo plano** (200 cards com template levam minutos, e a requisição
  morreria no Traefik com o trabalho pela metade). O que aconteceu com cada
  card fica na gaveta de execuções, com o gatilho **"execução nos cards já na
  coluna"** (`event: "retroactive"`) — distinto do "entrada no card", porque
  na hora de investigar "por que este cliente recebeu isso" as duas
  respostas são diferentes.

### É uma AÇÃO do Salvar, não uma configuração

Nasce desligado a cada abertura e **não é gravado**: gravado, uma reedição
qualquer reexecutaria nos cards antigos e o mesmo template sairia duas vezes
para o mesmo cliente. Confirmação com o número antes de salvar — mensagem
enviada não se desfaz, e aqui saem N de uma vez.

### Só `open`/`pending`, e isso é o que separa de um disparo em massa

A coluna padrão da IBTECH tem **5.502 fechados**. "Retroativo" sobre eles
seria template cobrado para 5.502 conversas encerradas meses atrás. O
encerrado fica de fora e a tela **diz quantos**; se o cliente voltar a
escrever, reabre e entra na coluna pelo caminho normal. Grupo fica de fora.
**Teto de 500** por rodada (o mesmo do lote), com o excedente dito na tela.

- **Pelo executor de sempre, em série** (`ExecuteAutomationActionsService`),
  com registro — nunca uma cópia. Um card que falha é registrado e os outros
  seguem.
- Só automação com o gatilho **"ao entrar"**; as outras são recusadas antes
  de salvar.
- Na raia "Em aberto": os tickets do funil (nulo = padrão, a régua do
  `ListTicketsServiceKanban`) sem NENHUMA etiqueta de Kanban — a mesma régua
  da `lane0`.
- `settings.retroactive` deixou de ser gravado; `respectBusinessHours`
  continua lá e continua "(em breve)" — também sem leitor.

9 testes em `KanbanAutomationServices/__tests__/ExecutarRetroativamenteService.spec.ts`.

## Kanban — "Respeitar horário de expediente" passou a valer (2026-09-18)

O segundo interruptor morto do builder, no mesmo dia: gravava
`settings.respectBusinessHours` e ninguém lia. Agora, **fora do expediente a
automação vai para a fila e roda na próxima abertura** — o cliente que cai na
coluna às 23h recebe o template às 9h, não à meia-noite e não nunca.

- Régua pura: `helpers/horarioDeExpediente.ts` (`dentroDoExpediente`,
  `proximaAbertura`, `expedienteConfigurado`), lendo `Companies.schedules` —
  o mesmo JSON de Configurações › Horários de Expediente que o
  `VerifyCurrentSchedule` do Baileys lê em SQL.
- Adiamento e execução: `KanbanAutomationServices/AdiarParaExpedienteService`
  (`adiarParaExpediente` devolve `true` = adiou, não execute), fila
  `libs/automacaoAdiadaQueue` (Bull, job `AutomacaoAdiada`), processador em
  `queues.ts`. Chamado nos três caminhos: entrada na coluna
  (`RunEnterAutomationsService`), retroativo e por tempo (`RunIdle…`).
- `resolveActionsForEvent`/`parseJson` saíram do `RunEnterAutomationsService`
  para `acoesDaAutomacao.ts` (reexportadas) — o adiamento precisa deles e o
  `RunEnter` importa o adiamento; ficariam em ciclo. `acoesParaEvento` sabe
  que o retroativo usa as ações de entrada e o `idle` usa a lista inteira.

### Adiar, não pular

Pular deixaria o card sem a automação para sempre, em silêncio. O job guarda
só ids e RELÊ tudo na hora de rodar: automação apagada ou desligada não roda;
**card que saiu da coluna não recebe** (mandar o template de "Orçamento" para
quem já está em "Fechado" é falar de um passo que já passou — a mesma guarda
do funil de mensagens); loja ainda fechada (horário mudou enquanto esperava)
reagenda. Fica registrado na gaveta com o gatilho de origem.

### Sem expediente configurado, roda na hora — e a tela diz isso

Medido em 2026-09-18: **nenhuma das 40 empresas** tem horário preenchido
(`scheduleType` = `disabled` em todas, `schedules` = `[]`). A aba de horários
só aparece com "Gerenciamento de Expediente: **Empresa**" nas Opções. Segurar
a automação numa empresa sem horário seria uma automação que nunca dispara;
o builder escreve isso ao lado do interruptor quando é o caso.

**O fuso é o do Brasil, cravado** (`-03:00`, como `config/database.ts` e
`periodoDoRelatorio`). O container roda em UTC: 21h de sexta no Brasil é
sábado 00:00 no relógio do processo, e há teste com exatamente esse instante.
Faixa invertida ("18:00" a "09:00") conta como fechado, não como um expediente
que nunca acontece.

**O que ele NÃO faz:** intervalo de almoço (o JSON tem uma faixa por dia) e
feriados — não existem no cadastro. `GET /companies/:id` é só `isAuth`, sem
escopo por empresa; o modal o usa para o próprio `companyId`, e a exposição é
anterior a isto.

24 testes: 13 em `helpers/__tests__/horarioDeExpediente.spec.ts` e 11 em
`KanbanAutomationServices/__tests__/AdiarParaExpedienteService.spec.ts`.

## Kanban — "Execução recorrente": todo sábado às 9h, nos cards da coluna (2026-09-18)

Pergunta do Fabio: *"como funciona a repetição? gostaria de uma automação que
enviasse um template todo sábado; esse tempo precisa ser ajustável"*. A
resposta honesta era **não existia**: "Execução recorrente" e "Tempo
Recorrente na Coluna" eram "(em breve)", e o que há por tempo — "Tempo na
Coluna" / "Sem interação" — roda **uma vez** por período parado, não num
calendário.

O gatilho **Execução recorrente** passou a existir: **dias da semana
marcáveis + horário**. Nos dias e na hora marcados, a automação roda em
**todos os cards que estão na coluna naquele momento** — o mesmo núcleo do
retroativo (`executarNosCardsDaColuna`, extraído para os dois): só
`open`/`pending`, teto de 500, em série, registro por card com o gatilho
`recurring` na gaveta, e o "Respeitar horário de expediente" valendo por
cima.

- Régua pura: `KanbanAutomationServices/recorrencia.ts` (`estaNaHora`,
  `recorrenciaValida`). O gatilho gravado é
  `{ type: "recurring", weekdays: ["saturday"], time: "09:00" }` — os dias
  no mesmo vocabulário do `weekdayEn` do expediente.
- Monitor: `RunRecurringAutomationsService`, job `VerifyRecurring` do
  `kanbanAutomationMonitor`, cron `*/5 * * * *`.

### A janela é a passada do monitor, e é por isso que não há marcador

"É agora" é `(agora − 5 min, agora]`, no fuso do Brasil. O horário
configurado cai em **uma** passada e só nela: não há "já rodou hoje" para
guardar — um marcador em `settings` seria apagado pelo builder no próximo
Salvar (ele grava `settings` inteiro), e uma coluna nova exigiria migration
para guardar o que a janela já garante. **O cron e
`INTERVALO_DO_MONITOR_MIN` andam juntos**: mudar um sem o outro faz horários
caírem em duas passadas ou em nenhuma. A janela que cruza a meia-noite
(23:58 → 00:02) confere os dois dias.

- **Card que entra na coluna depois do horário só entra na próxima vez.** É
  o que "todo sábado às 9h" quer dizer; a tela escreve isso.
- **Dia e hora são os do Brasil** — o container roda em UTC, e 23h de sexta
  no Brasil já é sábado no relógio do processo. Tem teste nesse instante.
- **Sem dia ou sem horário o builder recusa salvar**: o erro tem de aparecer
  na tela, não num cron mudo.
- `acoesParaEvento`: `recurring` e `idle` usam a lista inteira de ações (a
  automação foi escolhida pelo gatilho, não há o que filtrar); `retroactive`
  usa as de entrada.

"Tempo Recorrente na Coluna" e "Mensagem Recebida" continuam "(em breve)".

18 testes: 14 em `__tests__/recorrencia.spec.ts` e 4 em
`RunRecurringAutomationsService.spec.ts`.

## Kanban — alerta no meio da tela quando o card passa do prazo na coluna (2026-09-25)

Pedido do Fabio: *"quando o card estiver tempo x em coluna x será enviado um
alerta no meio da tela"*. **Não virou caminho novo**: é o gatilho "Tempo na
Coluna" consertado mais a ação "Avisar no painel" que já existia, ganhando um
interruptor **"Mostrar no meio da tela (exige fechar)"**.

- Regras puras: `KanbanAutomationServices/prazoDaColuna.ts`.
- Gatilho: `RunIdleAutomationsService` (reescrito), job `VerifyIdle`.
- Aviso: `AvisarNoPainelService` (campos `central` e `prazo`).
- Tela: `components/AutomationBuilderModal/CampoDePrazo.js` e o diálogo em
  `components/TicketAssignedAlert`.
- Coluna `KanbanAutomations.alertaValidoDesde`.

### O gatilho existia, nunca rodou, e media outra coisa

"Tempo na Coluna" está no builder desde 2026-07-09. Medido em 2026-09-25:

| | |
|---|---|
| automações ativas | **106** |
| com gatilho `on_enter` | **105** |
| com `recurring` | 1 |
| **com `idle_column` ou `no_interaction`** | **zero** |
| marcadores `_kbauto_%` em `TicketCustomFields` | **zero** |

Ou seja: aquele caminho nunca executou em produção. E o que ele media não era
o que o nome diz — o corte era `Ticket.updatedAt`, a **inatividade do
atendimento**, que muda a cada mensagem, aceite ou edição. Para **8.833 dos
15.090 cards (59%)** as duas medidas dão respostas diferentes: o card entrou na
coluna ontem, recebeu mensagem agora, e por `updatedAt` "não está parado".

Quem sabe quando o card entrou na coluna é **`TicketTags.createdAt`** — o mesmo
carimbo que a "Espera no Suporte" dos Relatórios já usa. Trocar foi seguro
justamente porque ninguém usava. Hoje cada gatilho faz o que o rótulo promete:

| gatilho | mede | serve para |
|---|---|---|
| "Tempo na Coluna" (`idle_column`) | `TicketTags.createdAt` | SLA da etapa |
| "Sem Interação" (`no_interaction`) | `Ticket.updatedAt` | follow-up de conversa parada |

**A unidade era DIAS**, e "card parado 2 horas em Orçamento" não cabe nela. O
prazo passou a viajar em `minutes`, com seletor de minutos/horas/dias na tela;
`days` continua sendo LIDO, para não quebrar automação antiga que ninguém tem.

### A janela que mantém o passivo quieto

Esta é a decisão que separa um alerta útil de uma paralisia. Medido antes de
escrever:

| | |
|---|---|
| cards em colunas do Kanban (open/pending) | **15.090** |
| mediana de tempo na coluna | **267 horas (11 dias)** |
| **há mais de 24 h na coluna** | **13.953 (92%)** |
| há menos de 2 h | 237 |

Ligar "alertar com 2h" numa coluna dessas dispararia o passivo inteiro. Decisão
do Fabio: **alerta só daqui para frente** — o card alerta se ESTOURAR o prazo
depois de a regra passar a valer; quem já tinha estourado fica quieto para
sempre, e quem ainda estava dentro do prazo alerta ao completá-lo.

Isso se resolve em duas datas, **sem escrever marcador nenhum no passivo**:

```
o card estoura em:  entrouNaColuna + prazo
alerta se:          valeDesde <= entrouNaColuna + prazo <= agora
ou seja:            valeDesde - prazo <= entrouNaColuna <= agora - prazo
```

`KanbanAutomations.alertaValidoDesde` guarda o "valeDesde". **Coluna, e não uma
chave em `settings`**: o builder grava o `settings` INTEIRO a cada Salvar, e um
carimbo ali seria apagado na edição seguinte — a mesma razão pela qual a
execução recorrente não guarda "já rodou hoje". A migration carimba `now()` nas
106 existentes; nulo cai no `updatedAt` da automação, que sempre existe.

**A janela reinicia quando os GATILHOS mudam, e só eles.** Renomear a automação
ou trocar uma ação não silencia os alertas em curso; mudar o prazo sim, e é o
lado seguro — quem estava para estourar em cinco minutos continua estourando
depois de agora.

**A tela diz o tamanho do que não vai alertar** (`GET
/kanban-automations/prazo-count`): *"384 cards já passaram de 2h e NÃO vão
alertar; os 34 dentro do prazo alertam quando o completarem"*. Sem o número,
"só daqui para frente" é uma frase — e quem liga o alerta numa coluna cheia
espera ver alertas na hora.

### O card FECHADO conta — e foi nisso que o primeiro teste real caiu

A primeira versão filtrava `status IN ('open','pending')`, copiando o
retroativo e o recorrente. O primeiro teste em produção caiu exatamente aí: o
card movido para a coluna Suporte era de um atendimento `closed`, a consulta
nunca o via, e o alerta não saía — sem erro em lugar nenhum.

Medido em 2026-09-25, nas colunas de Kanban:

| status | cards na coluna | entraram em 7 dias |
|---|---|---|
| **closed** | **1.580 (49%)** | **434** |
| pending | 892 | 383 |
| open | 744 | 309 |

**Metade do quadro, e a metade que mais se move.** Não é anomalia: o lead
criado pela API (`/api/kanban/card`) e pela roleta **nasce `closed` de
propósito** — quem preencheu um formulário não está esperando resposta —, e um
negócio segue no funil muito depois de o atendimento ser encerrado. No Kanban,
um card fechado é um card.

O que torna isso seguro é a **janela**, não o status: só alerta quem estoura o
prazo depois de a regra valer, então os 1.580 parados há meses não disparam
nada. A contagem da tela (`prazo-count`) conta o mesmo universo — contando
diferente, ela prometeria um número que o job não cumpre.

**O retroativo continua excluindo fechados, e com razão**: lá não há janela, e
seriam 5.502 templates cobrados de uma vez só na IBTECH. O "Sem Interação"
também — ele fala da CONVERSA, e conversa encerrada não tem interação a
esperar; ele tampouco tem janela.

### O marcador passou a ser por ENTRADA na coluna

O `_kbauto_<id>` guardava a HORA da execução e reexecutava "se o ticket voltou
a ter atividade depois do marcador". Para tempo-na-coluna isso está errado:
qualquer mensagem do cliente faria o alerta sair de novo — num card parado numa
etapa, exatamente o que mais recebe mensagem.

Agora ele guarda **qual entrada foi alertada** (o `TicketTags.createdAt`). Card
que sai da coluna e volta ganha um carimbo novo e volta a poder alertar; card
parado alerta uma vez. O gatilho de inatividade mantém a régua antiga, que ali
continua certa.

### Mudar o cron NÃO substitui o job repetível do Bull

Achado no deploy desta mudança, e vale para **qualquer** cron deste projeto.

O `VerifyIdle` passou de `*/30` para `*/5` mantendo a mesma
`key: "verify-kanban-idle"`. Depois do deploy, o Redis tinha **os dois**:

```
VerifyIdle */30 * * * *      <- o antigo, vivo
VerifyIdle */5  * * * *      <- o novo
VerifyRecurring */5 * * * *
```

O Bull v3 identifica o job repetível por `name:jobId:endDate:tz:cron` — o
**cron faz parte da identidade**, e a `key` que o código passa **não entra
nela**. Mudar o cron cria outro; o antigo fica registrado para sempre, e o
serviço passa a rodar nas duas cadências.

Aqui era inofensivo (o serviço é idempotente pelo marcador), mas custa trabalho
em dobro e, pior, **o código passa a mentir**: quem lê `*/5` no `queues.ts`
conclui que roda de 5 em 5.

A remoção é pelo próprio Bull, com o cron ANTIGO:

```bash
docker exec $(docker ps -q -f name=crm-destaquese_backend) node -e '
const Bull = require("bull");
const q = new Bull("KanbanAutomationMonitor", process.env.REDIS_URI);
(async () => {
  console.log(await q.getRepeatableJobs());
  await q.removeRepeatable("VerifyIdle", { cron: "*/30 * * * *" });
  process.exit(0);
})();'
```

**Ao mudar qualquer cron, confira os repeatables depois do deploy** — eles não
aparecem em log nenhum, e a única forma de notar é perguntando ao Redis.

### O job passou de 30 para 5 minutos

Com meia hora entre passadas, um alerta de "15 minutos em Orçamento" chegaria
com até 30 min de atraso — e aí não é alerta, é relatório. É também por isso que
o prazo mínimo é **5 minutos**: abaixo disso o job não tem como ser pontual, e a
tela recusa com essa frase.

A passada ficou barata na mesma mudança: a consulta filtra a janela **no banco**
e devolve quase sempre zero linhas, em vez de trazer os 15.090 cards para dentro
do Node a cada rodada. Medido na produção, na coluna mais cheia: **1,96 ms**.

> Vale saber: `TicketTags` **não tem índice em `tagId`**, então cada automação
> de tempo custa um `Seq Scan` de ~33 mil linhas. Irrelevante neste tamanho (2
> ms), e é o primeiro lugar a olhar se um dia houver dezenas dessas automações.

### O alerta central, e a decisão que ele inverte

O `TicketAssignedAlert` é uma **faixa** no canto, e o componente documenta por
quê: quem recebe um aviso quase sempre está no meio de outra conversa, e um
diálogo central obriga a fechar antes de terminar a frase.

A decisão do Fabio em 2026-09-25 é que para **prazo estourado** o certo é o
contrário: um SLA vencido não pode depender de a pessoa estar olhando o canto da
tela naqueles 12 segundos. Então a faixa continua sendo o **padrão**, e a ação
"Avisar no painel" ganhou o interruptor `central`:

| | faixa (padrão) | diálogo (`central: true`) |
|---|---|---|
| onde | canto superior direito | meio da tela |
| sai sozinha | sim, em 12 s | **não** |
| Esc / clique fora | fecha | **não fecha** |

`disableBackdropClick` e `disableEscapeKeyDown` são o "exige fechar": sem eles,
os dois reflexos de quem está digitando fariam o alerta sumir sem ser lido — ou
seja, a faixa com passos a mais.

**A FILA é a mesma nos dois formatos.** Dois avisos empilhados são o defeito que
ela já existia para evitar, e ele fica pior no centro da tela.

**É escolha de quem configura a AÇÃO, não do gatilho.** Um aviso de entrada na
coluna pode ser tão urgente quanto um prazo estourado, e o contrário também — de
quebra, o alerta central passou a valer para as **5 automações `notify` que já
existiam**, todas com `on_enter`.

### Detalhes que não são preferência

- **O prazo vem de QUEM MEDIU.** Só o gatilho sabe qual prazo venceu, então ele
  viaja no `origem.prazo` até o aviso — é o que faz o alerta dizer "Card há 2
  horas em Orçamento" em vez de "Card entrou em Orçamento", que seria mentira:
  ele entrou faz horas.
- **`required: true` no include do ticket.** Sem ele o JOIN vira LEFT e a
  consulta devolve linha de card que não existe mais — a mesma armadilha já
  anotada no `AgenteTravadoPelaColunaService`, onde o LEFT devolvia o quadro
  inteiro.
- **Teto de 50 cards por automação, por rodada.** Com a janela o passivo não
  entra, então na prática uma rodada alcança um punhado; o teto é a rede para o
  dia em que alguém apagar a data. São popups na tela de uma pessoa, e uma leva
  de centenas não é aviso, é paralisia.
- **A raia "Em aberto" é pulada**: ela não tem linha em `TicketTags`, logo não
  há carimbo de entrada para medir.
- **Prazo inválido PULA a automação e deixa WARN**, em vez de cair num padrão:
  um "1" lido como um dia quando a pessoa quis um minuto dispararia o alerta no
  dia seguinte, e ninguém ligaria uma coisa à outra. A tela recusa antes, senão
  o erro apareceria num cron mudo — o mesmo defeito que o recorrente já teve.
- **O `RunIdle` não passava `automationId`, `tagId` nem `coluna`** ao executor.
  Corrigido de carona: sem os dois primeiros a execução não entra na gaveta — e
  é lá que se responde "por que este cliente recebeu isso?" —, e sem o terceiro
  o alerta não saberia o nome da coluna. Ninguém notou porque aquele caminho
  nunca rodou.
- **`central` só vale dito com todas as letras** (`=== true`): uma string
  "sim" vinda de um corpo escrito à mão não pode virar um diálogo que trava a
  tela.
- **A Tag vem no `findAll` das automações**, e não numa consulta por automação:
  o alerta escreve o NOME da coluna, e uma ida ao banco por automação a cada
  passada seria o custo multiplicado pelo job mais frequente.

Schema provado contra a produção em transação revertida antes do deploy: a
coluna criada e as **107 automações** carimbadas, e a janela medida na coluna
mais cheia do sistema ("Agendado", 85 cards, empresa 28) — **sem a janela, 85
alertas de uma vez; com a regra criada agora, ZERO**; e, simulando a regra
valendo há 6 horas, os **8** que estouraram nesse intervalo. Custo da consulta
real: 1,96 ms.

31 testes novos em `KanbanAutomationServices/__tests__/prazoDaColuna.spec.ts`
(14), `RunIdleAutomationsService.spec.ts` (12), mais 3 no
`ExecuteAutomationActionsService.notify.spec.ts` e 2 no
`TicketServices/__tests__/AvisarNoPainelService.spec.ts`.

---

## Lembrete do Kanban em cards, por atendente (2026-11-20)

O lembrete diário ("Atualize o Kanban", `helpers/lembreteDoKanban`, job `VerifyKanbanReminder`) tem dois modos por
empresa. O padrão segue sendo o **resumo por coluna** para todo mundo. Com `Settings.lembreteKanbanCards = enabled`
(interruptor em Configurações → Lembrete do Kanban) vale o **modo em cards**: cada pessoa recebe até 5 cards parados
DELA, com botões que movem o card sem ir ao quadro.

**Por quê (medido em 20/11, 78 empresas com o lembrete ligado desde 07/11):** movimentos de card por pessoas na hora
das 17h foram de 61/dia para 150 na 1ª semana e 85 na 2ª — o aviso por coluna perde força. Ele dá um número da empresa
inteira ("39 cards em Em aberto"), que não é tarefa de ninguém, e resolver exige ir arrastar.

- **Uma consulta por empresa, não por pessoa** (`LembreteDeCardsService`): a janela devolve os 5 mais antigos de cada
  dono e o total; o job emite o aviso pronto em `user-<id>`. Ninguém consulta o banco às 17h. Medido em produção: 9–13 ms.
- **A régua é a do resumo** (`filtroDosParados`, exportado): limiar, colunas ignoradas, fechamento e perda de fora. Só
  o "ainda negociando" (`snoozed` vigente) e o "não fazer nada" (`ignored`, `POST /kanban-reminder/ignore`) são
  exclusivos deste modo. O `ignored` vale enquanto o card estiver na coluna em que foi marcado (evento mais novo que o
  `TicketTags`); mudou de coluna e parou de novo, volta ao aviso.
- **Mover é a rota do quadro** (`PUT /kanban/tickets/:id/column`): conversão Meta/Google, O.S., comissão e automações da
  coluna rodam igual. Por isso "Fechou" pede confirmação, o botão mostra a coluna de destino (menu quando o funil tem
  mais de uma no papel — LordFix tem 2 de agendado e 2 de fechamento) e **não existe botão** quando o funil do card não
  tem coluna com aquele papel (`DestinosDoFunilService`: papel declarado, depois o nome, as mesmas expressões dos relatórios).
- **Card sem atendente** (só a IA atendeu) vai para os admins, que também veem a contagem por atendente.
- **Quem não tem card parado não recebe nada.** Falha na montagem cai no resumo de sempre.
- **Quem abre o painel depois do horário** recebe o aviso do dia nos DOIS modos (`GET /kanban-reminder/pending`,
  `AvisoPendenteDoLembreteService`): só depois do horário de hoje, só se ainda não viu, e nunca o texto genérico.
- **`KanbanReminderEvents`** (migration `20261120120000`): `shown`, `later`, `dismissed`, `opened_kanban`, `moved`
  (`POST /kanban-reminder/events`) e `snoozed` com `until` (`POST /kanban-reminder/snooze`, 3 dias). É o que responde
  "já viu hoje?" e o que permite medir o lembrete sem adivinhar pelo horário dos movimentos.
- **Ver antes de ligar:** `POST /kanban-reminder/simulate { email, cards: true }` (super-admin) manda o aviso em cards
  só para aquela pessoa; `simulado` não registra evento nem conta como "já viu".
- Tela: `components/TicketAssignedAlert/LembreteDeCards.js`. Testes: `lembreteDoKanbanCards.spec`,
  `LembreteDeCardsService.spec`, `AvisoPendenteDoLembreteService.spec`, `AvisarLembreteKanbanService.spec`.

Medir o efeito: `SELECT type, count(*) FROM "KanbanReminderEvents" WHERE "createdAt" >= now() - interval '7 days' GROUP BY 1`.

## Execuções de automação: o raio na coluna (2026-08-31)

Um raio no cabeçalho de cada coluna do Kanban que tem automação, com a dica
**"N automação(ões) neste passo"**. Clicando, abre a gaveta **"Execuções de
Automação"** daquela coluna: busca por nome ou número, filtros de automação,
status e período, e uma lista em que o chevron abre o que cada ação fez.

- Tabela `KanbanAutomationRuns`; model `models/KanbanAutomationRun.ts`.
- Escrita: `KanbanAutomationServices/RegistrarExecucaoService.ts`.
- Leitura: `ListAutomationRunsService` → `GET /kanban-automations/runs`.
- Tela: `components/AutomationRunsDrawer` e o raio no `CustomLaneHeader` do
  `pages/Kanban`.

### Não havia rastro NENHUM

O `ExecuteAutomationActionsService` só escrevia no log do container, e o log
some. Ficavam sem resposta justamente as perguntas caras — *"este lead já
recebeu o template de avaliação?"*, *"por que o cliente foi cutucado duas
vezes?"*, *"a automação da coluna Fechado ainda funciona?"* — e a única forma de
responder era um `docker service logs` com grep, por alguém com acesso à VPS.

Ideia trazida pelo Fabio a partir de outro CRM, com dois prints: o ícone no
cabeçalho da coluna e a gaveta.

### O status tem TRÊS valores, e o terceiro é o motivo do resto existir

| status | quando |
|---|---|
| `sucesso` | todas as ações deram certo |
| `falha` | nenhuma deu |
| **`parcial`** | **algumas sim, outras não** |

A fila de ações é best-effort: **uma que falha não interrompe as seguintes**.
Sem o `parcial`, uma automação de três passos em que o template não saiu mas o
card se moveu apareceria como sucesso — escondendo o defeito — ou como falha,
afirmando que nada aconteceu. As duas leituras mandam quem investiga para o
lugar errado, com confiança.

O chevron abre a lista de ações, que é onde o motivo está escrito: *"janela de
24h fechada"*, *"nenhum agente configurado nesta conexão"*.

### O que conta como falha, e não é só exceção

- **Ação que lança** → falha, com a mensagem cortada em 500 caracteres (um erro
  de rede pode trazer um HTML inteiro junto).
- **Ação que devolve "não fiz nada"** → falha, com o motivo. É o caso do
  `agent_pause` respondendo `despachado: false`; contar como sucesso faria a
  gaveta dizer que a pausa rodou.
- **Ação não implementada** (`creative`, `funnel`, `ai_agent`…) → falha, com
  *"ação ainda não implementada"*. Ela foi MONTADA por alguém e não fez nada;
  contar como OK diria "rodou" para um passo que nunca existiu.

### Uma linha por AUTOMAÇÃO, não por ação

O que se lê é "a automação X rodou neste card e eis o que cada passo dela fez".
As ações vão no `actions` (JSON), que é o que o chevron abre. Uma linha por ação
encheria a tabela e perderia o agrupamento que a tela mostra.

**Automação sem ação nenhuma não vira linha.** Uma automação salva pela metade
executaria "com sucesso" e encheria a gaveta de linhas que não dizem nada — o
que existe ali é configuração incompleta, e isso se vê no builder.

### Fotografia, e as FKs que a protegem

`automationName` e `columnName` são copiados no instante da execução — mesma
razão de `Tickets.closeReason` e de `TicketEvents`. Renomear a automação ou a
coluna amanhã não pode reescrever o que a tela já contou.

Por isso `automationId` e `tagId` são **SET NULL**, e `ticketId` é **CASCADE**:

| apagou | o que acontece |
|---|---|
| a automação | a linha FICA, com o nome copiado — é justamente quando alguém vai olhar |
| a coluna | idem |
| o ticket | a execução vai junto: sem card, ela não descreve mais nada |

Provado contra a produção em transação revertida antes do deploy: apagar a
automação 32 deixou `automationId` nulo e `automationName` = "Varejo", com a
linha intacta; apagar o ticket levou a execução junto.

### Detalhes que não são preferência

- **O `to` do período cai no FIM do dia.** Data sem hora é meia-noite, e "até
  hoje" descartaria tudo o que rodou hoje — o defeito clássico deste tipo de
  tela, e o mais fácil de não notar, porque ela fica só um pouco vazia.
- **O `status` é lista fechada** (`sucesso`/`falha`/`parcial`); valor de fora é
  ignorado, nunca repassado. Mesma régua dos status e das plataformas dos
  Relatórios.
- **A empresa vem do TOKEN, nunca da query.** Aceitar um `companyId` daí
  deixaria qualquer usuário logado ler o que as automações de outro cliente do
  CRM fizeram, com o nome dos contatos dele junto.
- **O include do contato só vira obrigatório quando há busca.** Sempre
  obrigatório, uma execução cujo ticket perdeu o contato sumiria da lista sem
  explicação.
- **JSON de ações corrompido vira lista vazia**, não derruba a listagem: o
  status já diz o essencial.
- **O raio só aparece onde HÁ automação.** Numa coluna sem nenhuma ele seria um
  botão que abre uma lista sempre vazia.
- **A contagem por coluna vem de UMA requisição** (`GET /kanban-automations`,
  27 linhas na base inteira), não de um campo a mais na resposta do quadro —
  que já carrega milhares de cards.
- **`automacoesPorColunaRef` é REF, não estado.** O `CustomLaneHeader` é criado
  uma vez (`useMemo` com `[]`) para o react-trello não remontar as colunas a
  cada render; lendo de um estado, ele fecharia sobre o valor da primeira
  renderização e o contador nunca mudaria. Mesma razão do `laneMetaRef`.
- **A página 1 SUBSTITUI a lista; as seguintes acrescentam.** Acumulando na 1,
  trocar de filtro empilharia o resultado antigo embaixo do novo.
- **O registro é gravado ANTES do `EmitTicketUpdate`**, e nunca lança: uma
  falha de socket não pode custar o registro do que acabou de acontecer.

### O registro começa no deploy

Não há como reconstruir execução que não foi gravada, e inventar linha a partir
do estado atual afirmaria uma hora que ninguém conhece — mesma régua da linha do
tempo do atendimento e do `Messages.origin` nulo. A gaveta diz isso quando está
vazia, em vez de deixar a tela parecer quebrada.

Volume medido antes de escrever: **1.383 trocas de coluna em 7 dias**, 932 delas
em empresas com automação ativa — ~130/dia entram numa coluna, e só parte tem
automação. A tabela cresce devagar; quando precisar de poda, a régua é
`createdAt`.

### O que ficou de fora

O print de referência tem um botão **"Só agendadas"**. Ele não foi
implementado, e não é esquecimento: **este CRM não tem execução agendada**. As
automações rodam na hora da entrada na coluna (ou pelo job de tempo); não existe
fila de execuções pendentes para filtrar. O `delay` de uma ação acontece dentro
da própria execução, com teto de 5 minutos.

21 testes em `KanbanAutomationServices/__tests__/RegistrarExecucaoService.spec.ts`
(6), `ListAutomationRunsService.spec.ts` (9) e
`ExecuteAutomationActionsService.registro.spec.ts` (6).

## Kanban — fechamento automático por valor (2026-08-05)

Lançar o valor de um negócio no card move o card sozinho para a **coluna de
fechamento**, escolhida por empresa no botão de configurações do pipeline
(ícone de ajustes, ao lado da busca). Vazio = desligado.

- Guardado em `Settings`, chave **`kanbanClosedTagId`** (id da tag kanban).
  Só admin salva — o `PUT /settings/:key` já exige admin, e o seletor fica
  desabilitado para os demais.
- Backend: `services/TicketServices/SetKanbanValueService.ts`, chamado pelo
  `PUT /kanban/tickets/:ticketId/value`. A resposta traz `movedToColumn` para
  a tela avisar; sem o aviso o card sumiria da coluna que o usuário está
  olhando, sem explicação.
- **Desde 2026-09-29 mover é ESCOLHA de quem lança** (caixa "Venda fechada",
  nasce desmarcada, no "+ Valor" do card e nos detalhes). Muitas lojas anotam o
  valor orçado antes de fechar, e o card indo sozinho para "Fechado" contava
  como venda (relatório, metas, comissão, Purchase) um negócio que não
  aconteceu. `moverParaFechamento: false` no `PUT .../value` não move; ausente
  move, para aba com bundle antigo não mudar de comportamento.
  **Desde 2026-11-05 a caixa aparece em TODO lançamento**, não só no
  primeiro: card com orçamento lançado antes (valor fora da coluna de
  fechamento) não tinha como fechar pelo valor (Empresa 1, Vitor, ticket
  209790). `moverParaFechamento: true` explícito vira `forcarFechamento`. A contagem de
  venda sempre foi valor > 0 **e** card na coluna de fechamento.
- **O gatilho é a transição de "sem valor" para "com valor"**, não qualquer
  gravação. Um card que a equipe moveu para outra coluna depois do fechamento
  (pós-venda, garantia) voltaria para "Fechado" a cada correção de digitação.
- **Trocar de coluna tem UMA implementação:**
  `services/TicketServices/SetTicketKanbanColumnService.ts`. A API externa
  (`MoveKanbanCardService`), o arrastar do card (via `SetTicketStageService`),
  a ação `move_column` das automações e o fechamento por valor passam por ela.
  Duas implementações divergiriam no que é silencioso — o card em duas colunas
  ao mesmo tempo. Ela **não** dispara automações: quem chama decide, porque a
  regra difere (a API externa dispara sempre; o fechamento por valor só quando
  o card muda de coluna de fato, senão repete a mensagem ao cliente).

  > **Isto foi mentira até 2026-09-02.** A ação `move_column` das automações
  > era uma cópia — apagava as outras tags e criava a de destino na mão. O
  > custo apareceu meses depois, quando o serviço ganhou um comportamento que a
  > cópia não tinha, e um card movido por automação parou de entrar na aba
  > Suporte sem erro nenhum. Ver a seção *Entrar na coluna Suporte devolve o
  > atendimento para a fila*. Ao ler "tem UMA implementação" aqui, vale
  > conferir com `grep -rn "TicketTag.create"` antes de confiar.
- Mover é **best-effort**: coluna apagada, ou falha ao mover, não desfaz a
  gravação do valor — só loga.

### Devolver a venda à Meta (Conversions API) — 2026-08-05

Card na coluna de fechamento **com valor** dispara um evento **Purchase** para
a Meta, amarrado ao anúncio que originou a conversa. Fecha o ciclo: a Meta
sabe o que gastou para gerar a conversa, mas só sabe que virou venda se
contarmos — e aí a campanha passa a mirar quem compra, não quem só conversa.

- `services/MetaAdsServices/SendTicketConversionService.ts` decide, e
  `metaConversionsApi.ts` fala com a Meta. Chamado por todos os caminhos que
  mexem na coluna (arrastar o card, lançar o valor, API externa) — ele
  **revalida tudo no banco**, então é idempotente e seguro de chamar de
  qualquer lugar. Nunca lança.
- **O token é o da integração de ANÚNCIOS** (`MetaCredentials`), não o do
  WhatsApp. A conta de anúncios vem primeiro (`MetaAdAccounts` da empresa),
  porque a credencial pode ser de outra empresa — é o caso da Destaque-se
  rodando anúncios para o cliente.
- O **dataset é da WABA**, não da conta de anúncios: `POST /{waba_id}/dataset`
  cria, e o id fica em `Whatsapps.metaDatasetId` como cache (é fixo por WABA).
- **Só envia com valor.** Purchase de R$ 0 estragaria o ROAS que a Meta
  calcula. Card arrastado para "Fechado" sem valor fica pendente e a conversão
  sai sozinha quando o valor for lançado.
- **A Meta não deduplica** eventos de Business Messaging — está na doc dela. A
  trava é nossa: `TicketReferrals.conversionSentAt` é gravado **antes** do
  envio (`UPDATE ... WHERE conversionSentAt IS NULL`, quem não marcar desiste)
  e **volta a nulo se o envio falhar**, para a próxima tentativa poder tentar.
- Sem `ctwaClid` não há o que atribuir: atendimento que não veio de anúncio
  nunca gera evento. Em produção, 34 dos 40 referrals têm o clid.
- `GET /kanban/tickets/:id/conversion` alimenta o modal do card ("Veio do
  anúncio" + "Conversão"). **O `ctwaClid` não sai por essa rota** — é o
  identificador do clique de uma pessoa real; a tela recebe só o booleano.

### Dois destinos possíveis, e o próprio vem primeiro (2026-08-05)

O botão **Conversões** na tela de Anúncios guarda `dataset (pixel) + token` do
Gerenciador de Eventos, por empresa (`MetaConversionConfigs`, um por empresa).
Havendo destino próprio ativo, é ele que recebe os eventos; sem ele, vale o
caminho oficial (dataset criado na WABA + token da integração de Anúncios).

**Por que o atalho existe:** o token do Gerenciador de Eventos escreve no
dataset **sem App Review**. Medido em 2026-08-05 num token real: escopo
`read_ads_dataset_quality` com `granular_scopes` amarrado ao dataset, e mesmo
assim `POST /{dataset}/events` respondeu _"param data must be non-empty"_ — ou
seja, a credencial passou e só o corpo estava vazio. É esse mesmo truque que o
botão **Testar** usa para validar sem gravar evento nenhum: erro de payload =
credencial boa; erro #200/#10/#190 = credencial ruim.

**O que continua em aberto:** a doc da Meta manda criar o dataset na WABA, e
não confirma que um dataset de pixel de site atribua o `ctwa_clid` ao anúncio.
Aceitar o evento (`events_received: 1`) não é o mesmo que atribuir. Se as
conversões não aparecerem na campanha, o dataset é o suspeito — não o código.

**Token em tabela própria, nunca em `Settings`:** `GET /settings` devolve tudo
para qualquer usuário logado, e esse token dá o direito de gravar eventos
falsos no dataset de anúncios da empresa — evento falso não se apaga, já
entrou na otimização. Ele também nunca volta pela API: a tela recebe só
`hasToken`, e salvar sem preencher o campo mantém o guardado.

`lastEventAt`/`lastError` na tabela existem para a tela responder "está
funcionando?" sem ninguém abrir log de container.

### Cada cliente tem o próprio Business Manager (2026-08-05)

Medido pela Graph API: as WABAs pertencem ao BM **do cliente**, não ao da
Destaque-se — Ótica Ipês, Referencia Cell, Smart2026 e Alex Cell têm cada uma
o seu; só a "Fábio Destaque-se Empresa" está no `BM 01 - Destaque-se`
(`111679751760492`), que é onde vive o app **"Coex Destaque-se"**
(`1353333190047603`).

Consequência: **um token gerado no BM da Destaque-se só enxerga a WABA dela**.
Para os clientes, ou eles autorizam pelo popup (Login para Empresas, o caminho
que escala), ou compartilham conta de anúncios + WABA como parceiros do BM 01.
Nenhum cliente precisa criar app: o app é sempre o da Destaque-se.

"Preciso criar um app" ao gerar token de usuário de sistema **não** significa
que falta app — significa que você está num BM que não tem o app vinculado.

### O aviso de permissão está na tela, não no log (2026-08-05)

`MetaCredentials.scopes` guarda o que o `debug_token` respondeu, e
`diagnosticarConversao` compara com o necessário. A tela de Anúncios ganhou a
coluna **Conversões** (Ativas / Faltam permissões / Não verificado) e o modal
avisa na hora de conectar.

Sem isso, um token sem `whatsapp_business_manage_events` conecta, lista contas
e parece certo — a falha só apareceria no primeiro fechamento, semanas depois
e longe de quem autorizou. **Sem lista de escopos não afirmamos que está tudo
certo** (`known: false` → "Não verificado"): prometer o que não se sabe é pior
do que admitir a dúvida. Relistar as contas de uma credencial atualiza os
escopos — é assim que uma permissão recém-aprovada aparece sem reconectar.

**Falta na Meta para funcionar** (o código já está pronto e loga o motivo
exato quando falha):

1. Conectar a **integração de Anúncios** no CRM — `MetaCredentials` está
   vazia em produção, então hoje nada é enviado.
2. A configuração de login **de Anúncios** precisa pedir também
   `whatsapp_business_management` e `whatsapp_business_manage_events`. O token
   do WhatsApp em produção tem a primeira mas **não a segunda** (conferido por
   `debug_token` em 2026-08-05).
   **Mexa na configuração de Anúncios, nunca na do WhatsApp** — a do WhatsApp
   está amarrada ao `whatsapp_business_app_onboarding` e derruba a
   Coexistência, como já está avisado mais acima.

---

## Conversões Meta: vários pixels, "Disparar conversão" e logs (2026-10-14)

Pedido do Fabio a partir de prints de outro CRM (pasta `integração Meta` na área
de trabalho): tela **Conversões Meta** com Pixels / Eventos / Logs e a ação
**"Disparar Conversão"** na automação da coluna. O que existia aqui era um
destino por empresa e o Purchase/LeadSubmitted automáticos.

- Ação: `case "meta_event"` do `ExecuteAutomationActionsService` →
  `MetaAdsServices/DispararEventoMetaService`. Campos: `eventName`, `configIds`
  (pixels), `value`, `currency`.
- Tabelas: `MetaConversionConfigs.name` e **sem** índice único por empresa
  (migration `20261014150000`); nova `MetaConversionLogs` (venda, agendamento,
  automação, teste; `status` enviado/falhou + motivo; nome e dataset do destino
  COPIADOS; FKs SET NULL para o log sobreviver ao ticket e ao pixel apagados).
- Rotas: `/meta-ads/conversion-configs` (GET lista, POST cria, PUT/DELETE
  `/:id`, `/test`, `/:id/test`) e `GET /meta-ads/conversion-logs`. **As rotas
  antigas sem id continuam** e operam no primeiro pixel (bundle em cache).
- Tela: `components/MetaConversionConfigModal` virou lista de pixels + aba **Logs
  de eventos**; a ação aparece no `AutomationBuilderModal` ("Disparar conversão
  (Meta)").

### Regras que não são preferência

- **Só `Purchase` e `LeadSubmitted` são os nomes documentados** para Business
  Messaging (conferido na doc da Meta). O "Lead" do pixel de site é recusado
  nesse canal. Outros nomes podem ser digitados; a Meta decide.
- **Só lead de anúncio de WhatsApp**: sem `ctwa_clid` (e dentro de 7 dias do
  clique) a ação FALHA com o motivo, e a gaveta de execuções a mostra como
  falha — "rodou" esconderia que nada foi enviado.
- **A Meta não deduplica**: a trava é o log. `(ticket, destino, evento,
  automação)` com `status = enviado` não sai de novo; card que sai e volta à
  coluna não repete.
- **Sem pixel escolhido = o primeiro ativo.** O envio automático de venda e
  agendamento continua usando o primeiro ativo (menor id), como sempre.
- **O `companyId` entra na BUSCA dos pixels**: id solto não usa o de outra empresa.
- `Purchase` sem valor é recusado (valor da ação > valor do card).
- O registrador (`RegistrarConversaoMetaService`) nunca lança: um erro ao anotar
  não pode liberar a trava e mandar o evento duas vezes.
- Os specs `SendTicket*ConversionService` passaram a mockar o registrador: o
  import arrasta models do Sequelize.

### Estado em produção (medido em 2026-10-14) — NADA foi devolvido ainda

| | |
|---|---|
| Referrals com `ctwaClid` | milhares (empresa 9: 1.713) |
| **Conversões enviadas** (`conversionSentAt`) | **0 em todas** |
| Google Ads: credenciais / `gclid` gravado | **0 / 0** (0 de 7.973 origens Google) |
| Vendas elegíveis (valor + coluna de fechamento + clique) | só empresa 1: 5 |
| `Whatsapps.metaDatasetId` | nulo nas 70 conexões oficiais |

**A Empresa 1 apontava para o dataset ERRADO, e o `2804132` foi confirmado
(2026-10-15).** `1795077248031420` se chama "Oticas Ipes", é do BM 01 - Ótica
Ipês e nunca recebeu evento. A "Eder - Ótica Ipês" usa o mesmo, e para ela está
certo. O `lastError` gravado na Empresa 1 dizia com todas as letras: *"Não há
uma conta do WhatsApp Business vinculada a este conjunto de dados... Crie ou
recupere o conjunto de dados correto fazendo POST para /dataset na identificação
da sua conta do WhatsApp Business"*. **Pixel de site não serve para Business
Messaging**, por mais que o token escreva nele: o dataset tem de ser o do WABA.

#### O dataset do WABA existe desde 2026-10-15, e o token da CONEXÃO basta

`POST /1970131650527131/dataset` (o WABA da "Fabio Destaque-se", conexão 36)
com o **`officialAccessToken` da própria conexão** respondeu
`{"id":"1798767074354213"}`, e `POST /1798767074354213/events` com `data=[]`
devolveu *"param data must be non-empty"* — a credencial passa. Ou seja: **não
foi preciso a integração de Anúncios nem o escopo
`whatsapp_business_manage_events`**, que a seção de 2026-08-05 dava como
pré-requisito; o token de usuário de sistema da conexão já cria e escreve no
dataset do WABA. `MetaCredentials` continua vazia e não faz falta para isto.

O que foi gravado, com o retrato anterior em
`/root/backups/meta-conversion-configs-antes-20261015-122306.csv`:

| | |
|---|---|
| `MetaConversionConfigs` id 1 (Empresa 1) | `datasetId` = `1798767074354213`, `accessToken` = o da conexão 36, nome "WhatsApp (dataset do WABA)", `lastError` limpo |
| `Whatsapps.metaDatasetId` da conexão 36 | `1798767074354213` (o cache do caminho oficial) |

O pixel `9407918652606663` que o Fabio criou no mesmo dia **não entrou** (ver a seção logo abaixo): nem a
MCP da Meta nem o token da conexão o enxergam (`Missing Permission`), e sem o
WABA vinculado ele cairia no mesmo `2804132`. A MCP também não lista o
`1798767074354213` — dataset de WABA não aparece como pixel de conta de
anúncios; procure-o no Gerenciador de Eventos do BM dono do WABA.

**Falta**: rodar o "Testar" da tela com o **código de teste** do Gerenciador de
Eventos do dataset `1798767074354213` (sem ele só se prova a credencial — a mesma
checagem passava quando o envio real já falhava) e esperar a primeira venda
real (valor + coluna de fechamento + clique) da Empresa 1 para ver o log sair
como `enviado`. As 5 vendas elegíveis antigas só saem se forem tocadas (card
movido ou valor corrigido). Nunca mande evento real para testar: ele entra na
otimização e não se apaga. As outras empresas continuam sem dataset: o caminho
oficial cria o delas sozinho na primeira conversão, desde que o
`SendTicketConversionService` ache um token — hoje ele exige `MetaCredentials`
ou um `MetaConversionConfigs`; vale fazer o token da conexão virar o padrão ali.

#### O pixel das campanhas não recebe venda do WhatsApp (2026-10-15)

O Fabio quis usar o pixel `9407918652606663`, o que as campanhas usam, com um
token de Conversions API gerado no Gerenciador de Eventos. O token escreve nele
(`data=[]` responde "param data must be non-empty"), mas uma venda de WhatsApp
com clique real volta **`2804132`**: o pixel não tem WABA vinculado. A config da
Empresa 1 **não foi trocada**.

- **Não há como vincular o WABA a um pixel que já existe.** Nas Configurações do
  negócio, a tela do conjunto de dados só oferece **contas de anúncios** — nem no
  pixel, nem no `1798767074354213`, aparece WhatsApp. O vínculo do WABA existe só
  pela API (`GET /{waba}/dataset` devolve `1798767074354213`).
- **Desvincular também não dá pela API**: `DELETE /{waba}/dataset` e
  `DELETE /{dataset}` respondem "Unsupported delete request".
- **O caminho é o contrário**: a conta de anúncios foi conectada ao
  `1798767074354213` (feito pelo Fabio no painel, não conferido por API — o token
  da conexão leva `Missing Permission` em `shared_accounts`). As campanhas de
  mensagem para o WhatsApp otimizam por ele; o pixel do site segue para o site.

**`test_event_code` inventado NÃO protege.** Com um código que não bate com uma
sessão aberta em Eventos de Teste, a Meta responde `events_received: 1` e
processa o evento como **real**. Foi assim que entrou **1 Purchase de R$ 1** no
`1798767074354213`, com um clique real da Empresa 1 — não se apaga. O mesmo envio
provou que esse dataset aceita a venda do WhatsApp. Teste só com o código copiado
da aba Eventos de Teste, com a sessão aberta.

**"Arrastei para Fechado e não enviou"** quase sempre é o lead que não veio de
anúncio. O log diz o motivo, uma linha por card:

```
[meta-capi] ticket 148012 fechou mas a conversão não saiu: atendimento não veio de anúncio (sem ctwa_clid)
```

(Era o contato de teste do Fabio.) Outros motivos que aparecem ali: "sem valor
lançado" e "clique no anúncio tem mais de 7 dias".

## Kanban — o anúncio de origem no card (2026-08-19)

Lead que veio de anúncio mostra **de qual**, numa linha entre o responsável e
as etiquetas. Antes a origem só existia no modal de detalhes, um card por vez —
não dava para olhar a coluna e ver de onde veio a fila.

Ligável em **"Anúncio de origem"**, no botão de configurações do pipeline
(`kanbanCardFields`, chave `ad`). **Nasce ligado:** só 735 atendimentos na base
inteira vieram de anúncio, então a linha aparece em pouquíssimos cards — e é
justamente neles que ela responde a pergunta. Desligada por padrão, ninguém
descobriria que existe.

### O `headline` NÃO serve para nomear o anúncio

Foi o primeiro caminho óbvio, e é errado. Ele é o rótulo do **botão** do
anúncio. Medido na produção antes de escrever, nos 735 referrals:

| | |
|---|---|
| Referrals | 735, em 8 empresas |
| Anúncios distintos (`sourceId`) | 36 |
| **`headline` "Saiba Mais!" na IBTECH** | **229 de 296** |

O card diria "Saiba Mais!" em 77% dos leads vindos de anúncio — o mesmo que não
dizer nada. Quem separa um anúncio do outro é a **primeira linha do `body`**.
Nas 8 empresas com referral ela distingue mais anúncios que o headline em 5 e
empata nas outras 3; nunca distingue menos. O que os cards escrevem de verdade:

```
IBTECH     ECONOMIZE  NO REPARO DO SEU APARELHO AQUI NA IBTECH!   106 cards
           VOCÊ NÃO PRECISA ESPERAR QUE SEU NOTEBOOK QUEBRE!!      79
           VOCÊ NÃO PRECISA FICAR COM A SUA JBL QUEBRADA!          59
MacPhone   Substituição do LCD Macbook Air 13" M4 A3240             8
```

`helpers/resumoDoAnuncio.ts` (7 testes) é a regra: primeira linha não vazia do
corpo → `headline` → `null`. **Null e não "Anúncio"**: quem monta a tela decide
o que escrever quando não há texto, e uma frase cravada ali apareceria em
português dentro de qualquer idioma.

### O corpo vai RESUMIDO, e por um motivo medido

O `body` cru tem **529 caracteres em média e 1.060 no pior caso**, e o Kanban
**não pagina** — são 6.522 cards de uma vez na IBTECH. Mandar o corpo dos 296
referrals somaria ~157 KB a um payload que já tem ~1,8 MB; a primeira linha
custa ~16 KB, dez vezes menos, e é tudo que cabe num card.

O corpo completo continua saindo em `GET /kanban/tickets/:id/conversion`, que é
por ticket e só é chamado quando alguém abre os detalhes. Essa rota ganhou
`resumo`, `body`, `sourceUrl` e `mediaType` na mesma leva.

### Consulta separada, nunca um `include`

O referral entra no payload pelo mesmo caminho do próximo agendamento e dos
campos personalizados: um `findAll` por `ticketIds` e `setDataValue`. Um
`include` traria a linha inteira por ticket, e o que o card usa é uma frase —
assim dá para escolher coluna a coluna e resumir **antes** de mandar. Também
mantém o `findAll` principal, que já carrega o `belongsToMany` de etiquetas,
fora da armadilha de paginação documentada nos Relatórios.

**O `ctwaClid` NÃO sai daqui.** É o identificador do clique de uma pessoa real;
a rota de conversão já o mantém fora da resposta de propósito, e um payload com
6.522 cards é o último lugar onde ele deveria estar. `sourceUrl` e `body`
também ficam de fora da listagem — o card não abre o anúncio nem mostra o texto
completo, e campo que ninguém lê é peso.

### O limite, que é do dado e não da tela

**O texto não identifica o anúncio unicamente.** Na IBTECH, "ECONOMIZE NO
REPARO..." cobre **5 `sourceId` diferentes** — variações da mesma campanha.
Quem identifica é o `sourceId`, que vai no tooltip e no modal, mas é um número
que ninguém reconhece.

Mostrar o **nome real** do anúncio exigiria resolvê-lo na API da Meta, e hoje
não dá: `MetaAdAccounts` está vazia em produção, a integração de Anúncios não
está conectada. É o mesmo bloqueio já anotado na seção das conversões.

O texto traz emoji porque é a propaganda escrita pelo cliente. A regra de
"nenhum emoji" vale para a interface — ícone, rótulo, menu —, não para conteúdo
de terceiro, como já vale para o corpo de uma mensagem.

> Em 2026-08-19, ainda no mesmo dia, este chip virou o **lugar comum da origem
> do lead**: `origemDoCard` (em `helpers/origemDoLead.js`, que era
> `anuncioDoLead.js`) devolve o anúncio da Meta quando existe e, na falta dele,
> a origem derivada do `wa.me` — ver a seção logo abaixo. O `cardFields.ad` e o
> ícone continuam os mesmos.

---

## Kanban — enviar o lead para um público da Meta (2026-08-27)

Ação **"Enviar para público da Meta"** nas automações do Kanban: o card entra
na coluna, e o contato daquele atendimento vai para um público personalizado da
conta de anúncios, para remarketing. Por ser ação de COLUNA e não da roleta,
serve para o lead do QR do balcão e para qualquer outro.

- Regra pura: `helpers/publicoDaMeta.ts`.
- Cliente HTTP: `services/MetaAdsServices/metaAudiencesApi.ts`.
- Serviço: `EnviarContatoParaPublicoService.ts`, chamado pelo `case
  "meta_audience"` do `ExecuteAutomationActionsService`.
- Seletor: `GET /meta-ads/custom-audiences`.

### O dado NUNCA sai em claro

Telefone, e-mail e nome vão em **SHA-256 hexadecimal minúsculo**, como os
Termos de Públicos Personalizados exigem. Isso não é detalhe de implementação:
mandar cru **FUNCIONA** — a API aceita — e a violação só apareceria numa
auditoria. Há teste que falha se qualquer valor original aparecer no payload.

### A normalização precisa ser IDÊNTICA à da Meta

Ela normaliza a base dela com estas mesmas regras. Divergir não dá erro: dá um
público **VAZIO**, sem nada para explicar.

| Campo | Regra |
|---|---|
| telefone | só dígitos, com DDI, sem `+` e sem zero à esquerda; menos de 10 dígitos é descartado |
| e-mail | aparado e minúsculo |
| nome | minúsculo, sem pontuação, **com o acento preservado** |
| país | ISO de 2 letras, minúsculo (`br`) |

**O acento FICA.** A doc pede minúsculas sem pontuação com os especiais em
UTF-8 — ela não manda remover acento, e tirar de um lado só é justamente o que
quebra o casamento. "José" continua "josé".

**Campo ausente vai como string VAZIA, nunca hasheado.** O hash de `""` é a
constante `e3b0c442…`, igual para todo mundo: mandá-lo faria milhares de leads
dividirem o mesmo "e-mail", e a Meta trataria isso como dado de verdade.

O lead só entra com telefone **ou** e-mail. Nome sozinho não identifica
ninguém e casaria com a pessoa errada.

### Três decisões mais

- **O CRM não cria público.** Escolhe-se um dos que já existem na conta; criar
  por aqui espalharia públicos órfãos numa conta que é do marketing.
- **Nunca lança.** Roda junto de mandar template e mover card: um erro ao
  alimentar um público de remarketing não pode derrubar o resto da automação
  nem o movimento do card.
- **A rota de listagem nunca dá 500** — devolve `{publicos, motivo}`. "Conecte
  a integração", "falta `ads_management`" e "a conta não aceitou os Termos de
  Públicos Personalizados" pedem ações diferentes, e um seletor vazio não
  distingue nenhuma. A conta VINCULADA vem antes da credencial da empresa, a
  mesma ordem do `SendTicketConversionService` — a credencial pode ser de outra
  empresa (a Destaque-se rodando anúncios para o cliente).

### Provado contra a Graph API de verdade (2026-08-27)

Público de teste criado na conta **CA 01 - Destaque-se**
(`act_341805481172653`), um contato enviado pelo caminho real do CRM, e o
público apagado em seguida. A Meta respondeu:

```json
{"num_received":1,"num_invalid_entries":0}
```

**O zero é a prova.** Hash mal normalizado não dá erro: entra em
`num_invalid_entries` e o público fica vazio sem ninguém saber por quê.

Estado da conta no dia, para não procurar no lugar errado depois:
`ads_management` concedido, `custom_audience_tos: 1` (os Termos aceitos — é a
trava que normalmente barra), 40 públicos visíveis.

### O que vigiar

- **Público abaixo de ~100 pessoas a Meta praticamente não entrega.** Foi por
  isso que a decisão (do Fabio, 2026-08-27) foi **um público por empresa**, e
  não um por campanha: uma roleta de balcão gera dezenas de leads, e fragmentar
  deixaria todos pequenos demais para usar.
- **O consentimento da origem tem de cobrir isto.** O texto da roleta foi
  reescrito no mesmo dia — ver a seção dela. Origem nova que passe a alimentar
  público precisa da mesma revisão.
- Contato do **Instagram** cai aqui com um IGSID de 17 dígitos no lugar do
  telefone: passa no comprimento mínimo e vira um hash que não casa com
  ninguém. Não faz mal, mas também não conta como lead alcançado.

20 testes em `helpers/__tests__/publicoDaMeta.spec.ts` (12) e
`MetaAdsServices/__tests__/EnviarContatoParaPublicoService.spec.ts` (8).

---

## Origem do lead fora da Meta: a frase que vem no wa.me (2026-08-19)

Tela **Origem dos leads** (`/lead-origins`, Administração, só admin). O CRM
**sugere** as frases que parecem marcação de campanha e o admin **confirma**;
confirmar faz a origem aparecer no card do Kanban e no modal de detalhes.

### O problema: só a Meta conta de onde o lead veio

A Meta entrega o `referral` **dentro do webhook da mensagem** — vem de graça e é
confiável. Google, TikTok e o site do cliente não têm nada disso: a conversa
chega como mensagem comum, indistinguível de quem digitou o número na mão.

### O mecanismo já existia em produção — desde fevereiro

Isto é o achado que mudou o desenho. A landing page do cliente **já** monta o
link como `wa.me/55...?text=Olá, vim do Google...`; o WhatsApp abre a conversa
com o texto pronto e a pessoa aperta enviar. Até 2026-08-19 o CRM ignorava.

Medido nesse dia, agrupando a **1ª mensagem recebida de cada atendimento**:

| Empresa | Contatos (30 dias, ao vivo) | Frase |
|---|---|---|
| 15 | 248 | `Olá! Vi o anúncio e quero mais informações, por favor.` |
| 13 | 129 | `Preciso de reparos no meu aparelho!` |
| 9 | 63 | `Olá, gostaria de um atendimento especializado!` |
| 12 | 61 | `Olá, tenho interesse em realizar um orçamento gratuito!` |
| 7 | 27 | `🔴Olá, vim da "jacellguaruja.com.br"…` |
| 6 | 28 | `Olá! Tenho interesse na vaga de vendedor(a)…` |

São **7 empresas**. Na 9 sozinha, 1.604 atendimentos desde 24/02, e **1.572
(98%) com o marcador na primeira mensagem**.

### Por que as frases são DERIVADAS, e não uma lista escrita à mão

Decisão do Fabio em 2026-08-19, e a medição a confirma: as maiores frases
**não contêm "vim do" nem "anúncio"**. Uma busca por "vim do" — a primeira que
se faz — acharia 1.604 atendimentos na empresa 9 e **perderia os 889** de
"Olá, gostaria de um atendimento especializado!". Lista escrita à mão nasce
incompleta, e ninguém descobre o que ficou de fora.

`SugerirMarcadoresService` agrupa a 1ª mensagem recebida de cada atendimento e
devolve as frases repetidas. **Nada disso vira linha no banco** — só a decisão
de uma pessoa cria linha.

### Os dois limiares saíram de um vão MEDIDO

`helpers/marcadorDeOrigem.ts`: **≥ 25 caracteres** e **≥ 5 contatos distintos**.

Agrupando por corpo exato na empresa 9: **abaixo de 20 caracteres são dezenas
de grupos por tamanho** ("oi", "bom dia", "ola", "boa tarde"); **a partir de 33
é sempre um grupo só por tamanho** — a assinatura de texto de máquina. 25 cai
dentro do vão, com folga dos dois lados.

**Contatos distintos, não mensagens:** uma pessoa insistindo dez vezes na mesma
frase é uma pessoa, não campanha.

### A frase já distingue a CAMPANHA

Não é um marcador só. Cada landing tem a sua, e isso vem de graça — na empresa
9: `...especializado ibtech` (992), `...especializado!` (356),
`...para Conserto carcaça de notebook` (45), `vim do **seu site**...` (102).

Por isso a normalização **não mexe em pontuação nem em palavra final**: só
minúsculas, acento e espaço (`semAcento`, o mesmo helper da busca de estoque —
uma segunda régua divergiria só nos caracteres em que as duas discordassem).
Juntar `...especializado!` com `...especializado ibtech` destruiria a única
distinção de campanha que este caminho oferece. Quem decide que duas frases são
a mesma campanha é a pessoa, dando às duas o mesmo nome de campanha.

### Confirmar mexe no PASSADO — e isto é o oposto do referral da Meta

O referral chega uma vez e some: o que não for gravado no instante do webhook
está perdido. O marcador **está no `Messages`, já gravado**. Confirmar uma frase
atribui origem a tudo que chegou com ela desde sempre.

Medido: a varredura das 446 mil mensagens da empresa 9 leva **882 ms** e
encontra **982 atendimentos** para uma frase. Cabe numa requisição, então a tela
informa o número de verdade em vez de "salvo com sucesso" — um "pronto!" depois
de reclassificar mil atendimentos esconderia o tamanho do que aconteceu.

### Tabela nova, e `TicketReferrals` fica intocada

`TicketOrigins` (uma por ticket) + `LeadOriginRules` (a decisão). **Não** é uma
coluna a mais no referral da Meta, por dois motivos:

1. `TicketReferrals` alimenta o `SendTicketConversionService`, e a trava contra
   Purchase duplicado mora lá (`conversionSentAt` gravado ANTES do envio,
   revertido na falha). A Meta não deduplica evento de Business Messaging:
   evento falso não se apaga, já entrou na otimização. Acomodar Google ali
   trocaria uma migration por risco de conversão duplicada em produção.
2. `SaveTicketReferralService` desiste se o ticket já tem linha. Uma origem de
   texto gravada primeiro **bloquearia** o referral da Meta que chegasse depois.

**Precedência: o referral da Meta vence**, e ela é resolvida **no servidor** —
no `ListTicketsServiceKanban` e na rota de conversão. Se cada tela escolhesse,
um dia discordariam. O card recebe um campo só (`origemDoCard`, no frontend, só
escreve).

### Detalhes que não são preferência

- **`AplicarOrigemAoTicketService` é o único escritor**, e recebe uma LISTA: a
  mensagem que acabou de chegar (um ticket) e o backfill (centenas) são o mesmo
  trabalho em escalas diferentes. Com duas implementações, uma copiaria o nome
  da campanha e a outra faria join — a divergência apareceria como "a origem do
  card não bate com o relatório".
- **`ignoreDuplicates`, não ler-comparar-gravar.** A trava é o índice único em
  `ticketId`; duas mensagens do mesmo cliente chegando juntas passariam as duas
  pela comparação. Mesma razão do `UPDATE ... WHERE stock >= :qtd`.
- **A origem é uma FOTOGRAFIA da regra.** `plataforma`, `campanha` e `marcador`
  são copiados, não lidos por join. Renomear a campanha amanhã não reescreve o
  passado, e apagar a regra não apaga a origem (a FK é `SET NULL`).
- **A ordem dos filtros é o desenho:** comprimento em memória → casamento em
  memória (cache de 60s por empresa) → só então uma escrita. Invertendo, cada
  uma das centenas de milhares de mensagens recebidas custaria uma consulta.
- **O gancho fica nos webhooks de entrada** (`official`, `uazapi`, `hub`,
  `iasolution`, `instagram`), o mesmo padrão do `deveAplicarAck`. **Não** no
  `CreateMessageService`: ele também grava mensagem enviada e é o caminho do
  histórico importado da Coexistência — 180 dias de conversa antiga passariam
  pelo detector.
- **Status "ignorada" existe para a frase não voltar.** Sem ele, uma recusa
  voltaria ao topo das sugestões toda vez que alguém abrisse a tela. Ela **não**
  atribui origem: o cache só carrega as confirmadas.
- **As ignoradas ficam à vista na tela**, e não escondidas — senão uma frase
  recusada por engano some para sempre.
- **Excluir a regra apaga a origem junto**, e a tela avisa quantos atendimentos
  perdem a marcação. Quem quer parar de atribuir sem a frase reaparecer usa
  "Ignorar".
- **Casamento é da frase INTEIRA**, nunca prefixo ou "contém": as duas campanhas
  do Google da empresa 9 começam iguais, e casar por prefixo atribuiria a
  campanha errada a 992 atendimentos.
- **Regex frouxo não serve.** Uma busca por `%vim do %` pega
  `"Vim pelo Anísio exame de grasa"` e `"Vim pelo Facebook"` — gente escrevendo
  naturalmente. Se aquilo virasse campanha, o relatório contaria cliente como
  anúncio.
- **As sugestões olham só mensagem AO VIVO.** O histórico importado do CRM
  antigo traz o referral da Meta escrito dentro do corpo
  (`Url: https://fb.me/... | title: ...`), um texto diferente por anúncio —
  dezenas de grupos que já têm caminho próprio e vivo. O **backfill**, esse,
  varre tudo: a conversa veio do CRM antigo, mas o lead veio do mesmo anúncio.

### A marca d'água invisível: 611 frases iguais viravam 611, e a tela dava erro (2026-09-11)

A aba **Origem dos leads** da CB CONECT (empresa 25) respondia erro. Não era
volume — a empresa tem 56 mil mensagens, a IBTECH tem 484 mil e abre em
0,3 s. O `EXPLAIN` mostrou onde ia o tempo: ler as mensagens, **138 ms**;
**ordenar 1.351 linhas pela expressão do marcador, 103 s**. A consulta de
sugestões estourava o timeout de 30 s do Sequelize.

A causa está no conteúdo, não no tamanho. A landing page dessa loja manda
`Olá, vim do Google! Preciso de reparo em meu celular. Pode me ajudar?` com
uma **marca d'água escondida no meio da palavra "reparo"**: ~260 caracteres
de largura zero — U+200B, U+200C, U+2060, U+FEFF — codificando um id em bits
(U+200C = 1, U+200B = 0, U+2060 separa), diferente a cada clique.

| | |
|---|---|
| Mensagens com esses caracteres, empresa 25 | **641** (166 mil ocorrências) |
| Nas outras empresas | 41 na 9, 37 na 8, o resto abaixo de 10 |
| Ordenar as 641 em `en_US.utf8` | **104 s** |
| Ordenar as outras 26 mil da empresa | 50 ms |
| As mesmas 26 mil em `COLLATE "C"` | 0,24 s |

O `strcoll` do glibc degenera com strings feitas de caracteres que ele
considera ignoráveis — não é o Postgres, é a collation do banco.

**E era o mesmo defeito que a memória já anotava como "caracteres invisíveis
que impedem o agrupamento":** 611 mensagens de 604 contatos viravam 611
marcadores diferentes, nenhum alcançando os 5 contatos da sugestão. **A
campanha do Google dessa loja nunca pôde ser confirmada** — quatro meses de
lead pago contado como orgânico.

#### Uma correção para os dois, e ela mora no helper

`removerInvisiveis` em `helpers/marcadorDeOrigem`, aplicado nas DUAS formas da
normalização — `normalizarMarcador` (JS, o caminho ao vivo) e
`expressaoDoMarcador` (SQL, sugestão e backfill). A família inteira, não só os
quatro medidos: U+00AD, U+200B–200F, U+2060–2064, U+FEFF.

- **Saem PRIMEIRO**, antes do código de clique: um `[g...]` recheado deles
  não seria reconhecido, e a fatia 2 quebraria de novo por outra porta.
- **O U+200D entra na lista** embora componha alguns emoji (👨‍👩‍👧). O
  marcador é chave de comparação; o que a tela mostra é o corpo cru.
- **`\u` com duas barras no padrão SQL** — a mesma armadilha do `'\s+'` da
  seção abaixo. Tem teste que afirma as duas barras na string que chega ao
  driver.

`SugerirMarcadoresService` ganhou `COLLATE "C"` na chave do agrupamento, como
rede para o próximo caractere que a lista não conhece. Muda só a ordem
interna, nunca quem cai no mesmo grupo — a collation do banco é
determinística, e igualdade ali já é byte a byte — e o resultado é ordenado
por `contatos`.

**O ensaio contra a produção pegou uma quebra antes do deploy**: com o
`COLLATE` na chave e a expressão crua repetida no `HAVING length(...)`, o
Postgres deixa de reconhecê-las como a mesma e responde *"must appear in the
GROUP BY clause"* — em produção seria um 500, e nenhum teste com model
mockado veria. O marcador passou a ser calculado uma vez, na CTE
`normalizada`, e o filtro de comprimento virou `WHERE` sobre a coluna.

Medido depois, na consulta real: **103 s → 180 ms** na empresa 25, com
`ola, vim do google! preciso de reparo em meu celular. pode me ajudar?` no
topo com **596 contatos**; o backfill dessa frase acha 604 atendimentos em
251 ms. A IBTECH continua em 332 ms.

**O que falta é uma decisão de pessoa**: confirmar a frase na tela como
Google. Confirmar reclassifica os 604 de uma vez — e a etiqueta "Orgânico"
deles sai junto, pelo `TirarEtiquetaOrganico`.

De carona, `marcadoresPendentes` (o cache que o `MarcarLeadOrganicoService`
consulta no webhook) também estourava para essa empresa a cada 10 minutos, e
o lead ficava sem etiqueta nenhuma. Passa a responder.

7 testes em `helpers/__tests__/marcadorDeOrigem.spec.ts` (com o padrão real
da marca d'água) e 2 em `__tests__/SqlDosMarcadores.spec.ts`.

### A consulta quebrou DUAS vezes no deploy, e nenhuma das duas dá erro antes

Vale para qualquer SQL cru deste projeto, não só para esta tela.

1. **`[[:space:]]` casa com o `:nome` que o Sequelize troca por replacement.**
   A classe POSIX é a escolha natural para não depender de escape de barra — e
   a chamada morre com _"Named parameter :space has no value in the given
   object"_. Não aparece em `tsc`, não aparece em teste com model mockado, e
   **não aparece rodando a consulta no `psql`**: o problema não é do Postgres,
   é do caminho até ele.
2. **`'\s+'` com uma barra só, dentro de template literal, vira `'s+'`.** O
   JavaScript descarta a barra de um escape que não conhece. Esse é pior,
   porque **não falha**: passaria a colapsar sequências da LETRA s ("asssim" →
   "asim") e marcador nenhum casaria com ele mesmo, sem uma linha de log. O
   correto é `'\\s+'`.

Os testes de `__tests__/SqlDosMarcadores.spec.ts` olham a **string passada ao
driver**, não o resultado — inclusive uma regra geral: todo `:nome` que sobrar
na consulta tem de ter valor em `replacements`.

### O que este caminho NÃO faz

- **Não é infalível.** O cliente pode apagar o texto antes de enviar. Quanto
  isso custa em atribuição só se sabe depois de semanas de tráfego. A
  alternativa sem perda é um formulário antes do WhatsApp — atribui 100% e
  **converte pior**; é decisão de marketing, não de código.
- **O Baileys (`wbotMessageListener`) não foi ligado.** Não há conexão Baileys
  nesta operação, e o arquivo tem 2.998 linhas. É um `await
  DetectarOrigemDoLeadService(ticket.id, companyId, body)` no ponto de mensagem
  recebida quando alguém precisar.

### A etiqueta "Orgânico" — quem não veio de campanha nenhuma (2026-08-31)

Atendimento que **nasce** sem `TicketReferrals` e sem `TicketOrigins` recebe a
etiqueta **Orgânico**. `services/LeadOriginServices/MarcarLeadOrganicoService.ts`,
chamado nos cinco webhooks logo depois do `DetectarOrigemDoLeadService`.

#### Ela já existia, e parou sozinha — o defeito mais difícil de notar

Na IBTECH a tag "Orgânico" (id 139) estava em **1.973 atendimentos**, ao lado de
"Meta" (151) e "Google - <campanha>" (171 e 75). Quem as aplicava é o **agente
de IA**, por `POST /api/tags/add`, e a decisão de qual mandar mora no **prompt**
dele — não em código.

A última aplicação de "Orgânico" foi em **21/08 às 17:39**. Bastou alguém editar
o prompt. E as irmãs continuaram vivas ("Meta" até 30/08, "Google" até 31/08),
então nada na tela indicava buraco: só comparando a **data da última aplicação
de cada uma** o problema aparece.

É por isso que a decisão passou para o CRM, que **sabe** a origem — as duas
tabelas já estão resolvidas quando isto roda. Não depende de o agente estar no
ar nem de um modelo lembrar da instrução.

> Cuidado ao ler `TicketTags.createdAt` desta empresa: **todas** as tags de
> origem têm a primeira aplicação em `2026-08-12 13:33:09.89691`, o mesmo
> instante — foi uma importação em massa, não a data real.

#### Orgânico é quem não passou por mídia paga NENHUMA

Decisão do Fabio. O lead do Google chega por **marcador de texto**, não por
referral: contá-lo como orgânico faria a etiqueta deixar de separar o que ela
existe para separar. A régua é `NOT EXISTS` nas duas tabelas.

#### A empresa LIGA criando a etiqueta

Sem uma tag chamada "Orgânico" na empresa, o serviço não faz nada — e **não a
cria**. Sem isso um deploy espalharia uma etiqueta nova por 20 empresas que não
pediram, e a primeira notícia seria ela aparecendo nos cards. Mesma régua da
exigência de motivo de finalização, que só passa a valer quando há motivo
cadastrado.

Maiúscula e espaço não contam; **acento conta** — a mesma régua do modelo de
pipeline do Kanban, porque "Organico" e "Orgânico" são etiquetas diferentes na
tela.

#### Só no atendimento que NASCE, e a bandeira é o que torna isso barato

`FindOrCreateTicketService` passou a pendurar `nasceuAgora` por `setDataValue`
— o mesmo recurso do `jaExistia` e do referral. Sem ela, isto rodaria em **toda
mensagem recebida**: duas consultas por mensagem para o mesmo resultado, já que
a origem chega junto da primeira. É o oposto da ordem de filtros que o
`DetectarOrigemDoLeadService` documenta ao lado.

A bandeira é posta **depois** do `ShowTicketService`, que devolve outro objeto —
posta antes, ela se perderia no caminho.

**Conversa REABERTA não é remarcada**: quem volta a escrever meses depois não
virou um lead orgânico novo.

#### `TicketTags` NÃO tem índice único, e `ignoreDuplicates` ali não faz nada

A tabela tem só duas FKs — sem chave primária, sem índice único em
`(ticketId, tagId)`. Então `ignoreDuplicates` do `bulkCreate` e
`ON CONFLICT DO NOTHING` **são inócuos nela**: a linha entra de novo, calada.

Isso não foi deduzido do schema. A primeira versão deste serviço usava
`ignoreDuplicates` — o reflexo certo em qualquer outra tabela deste projeto — e
a chamada de verificação em produção **duplicou a linha do ticket 49889** (1 →
2). Só apareceu porque a conferência pós-deploy contou as linhas antes e
depois; a duplicata foi removida no mesmo minuto, e o banco não tem nenhuma
outra.

Por isso a conferência aqui é **explícita** (`count` antes de `create`). A
janela de corrida que sobra é teórica: a bandeira `nasceuAgora` faz isto rodar
uma vez por atendimento.

Um índice único em `(ticketId, tagId)` seria a trava de verdade, e o banco não
tem uma única duplicata hoje — mas aquela tabela é a do Kanban, e mexer no
schema dela é outro assunto.

#### Quando a origem chega depois, a etiqueta sai

`TirarEtiquetaOrganico`, no fim do `AplicarOrigemAoTicketService`. Medido em
produção, 98% dos marcadores vêm na 1ª mensagem — mas os outros 2% são o mesmo
cliente mandando o link marcado na segunda, e sem isso o card ficaria com
"Orgânico" **e** "Google - <campanha>" ao mesmo tempo.

Vem **depois** da escrita da origem: tirar a etiqueta de um atendimento cuja
origem falhou ao gravar o deixaria sem nenhuma das duas.

#### O acerto do passado, e o que ele custa

```bash
node dist/scripts/marcarLeadsOrganicos.js 9 --dias=10 [--simular]
```

Rodado em 2026-08-31: **268 atendimentos** entre 22/08 e 31/08, cobrindo a
janela em que ninguém marcou. Nenhuma incoerência criada — conferido depois:
os 143 atendimentos que têm "Orgânico" **e** origem ao mesmo tempo são todos de
12/08, da importação em massa, e já estavam assim.

**O `TicketTags.createdAt` fica com a data de HOJE, e isso não tem conserto.**
Um atendimento de 22/08 recebe a etiqueta carimbada hoje. É o preço de preencher
o passado e a razão de o padrão ser uma janela curta: quanto mais para trás,
maior a distorção entre "quando o lead entrou" e "quando alguém disse que ele
era orgânico". **Quem medir origem por período deve usar `TicketOrigins` e
`TicketReferrals`**, que guardam a data certa — a etiqueta é para a tela.

`importedHistory` fica de fora: aquele atendimento não nasceu de um lead, e
chamá-lo de orgânico inventaria uma aquisição que nunca houve.

12 testes em
`services/LeadOriginServices/__tests__/MarcarLeadOrganicoService.spec.ts`.

### Etiquetas de PLATAFORMA e CAMPANHA: do CRM, pela prova (2026-11-05)

**Decisão do Fábio, para todas as empresas:** quem põe etiqueta de origem ("Meta",
"Google"…) é o CRM. O agente de IA não etiqueta mais origem quando o cliente está
no nosso CRM (coex, uazapi, iaSolution). Ele só etiqueta pela frase em CRM que não
é o nosso (DKW, Simples Desk), onde ninguém mais pode fazer isso.

**O caso que motivou:** na IBTECH, a frase "Gostaria de consertar meu samsung!"
estava cadastrada como **Google** (regra 11, confirmada à mão em 09/09) e também
como "Google" nas campanhas do agente. Na verdade é o texto pronto de um anúncio
Click-to-WhatsApp da **Meta**: 562 de 563 atendimentos com essa frase trazem o
referral. O card ganhava "Google", às vezes "Meta" **e** "Google". A mesma frase
serve a duas plataformas, e só o CRM tem a prova. Para achar quem pôs a etiqueta,
o log do Traefik com `POST /api/tags/add` saindo de IPs da AWS us-east-1 indica as
funções da Vercel do agente.

`MarcarEtiquetasDeOrigemService` roda logo depois de a origem ser gravada, em
`SaveTicketReferralService` e em `AplicarOrigemAoTicketService` (este também cobre o
backfill de regra recém-confirmada):

- **Plataforma:** segue a mesma precedência do relatório (`PLATAFORMA_SQL`).
  Referral vira "Meta"; senão vale `TicketOrigins.plataforma` ("Google",
  "Instagram", "TikTok", "Site"). Origem "outro" **não** vira etiqueta de plataforma.
- **Etiqueta de outra plataforma sai** do atendimento, porque contradiz a prova.
- **Campanha:** só vira etiqueta quando a origem veio de uma regra de frase
  (`ruleId`) que tem campanha. A campanha do clique (`utm_campaign`,
  `gad_campaignid`) fica só no relatório: são nomes técnicos e ids numéricos.
  `" | "` no nome vira `" / "`, senão a etiqueta viraria grupo
  (`ManterUmaEtiquetaPorGrupo`).
- **Quais etiquetas valem como plataforma:** "Google Ads", "Meta Ads" e
  "ORIGEM | Meta" contam. Coluna do Kanban (`kanban 1`) nunca serve.
- **Cria a etiqueta que falta.** Isso é diferente do "Orgânico" e do "Tráfego
  Pago", que só funcionam quando a empresa cria a etiqueta. A corrida de criação
  se resolve assim: fica a etiqueta de menor id e a duplicada é apagada.
- **Só daqui pra frente:** os cards antigos não foram etiquetados de uma vez.

**Frase sem prova de plataforma** se cadastra como `outro` + campanha. Assim a
campanha continua na etiqueta, e a plataforma só aparece quando há referral ou
gclid. Dados corrigidos em 05/11 (backup em `/root/backups/origem-20261105/`):

- IBTECH: regras 11 e 13 passaram a `meta`; 10 e 16 viraram `outro`;
  1.845 `TicketOrigins` corrigidas; "Google" tirado de 23 tickets.
- 18 regras novas, com as frases que estavam no agente: IC Store, CB iPhones,
  Maxtec e RC Tech.

Testes: `__tests__/MarcarEtiquetasDeOrigemService.spec.ts`.

### Fatia 2: o `gclid` e o nome real da campanha, por código curto

A frase identifica a campanha por um rótulo digitado à mão. Isto acrescenta a
fonte melhor: a landing registra o clique no CRM e põe só um **código curto**
no texto do `wa.me`.

```
wa.me/55...?text=Olá! Quero um orçamento [g7f3a2b]
```

- **Código curto, nunca o `gclid` cru.** Ele tem ~90 caracteres de lixo, e a
  fragilidade deste caminho inteiro é a pessoa apagar o texto antes de enviar —
  quanto mais feio, mais gente apaga. O `gclid` não passa pelo WhatsApp.
- **O formato NÃO tem dois-pontos.** `[g:7f3a2b]` casaria com o padrão `:nome`
  do Sequelize e derrubaria a consulta que remove o código do corpo. Sem
  dois-pontos, o problema não pode acontecer.
- **O código é REMOVIDO antes da comparação de frase**, no JS e no SQL. Sem
  isso a fatia 2 quebraria a fatia 1 em silêncio: cada lead teria texto único,
  regra nenhuma casaria, e as sugestões virariam grupos de 1 contato.
- **Redis na frente, tabela por baixo (14/10/2026).** Nasceu só em Redis (o endereço
  é público e sem login, abuso em Redis expira sozinho), e o preço estava escrito:
  "não dá para medir quantos cliques viraram conversa". Medido na IBTECH em 30 dias:
  **359 de 612 atendimentos novos sem origem**, 197 Google, 56 Meta, e **nenhum com
  `gclid`** — o Google reportava bem mais do que o CRM contava. Hoje cada clique
  também vai para `LeadClicks` (índice único `(empresa, código)`, valores cortados,
  limpeza dos de +180 dias feita aos poucos nas próprias gravações). O Redis segue
  como leitura rápida; se expira ou cai, `lerClique` lê a tabela (e o clique passa
  a valer além dos 30 dias). `marcarCliqueComoConversa` preenche `ticketId` quando o
  código chega numa mensagem, só se ainda estiver vazio.
- **Funil da landing**: `GET /lead-origins/clicks` (admin, `periodo=7d|30d|mes|...`,
  padrão 30d) → `FunilDeCliquesService`: cliques, quantos viraram conversa, por
  `utm_campaign`, e os atendimentos do período em categorias que somam o total
  (clique > Meta > Google só pela frase > outra origem > sem origem). Bloco "Funil
  da landing" no topo de Origem dos leads (`components/FunilDeCliques`). **Só conta
  a partir de 14/10/2026**: o que veio antes só existia no Redis.
- **Sem `utm_campaign`, a campanha é o `gad_campaignid` da URL** (o ID cru,
  `helpers/campanhaDoClique`), na origem e no `LeadClicks.utmCampaign` (20/10).
  IBTECH: `24047418162` = /iphones/, `24052425308` = /notebook/,
  `24056955571` = /campanha/. Clique com `gclid` **substitui** origem antiga
  sem clique (cliente que volta), se a conversão ainda não saiu. Preview do
  WordPress fica fora do funil. Os 34 primeiros cliques e 19 origens foram
  acertados por SQL, backup em `/root/backups/*-20261020.csv`. Cliques
  repetidos NÃO são juntados: `gbraid` igual não prova que é a mesma pessoa.
- **A página da landing vira origem (2026-10-21, pedido da IBTECH)**:
  `TicketOrigins.pagina` = domínio + caminho (`ibtechmanaus.com/iphones`, via
  `helpers/paginaDoClique`), gravada pelo `origemDoClique`; backfill na
  migration `20261021120000` casando pelo marcador `[g<código>]`. Relatório:
  tabela **Leads por página do site** (só aparece se houver página), filtro
  **Página do site** (`pages`, em hex no SQL; opções em `GET /reports/pages`),
  e `pageOutcome`/`originsWithoutPage` em `/api/reports/summary`. As três
  landings da IBTECH mandam a MESMA frase ("Olá! Quero um orçamento"), então
  só o clique separa; origem pela frase fica sem página (506 de ~530 leads
  Google em 30 dias, medido no dia).
- **Google "só pela frase" não volta ao Google Ads** (sem `gclid`): é o número a
  reduzir. O funil mostra a diferença entre o que o Google conta (cliques no botão)
  e o que o CRM vê (quem enviou a mensagem).
- **Estado em produção (14/10/2026, commit `885558b`)**: NO AR — migration
  `20261014170000-create-lead-clicks` aplicada, tabela `LeadClicks` com 0 linhas,
  `GET /lead-origins/clicks` = 401 sem login, chunk do frontend com o bloco
  "Funil da landing". Rollback: imagens `rollback-20261014-191926`. O funil nasce
  vazio e só fica útil depois de 1–2 semanas de cliques. **Pendente**: confirmar se
  a landing da IBTECH (empresa 9) tem o trecho de captura (`/public/clique/:chave`)
  instalado — sem ele o funil fica em zero — e comparar com os números do Google Ads
  do mesmo período (cliques e conversões) contra os 197 "Google pela frase" medidos
  em 30 dias (612 atendimentos novos, 359 sem origem, zero `gclid`).
- **Chave pública própria por empresa**, nunca o token da conexão: aquele lê o
  catálogo inteiro pelo `/api/products/search` e ficaria visível no site.
- **`sendBeacon` (text/plain) além de JSON.** A página manda o clique e navega
  para o `wa.me` no mesmo instante; um `fetch` é cancelado por essa navegação e
  o clique se perde.
- **Precedência: clique > frase > código sem clique.** O último vem depois da
  frase de propósito — com o Redis fora, dizer "outra origem" apagaria uma
  frase que identifica a campanha perfeitamente.
- **A tela monta o trecho da landing já com a chave dentro.** Trecho genérico
  com `COLOQUE_SUA_CHAVE` é um erro esperando acontecer, e o sintoma (404 no
  registro) só aparece semanas depois, num relatório vazio.

#### O grupo e a palavra-chave do clique passam a ser GRAVADOS (2026-09-16)

`TicketOrigins.grupo` (`utm_content`) e `palavraChave` (`utm_term`). O clique
já os trazia desde agosto e `origemDoClique` os descartava — só campanha e
`gclid` eram copiados.

O que obrigou foi o mapeamento novo da agência da **Maxtec/Protec (empresa
28)**: as campanhas passaram a ser por MARCA, e várias dividem a mesma frase
do `wa.me`. Contado no documento deles: a Protec tem 9 frases para 11
campanhas; a Maxtec, **3 frases para 11** — "…eletrodoméstico (Linha
Brastemp/Electrolux/Consul)" serve a quatro campanhas e "…orçamento para
manutenção de Eletrodomésticos Importados" a seis. E dentro de "Importadas A"
há oito grupos (Miele, Sub-Zero, Wolf…) com a mesma frase. Pela mensagem,
"Protec › Importadas A › Miele" não existe.

- **Só o clique registrado traz os dois.** Origem pela frase fica com os dois
  nulos — tem teste. O card escreve `campanha › grupo` quando há grupo; a
  palavra-chave vai só ao detalhe (`GET /kanban/tickets/:id/conversion`),
  porque a listagem do Kanban carrega até 6.522 cards de uma vez.
- **`peloClique` sai na rota de detalhe** (booleano, nunca o `gclid`), para o
  modal não afirmar "reconhecido pela frase" num lead que veio do clique.
- **O relatório continua agrupando por CAMPANHA**, que é o nível em que a
  agência decide verba; o grupo é a subdivisão.

##### A empresa 28 tinha 1.462 origens, ZERO pelo clique — e rótulos errados

Medido no dia: 12 frases confirmadas, 1.462 atendimentos com origem Google,
**nenhum** com o clique registrado (a chave pública da landing existe desde
agosto e nunca foi usada). E as regras das frases compartilhadas **já tinham
sido renomeadas mais de uma vez** conforme a agência reaproveitava a frase: a
regra 28 nasceu "Brastemp" (154 origens gravadas assim), virou "Genéricas"; a
29 nasceu "LG" (47), virou "Bertazoni". O relatório somava "Brastemp" = 400
da Protec + 154 da frase compartilhada da Maxtec, e chamava de "Bertazoni" o
que era LG/Samsung.

As 12 regras foram renomeadas para a **Identificação do documento da
agência** (`protec-brastemp`, `maxtec-speed-queen`…) — o mesmo valor que vai
chegar em `utm_campaign` quando o clique entrar no ar, para o relatório ficar
contínuo na virada. Frase compartilhada ganhou o rótulo honesto:
`maxtec (brastemp | electrolux | consul | genericas)` e
`maxtec (lg | samsung | refrigeracao-comercial | importadas-a | importadas-b | bertazoni)`.
Um relatório que diz "não sei qual das seis" é melhor do que um que aponta a
errada — é sobre esse número que alguém corta verba.

**As 1.462 origens gravadas foram reescritas junto, por `ruleId`.** A origem
é fotografia por regra deste projeto — renomear campanha não reescreve o
passado —, mas aqui não era renome: era rótulo ERRADO, e a mesma régua que
faz "reclassificar um motivo valer para trás" vale aqui. Ensaio com
`ROLLBACK` antes, backup em `/root/backups/lead-origin-rules-28-antes-*.csv`
e `ticket-origins-28-antes-*.csv`.

**O que depende da agência**: colar o trecho da tela "Origem dos leads" nos
sites da Protec e da Maxtec e mandar, no sufixo de URL do Google Ads,
`utm_campaign=<identificação>&utm_content=<grupo>&utm_term={keyword}`. Sem
isso, continua valendo só a frase.

### Fatia 3: devolver a venda ao Google Ads

`SendTicketGoogleConversionService`, o gêmeo do da Meta, disparado dos mesmos
dois pontos (arrastar o card e lançar o valor). Mesma trava: `conversionSentAt`
gravado ANTES do envio e **revertido na falha**.

> **2026-11-09 — refeito. Vale isto, e não o resto desta seção onde houver conflito:**
> - **Developer token não existe mais** (Google aposentou em 09/2026): o nível é do PROJETO Cloud. O nosso
>   ("Atendimento WhatsApp") está em **Exploração**: lê tudo e cria ação de conversão, mas **recusa o convite de
>   vínculo** ao MCC ("not allowed for use with explorer access") — isso pede o nível Básico.
> - **O envio é pela Data Manager API** (`POST datamanager.googleapis.com/v1/events:ingest`, escopo `datamanager`):
>   o `uploadClickConversions` responde `CUSTOMER_NOT_ALLOWLISTED_FOR_THIS_FEATURE` para integração nova (medido na
>   ITV Manaus). É **assíncrono**: guarda-se `GoogleAdsCredentials.lastRequestId`; a tela "Conferir último envio"
>   chama `requestStatus:retrieve` e grava `lastRequestStatus`. Data em RFC 3339 (o "Z" vale agora).
> - **Login da agência** (`acessoGoogleAds.ts`): a empresa `GOOGLE_ADS_AGENCIA_EMPRESA_ID` (padrão 1) conecta UMA
>   Conta Google com acesso Padrão/Admin ao MCC; as outras empresas só informam o id da conta (sem lista — seria a
>   de todos os clientes) e o CRM fala pelo MCC (`GOOGLE_ADS_MCC_ID`). Login próprio da empresa tem prioridade.
> - Tela: id da conta + nome dela + status do vínculo; **Enviar convite** (tenta a API; no Exploração devolve o
>   passo a passo para o cliente pedir o vínculo pelo Google Ads dele); **Criar ação "Venda no CRM"**
>   (`UPLOAD_CLICKS`, categoria Compra); **Conferir último envio**.
> - Corrigido: a renovação do token usava `GOOGLE_CLIENT_ID` (o da Agenda) enquanto a conexão usava
>   `GOOGLE_ADS_CLIENT_ID`. API de leitura v18 (morta) → v25.
> - Variáveis: `GOOGLE_ADS_CLIENT_ID`, `GOOGLE_ADS_CLIENT_SECRET`, `GOOGLE_ADS_REDIRECT_URI`, `GOOGLE_ADS_MCC_ID`
>   (+ opcionais `GOOGLE_ADS_AGENCIA_EMPRESA_ID`, `GOOGLE_ADS_PROJECT_ID`, `GOOGLE_ADS_EVENT_SOURCE`). No Cloud:
>   ativar a **Data Manager API** e pôr `adwords` + `datamanager` na tela de consentimento, PUBLICADA (em "Teste" o
>   refresh token morre em 7 dias).
> - Em 09/11 já gravam clique pela landing: IBTECH 111, RC Tech 109, LordFix 103, CB CONECT 70.
>
> **2026-11-10 — no ar, e o que já está configurado.** Merge `f171629`, deploy com
> `rollback-20261110-172757` e dump `atende-20261110-172757.sql`; a migration `20261109230000` rodou.
> - **Stack file**: `GOOGLE_ADS_CLIENT_ID` (client `1065910269416-…`, projeto "Atendimento WhatsApp"),
>   `GOOGLE_ADS_CLIENT_SECRET`, `GOOGLE_ADS_REDIRECT_URI=https://api2.destaqueseagora.com.br/google-ads/callback`
>   e `GOOGLE_ADS_MCC_ID=3983976570` (o MCC da agência, 398-397-6570). Cópia anterior do stack em
>   `/root/backups/stack-crm-destaquese.yml.antes-googleads-*`. Para conferir sem login:
>   `node -e 'require("./dist/services/GoogleAdsServices/GoogleAdsConnectService").configuracao()'` dentro do
>   container → `{"configurado":true,"faltando":[]}`.
> - **Cloud**: Data Manager API ativada, app OAuth **publicado sem verificação** (aparece "app não verificado"
>   ao conectar; segue por Avançado). Nível da API ainda **Exploração**: o convite de vínculo continua pelo
>   cliente até o Básico sair.
> - **A ordem de configurar, e onde fica**: Marketing › Origem dos leads › cartão do Google Ads.
>   1. **Empresa 1**: só "Conectar a Conta Google da agência" (a conta com acesso ao MCC). **Não** escolher conta
>      nem ação ali.
>   2. **Cada cliente**: colar o ID da conta DO CLIENTE → Verificar vínculo (ativo) → Ação de conversão "Venda no
>      CRM" (ou o botão Criar ação). O campo da ação fica cinza até a conta estar preenchida.
>   3. No Google Ads do cliente: vínculo ao MCC pedido por ele (Administrador › Acesso e segurança ›
>      Administradores › + 398-397-6570) e **marcação automática ligada** (sem ela o clique não traz gclid).
>   A ação criada à mão no Google Ads: Metas › Conversões › Criar › Conversões off-line › **Pular** a fonte de
>   dados (a fonte é o CRM, pela API) › categoria **Compra**. O CRM só lista ações do tipo "Importar de cliques".
> - **Dois erros que aconteceram no primeiro dia:**
>   - O **id do MCC colado como conta de anúncios** (na IBTECH e na Empresa 1). A venda iria para o MCC, que
>     não tem campanha. A conta é sempre a do cliente.
>   - **"Desconectar" APAGA a linha da empresa** (`DesconectarService` = `destroy`): login, conta e ação juntos.
>     Foram 3 cliques em 16:26–16:28 e as conexões da LordFix, ITV e Empresa 1 sumiram. Na empresa da agência,
>     desconectar derruba o acesso de TODOS os clientes que usam o MCC.
> - **Estado no fim do dia**: nenhuma linha em `GoogleAdsCredentials` (tudo desconectado) e **nenhuma venda
>   enviada ao Google** — o envio pela Data Manager ainda não foi provado contra a API real.
>   `[google-ads] ticket N fechou mas a conversão não saiu: sem valor lançado` no log é normal: card sem valor.

> **Nada disto falou com a API real.** Exige um developer token com acesso
> **Basic** aprovado pelo Google, que não existe ainda. Sem ele o serviço
> desiste na primeira pergunta e diz o motivo. "Compila e tem teste" não é
> "funciona" — a primeira venda fechada é o teste, e `GoogleAdsCredentials.
> lastError` é onde procurar.

Três formatos que o Google exige e que o reflexo natural erra:

| | |
|---|---|
| **Data** | `yyyy-MM-dd HH:mm:ss+HH:mm` — espaço no lugar do "T", fuso explícito, **nunca "Z"**. `toISOString()` responde erro de validação genérico |
| **Id da conta** | só dígitos. O painel mostra `123-456-7890`, a API recusa o hífen, e o erro parece "conta não existe" |
| **`partialFailure: true`** | sem ele, um `gclid` não reconhecido derruba a requisição inteira com erro genérico |

- **HTTP 200 não quer dizer aceito**: com `partialFailure`, a recusa vem no
  corpo (`partialFailureError`). É o mesmo que a Comtele já ensinou no SMS.
- **A janela de 90 dias é conferida ANTES.** Passado o prazo o Google responde
  `CLICK_NOT_FOUND`, indistinguível de gclid inválido — o motivo na tela seria
  o errado.
- **`login-customer-id` é obrigatório para conta dentro de MCC.** Sem ele vem
  `PERMISSION_DENIED` mesmo com o token certo, e a mensagem não diz que é isso.
- **A ação de conversão precisa existir antes**, criada no Google Ads como
  importação offline. O CRM não a cria: contar como conversão principal ou
  secundária é decisão de quem cuida da campanha. A listagem filtra
  `type = UPLOAD_CLICKS`, o único que aceita `gclid`.
- **`orderId = ticket-<id>`** faz o Google deduplicar do lado dele — segunda
  rede, nunca a principal: não se depende de terceiro para não contar a mesma
  venda duas vezes.
- **Só vale para lead que veio pelo CÓDIGO.** Quem foi reconhecido pela frase
  não tem `gclid`, e o Google exige o clique. A tela diz isso, senão o lojista
  conecta tudo certo e fica esperando conversão que nunca sai.

**OAuth client SEPARADO** (`GOOGLE_ADS_CLIENT_ID/SECRET/REDIRECT_URI`), não o
da Agenda. O escopo é `adwords`, que **escreve** na conta de anúncios; com
client compartilhado, revogar o acesso do CRM na Conta Google derrubaria a
Agenda e as automações junto. E **nunca `include_granted_scopes`** — foi ele
que fez o token da Agenda herdar Gmail e Drive.

```
GOOGLE_ADS_DEVELOPER_TOKEN=...     # segredo, só no stack file
GOOGLE_ADS_CLIENT_ID=...
GOOGLE_ADS_CLIENT_SECRET=...       # segredo
GOOGLE_ADS_REDIRECT_URI=https://api2.destaqueseagora.com.br/google-ads/callback
GOOGLE_ADS_API_VERSION=v18         # opcional; o Google aposenta versão a cada ~3 meses
```

84 testes em `helpers/__tests__/marcadorDeOrigem.spec.ts`,
`services/LeadOriginServices/__tests__/` e
`services/GoogleAdsServices/__tests__/`.

### Estado em produção e o envio pelo telefone (2026-10-15)

**Nada do Google Ads está ligado.** Nenhuma variável `GOOGLE_ADS_*` no stack file,
**0** linhas em `GoogleAdsCredentials`, **0** em `LeadClicks`. Das **8.355**
origens Google em `TicketOrigins` (Maxtec 28, IBTECH 9, 56, INFOLAN 60, CB CONECT
25…), **nenhuma** tem `clickId`: todas vieram pela frase do `wa.me`, que serve ao
relatório e não ao Google.

A ordem para ligar: (1) developer token com acesso **Basic** (formulário numa
MCC, leva dias — pedir primeiro); (2) OAuth client dedicado com o redirect
`/google-ads/callback`; (3) ação de conversão de importação de cliques em cada
conta, com marcação automática ligada; (4) trecho da landing em cada site;
(5) cada empresa conecta a conta no CRM.

**Proposto, NÃO construído: "conversões otimizadas para leads"** — mandar o
telefone do contato em SHA-256 (E.164) no lugar do `gclid`, pela mesma
`uploadClickConversions`. Alcançaria quem abre o WhatsApp direto do anúncio, que o
código curto nunca alcança. Duas incertezas antes de construir: o Google só casa
se o telefone estiver na conta Google de quem viu o anúncio, e o desenho dele
pressupõe a tag do site registrando o lead no cadastro — aqui não há formulário.
Confirmar na documentação atual se casa sem esse registro. Exige ainda aceitar os
termos de dados do cliente e ligar a opção na conta do Google Ads.

## Instagram Direct — canal nativo (2026-08-06)

> **Estado em 2026-08-07:** primeira conexão real concluída e **recebimento
> funcionando em produção** — a DM da `@carloscarrilhoo` virou o ticket 945 na
> conexão 15 (`@totaltechregistro`), com contato, foto e mensagem gravados, 12s
> do webhook ao ticket. Falta provar o **envio** pelo CRM (é ele que exercita o
> guard de `is_echo`) e sair o **App Review** de
> `instagram_business_manage_messages`, sem o qual nenhum cliente conecta.

Canal `instagram` na conexão: fala **direto com a Meta** pela **Instagram API
com Instagram Login**, usando o mesmo app "Coex Destaque-se" que já atende o
WhatsApp oficial. Não confundir com `channel: "hub"` + `hubChannel:
"instagram"`, que passa pelo intermediário pago NotificaMe e continua existindo.

- Recebimento: `services/InstagramServices/HandleInstagramWebhook.ts`.
- Envio: `SendTextMessageInstagram.ts` / `SendMediaMessageInstagram.ts`,
  plugados nos dispatchers de sempre (`SendWhatsAppMessage` / `SendWhatsAppMedia`).
- Cliente HTTP: `instagramApi.ts`. Conexão: `InstagramConnectService.ts`
  (`GET /instagram/auth-url`, `GET /instagram/callback`, `GET /instagram/config`).
- Campos em `Whatsapps`: `instagramUserId` (conta profissional — é a chave da
  rota de envio e do webhook), `instagramAppScopedId`, `instagramAccessToken`
  (token **da própria conta**, 60 dias), `instagramTokenExpiresAt` e
  `instagramUsername`.

### Não passa por Página do Facebook (2026-08-06, mesmo dia)

Nasceu com Facebook Login (o token era de uma Página, `instagramPageId`) e foi
**trocado no mesmo dia** pela variante com Instagram Login, antes de ir ao ar.
O motivo é de operação, não de código: exigir Página do Facebook trava o
cliente que não tem uma, ou que não sabe qual é.

Não foi preciso app novo — o produto **Instagram** entra no mesmo app. O que ele
tem de próprio são as **credenciais**:

| | Antes (Facebook Login) | Agora (Instagram Login) |
|---|---|---|
| Credencial | `FACEBOOK_APP_ID/SECRET` | **`INSTAGRAM_APP_ID/SECRET`** |
| Login | `FB.login` (SDK JS + Config ID) | **redirecionamento comum** |
| Host da Graph | `graph.facebook.com` | **`graph.instagram.com`** |
| Token | de Página, não expirava | **da conta, 60 dias** |
| `subscribed_apps` | na Página | na própria conta |
| Build arg no frontend | `..._INSTAGRAM_CONFIG_ID` | **nenhum** |

**Usar `FACEBOOK_APP_ID` aqui devolve `Invalid platform app`** — são apps
distintos aos olhos da Meta, apesar de morarem no mesmo painel. Pelo mesmo
motivo o host importa: token de Instagram não é aceito na Graph do Facebook.

`REACT_APP_FACEBOOK_INSTAGRAM_CONFIG_ID` **foi removido do Dockerfile e do
código**. Não o reintroduza: ele pertencia ao fluxo por Página. As três
configurações de login citadas mais acima viraram **duas** (WhatsApp e
Anúncios) — o Instagram não usa nenhuma.

### O token expira, e isso é o novo jeito de esse canal quebrar

O token vale 60 dias. Quem renova é o **`InstagramTokenMonitor`** no
`queues.ts`, às 4h, renovando o que vence em até 10 dias
(`DIAS_PARA_RENOVAR`). Duas regras da Meta explicam esses números:

- O token precisa ter **≥ 24h de vida** para poder ser renovado — por isso não
  renovamos no ato da conexão.
- **Token já expirado não se renova.** Não há recuperação automática: o cliente
  tem de reconectar. É a razão da margem ser de 10 dias, e não de 1.

Se uma conexão de Instagram "parou sozinha" sem ninguém ter mexido, o primeiro
palpite é token vencido — procure `falha ao renovar o token da conexão` no log.

### O token não passa pelo navegador

O callback guarda a credencial no **Redis** (`instagram:pending:<empresa>:<handle>`,
15 min) e devolve à tela só um **handle de uso único**. Quem troca handle por
token é o `CreateWhatsAppService`, no servidor.

No fluxo antigo o token de Página ia dentro do formulário. Um segredo que envia
DM em nome do cliente não tem por que passar pelo browser — e o `GET
/whatsapp/:id` também deixou de entregá-lo ao modal (`delete
data.instagramAccessToken` no `fetchSession`).

Consequência prática: **autorizar não conecta — é preciso salvar**, e dentro de
15 minutos. Passou disso, o salvar recusa com "A autorização do Instagram
expirou" em vez de gravar uma conexão sem token, que salvaria bonito e não
enviaria nem receberia nada.

Na **edição**, ausência de handle é o caso normal: sem ele as credenciais não
são tocadas. Sem essa guarda, mudar o nome da conexão apagaria o token — e o
sintoma seria "parou de funcionar depois que mexi no nome".

### O webhook é o MESMO endereço do WhatsApp

A Meta manda tudo que o app assina para uma callback URL só, e distingue pelo
`body.object`. Por isso o Instagram entra no `OfficialWebhookController`
(`/webhooks`) e não numa rota nova: um segundo endereço exigiria um segundo
app, e com ele uma segunda revisão da Meta do zero.

O `WebHookController.ts` + `webHookRoutes.ts` que existiam desde o atendechat
**foram removidos**: `handleMessage` estava comentado, a pasta
`FacebookServices/` nunca existiu neste repo, filtravam por uma coluna
(`facebookPageUserId`) que não existe no model e a rota não estava montada em
lugar nenhum. Respondiam 200 e jogavam tudo fora.

### O formato NÃO é o da Cloud API

É Messenger Platform: `entry[].messaging[]`, não `entry[].changes[].value`.
Consequências práticas:

1. **Sem `messaging_product` no corpo do envio** — é `{recipient, message}`.
2. **Mídia recebida não tem media id**: vem como URL pública já assinada do CDN
   da Meta. Baixa-se direto (passando pelo `isSafePublicUrl`, como no Hub), sem
   resolver `/{media-id}` como no WhatsApp.
3. **Mídia enviada é por URL** — a Meta é quem busca o arquivo. Vale a mesma
   regra da O.S.: o arquivo tem de estar na **raiz de `public/`**.
4. **Anexo e legenda não cabem na mesma mensagem.** `message` leva ou `text` ou
   `attachment`. Quando há legenda, ela sai como uma segunda mensagem — por
   isso duas chamadas e dois registros em `SendMediaMessageInstagram`.

### Três armadilhas

1. **`is_echo` tem de ser descartado.** Toda mensagem que sai da conta volta
   pelo webhook, inclusive a que o próprio CRM acabou de enviar e já gravou.
   Sem o guard, cada envio aparece duas vezes na conversa.
2. **Não existe fallback de "a única conexão cadastrada"**, diferente do canal
   oficial do WhatsApp. Lá o fallback existe porque o botão "Testar" da Meta
   manda um `phone_number_id` fictício; aqui o teste manda um id de conta real,
   e um fallback só serviria para gravar a conversa de uma empresa dentro de
   outra.
3. **A inscrição da conta nos webhooks não é best-effort.** Roda dentro do
   callback, e falha a autorização inteira se der errado. Sem ela a conexão
   salva, o envio funciona e nada chega — falha que só apareceria quando um
   cliente escrevesse, longe de quem clicou em conectar.
4. **`entry.id` é procurado em DOIS campos.** A Meta devolve dois ids para a
   mesma conta (`user_id`, o da rota de envio, e o app-scoped `id`) e a doc do
   Instagram Login não é consistente sobre qual aparece no webhook. Guardamos os
   dois (`instagramUserId`, `instagramAppScopedId`) e o handler casa por
   qualquer um. **Confirme qual é na primeira conexão real** e, se um deles
   nunca aparecer, simplifique — mas não antes de ver o payload.

### Janela de 24h, e não há template

O Instagram **não tem HSM**. Passadas 24h da última mensagem do cliente a Meta
recusa o envio e não existe forma de reabrir a conversa — nem pagando. Por isso
o erro sobe como `AppError` em vez de ser engolido: o atendente precisa ver que
a mensagem não saiu. O aviso também está na tela de conexão.

`TEMPLATE_CHANNELS` no `TemplateModal` continua `["official", "iasolution"]` —
não acrescente `instagram` ali.

### A foto de perfil não cabia em `varchar(255)` (2026-08-07)

A primeira DM real derrubou o handler com `value too long for type character
varying(255)`. A URL da foto do CDN da Meta tem **527 caracteres** — medido —
porque vem assinada (`?stp=...&_nc_ohc=...&oh=...&oe=...`). Não existe versão
curta.

O estrago era silencioso e caro: quebrava dentro do
`CreateOrUpdateContactService`, **antes** de criar contato, ticket e mensagem.
Como o webhook já respondeu 200, a Meta não reenvia — **a mensagem do cliente
se perdia**, deixando só uma linha de ERROR no log. "Conectou, o cliente
escreveu e não apareceu nada."

`Contacts.profilePicUrl` virou **TEXT** (migration
`20260807140000-widen-contact-profile-pic-url`). TEXT e não um VARCHAR maior:
em Postgres os dois têm o mesmo formato em disco, `varchar(n) → text` não
reescreve a tabela, e um teto novo só adiaria o mesmo bug.

Medidos no mesmo dia, para não procurar no lugar errado da próxima vez:

| Campo | Tamanho real | Coluna | Situação |
|---|---|---|---|
| `profilePicUrl` | **527** | era `varchar(255)` | **estourava** |
| `Messages.id` (o `mid`) | 164 | `varchar(255)` | folgado |
| `Contact.number` (IGSID) | 17 | `varchar(255)` | folgado |

A URL expira em ~5 dias, e isso **não** é problema: o
`CreateOrUpdateContactService` regrava a foto a cada mensagem recebida, então
ela se renova sozinha enquanto o contato conversar.

### `/api/messages/send` aceita `ticketId`, e devolve por onde saiu (2026-09-14)

O caminho CERTO para responder uma conversa é dizer QUAL: o webhook que avisa o
agente (`DispatchOfficialIntegration`) leva `ticketId` e `whatsappId` desde
sempre, e quem devolve o `ticketId` no `send` tem a resposta saindo por
aquele atendimento — sem adivinhar conexão, sem criar contato, sem ticket
fantasma. O token passa a valer só como autenticação: o ticket tem de ser da
mesma empresa (`ShowTicketService` lança para outra), e ticket sem conexão é
recusado com o motivo.

Sem `ticketId`, vale a régua da seção abaixo (por onde o cliente escreveu por
último) — é o fallback para o agente de hoje e para o n8n.

A resposta é `{ mensagem, ticketId, whatsappId }`, e não mais só a frase: é o
que permite ao chamador saber por onde saiu. E quando a conexão usada é
diferente da do token sai um **WARN** — o sinal de token colado errado, ou de
um só token para dois números, que até aqui só aparecia como ticket vazio.

**O passo que falta é no agente**: mandar o `ticketId` de volta. Com ele, o
agente precisa de UM token por cliente e a aba Conexões dele deixa de ter o
que vincular por eliminação. Ver `lib/whatsapp.ts` (`tokenCrmDaConexao`).

### A API externa responde por onde o cliente ESCREVEU POR ÚLTIMO (2026-09-14)

`services/MessageServices/ConexaoDeRespostaService.ts`, chamado por
`MessageController.send` (`POST /api/messages/send`).

O token da rota identifica a empresa e UMA conexão, e o agente de IA tem um
token por cliente. Mas a empresa pode ter mais de um número — e o cliente
escreve para qualquer um. Até 2026-09-14 a rota abria o atendimento **na
conexão do token** e mandava por ela. Dois casos reais no mesmo dia:

| | |
|---|---|
| **Maxtec (28), dois números de WhatsApp** | cliente escreveu no 71, o agente respondeu com o token do 70: a Meta recusa com **131047** (janela fechada NAQUELE número), nasce um ticket fantasma no 70 que a tela mostra "fora da janela", e a conversa real fica sem resposta. **15 atendimentos assim em 7 dias**, e a cliente da O.S. 13993 esperando o dia inteiro |
| **Empresa 1, Instagram** | o "número" é o IGSID; a Cloud API aceita o POST (200, wamid) e recusa depois com **131026** |

A régua: a conexão do atendimento em que o contato mandou a **mensagem
recebida mais recente** — é ela que tem a janela aberta e é para ela que o
cliente está olhando. Contato que nunca escreveu (a empresa está iniciando)
fica na conexão do token.

- **Só `fromMe: false` entra na busca.** Senão o próprio envio recusado, na
  conexão errada, seria "a última mensagem" e travaria o desvio para sempre.
- **O contato é procurado por todas as grafias do 9º dígito**, na empresa do
  token: o agente devolve o número como o recebeu.
- **Pelo ticket, não por `Messages.contactId`**: a coluna não tem índice, a de
  `(companyId, ticketId)` tem.
- **No desvio, `CheckContactNumber` e `CreateOrUpdateContactService` NÃO
  rodam.** O segundo regrava `profilePicUrl` no contato que já existe — com o
  `nopicture.png` que o `GetProfilePicUrl` devolve fora do Baileys.
- Conexão de outra empresa nunca é usada, mesmo que o ticket aponte para ela.
- A mesma conta de Instagram conectada em **duas empresas** continua sendo um
  problema à parte (o `findOne` do webhook pega a primeira); a trava no
  `CreateWhatsAppService` ainda não existe.

15 testes em `MessageServices/__tests__/ConexaoDeRespostaService.spec.ts` (8) e
`controllers/__tests__/MessageController.send.spec.ts` (7).

### O que o dono manda pelo APP do Instagram entra no CRM e pausa o agente (2026-09-14)

`gravarEcoDoApp`, em `HandleInstagramWebhook`. Todo envio da conta volta pelo
webhook como `is_echo`, sem dizer quem mandou — e o guard descartava tudo.
Assim, o dono respondendo uma DM pelo celular **não aparecia na conversa e não
pausava o agente de IA**, que seguia respondendo por cima dele. Levantado no
dia: "respondi pelo app e o agente não travou".

O que separa os dois ecos é o **`mid`**: a mensagem que o CRM enviou já está no
banco com esse id (`SendTextMessageInstagram` grava assim que a Meta responde);
a do app não está em lugar nenhum. É a mesma leitura do `smb_message_echoes` da
Coexistência, com o mesmo efeito — `fromMe` com autoria "pelo celular" e
`ack 2`, `AcceptTicketFromPhoneReply` (vai para Equipe), e o
`DispatchOfficialIntegration` com `source: "smb_app"`, que é o `fromMe` que o
agente lê como "humano assumiu".

- **No eco o cliente é o `recipient`**, não o `sender` (que é a própria conta).
- Se o eco do envio do CRM chegar antes de o sender gravar, a linha nasce daqui
  e o `upsert` do sender a sobrescreve com a autoria certa; o agente reconhece o
  próprio texto (`ehEcoDeEnvio`) e não se pausa.
- **Cuidado ao testar pela API**: mandar uma mensagem por `/api/messages/send`
  com texto que o agente não produziu chega a ele como `fromMe` de humano e o
  **pausa** para aquele lead. Foi assim que o teste da rota corrigida silenciou o
  agente para o `1762770565008265` — destravado com `ticket.closed` no
  `/evento`.
- **O webhook de automação da empresa precisa alcançar a conexão de Instagram.**
  Na Empresa 1 ele estava amarrado só à conexão 36 (WhatsApp): aceitar/finalizar
  uma DM não chegava ao agente. Virou global (`whatsappId = NULL`) no dia.

6 testes em `InstagramServices/__tests__/HandleInstagramWebhook.eco.spec.ts`.

### "Desconectar" não fazia nada no Instagram (2026-09-14)

`DesconectarInstagramService`, chamado pelo `WhatsAppSessionController.remove`.
O botão da tela de Conexões só sabia derrubar sessão Baileys
(`if (whatsapp.session)`): numa conexão de Instagram respondia 200 "Session
disconnected" e o status seguia CONNECTED, com as DMs entrando.

Desconectar é **desinscrever o app dos webhooks da conta** (`DELETE
me/subscribed_apps`, best-effort — token vencido não pode travar a desconexão)
**e apagar o token**. Sem a primeira metade a Meta continua mandando webhook e
o handler, que casa pelo `instagramUserId`, seguiria gravando numa conexão
"desconectada". `instagramUserId`/`instagramUsername` ficam: a linha continua
dizendo qual conta era.

- **Reconectar é reautorizar pelo modal** (Editar → Conectar com Instagram): o
  `UpdateWhatsAppService` volta o status a CONNECTED junto com as credenciais.
  "Tentar novamente" sem token é recusado com essa instrução, e a tela mostra
  **Reconectar Instagram** no lugar dos botões de QR, que não têm sentido ali.

4 testes em `InstagramServices/__tests__/DesconectarInstagramService.spec.ts`.

### O canal no card e no cabeçalho (2026-09-14)

`components/IconeDoCanal` — extraído do `PainelTicketCard`, onde era local —
desenha o glifo do canal antes do nome do contato no card da lista de
atendimentos, no cabeçalho da conversa e no Painel Ao vivo. Instagram na cor da
marca, WhatsApp em verde, `hub` no glifo neutro (o canal real está em
`hubChannel`, que as listas não carregam). Sem canal (ticket órfão) não desenha
nada. Pedido do Fabio quando o Instagram passou a conviver com o WhatsApp na
mesma lista.

### O contato é um IGSID, não um telefone

`Contact.number` guarda o IGSID (17 dígitos). Ele não bate com
`^55\d{10,11}$`, então `brazilianNumberVariants` devolve só ele mesmo e **não
há risco de colidir com o 9º dígito**. O nome vem de
`fetchInstagramProfile` (`@usuario`); sem essa consulta o contato nasceria
chamado pelos 17 dígitos.

A mesma pessoa no WhatsApp e no Instagram vira **dois contatos**. É o correto —
não há identificador comum —, mas o cliente vai ver dois cards.

### Variáveis (backend apenas — o frontend não ganha build arg)

```
INSTAGRAM_APP_ID=1703199080967894
INSTAGRAM_APP_SECRET=...        # segredo, só no stack file da VPS
INSTAGRAM_REDIRECT_URI=https://api2.destaqueseagora.com.br/instagram/callback
```

**O App ID do Instagram é `1703199080967894`** (criado em 2026-08-06). Repare
que ele **não** é o `1353333190047603` do Facebook — os dois convivem no mesmo
app "Coex Destaque-se", mas são identidades diferentes para a Meta. Trocar um
pelo outro devolve `Invalid platform app`, e o erro não diz qual é o certo.

Como na Agenda do Google, o fluxo é todo server-side: o popup vai ao Instagram,
o Instagram devolve o código ao **backend** e o backend guarda. Por isso não há
`REACT_APP_INSTAGRAM_*` — nada precisa ser inlinado no bundle. Sem as três
variáveis o botão aparece desabilitado com a explicação no tooltip
(`GET /instagram/config`), em vez de dar erro no clique.

### A rota de callback é pública, e tem de continuar assim

`GET /instagram/callback` **não passa por `isAuth`**: quem chega nela é o
navegador redirecionado pelo Instagram, sem cabeçalho de sessão. Quem identifica
a empresa é o `state`, um JWT assinado com o `JWT_SECRET` e válido por 10 min.
Não troque o `state` por um `companyId` solto — qualquer um chamaria o callback
com o id de outra empresa e plantaria a própria conta nela. Mesma regra do
Google Calendar.

Ela responde **200 mesmo no erro**, de propósito: a página precisa carregar para
avisar o opener e se fechar. Um 4xx deixaria o popup numa tela de erro do
navegador e o modal esperando para sempre.

### Falta na Meta para funcionar

O código está pronto e loga o motivo exato quando falha. Na Meta é preciso:

1. ~~Adicionar o produto **Instagram** ao app "Coex Destaque-se" → *API setup
   with Instagram login*~~ — feito em 2026-08-06. App ID `1703199080967894`;
   o secret está no stack file da VPS e **não** no git.
2. ~~Cadastrar o **OAuth redirect URI** exato, sem barra no fim:
   `https://api2.destaqueseagora.com.br/instagram/callback`~~ — feito;
   conferido em 2026-08-07 contra a URL de exemplo do painel. Divergiu, a Meta
   recusa antes de chegar no nosso código.
3. As permissões, no mesmo lugar:

   | Permissão | Para quê |
   |---|---|
   | `instagram_business_basic` | ler o perfil da conta |
   | `instagram_business_manage_messages` | enviar e receber DM, e inscrever nos webhooks |

   São só duas. Comentários, publicação e insights têm escopo próprio e não
   são pedidos — permissão que o produto não usa é motivo de recusa no App
   Review. **Nada de `pages_*`**: elas pertenciam ao fluxo por Página e não
   existem aqui (era o `pages_messaging` esquecido que travou a primeira
   conexão real).

   **Cuidado com os nomes quase iguais.** Em 2026-08-07 o caso de uso do App
   Review estava com `instagram_basic`, `instagram_manage_messages`,
   `pages_show_list` e `pages_read_engagement` — as quatro do fluxo **por
   Página**, que não usamos — e **sem** `instagram_business_manage_messages`,
   que é a que importa. `instagram_basic` e `instagram_business_basic` são
   permissões diferentes de fluxos diferentes; aprovar a errada não desbloqueia
   nada. Antes de remover as `pages_*`, confira se não estão amarradas ao caso
   de uso **do WhatsApp** — mexer nele é o que derruba a Coexistência.
4. ~~Configurar o **webhook do produto Instagram** com o field `messages`,
   apontando para a mesma callback
   `https://api2.destaqueseagora.com.br/webhooks`~~ — feito; `subscribed_apps`
   confirmou o field `messages` em 2026-08-07. O `body.object` continua
   `"instagram"`, então o `OfficialWebhookController` roteia igual.
5. **App Review** para `instagram_business_manage_messages` — **é o único
   bloqueio que resta**. Sem Advanced Access, só conta com papel no app
   consegue conversar; foi essa a causa do `#100`, provada abaixo com duas
   contas no mesmo dia ("A prova: duas contas, mesmo código"). É o mesmo
   gargalo do `whatsapp_business_manage_events` das conversões. Para testar
   antes, adicione a conta como **Testadora do Instagram** em Funções do app →
   Funções e **aceite o convite** no app do Instagram (Configurações → Apps e
   sites → Convites de testador). Adicionar sem aceitar não vale.

**Permissão acrescentada depois exige reconectar** — token já emitido não ganha
escopo novo.

Pré-requisito do cliente: conta **Comercial ou de Criador**, com "Permitir
acesso a mensagens" ligado nas configurações de privacidade do Instagram.
**Página do Facebook não é mais necessária.**

### O `IGApiException #100` — resolvido em 2026-08-07

Ficou aberto um dia e vale guardar, porque o sintoma não parece com a causa.

**O sintoma.** Toda chamada a `graph.instagram.com` com um token IGAA válido
voltava `IGApiException #100 Unsupported request - method type: <verbo>`,
ecoando o verbo enviado — GET *e* POST, `/access_token` e `/me` igualmente.
Isso é o que a Graph responde quando não consegue **rotear**, então parecia
endpoint errado ou app mal configurado. O código chegou a ser conferido linha a
linha contra a referência da Meta, sem achar nada — porque não havia nada.

**A causa: a conta não tinha papel no app.** Sem Advanced Access, a API do
Instagram só atende conta que seja **Testadora do Instagram**. O OAuth emite o
token normalmente, com os escopos concedidos, e a API recusa depois — o erro
não menciona permissão em lugar nenhum. **Token bom + tudo recusado = procure
papel da conta no app, não o payload.**

Medido em 2026-08-07 com um token real, depois do convite aceito:

| Chamada | Antes | Depois |
|---|---|---|
| `GET /me` (e `/v21.0/me`, `/v23.0/me`) | `#100` | `@totaltechregistro`, BUSINESS |
| `GET me/subscribed_apps` | — | já inscrita, field `messages` |
| `GET me/conversations` | — | conversas reais |
| `GET /refresh_access_token` | `#100` | token de 60 dias |

Dois achados de passagem, que valem para o código:

- **Os dois ids existem mesmo e são diferentes**: `user_id`
  `17841449794283839` e o app-scoped `id` `27825697633764117`. O handler do
  webhook casa pelos dois — mantenha assim (armadilha nº 4 acima).
- **O `/me` devolve o `id` app-scoped sem ser pedido**, mesmo com
  `fields=user_id,username`. É de lá que sai o `instagramAppScopedId`.

#### A prova: duas contas, mesmo código, mesmo app

No mesmo dia, minutos depois de a `@totaltechregistro` conectar inteira, o
Fabio tentou conectar **outra** conta, que não era testadora. Log de produção:

```
10:29:16  totaltechregistro  → token curto (210 chars) → 60 dias → perfil → webhook  OK
10:48:37  a outra conta      → token curto (211 chars) → #100 Unsupported request
```

Mesmo binário, mesmo app, mesmo endpoint, minutos de diferença. **A única
variável era o papel da conta no app.** Se o `#100` reaparecer algum dia, é
isso — não perca tempo no payload.

Repare também que a conta não testadora recebeu **duas** permissões, as que a
nossa URL pede. As cinco que aparecem no token da `@totaltechregistro` vieram
do token gerado à mão no painel da Meta, **não** do nosso fluxo — o `scope` do
código está certo.

E foi aqui que a decisão de tornar o `promoverToken` **fatal** se pagou no
mesmo dia: a conexão falhou na hora, com mensagem na tela. No código anterior
ela teria sido salva com token de 1h e validade nula, e o defeito apareceria
uma hora depois, longe de quem clicou.

### O que foi simplificado em 2026-08-07

As duas cascatas temporárias que existiam enquanto o `#100` estava aberto
foram colapsadas, agora que se sabe qual caminho responde:

- **`promoverToken`: uma chamada, e falhar derruba a conexão.** Só
  `ig_exchange_token`. O `ig_refresh_token` saiu porque nunca poderia ter
  funcionado ali: o que chega é o token **curto** recém-saído da troca do
  `code`, e o refresh só aceita token já longo e com ≥24h de vida. Renovar é
  papel do job diário. E a tolerância à falha saiu junto — ela era muleta do
  `#100`; sem o obstáculo, seguir com o token do login só produziria uma
  conexão que salva bonito, funciona por uma hora e morre sozinha.
- **`buscarPerfilDaConta`: só `/me` sem versão.** As outras duas sondagens
  nunca foram necessárias. Continua **não** derrubando a conexão: o `user_id`
  já vem da troca do `code`, e o `/me` só acrescenta o `@usuario`, cosmético.

O filtro `instagramTokenExpiresAt IS NULL` **continua** no job diário, embora
conexão nova não nasça mais com validade nula: as criadas antes de 2026-08-07
ficaram assim no banco.

A inscrição no webhook (`subscribeInstagramAccount`) **continua fatal** —
conexão que não recebe webhook não é conexão, só parece uma.

### `force_reauth=true` na URL de consentimento (2026-08-07)

Sem ele, um navegador já logado numa conta do Instagram pode atravessar a tela
de consentimento sem perguntar nada e conectar **a conta errada**, calada — e o
sintoma seria "conectou, mas nenhuma DM chega", longe da causa. Mesma razão do
`prompt=consent` na Agenda do Google. Não remova.

O `scope` da nossa URL continua com **duas** permissões. A URL de exemplo que o
painel da Meta exibe pede cinco e **não tem `state`** — ela serve para testar à
mão, nunca para o CRM: sem o `state` (JWT de 10 min) o callback público não sabe
de qual empresa é a conexão, que é justamente a proteção descrita abaixo.

---

## Telegram: bot comum + Telegram Business (2026-10-05)

Canal `telegram`, nativo (Bot API), no ar desde 05/10 (`306aadc`). **Conectado
a um bot, não a um número**: o Telegram só integra por bot, e conectar a conta
pessoal por MTProto (GramJS) foi descartado — viola os termos e arrisca banir
a conta. **Nada foi provado com bot real ainda**: o deploy foi conferido
(migration, rotas 401/404, bundle), mas nenhuma mensagem de verdade passou.

- Serviços: `services/TelegramServices/` (`telegramApi`, `TelegramConnectService`,
  `HandleTelegramWebhook`, `SendTextMessageTelegram`, `SendMediaMessageTelegram`).
- Webhook público `POST /telegram/webhook/:whatsappId`
  (`TelegramWebhookController`), **sem `isAuth` — tem de continuar assim**.
- Helpers puros: `mensagemDoTelegram`, `motivoDoTelegram`,
  `metodoDeEnvioDoTelegram`. Plugado nos dispatchers `SendWhatsAppMessage` e
  `SendWhatsAppMedia` e no `StartWhatsAppSession`, como o Instagram.
- Colunas `Whatsapps.telegram*` (token, botId, username, webhookSecret e as
  três do Business) e `Contacts.telegramBusinessConnectionId`.

### Duas formas, o mesmo bot

1. **Bot comum**: o cliente abre `t.me/seubot` e escreve. O bot **não inicia
   conversa** (precisa do `/start`), mas não há janela de 24h nem template.
2. **Telegram Business** (conta **Premium**): o bot é ligado à conta em
   Configurações → Telegram Business → Chatbots, e o que chega na conta entra
   no CRM; a resposta sai em nome da conta. Exige **Business Mode ligado no
   @BotFather** — sem ele o Telegram não entrega `business_message`, e o
   sintoma é "conectou e não chega nada da conta".

No Business, `chat.id` é sempre o cliente; `fromMe` é `from.id !== chat.id`
(o dono respondeu pelo app: entra como "pelo celular", vai para Equipe e pausa
o agente, igual ao eco da Coexistência). **O caminho de resposta é por
contato**: `Contacts.telegramBusinessConnectionId` guarda por onde a ÚLTIMA
mensagem chegou (nulo = direto ao bot), e o envio responde pelo mesmo.

### Decisões que não são preferência

- **Webhook autenticado por `secret_token`**: o segredo é por conexão, vem no
  header `X-Telegram-Bot-Api-Secret-Token` e é comparado em tempo constante.
  Segredo errado e conexão inexistente dão o MESMO 401. Responde 200 antes de
  processar (o Telegram reentrega o que não recebe 200) e processa em
  `emFilaPorChave` por conversa.
- **O token nunca sai por API**: `Whatsapp.toJSON` apaga `telegramBotToken` e
  `telegramWebhookSecret` e devolve só `telegramHasToken`. Salvar com o campo em
  branco mantém o guardado.
- **A URL de download de arquivo do Telegram contém o token.** Nunca é
  guardada nem vai ao navegador: mídia e foto de perfil são baixadas e servidas
  como cópia local (`public/`). Limite de download de 20 MB (`getFile`).
- **Um bot = um webhook.** O mesmo bot em duas conexões é recusado, mesmo entre
  empresas; senão a última a registrar roubaria as mensagens da outra, calada.
- **Registro do webhook**: na criação é DEPOIS de gravar a linha (a URL leva o
  id) e a linha é desfeita se falhar; na edição é ANTES de gravar. "Tentar
  novamente" re-registra. Desconectar remove o webhook e apaga o token.
- **`Messages.id` é `tg_<botId>_<chatId>_<message_id>`**: o id do Telegram é um
  inteiro POR CONVERSA e a chave é global.
- **O contato é o `chat.id`, não telefone** (como o IGSID do Instagram): fica
  fora de cobrança, SMS, ligação, template e campanha. A mesma pessoa no
  WhatsApp e no Telegram são dois contatos.
- **Só conversa privada.** Grupo e canal são ignorados (log).
- **Sem ack de entrega/leitura**: o Telegram não informa a bots, então o teto é
  `ack 2` (enviada).
- **Gravação do painel vira nota de voz** (Ogg/Opus, `sendVoice`), pelo mesmo
  `converterParaNotaDeVoz` do canal oficial. Foto só JPEG/PNG; WebP, GIF e
  vídeo não-MP4 vão como documento. Legenda acima de 1024 caracteres sai como
  mensagem separada.
- **Localização recebida** é gravada com a URL `maps.google.com/maps?q=lat,lng`,
  a que a tela reconhece como card.
- Envio de arquivo usa `fetch`/`FormData` nativos do Node 20 (o projeto não tem
  `form-data`).

### Para conectar uma conta

1. @BotFather → `/newbot` → copiar o token; ligar o **Business Mode** do bot.
2. CRM → Conexões → Telegram → colar o token → salvar.
3. Conta Premium → Telegram Business → Chatbots → escolher o bot.
4. Confirmar no log `Telegram: conta Business ... ligada à conexão N`.

**Não confirmado**: o tratamento de `edited_business_message` e
`deleted_business_messages` segue a documentação, e o Telegram pode não entregar
o `business_message` da resposta que o PRÓPRIO bot envia (o `findByPk` pelo id
evita duplicar, se entregar). Confira no primeiro uso real.

26 testes: `helpers/__tests__/telegram.spec.ts` (21) e
`controllers/__tests__/TelegramWebhookController.spec.ts` (5).

---

## Messenger nativo: Página do Facebook (2026-10-05)

Canal `messenger`, no ar desde 05/10 (`b2882a6`) e **provado com Página real no
mesmo dia** (conexão 110, empresa 77): mensagem do cliente entrou com o nome do
perfil resolvido, a resposta automática da Página entrou como "pelo celular"
(eco) e a resposta enviada pelo CRM saiu sem erro. Não confundir com `hub` +
`hubChannel: "facebook"` (NotificaMe). Molde: o Instagram — mesma callback
`/webhooks`, agora com `object: "page"`.

**Conectou SEM App Review**, porque quem conecta tem papel no app: a Meta
libera as permissões de Página para administradores/desenvolvedores/testadores
mesmo sem aprovação. **Um cliente de fora, sem papel no app, continua
bloqueado** até `pages_messaging` e `pages_show_list` serem aprovadas (mesmo
caso do Instagram antes da aprovação). Na conta de teste o login listou **45
Páginas** — o seletor do modal existe por isso.

- Serviços: `services/MessengerServices/` (`messengerApi`,
  `MessengerConnectService`, `HandleMessengerWebhook`, `SendTextMessageMessenger`,
  `SendMediaMessageMessenger`, `DesconectarMessengerService`).
- Conectar: `GET /messenger/config`, `GET /messenger/auth-url` (admin),
  `GET /messenger/callback` (**pública**, empresa pelo `state` com `purpose`
  próprio). Colunas `Whatsapps.messengerPageId/PageName/PageToken`.
- **Estado das permissões em 05/10** (`devtools_app_review privileges`, app
  `1353333190047603`): o Instagram está aprovado (Advanced Access); **nenhuma
  permissão de Página está aprovada** — `pages_show_list` e
  `pages_read_engagement` constam `REJECTED` e `pages_messaging` nunca foi
  pedida. Sem o App Review, só contas com papel no app conectam. É o prazo real
  deste canal, não o código.

### Para funcionar

1. **Env no stack file**: `MESSENGER_REDIRECT_URI=https://api2.destaqueseagora.com.br/messenger/callback`
   (exato, sem barra no fim). `FACEBOOK_APP_ID/SECRET` já existem. Opcional:
   `MESSENGER_CONFIG_ID` — apps em "Facebook Login for Business" não aceitam
   `scope`; aí é preciso uma **configuração de login própria do Messenger**
   (`pages_show_list`, `pages_messaging`, `pages_manage_metadata`). **Nunca
   mexer na do WhatsApp.**
2. **Meta** — duas travas que aparecem em sequência, e a primeira não tem
   cara de redirecionamento:
   - *"O domínio dessa URL não está incluído nos domínios do app"*: o campo
     **Domínios do app** (Configurações → Básico) tinha só `atende` e
     `agentefixai`; foi preciso `destaqueseagora.com.br` (cobre `api2`).
   - o `MESSENGER_REDIRECT_URI` em Facebook Login → "Valid OAuth
     redirect URIs" (`oauth_redirect_uris` estava `null`).

   Conferem-se pelo MCP da Meta: `devtools_app basic_settings` (`base_domains`)
   e `advanced_settings` (`oauth_redirect_uris`).

   Produto Messenger com o webhook do objeto
   **Page** apontando para `/webhooks` com o mesmo verify token, assinando
   **só `messages` e `message_echoes`**. A lista de campos é por objeto: não
   mexe nos do WhatsApp nem do Instagram.
3. Cada Página é inscrita pelo CRM (`POST /{page}/subscribed_apps`) ao salvar a
   conexão — sem isso nada chega. A inscrição é FATAL de propósito.

### Decisões

- **O eco é separado do Instagram**: aqui só chega por `message_echoes`
  (assinar o campo), com `is_echo` dentro de `messaging`. O que o CRM mandou já
  está no banco pelo `mid`; o que não está foi digitado pelo celular ou pelo
  Business Suite → "pelo celular", Equipe, agente pausado.
- **Login por redirecionamento**: o popup devolve ao opener só `{ handle,
  pages: [{id,name}] }`; os tokens das Páginas ficam no Redis (15 min). O
  admin escolhe a Página no modal; o token troca por handle+`pageId` no
  servidor (`ResgatarPagina`). Token de Página vindo de token de usuário de
  longa duração **não expira** — não há job de renovação.
- **Página repetida é recusada**: o webhook é por Página, e duas conexões a
  disputariam.
- **Janela de 24h, sem template**; fora dela o envio tenta UMA vez a tag
  `HUMAN_AGENT` (7 dias, é um recurso à parte do App Review). Falhando, sobe o
  erro de janela fechada. `motivoDaFalhaNoEnvio` ganhou o canal `messenger` e o
  subcódigo 2018278.
- Contato = PSID (não é telefone): fora de cobrança, SMS, ligação, template.
- Anexo enviado por URL pública na RAIZ de `public/`; legenda vai como segunda
  mensagem. `ack` 1 no envio (não tratamos `message_deliveries`/`message_reads`).
- Não tratados ainda: `messaging_referrals` (origem por anúncio Click to
  Messenger), leitura/entrega, reações.

12 testes em `helpers/__tests__/messenger.spec.ts`.

---

## Em provedor de mensageria, HTTP 200 não é entrega (2026-08-31)

Três provedores diferentes já custaram tempo aqui pelo mesmo motivo, e um
quarto foi levantado com a mesma forma. Deixou de ser coincidência e virou o
primeiro palpite: **ao integrar um provedor de mensagem, o código HTTP não diz
se a mensagem saiu.**

Este bloco vive fora da seção de qualquer provedor de propósito. Enterrado na
seção da Comtele, ele só seria encontrado por quem já estivesse mexendo na
Comtele — e quem vai tropeçar nisto é justamente quem está integrando o
próximo.

### Forma 1 — a recusa vem DENTRO do 200

| provedor | onde | seção |
|---|---|---|
| Comtele, API antiga | `Success: false` | Campanhas por SMS |
| Comtele, API nova | `hasError` | A conta de SMS é do cliente |
| Google Ads | `partialFailureError` | Origem do lead, fatia 3 |

No Google Ads é pior do que parecer 200: **sem `partialFailure: true`, um
`gclid` não reconhecido derruba a requisição inteira** com erro genérico — o
campo existe para transformar "tudo falhou" em "esta linha falhou", e o preço é
que a recusa passa a chegar no corpo de uma resposta bem-sucedida.

Aqui a defesa é uma linha: ler o corpo antes de declarar sucesso.

### Forma 2 — a recusa chega DEPOIS, por outro caminho

É a cara: a Meta **aceita** o `POST`, devolve `wamid`, e a recusa aparece
minutos depois no webhook, em `statuses[].errors[]`.

Medido na produção em 2026-08-17 (empresa 9, contato com a janela de 24h
fechada havia 5 dias): o envio **não deu erro nenhum**. A mensagem foi gravada
com `ack: 1` e ficou com o **reloginho para sempre**. A prova está no banco — a
linha tinha `updatedAt` **igual** ao `createdAt`: nenhum status jamais foi
aplicado a ela.

E a causa não era a Meta, era nossa, repetida nos quatro webhooks:

```ts
if (ack > messageToUpdate.ack) { ... }   // failed → 0, e 0 nunca é > 1
```

Na escala do Baileys **a falha é o ZERO**, não o topo. Comparar com `>` puro
descartava toda recusa em silêncio: sem `update`, sem socket, sem log. Era por
isso que o `ack 0` com bloqueio vermelho, feito em 2026-08-07, quase nunca
aparecia — o caminho que o produz estava fechado.

Quem decide hoje é `helpers/ackDaMensagem.deveAplicarAck`, com duas regras:
falha **vence** qualquer progresso, e falha é **terminal**.

### O que perguntar ao integrar o PRÓXIMO provedor

1. **O corpo do 200 tem campo de erro?** Comtele, Google Ads e Dizparos têm, com
   três nomes diferentes. Procure antes de tratar 200 como sucesso.
2. **Existe um segundo canal por onde a recusa chegue depois?** Webhook,
   relatório, consulta de status. Se existir, ele precisa de um lugar para
   gravar o motivo — é o que `Messages.failureReason` faz desde 2026-08-17.
3. **O provedor devolve um id da mensagem?** Sem ele não há como casar o aviso
   posterior com a mensagem que saiu. A Comtele nova **não devolve** (`object`
   vem nulo), e por isso ali não há o que conciliar; o Dizparos devolve
   `reference`, que é o mesmo campo que volta no webhook de status.
4. **"Aceito" não é "entregue", e nem sequer é "não cobrado".** Em 2026-08-25
   uma mensagem foi aceita pela Comtele, **cobrada** (o saldo caiu de 1,0 para
   0,8) e não chegou ao aparelho — nas duas rotas. Aceitação é recibo de
   protocolo, não de entrega.

### O quarto: o Dizparos, com as DUAS formas ao mesmo tempo

Levantado em 2026-08-31, e é o exemplo que fecha a lista:

- no corpo do 200, um array `errors` (lista negra, ANATEL inválida, "não
  perturbe", telefone duplicado) — a **forma 1**;
- e por webhook depois, com tipos próprios (`2003` não entregue, `2004`
  rejeitado no broker, `1004` lista negra) — a **forma 2**.

> Este parágrafo dizia que ele **não estava no ar** e que faltava uma chave
> para provar o envio. Deixou de valer: o provedor está implementado e
> conferido contra a API real, e desde 2026-09-02 a forma 2 é recebida e
> guardada — ver *"O status de entrega do SMS volta por webhook"*.

#### E uma TERCEIRA forma: o motivo dentro de um 4xx (2026-09-25)

Queixa do Fabio: *"está dando erro no envio de SMS"*. Medido na produção: das
15 mensagens da tabela, **uma funcionou** (02/09) e as **14 seguintes foram
recusadas**, todas com o mesmo `statusDetail`:

```
No valid messages found
```

Que não diz nada. Reproduzindo a chamada à mão, com o texto EXATO lido do
banco, a API respondeu:

```
HTTP 422 {"message":"No valid messages found",
  "errors":[{"phone":"…","error":"The message must be less than 160 characters"}]}
```

São **duas** coisas, e as duas eram nossas:

1. **O motivo não chegava.** `detalheDoErro` lia `data.message` PRIMEIRO e
   parava ali — e o `message` do Dizparos é o título genérico; a explicação
   mora em `errors[].error`. Pior: o ramo do `errors` fazia `join("; ")` sobre
   **objetos** (`{phone, error}`), que teria escrito `[object Object]`. Hoje os
   dois vêm juntos: *"No valid messages found: The message must be less than
   160 characters"*.
2. **Nada avisava do teto.** O contador das telas sempre falou de SEGMENTOS,
   que é cobrança — e mensagem de dois segmentos é normal. O Dizparos, porém,
   **recusa acima de 159 caracteres**, e isso o contador não tinha como dizer.

`ProvedorSms.limiteDeCaracteres` (159 no Dizparos, ausente na Comtele) é
declarado pelo provedor, e não cravado: a Comtele não tem esse teto, e um
número global inventaria uma regra para quem não a tem. O `SendSmsService`
confere **antes de gastar a chamada** e devolve o motivo `texto_longo` com a
frase pronta — *"A mensagem tem 163 caracteres e o provedor dizparos aceita no
máximo 159. Encurte o texto."*

**A recusa por teto NÃO vira linha em `SmsMessages`**, e isso é a régua daquela
tabela ("chegou ao provedor") sendo respeitada: misturar a recusa nossa com a
dele faria as duas pedirem a mesma reação, e elas pedem reações opostas — uma
se conserta encurtando o texto, a outra olhando a conta.

O `POST /sms/preview` passou a devolver `limiteDoProvedor` e `provedor`, e os
dois contadores (`CampoDeSms` da automação e `SmsSegmentCounter` da campanha,
do funil e da tela de SMS) escrevem **"Não vai ser enviada"** em vermelho com
fundo, e não só a contagem. É o aviso que faltava: a automação de follow-up da
Empresa 1 nasceu com 163 caracteres e falhou **oito vezes** sem ninguém ter
como saber por quê.

**Os textos configurados continuam longos até alguém encurtar.** Na Empresa 1:
a automação "Cadencia de Follow up" (163) e o texto padrão de cobrança
(`Settings.financeChargeMessage`, 197 antes de expandir as variáveis). O código
agora avisa; o texto é decisão de quem escreve.

#### E o "R$" custava o dobro, por um espaço invisível

Achado ao conferir o texto encurtado: `toLocaleString("pt-BR", { style:
"currency" })` separa o símbolo do número com **U+00A0**, o espaço
não-quebrável. Ele não existe no GSM-03.38, então joga a mensagem inteira para
UCS-2 — o segmento cai de 160 para 70 caracteres e **toda cobrança por SMS com
`{{valor}}` custava o dobro**. Medido no render real da Empresa 1: 85
caracteres saindo como **2 segmentos**.

O contador da tela até acusava, e é isso que torna o caso instrutivo: ele
mostrava como culpado um caractere que, na tela, é um espaço igual aos outros.
Ninguém tem como agir sobre esse aviso.

**O sintoma estava anotado no TESTE, e não corrigido no código** — a
comparação fazia `.replace(/ /g, " ")` antes de conferir o valor. Hoje o
`formatarDinheiro` troca o NBSP por espaço comum (os dois desenham a mesma
coisa; no WhatsApp e no e-mail era inofensivo, e no SMS era metade da fatura) e
o teste afirma o contrário do que afirmava.

> **Cuidado ao testar isto à mão.** Foi assim que o diagnóstico quase errou:
> escapando o texto no shell eu tirei os acentos sem perceber, o envio passou
> (157 caracteres), e a conclusão teria sido "o acento é o problema". Um
> segundo teste com texto CURTO e acentuado passou — foi ele que mandou a
> suspeita para o tamanho. Leia o corpo do BANCO em vez de redigitá-lo.

## `[]` é truthy: "Mensagem enviada" sem enviar nada (2026-09-10)

`helpers/temMidiaNoEnvio.ts`. As três rotas de envio faziam `if (medias)`. Com
`upload.array("medias")` do multer, um corpo **multipart sem arquivo nenhum**
chega como `req.files = []` — e **`[]` é truthy**:

```ts
if (medias) {                          // [] entra aqui
  await Promise.all(medias.map(...));  // não faz nada
} else {
  await SendWhatsAppMessage(...);      // nunca alcançado
}
return res.send({ mensagem: "Mensagem enviada" });   // mente
```

A rota respondia **200 "Mensagem enviada"** e não mandava nada: sem mensagem no
banco, sem linha de log, sem erro em lugar nenhum. Quem chama é o agente de IA,
por `POST /api/messages/send`, e o nó HTTP do n8n estava como
`multipart-form-data` — que é o padrão que ele herda do nó que manda imagem.

**Provado na produção, duas chamadas idênticas ao mesmo número e token:**

| corpo | resposta | chegou? |
|---|---|---|
| `multipart-form-data` sem arquivo | 200 "Mensagem enviada" | **não** |
| `application/json` | 200 "Mensagem enviada" | sim, `ack 3` |

Depois da correção, a MESMA chamada multipart grava a mensagem e volta `ack 3`.

**O painel escapou por acidente**: para texto ele manda um objeto (axios → JSON),
então `req.files` fica `undefined`, que é falsy. Bastava alguém trocar aquele
`post` por `FormData` para o painel inteiro emudecer igual.

Os três lugares tinham o mesmo `if (medias)` — `store` (painel), `send` (API
externa) e `sendMessageFlow` — e passam pelo helper. Ele existe para carregar a
explicação: **o `if (medias)` parece certo lendo, e é por isso que sobreviveu.**
O `FlowBuilderController` já fazia certo (`medias.length === 0`).

O teste do controller **reprova o código antigo**, e o detalhe que importa é que
o teste de "responde sucesso" passa nas DUAS versões — era a resposta que mentia,
não a que faltava.

### Mensagem ENVIADA não tem `contactId` — não meça por ele

Isto fez o diagnóstico deste próprio defeito errar, e vale para qualquer
investigação de "este contato não foi respondido". Medido na base inteira, nas
mensagens `fromMe` de 7 dias:

| `origin` | total | **sem `contactId`** |
|---|---|---|
| `ai` (API externa) | 32.932 | **32.932** |
| `user` (painel) | 5.674 | **5.674** |
| `system` | 11 | **11** |
| `phone` (eco da Coexistência) | 24.037 | 0 |

**Só o eco preenche a coluna** — os senders não a preenchem, e nunca
preencheram. Então:

```sql
-- MENTE: devolve zero mesmo quando a resposta existe
JOIN "Contacts" c ON c.id = m."contactId" WHERE c.number = '...'

-- CERTO: a saída pertence ao TICKET
JOIN "Tickets" t ON t.id = m."ticketId" JOIN "Contacts" c ON c.id = t."contactId"
```

Foi por esse join que se concluiu que dois contatos da ITV Manaus "não tinham
uma única mensagem de saída". Pelo ticket, um deles tinha resposta do agente às
18:05 UTC daquele dia. O buraco de atendimento existiu — 14:03 → 18:02 UTC, com
19 a 33 mensagens chegando por hora —, mas a régua por contato não é a que o
prova; quem prova é contar as saídas `origin='ai'` por hora, sem tocar em
`Contacts`.

9 testes em `helpers/__tests__/temMidiaNoEnvio.spec.ts` (5, um deles afirmando
que `Boolean([])` é `true`) e `controllers/__tests__/MessageController.send.spec.ts` (4).

---

## A escala de `ack` é UMA, e é a do Baileys (2026-08-07)

```
0 não entregue · 1 pendente · 2 enviada · 3 entregue · 4/5 lida
```

Quem interpreta é `MessagesList.renderMessageAck`. **Todo canal novo tem de
traduzir o status dele para esta escala** — ela veio primeiro e é a que a tela
lê.

O canal oficial gravava um número a menos em tudo (`sent → 1`, `delivered → 2`,
`read → 3`) e `failed → 5`. Escala errada **não dá erro em lugar nenhum**: só
mente na tela, e mentiu por meses em três frentes ao mesmo tempo —

1. **Enviada com relógio**, porque 1 é "pendente" (2.476 mensagens). Pior no
   eco da Coexistência, que nascia com `ack: 1` fixo e quase nunca recebe
   atualização de status da Meta — ficava preso para sempre. Hoje nasce com 2:
   o eco só existe porque a mensagem **já saiu** do aparelho.
2. **Lida aparecendo como só entregue** (2.625).
3. **Falhou aparecendo como LIDA, em verde** (38). O atendente acreditava no
   envio de mensagem que a operadora recusou. Era o pior dos três.

O mapa correto está em `HandleOfficialWebhook.mapStatusToAck`, e `ack 0` agora
desenha um bloqueio vermelho ("Não entregue"). Sem ele, `failed → 0` só trocaria
a mentira por invisibilidade.

O histórico do canal oficial foi convertido em 2026-08-07 (`3→4`, `2→3`, `1→2`,
`5→0`, nesta ordem, senão uma conversão pega a outra). O recorte foi por
`updatedAt < deploy`: mensagem antiga que recebeu status **depois** do deploy já
estava na escala nova. As 4.681 do uazapi não foram tocadas — outro escritor, já
correto.

---

## O que a Meta manda e o CRM não sabia mostrar (2026-08-19 e 2026-08-24)

`helpers/conteudoDaMensagemOficial.ts` é o parser do que chega pelo canal
oficial. Ele traduz cada `type` da Cloud API num corpo de mensagem.

### Ele nasceu porque 200 mensagens por dia viravam balão em branco

Commit `f4a98b6`, 2026-08-19. Antes dele o webhook só sabia ler texto e mídia;
qualquer outro tipo era gravado **sem corpo e sem mídia** — balão vazio no meio
da conversa —, e o caminho não logava nada, então ninguém sabia sequer QUAL
tipo era. Medido no banco em 2026-08-24:

| Balão vazio recebido | Quantidade | Empresas |
|---|---|---|
| Antes de 19/08 | **17.304** | 18 |
| De 19/08 em diante | 589 | 17 |

**A consequência disso atravessa o suporte:** a partir de 19/08 o painel passou
a NOMEAR o que antes escondia, e as frases novas ("Mensagem não suportada pelo
WhatsApp Business…") leem como defeito recém-introduzido. Não são. Quando um
cliente reclamar delas, o primeiro passo é dizer isso — e o segundo é olhar
qual dos quatro casos abaixo é o dele, porque dois são nossos e dois não.

### Os quatro casos, medidos em 2026-08-24

| O que chega | Msgs | Empresas | De quem é |
|---|---|---|---|
| `Message type is currently not supported` | 166 | 15 | da Meta |
| `edit` — o cliente **editou** a mensagem | **61** | 14 | **nosso** |
| `revoke` — o cliente **apagou** a mensagem | **56** | 13 | **nosso** |
| `This message is currently unavailable` | 30 | 10 | da Meta |

**Não é de uma empresa só.** A queixa chegou pela Erick - Word Tech (empresa 23),
que tinha 12 dos casos — o 8º lugar entre 15 empresas, contra 36 da Heisentech.
Na Word Tech aquilo era **2% das 603 mensagens recebidas** desde 20/08: chama
atenção porque a linha é conspícua no meio da conversa, não porque seja
frequente. Antes de investigar "o que essa empresa tem de diferente", conte nas
outras.

### `edit`/`revoke`: o código existia e só um caminho o chamava

`services/WABAServices/AplicarEdicaoOuRemocao.ts`.

O `HandleOfficialWebhook` tratava os dois desde a Coexistência — mas **só no
eco** (`message_echoes`), que é quando a LOJA apaga ou edita pelo celular.
Quando é o CLIENTE, a mesma coisa chega em `messages[]` e caía no `default` do
parser, gravando `Mensagem de tipo "edit" ainda não exibida pelo CRM`.

E o payload dos dois lados é **idêntico** — conferido no log de produção, não
deduzido:

```json
{"type":"edit",   "edit":{"original_message_id":"wamid…","message":{"type":"text","text":{"body":"ok"}}}}
{"type":"revoke", "revoke":{"original_message_id":"wamid…"}}
```

Por isso é **uma implementação com dois chamadores**. Duas divergiriam
justamente no silêncio: um lado marcaria a mensagem como apagada e o outro não,
e a conversa contaria histórias diferentes conforme quem apagou.

#### O estrago era maior que a linha de lixo

- **No `edit`, a mensagem ORIGINAL ficava com o texto errado.** As correções
  reais medidas em produção são exatamente as que mais importam: `"ok"`,
  `"TV TCL"`, `"12 anos"`, `"Ai desculpa eu não vi"`.
- **No `revoke`, a mensagem apagada continuava aparecendo**, como se o cliente
  não tivesse apagado nada.
- **E ressuscitava atendimento fechado.** No caminho do cliente isso rodava
  depois do `FindOrCreateTicketService`, que reabre em `pending` — apagar uma
  mensagem de uma conversa antiga reabria o atendimento e ainda deixava lixo
  dentro dele. É por isso que a chamada entra **antes** de tocar em contato e
  ticket, e não é arrumação de código.

#### Original não encontrada devolve `true`, não `false`

É o detalhe que impede o balão de lixo, e o mais fácil de "consertar" errado.
`false` significa "não era alteração, siga e grave" — e o webhook gravaria a
linha de novo. Original ausente é caso NORMAL (mensagem anterior à conexão, ou
que falhou no download): não há o que atualizar, e não há o que criar. Tem
teste com esse nome.

O socket é `action: "update"` na sala do ticket, nunca `create`: a mensagem não
é nova, e `create` duplicaria o balão na tela de quem estivesse com a conversa
aberta. Falha de socket não desfaz a gravação — script de linha de comando não
tem `getIO()`, e um erro ao AVISAR não pode desfazer o que já aconteceu.

### O ramo `unsupported` era o único sem log, e por isso o único sem diagnóstico

Os 166 `Message type is currently not supported` **continuam sem explicação**: a
frase que a Meta devolve não diz o tipo, e aquele `case` não logava o payload —
só o `default` logava. Foi exatamente o log do `default` que permitiu
diagnosticar o `edit` e o `revoke` no mesmo dia.

Desde 2026-08-24 ele loga, cortado em 600 caracteres como o outro.

**O tipo e o código vão NA FRENTE da linha, e isso foi aprendido errando.** A
primeira ocorrência real em produção, minutos depois do deploy, saiu assim:

```
"unsupported":{"type":"unk        ← cortado exatamente aqui
```

Os campos que respondem a pergunta ficam no **fim** do objeto que a Meta manda,
que é onde o corte bate: o log existia e escondia justamente a resposta que ele
foi criado para dar. Tem teste com o payload inflado, para o corte cair antes do
fim como em produção.

**O que a primeira leitura já ensinou:** no código **131060** ("This message is
unavailable") a Meta manda `unsupported: {type: "unknown", raw_type: "unknown"}`
— **ela própria não sabe dizer o tipo**. Nesse caso não há o que tratar do nosso
lado, e a frase na conversa é o melhor que dá para fazer.

**Desde 2026-11-03 (`e796bfe`) o balão é um aviso em português, não o motivo cru da Meta**
(`avisoDeNaoSuportada` em `helpers/conteudoDaMensagemOficial.ts`): álbum → "peça para reenviar as fotos uma
a uma"; resto/131060 → "peça para reenviar como texto, foto ou áudio comum"; eco da loja pelo celular
(`parseIncomingMessage(echo, { eco: true })`) → "o cliente recebeu normalmente, só não aparece aqui". O motivo
da Meta continua no log. Medido: ~1.100 em 7 dias, 30+ empresas, álbum (131051) é o mais comum; a TecNew
abriu chamado achando que era erro do CRM.

O outro caso (`Message type is currently not supported`, 166 ocorrências) ainda
não apareceu com log. Suspeita registrada como suspeita, não como diagnóstico: a
Word Tech é Coexistência, e a Coexistência desabilita mensagem temporária, "ver
uma vez" e localização ao vivo. Confira o `raw_type` no log antes de afirmar.

### O que NÃO tem correção

`This message is currently unavailable` e o `unsupported` são a Meta dizendo que
não entrega aquele conteúdo. Não há segunda chance nem endpoint para buscar
depois. O que o CRM pode fazer é o que já faz: dizer que houve algo ali, em vez
de deixar o buraco calado.

### O histórico foi limpo, mas o texto das edições antigas não voltou

Os balões de lixo guardavam o `type` e **não o `original_message_id`** — o
payload não é persistido. Então não havia como, olhando só o banco, saber qual
mensagem tinha sido editada ou apagada; o único lugar onde aquilo existe é o log
do container, que não alcança os 5 dias. **Apagar o lixo era possível,
recuperar o texto das correções não.**

Feito em 2026-08-24, por decisão do Fabio: **119 mensagens em 90 atendimentos**,
e o `lastMessage` de **8 cards** que estavam exibindo aquele texto como prévia
da conversa.

- **Exportado antes** (`/root/backups/lixo-edit-revoke-*.csv`), então é
  reversível.
- **O padrão é ancorado nas duas pontas.** Conferido antes de apagar: os 119
  tinham o corpo exatamente igual, nenhum com mídia, nenhum com mensagem
  citada — não havia informação a perder. Sem a âncora, um `LIKE 'Mensagem de
  tipo%'` pegaria qualquer coisa que o parser venha a escrever no futuro.
- **As `Mensagem não suportada` NÃO foram tocadas** (202 delas). Elas são
  legítimas: avisam o atendente de que algo chegou e o CRM não sabe mostrar.
  Apagá-las devolveria o buraco calado que o parser de 19/08 veio fechar.
- **O card não pode ficar com o texto no lugar do balão.** Corrigir só as
  mensagens tiraria a linha da conversa e a deixaria na lista de atendimentos —
  some do lugar onde dava para entender e fica no lugar onde não dá.
- **`Tickets.updatedAt` não foi tocado**, e isso foi conferido: a lista ordena
  por ele, e mexer faria os 90 pularem para o topo da fila de todo mundo.
  `UPDATE` cru no Postgres não escreve nessa coluna (quem escreve é o Sequelize,
  em JavaScript) — e a tabela **não tem trigger nenhuma**, medido.
- **12 cards ficaram com a prévia VAZIA, e isso é o certo.** Em todos eles a
  última mensagem do atendimento é mídia sem legenda (7 áudios, 3 imagens, 1
  documento, 1 vídeo) e o corpo é legitimamente vazio — a mesma convenção
  documentada em 2026-08-21, os 153 cards em branco por áudio recebido. Inventar
  um rótulo ali faria a mesma coisa aparecer de dois jeitos na mesma lista.
- Zero citação órfã depois da remoção (nenhuma mensagem citava uma das
  apagadas).

16 testes: 14 em `services/WABAServices/__tests__/AplicarEdicaoOuRemocao.spec.ts`
e 2 em `helpers/__tests__/conteudoDaMensagemOficial.spec.ts`.

---

## A reação fica COLADA na mensagem (2026-08-27)

Como no WhatsApp: um selo pendurado na quina de baixo do balão, e não uma
mensagem nova. `services/WABAServices/AplicarReacao.ts`, tabela
`MessageReactions`, `components/MessageReactions`.

### Ela virava um balão solto no meio da conversa

O payload de reação caía no parser comum e virava mensagem com o corpo
`Reagiu com 👍`, desconectada da frase a que se referia. O atendente via um
polegar sozinho e tinha de adivinhar a qual mensagem pertencia — e em conversa
longa não dava para adivinhar.

Medido em 2026-08-27, antes de escrever:

| | |
|---|---|
| Mensagens de reação | **504**, em 17 empresas, desde 20/08 (~63/dia) |
| Direção | 106 nossas (eco do celular) e 398 do cliente |
| **Cards com "Reagiu com" como prévia** | **71** |
| `dataJson` guardado nelas | **0 de 500** |

O segundo número é o defeito irmão: reação virava `Tickets.lastMessage` como
qualquer mensagem, e a lista de atendimentos passava a anunciar um polegar no
lugar da última frase da conversa.

O terceiro é o que fecha a porta do passado: **não há como saber a que mensagem
cada uma daquelas 504 se referia**. O `message_id` do payload nunca foi
persistido. Mesma situação do lixo de `edit`/`revoke` em 2026-08-24 — dá para
apagar, não para reconstruir.

### Uma implementação, dois chamadores

Reação do CLIENTE chega em `messages[]`; reação da LOJA feita no celular chega
em `message_echoes[]`, com o payload idêntico:

```json
{"type":"reaction","reaction":{"message_id":"wamid…","emoji":"👍"}}
```

`AplicarReacao` é chamado dos dois pontos, exatamente como o
`AplicarEdicaoOuRemocao` ao lado. Duas implementações divergiriam no silêncio:
um lado colaria a reação e o outro continuaria criando o balão, conforme quem
reagiu.

**Vem ANTES de contato e ticket.** O `FindOrCreateTicketService` reabre
atendimento fechado em `pending`: sem isso, um polegar numa conversa de três
meses atrás ressuscitaria o atendimento e o jogaria na fila de quem está
trabalhando. É a mesma razão já anotada no `revoke`.

**Original não encontrada devolve `true`, não `false`.** `false` faria o webhook
seguir e gravar a mensagem — o balão solto de volta. Mensagem desconhecida é
caso NORMAL: anterior à conexão, ou perdida numa falha de download.

### Uma reação por LADO, por mensagem

O índice único `(messageId, fromMe)` é a regra do WhatsApp escrita no banco:
cada um reage uma vez, e reagir de novo **troca** o emoji em vez de empilhar.

Grupo teria vários reagentes e não caberia nesse índice — mas grupo **não
existe na Cloud API**, e não há conexão Baileys nesta operação. Quando houver, a
chave passa a ser o participante; hoje ela seria uma coluna sempre nula.

**Emoji vazio quer dizer que a reação foi TIRADA** — a Meta manda o mesmo tipo
para pôr e para tirar. A linha SAI; guardar emoji vazio deixaria uma bolha em
branco colada na mensagem, pior do que nada.

### Detalhes que não são preferência

- **As reações entram na listagem por consulta À PARTE**, nunca por `include`.
  É um `hasMany`, e junto do `limit` de 20 o limite cairia sobre as linhas do
  JOIN: a página encolheria assim que alguém reagisse e o `hasMore` passaria a
  mentir. É o defeito que a lista de atendimentos teve com as etiquetas em
  2026-08-26, quando 127 atendimentos paravam em 46.
- **O socket manda a mensagem com o estado FINAL das reações**, relido do
  banco — não o que acabou de acontecer. Assim o payload já traz a reação do
  outro lado junto e a tela não reconcilia nada. `action: "update"`, nunca
  `create`: a mensagem não é nova.
- **O reducer da conversa já MESCLA** (correção de 2026-08-26, a mesma que
  impedia a citação de sumir), então a reação chega e some sozinha sem F5.
- **O selo é `position: absolute`**, pendurado na quina. Em fluxo ele mudaria a
  altura do balão conforme alguém reage. Quem abre espaço embaixo é a classe
  `temReacao`, aplicada **só** quando há reação — sempre, ela afastaria todas as
  mensagens da conversa por causa de algo que quase nenhuma tem.
- **O emoji não é normalizado nem validado.** Quem decide o que é emoji válido é
  o WhatsApp; uma segunda régua aqui recusaria reação legítima — bandeira e tom
  de pele são vários pontos de código juntos (provado contra a produção:
  `👍🏽` são 2 caracteres e 8 bytes).
- **O ramo `reaction` de `conteudoDaMensagemOficial` não é mais alcançado** pelo
  webhook. Ficou como rede para qualquer caminho futuro que chame o parser sem
  passar por `AplicarReacao` — e o comentário lá diz isso, para ninguém achar
  que o balão ainda é o comportamento.

### Reagir PELO CRM (2026-08-27, no mesmo dia)

Fileira de seis emojis no menu ⋮ da mensagem. O atendente reage pelo painel e o
cliente vê no WhatsApp dele.
`services/MessageServices/EnviarReacaoService.ts`,
`POST /messages/:messageId/reaction`.

**Manda para a Meta PRIMEIRO, grava depois.** O contrário mostraria o selo na
tela do atendente com o cliente sem ver nada — e uma reação que só existe do
nosso lado é pior do que reação nenhuma, porque quem clicou acredita ter
sinalizado alguma coisa. Se a Meta recusar, nada é gravado.

É a ordem OPOSTA à do `GirarRoletaService`, e a diferença é o dono do
resultado: lá o prêmio é de quem girou e o CRM é consequência; aqui o ato só
existe se o outro lado receber.

**Reagir obedece à janela de 24h** — é uma mensagem enviada pela empresa como
outra qualquer. Fora dela a Meta recusa, e o motivo vai para a tela por
`motivoDaFalhaNoEnvio`: a frase genérica mandaria o atendente olhar a página de
conexões, o lugar errado.

**Só o canal oficial**, e isso não é preguiça: reagir é endpoint próprio da
Cloud API. O `uazapi`, o `hub` e o `iasolution` têm formatos que não foram
verificados, e o Instagram não tem reação de mensagem na API dele. Fingir que
funciona faria o atendente clicar, ver o selo, e o cliente não receber nada.

**Só mensagem com WAMID de verdade.** Histórico importado tem id sintético e a
Meta recusaria — são 426 mil mensagens só na empresa 9. A conferência de
prefixo existe nos DOIS lados: no servidor porque é a garantia, e na tela para
não oferecer um botão que sempre falha.

**A tela não se pinta no clique.** Quem atualiza é o socket, com o estado final
vindo do servidor — o mesmo aviso que o caminho de entrada emite. Pintar no
clique mostraria a reação antes de a Meta aceitar.

**O eco volta e não briga.** Em Coexistência, a reação que acabamos de enviar
chega de volta em `message_echoes` e cai no `AplicarReacao`, que encontra a
linha e a atualiza com o mesmo emoji. Idempotente por construção — é o índice
único `(messageId, fromMe)` que garante.

Os seis emojis são os que o **próprio WhatsApp** oferece no toque longo, e não
uma escolha nossa: quem usa o app reconhece a fileira. Um seletor completo seria
uma biblioteca a mais no bundle para um gesto que, no atendimento, quase sempre
é "ok" ou "obrigado". Clicar no que já está escolhido **tira** a reação — emoji
vazio é como a Meta modela o "tirar", então não há um segundo verbo a inventar.

10 testes em `services/MessageServices/__tests__/EnviarReacaoService.spec.ts`.

### O histórico foi limpo, e o texto das reações antigas não voltou

As 504 mensagens antigas guardavam o EMOJI e não o `message_id` — o payload
nunca é persistido. Dava para apagar, não para recolar na mensagem certa.

Feito em 2026-08-27, por decisão do Fabio: **504 mensagens e 70 cards**.

- **Exportado antes** (`/root/backups/lixo-reacoes-*.csv`), então é reversível.
- **O padrão é ancorado nas duas pontas** (`^Reagiu com .{1,12}$`). Conferido
  antes de apagar: as 504 não tinham mídia, não citavam ninguém e não eram
  citadas por ninguém — não havia informação a perder. Sem a âncora, um
  `LIKE` aberto pegaria qualquer coisa que o parser venha a escrever no futuro.
- **O card não pode ficar com o texto no lugar do balão.** Corrigir só as
  mensagens tiraria a linha da conversa e a deixaria na lista de atendimentos —
  some do lugar onde dava para entender e fica no lugar onde não dá.
- **`Tickets.updatedAt` não foi tocado**, e isso foi conferido linha a linha
  (70 intactos, 0 mexidos): a lista ordena por ele, e mexer faria 70 conversas
  pularem para o topo da fila de todo mundo. `UPDATE` cru no Postgres não
  escreve nessa coluna, e a tabela não tem trigger nenhuma — medido de novo
  antes de executar.
- **10 cards ficaram com a prévia VAZIA, e isso é o certo**: neles a última
  mensagem é mídia sem legenda, a mesma convenção dos 153 cards em branco por
  áudio recebido.
- Tudo numa transação, com um ensaio idêntico terminado em `ROLLBACK` antes.

Provado com tráfego real logo depois: **6 reações** entraram pelo caminho novo
nos primeiros minutos (4 do cliente, 2 do celular da loja), e **nenhuma**
mensagem "Reagiu com" voltou a ser criada.

10 testes em `services/WABAServices/__tests__/AplicarReacao.spec.ts`.

---

## O contato compartilhado aparecia como JSON cru (2026-08-28)

Quando alguém compartilha um contato pelo WhatsApp, a conversa mostrava isto:

```
[{"name":{"first_name":"Fortmaxx","last_name":"Elu","formatted_name":"Fortmaxx
Elu"},"phones":[{"phone":"+55 98 9944-1111","wa_id":"559899441111",…],"vcard":
"QkVHSU46VkNBUkQKVkVSU0lPTjozLjAKTjpFbHU7Rm9ydG1heHg7OzsK…"}]
```

Agora é um card com avatar, nome, organização e telefone, com botão de copiar o
número.

- Leitura (tela): `frontend/src/helpers/contatoCompartilhado.js` — devolve os
  contatos **estruturados**.
- Desenho: `frontend/src/components/SharedContactCard`.
- Prévia de uma linha (servidor): `helpers/previaDeContatoCompartilhado.ts`.

### Os quatro caminhos do backend gravam o payload cru, e isso NÃO mudou

`conteudoDaMensagemOficial`, o Hub, o iaSolution e o histórico da Coexistência
fazem `JSON.stringify(msg.contacts)` no corpo. Continuam fazendo: **o JSON é o
dado**, e é dele que o card se monta.

Medido em 2026-08-28:

| | |
|---|---|
| Mensagens de contato | **633**, em 17 empresas |
| Nos últimos 30 dias | 202 |
| **Enviadas por nós** | **339** — o atendente compartilhou pelo celular e o eco voltou |
| Cards da lista com o JSON como prévia | 17, em 5 empresas |
| Com `org.company` | 94 |
| Sem o campo `phones` | 2 |
| **Numa mensagem só** | **257 contatos** — em 3 mensagens |

### A tradução é na TELA, e é isso que conserta o passado

O corpo já está gravado nas 633. Traduzir na gravação consertaria só as
próximas e exigiria uma migration que reparsearia o mesmo JSON de qualquer
jeito. Lendo na hora de desenhar, o histórico inteiro se conserta no deploy —
e o payload continua no banco para quem precisar do dado estruturado depois.

### O reconhecimento é por PISTA, e não por `mediaType`

As 633 estão gravadas como **`mediaType: "conversation"`**: para o banco elas
são texto comum. Quem as identifica é a forma do corpo, e o teste é apertado de
propósito — começar com `[{`, conter `"vcard"` ou `"formatted_name"`, e
sobreviver ao `JSON.parse`. Qualquer falha devolve `null` e a mensagem é
desenhada como texto: **balão com o JSON é ruim, balão vazio é pior.**

### Existem DUAS leituras, e elas não são a mesma função duplicada

| Onde | O que recebe | O que devolve |
|---|---|---|
| `frontend/helpers/contatoCompartilhado.js` | o corpo **inteiro** | contatos estruturados, para o card |
| `backend/helpers/previaDeContatoCompartilhado.ts` | o corpo inteiro | **uma frase**, para o card do painel |

O backend existe porque o Painel "Ao vivo" corta a prévia em **120 caracteres
no servidor**, e um payload de contatos cortado no meio **deixa de ser JSON
válido**: o parser da tela recusaria e o card mostraria meio JSON com
reticências. Por isso a tradução vem ANTES do corte — a ordem é o ponto, e tem
teste com o payload truncado.

Eram 15 atendimentos em `open`/`pending` nesse estado.

### Onde mais o payload aparecia

Todos passaram a mostrar a frase ou o card:

| Tela | O que faz |
|---|---|
| Conversa | o **card** (`renderCorpoDaMensagem`, os dois lados do balão) |
| Mensagem citada | a frase — na citação cabe uma linha |
| Lista de atendimentos | a frase |
| Card do Kanban e detalhes do card | a frase, **antes** do corte de 60 |
| Painel "Ao vivo" | a frase, vinda pronta do servidor |
| **PDF da conversa** | a frase — sem isso o documento que vai ao cliente levaria o base64 do vCard |

**Os dois lados do balão precisavam do mesmo tratamento**, e era o defeito mais
fácil de deixar passar: das 633, **339 são nossas**. Por isso o corpo passou a
ser desenhado por uma função só, chamada pelos dois ramos — antes eram duas
cópias da mesma linha.

### Detalhes que não são preferência

- **Nunca todos os 257 de uma vez.** O card mostra 3 e põe o resto atrás de um
  botão que diz quantos faltam. Desenhar 257 dentro de um balão empurra a
  conversa inteira para fora da tela. **Nada fica escondido**: a contagem está
  à vista.
- **O avatar é o `UserAvatar` do atendente**, e a semente é o `wa_id` e não o
  nome — o nome de um contato compartilhado muda conforme quem o salvou, e a
  cor não deve mudar junto. Reusar traz iniciais, matiz e contraste nos dois
  modos de graça; uma segunda paleta envelheceria separado. O `propTypes` dele
  passou a aceitar id **string**, que é o que o `wa_id` é (o `matizDe` já
  convertia).
- **O telefone do vCard é o último recurso**, para as 2 mensagens sem `phones`.
  Um card com nome e nenhum número é pior que o JSON, porque parece completo.
  Do `atob` sai **só o número**: ele devolve bytes latin1 e estragaria o
  acento de um nome.
- **Copiar manda o `wa_id`** (só dígitos), não o formatado — é ele que se cola
  numa busca ou num discador. E não depende do `navigator.clipboard`, que **não
  existe em contexto inseguro**: a segunda VPS já serviu o painel por http, e
  falhar calado faria o atendente colar o número anterior sem perceber.
- **A organização só entra quando acrescenta algo.** Em 94 das 633 o
  `org.company` é idêntico ao nome.
- **O card usa fio, não fundo sólido**: ele mora DENTRO do balão, que tem cor
  própria e diferente nos dois lados da conversa.

### O que ele NÃO faz

**Não há botão "Conversar".** Abrir um atendimento com o número compartilhado
exigiria criar o contato, e o caminho do painel (`POST /contacts`) passa por
`CheckContactNumber`, que depende de uma sessão **Baileys** — não existe
nenhuma nesta operação. Fazer pela busca do frontend criaria contato duplicado
na primeira grafia sem o 9º dígito (`+55 98 9944-1111` → `wa_id` de 12 dígitos),
que é o defeito que já obrigou a mesclar 43 pares à mão em 2026-07-17. Quem
precisar disso ganha uma rota que passe pelo `CreateOrUpdateContactService`,
que tem a regra.

22 testes em `frontend/src/helpers/__tests__/contatoCompartilhado.test.js` e 12
em `helpers/__tests__/previaDeContatoCompartilhado.spec.ts`.

> **O frontend PASSOU a ter testes.** Este arquivo repetia que "o frontend não
> tem infraestrutura de teste neste projeto" — o que era verdade sobre os
> testes escritos, não sobre a infraestrutura: o `react-scripts test` do CRA
> 3.4.3 já estava lá. Roda com
> `cd frontend && CI=true npx react-scripts test --watchAll=false`. Vale para
> helper puro; componente ainda não tem nenhum.

Schema provado contra a produção em transação revertida: os dois lados
convivendo na mesma mensagem, a segunda reação do mesmo lado recusada pelo
índice, a troca de emoji aceita, o tom de pele cabendo na coluna, e as reações
sumindo junto com a mensagem apagada (CASCADE).

---

## A localização virou card, e o painel passou a enviar (2026-08-31)

Localização — enviada ou recebida — aparece como card com pino, nome, endereço
e "Abrir no mapa", e há um botão ao lado do clipe para enviar uma.

- Leitura: `frontend/helpers/localizacaoDaMensagem.js` (15 testes).
- Desenho: `components/LocationCard`; envio: `components/LocationModal`.
- Envio: `MessageServices/EnviarLocalizacaoService` →
  `POST /messages/:ticketId/location`; regras em
  `helpers/localizacaoParaEnvio.ts` (13 testes).

### O corpo continua sendo a URL, e isso não é inércia

Os quatro webhooks gravam `https://maps.google.com/maps?q=<lat>,<lng>` no corpo
desde sempre. Medido em 2026-08-31:

| | |
|---|---|
| Mensagens de localização | **1.281**, em 13 empresas |
| **Enviadas** | **523** — 436 eco do celular, 66 pelo CRM antigo, 21 sem autoria |
| Recebidas | 758 |
| Período | 21/02 a hoje |

O corpo é lido pela prévia da lista, pelo card do Kanban, pelo Painel "Ao vivo"
e pelo PDF. Trocá-lo por JSON consertaria o desenho e quebraria o passado de uma
vez — a mesma escolha do card de contato compartilhado.

**O que era jogado fora** — o `name` e o `address` que a Meta manda — passa a ir
em **`Messages.dataJson`**, ao lado. Mensagem antiga vira card com as
coordenadas; mensagem nova, card com nome e endereço. O histórico inteiro se
conserta no deploy.

**O ECO também grava**, e é o maior grupo: 436 das 523 enviadas são o atendente
mandando a localização da loja pelo celular.

### Sem imagem de mapa, por decisão

O card do WhatsApp mostra um recorte do mapa. Aqui não: uma imagem estática
exige Google Static Maps (chave, cobrado por carregamento) ou um serviço aberto
com limite de uso — e, nos dois casos, **as coordenadas do cliente viajariam
para um terceiro a cada abertura da conversa**, em toda mensagem de localização
já existente. Decisão do Fabio. O botão devolve o mapa de verdade: no aparelho
do atendente ele cai no app nativo, que é onde a rota serve.

### O reconhecimento é APERTADO

Só `maps.google.com/maps?q=lat,lng`, que é o que o próprio CRM grava. Um
`maps.app.goo.gl/...` ou um link de rota colado pelo atendente **não** vira
card: aquilo é uma mensagem de texto com um link, e transformá-la em card
afirmaria uma coordenada que ninguém mandou.

`mediaType` não serve para decidir — as 1.281 estão gravadas como
`conversation`, indistinguíveis de texto para o banco.

> **`components/LocationPreview` é código morto.** Ele espera
> `mediaType === "locationMessage"` e o banco inteiro tem **zero** linhas assim
> — é herança do Baileys, que não existe nesta operação. Não foi tocado.

### O envio: o CRM NUNCA tinha enviado o tipo `location`

As 523 "enviadas" são eco do celular ou link colado no campo de texto. A
diferença para o cliente é grande: o link chega como link, a localização chega
como o card navegável do WhatsApp, que abre no mapa do aparelho dele.

- **Manda para a Meta PRIMEIRO, grava depois.** Uma localização que só existe do
  nosso lado é pior do que nenhuma, porque quem clicou acredita ter mandado o
  endereço. Mesma ordem do `EnviarReacaoService`.
- **Só o canal oficial**, como a reação: os outros têm formatos não verificados
  e o Instagram não tem localização de mensagem na API dele.
- **Aceita o LINK do Maps** — ninguém sabe a latitude da própria loja de cor.
  Entende `lat,lng`, o `?q=`, o `@lat,lng,zoom` da barra de endereço e o
  `/maps/place/Nome/@...`. O par depois do `@` é procurado ANTES do `?q=`,
  porque numa URL de lugar o `q=` costuma ser o NOME e não a coordenada.
- **NÃO resolve link encurtado nem endereço por extenso.** Exigiria a API de
  Geocoding do Google — chave, cobrança, e o endereço do cliente saindo do
  painel. Recusa dizendo o que fazer, porque a mensagem SAI e não tem desfazer:
  a mesma régua do número de destino do template.
- **`latitude`/`longitude` vão como NÚMERO**; a Meta recusa a string com
  `(#100) Param location[latitude] must be a number`.
- **`name` e `address` só entram quando existem.** String vazia faz a Meta
  gravar um nome vazio, e o cliente vê um card sem título em vez de um card com
  o endereço.
- **O `userId` sai do TOKEN**, nunca do corpo: ele vira a autoria da mensagem.

Provado em produção logo após o deploy: as quatro grafias aceitas devolvem a
coordenada certa, o link encurtado e o endereço por extenso são recusados, e a
URL montada é byte-idêntica à que os webhooks gravam. Os quatro corpos mais
recentes do banco viram card, com a assinatura do CRM antigo removida.

### O que ficou de fora

A prévia do **Painel "Ao vivo"** e do **PDF da conversa** continua mostrando a
URL. Ali o corte é no servidor e a URL cabe inteira (56 a 64 caracteres), então
ela não quebra como o JSON do contato quebrava — e no PDF ela é clicável, o que
"Localização" sozinho não seria. Se incomodar, o helper equivalente do backend é
uma função pequena, no molde de `previaDeContatoCompartilhado`.

---

## Disparar template pelo painel (2026-08-19)

Botão **Template** ao lado do **Novo**, na barra de opções da lista de
atendimentos. Ele abre `components/SendTemplateModal`: escolhe a conexão, o
destinatário e o modelo, e manda — criando contato e atendimento quando não
existem.

**É o único caminho que inicia conversa com a janela de 24h fechada.** Por isso
ele fica ali, ao lado do "Novo", e não só dentro de um atendimento que já
existe: o "Novo" abre um ticket, mas quem está fora da janela não recebe
mensagem comum.

Nada foi reimplementado. `POST /official-templates/send-to` e o
`SendTemplateModal` já existiam desde antes — o modal só era renderizado na
tela de **Contatos**, onde ninguém procura por ele. O que mudou:

- o modal subiu para a lista de atendimentos, com "Novo" e "Template" juntos
  num `div` (o `space-between` da barra jogaria um para cada canto);
- o destinatário virou um `Autocomplete` **freeSolo**: as mesmas três letras
  procuram entre os contatos cadastrados (mesma régua e debounce do
  `NewTicketModal`), e digitar o número completo manda para um contato novo.
  Dois campos separados obrigariam quem envia a decidir, **antes de procurar**,
  se o contato já existe. O texto de apoio abaixo do campo diz qual dos dois
  está valendo;
- o `sendTo` passou a devolver o **`uuid`** junto do `ticketId`, porque a rota
  do frontend é `/tickets/<uuid>` — só o id numérico obrigaria uma segunda
  requisição. Enviar o template **abre a conversa**.

### Quem dispara o template ASSUME o atendimento

`services/TicketServices/AssumirTicketAoEnviarTemplateService.ts` (9 testes). O
ticket sai de `pending` (**FixIA**) e vai para `open` (**Equipe**), com o
atendente vinculado. Sem isso, quem acabava de escrever para o cliente caía
numa conversa em modo leitura, sem poder digitar até clicar em **Aceitar** —
mandar a primeira mensagem já é assumir.

**Passa pelo `UpdateTicketService`, nunca por um `update` próprio.** É ele que
emite o `delete` da sala antiga e o `update` da nova — o que move o card de aba
na tela de todo mundo — e é ele que dispara `ticket.accepted`, o evento que
**pausa o agente de IA**. Um update cru mudaria o status no banco e deixaria o
robô respondendo por cima de quem acabou de abrir a conversa.

**Aqui é incondicional, e o `assumirAoResponder` não vale.** Aquele ajuste por
empresa existe porque "responder" é ambíguo: onde o dono responde pelo celular,
o eco da Coexistência chega como autoria de pessoa sem ninguém tocar no painel.
Disparar um template não tem essa ambiguidade — é alguém escolhendo conexão,
destinatário e modelo e clicando em Enviar. Atrás daquele ajuste, isto não
faria nada em 15 das 16 empresas. **Tem teste que quebra** se alguém colar a
regra do setting aqui.

Três detalhes que não são preferência:

1. **Só `pending -> open`.** Atendimento que já é de outra pessoa não é roubado
   por quem mandou um template.
2. **Depois do envio, não antes.** Recusa da Meta lança em
   `sendTemplateByChannel` e não se chega ali: o ticket não muda de aba por uma
   mensagem que o cliente nunca recebeu.
3. **A API externa (`sendExternal`) não chama.** Lá quem autentica é o token da
   conexão, não uma pessoa — o card iria para a aba Equipe sem ninguém tocando
   nele, e a Equipe mostra ao atendente só o que é dele: ficaria invisível para
   todos.

Enviar template pela tela de **Contatos** assume o atendimento também: é a
mesma rota e o mesmo ato.

### O botão aparece para todas as empresas

O modal só lista conexões `official` e `iasolution`; nas outras ele diz
"Nenhuma conexão com suporte a templates". Esconder o botão custaria uma
chamada a `/official-connections` a cada abertura da tela de atendimentos — e
essa rota consulta a Graph API por conexão para descobrir o número real.

---

## O número incompleto criava um contato-fantasma (2026-08-31)

Disparar template com o número local sem DDD (`994013297`) criava um **contato
novo** com esse número e um atendimento junto. `helpers/numeroDeDestinoDoTemplate`
normaliza e recusa; `scripts/fundirContatoDuplicado` junta o que já aconteceu.

```ts
const cleanNumber = String(number).replace(/\D/g, "");   // era isto
```

Só tirava os não-dígitos — sem `comDdiDoBrasil`, sem `ehTelefoneBrasileiro`,
sem `brazilianNumberVariants`. Os três helpers já existiam, e nenhum era
chamado. Este arquivo já avisava: *"o `SendTemplateModal` também aceita número
digitado e **não** passa por isto ainda"*.

### O que o tornava invisível: a Meta ENTREGA assim mesmo

Medido no caso real (Ray/RAIMUNDO 14524, empresa 9): o template saiu para
`994013297` e o wamid voltou `wamid.HBgMNTU5Mjk0MDEzMjk3…`, que decodifica para
**559294013297** — o número certo —, com `ack 3`. **O cliente recebeu.**

A resposta dele, essa, chega pelo webhook com o número COMPLETO. E
`994013297` **não é variante do 9º dígito** de `559294013297`, então o
`CreateOrUpdateContactService` não o encontra e cai no contato de verdade —
em OUTRO atendimento.

| | |
|---|---|
| Contatos com número incompleto | **144** (41 com 8 dígitos, 43 com 9, 3 com 10, 57 sem DDI) |
| Duplicando um contato real | **127** |
| **Com a conversa partida** | **120** |
| Período | 18/08 a 31/08 — desde que o botão Template subiu para a lista |
| Ritmo | ~13 por dia; **16 no dia da correção**, dois nos 10 min antes de medir |

**Só a empresa 9.** Nenhuma outra tem números de 8 ou 9 dígitos — é ela que
dispara template pelo painel.

O sintoma no caso que motivou: a loja mandou o mesmo template **três vezes**
(28/08, 29/08 e 31/08) achando que a cliente não respondia, enquanto ela
escrevia 27 mensagens no outro atendimento, a última pedindo o número do Pix.

### A recusa abaixo de 12 dígitos, e por que não se adivinha o DDD

`comDdiDoBrasil` carimba o 55 em 10 ou 11 dígitos; o que sobra abaixo de 12 é
**DDD faltando**, e não há como inferi-lo. Recusar com o motivo na tela custa
cinco segundos ao atendente; o template disparado para o número incompleto
**chega ao cliente** e não tem desfazer.

Assumir o DDD da loja (92, em Manaus) seria pior: acerta na maioria e manda o
orçamento de um cliente para um estranho no dia em que erra.

- **Uma implementação para os DOIS caminhos** — `sendTo` (painel) e
  `sendExternal` (API externa). Com uma régua em cada, o sintoma seria "pelo
  painel funciona e pela API duplica".
- **A régua saiu do controller para `helpers/`** no mesmo dia, pelo motivo que
  já derrubou a suíte da cobrança: aquele arquivo puxa `config/auth`, que
  **lança** sem `JWT_SECRET`, e testar exigiria mockar meio sistema.
- **O `SendTemplateModal` conserta o campo à vista** e trava o botão com o
  motivo, mas quem MANDA é o servidor: régua que mora só no navegador não é
  régua — basta a aba estar com bundle antigo.
- **A recusa é por TAMANHO, não por país**: número estrangeiro já vem com DDI e
  não pode ser barrado por não parecer brasileiro.

### A fusão do passado: duas camadas, e a segunda pode ser ambígua

1. **Exata** — 10 ou 11 dígitos ganham o 55 e são procurados por todas as
   grafias do 9º dígito. É o mesmo casamento do `CreateOrUpdateContactService`,
   sem palpite nenhum.
2. **Por sufixo** — 8 ou 9 dígitos não têm DDD, e a única pista são os 8
   últimos. Eles **não são únicos entre DDDs**: `5592 94013297` e
   `5511 94013297` são pessoas diferentes com o mesmo sufixo.

Por isso a camada 2 exige **exatamente um** candidato; mais de um e o par é
PULADO com os dois nomes impressos. Rodado em 2026-08-31 na empresa 9:
**119 fundidos, 117 tickets apagados, 18 sem contato real, 7 ambíguos, 0
falhas**.

- **O nome NÃO é tocado**, por decisão do Fabio depois de a simulação mostrar
  o preço: vários pares têm nomes de PESSOAS diferentes no mesmo telefone
  (`"Luis AGEN 31.08"` → `"🌻Arlete Carvalho🌻"`, `"CDA 14520"` →
  `"Grupo 14433"`). Levar o nome mais recente apagaria em massa o que alguém
  escreveu. `--levar-nome` faz o contrário para quem estiver olhando.
- **`Messages.contactId` é CASCADE**, e é isso que obriga a ordem: apagar o
  contato antes de repontar as mensagens as levaria junto. O DELETE do contato
  é sempre o último passo da transação.
- **A adoção vem DEPOIS dos DELETEs**, pela mesma disputa de vaga do índice
  único que derrubou a primeira execução do `fundirHistoricoDuplicado`.

#### O relatório dizia "mensagens movidas: 0", e não era verdade

A primeira execução relatou zero mensagens movidas com 117 tickets apagados —
que se lê como "elas foram junto no CASCADE". **Não foram**: conferido contra o
dump tirado minutos antes, a tabela tinha 1.177.776 mensagens e passou a ter
1.177.819 (as 43 a mais são o tráfego do intervalo).

A causa era o contador: `sequelize.query` de UPDATE devolve no segundo elemento
o **objeto** de resultado, e `Number(obj)` é `NaN` — que o `|| 0` transforma num
zero plausível. Hoje é `RETURNING 1` e o tamanho do array. Um relatório que não
distingue "não havia o que mover" de "apaguei tudo" é pior do que não ter
relatório.

### `--modo=nono-digito`: o mesmo defeito, outro grau de digitação

Os 7 ambíguos da primeira passada revelaram um segundo estrago, com a mesma
raiz: o número digitado vinha COMPLETO mas **com o 9º dígito**
(`5592994914773`), enquanto o WhatsApp entrega sem ele nos DDDs que o omitem
(92, 97). Duas grafias da mesma pessoa, dois contatos.

O mesmo cliente chegou a ter **QUATRO contatos** — `559294914773`,
`5592994914773`, `92994914773` e `994914773`.

Por que o `CreateOrUpdateContactService` não impediu: ele casa as duas grafias
por `brazilianNumberVariants`, mas o `POST /contacts` do painel usa o
`CreateContactService`, que só confere o número exato.

Aqui **não há camada de sufixo nem ambiguidade possível** — o casamento é
exato, pelas variantes. Rodado em 2026-08-31 na empresa 9: **13 fundidos, 13
mensagens movidas, 0 falhas**, e com eles 5 dos 7 ambíguos da primeira passada
se resolveram sozinhos.

**A direção é conferida pelo VOLUME, não presumida pela grafia.** Mover a
conversa maior para dentro da menor é o mesmo estrago com o sinal trocado.
Medido nos 13 pares: o lado sem o 9 tem de 17 a 176 mensagens, o lado com o 9
tem de 0 a 3 — quase sempre só o template que criou o duplicado. Onde o volume
disser o contrário, o par é PULADO em vez de fundido ao contrário.

Vale para outras empresas, e o tamanho não é o mesmo: a **empresa 1 tem 1.052
pares** (contra 13 da IBTECH e 2 da Ritech). Não foram tocados.

### O que ficou de fora

Os **20 contatos restantes** na empresa 9 (18 sem par e 2 ambíguos) continuam
com número incompleto. Os sem par não têm conversa partida — são contatos
quebrados sozinhos.

Os 2 ambíguos são ambíguos de verdade, e vale entender por quê:
`55991468475` pode ser DDD 55 (Rio Grande do Sul) sem DDI **ou** DDD 92 com o
9º dígito, e existem contatos reais nos dois DDDs. Só quem conhece a pessoa
decide. Ambos estão no CSV.

10 testes em `helpers/__tests__/numeroDeDestinoDoTemplate.spec.ts`.

Provado em produção logo após o deploy, pela API externa (a recusa acontece
ANTES do envio, então o teste não fala com cliente nenhum): número curto →
`400 "Informe o número completo, com DDD"`; número completo → passa da régua e
só falha no template inexistente.

---

## As variáveis `{{n}}` do template são preenchidas na tela (2026-08-19)

### 15 dos 47 modelos nunca puderam ser disparados por uma pessoa

Nenhum caminho do painel mandava parâmetro, e a Meta **recusa** template com
variável e sem parâmetro — erro **132000**, que o sistema já traduz para "a
quantidade de variáveis não bate com a do modelo aprovado". Levantado nas 13
conexões oficiais antes de escrever:

| | |
|---|---|
| Templates aprovados | 47 |
| **Com variável `{{n}}`** | **15** (quase todos da IBTECH) |
| Componentes existentes | só `BODY` (47) e `BUTTONS` (6) |
| `HEADER`, e botão com variável | **nenhum** |
| Maior modelo | vai até `{{4}}` |

Ou seja: `envio_orcamento_reparo`, `confirmacao_agendamento`, `orcamento_lead` e
os outros 12 só funcionavam pela API externa, que já montava os parâmetros.
Pelo painel, o atendente recebia a recusa e desistia.

**Por isso só o corpo é tratado.** Cabeçalho de mídia (imagem, vídeo,
documento) e botão de URL dinâmica pedem outros formatos de parâmetro; se um
modelo desses aparecer, o lugar de acrescentar é o helper, não quem chama.

### Quem monta os parâmetros é o BACKEND

`helpers/variaveisDeTemplate.ts` (16 testes) — `montarComponentesDoCorpo` e
`renderizarCorpo`. A tela manda os valores crus (`manualVariables`) e o corpo do
modelo (`processedText`); o servidor monta o array e o texto que fica no
histórico.

**A Meta casa parâmetro por POSIÇÃO.** Uma segunda montagem no frontend
divergiria justamente na ordem, e o cliente receberia o valor certo no lugar
errado — sem erro nenhum, só a mensagem trocada. O helper ordena pelo **número**
do marcador, não pela ordem das chaves do objeto (tem teste com `{{10}}`, que
numa ordenação por texto viria antes de `{{2}}`).

Ele nasceu **dentro** do `OfficialTemplateController`, privado, atendendo só a
API externa; virou helper quando o painel passou a precisar do mesmo. Hoje os
três pontos de envio — `send` (dentro do atendimento), `sendTo` (número novo) e
`sendExternal` (API) — passam por ele. Os três aceitam `manualVariables` +
`processedText`, e o formato bruto (`components` / `previewBody`) continua tendo
prioridade, para não quebrar integração de cliente que já mandava assim.

### O valor é NORMALIZADO, não recusado

A Meta rejeita parâmetro com quebra de linha, tabulação ou **mais de quatro
espaços seguidos** (erro 132012) — e colar um endereço de duas linhas é o caso
mais natural do mundo. `normalizarValorDeVariavel` achata para uma linha, em vez
de recusar: a mensagem sai dizendo o que a pessoa quis dizer, no lugar de falhar
com um código.

**O MESMO valor normalizado vai para o parâmetro e para o histórico.**
Normalizar só de um lado faria o CRM mostrar uma mensagem diferente da que o
cliente recebeu. Tem teste exatamente para isso.

### De quebra, o histórico deixou de guardar o modelo cru

Antes o CRM gravava `Olá, {{1}}! OS {{2}} pronta.` — o `previewBody` era o texto
do modelo, com os marcadores. Agora grava a frase preenchida, que é também o
`lastMessage` da lista de atendimentos.

### Na tela

`components/TemplateVariables` é a implementação única dos campos e da prévia,
usada pelos dois lugares que disparam template. Com duas, uma delas acabaria
mandando o valor sem normalizar ou fora de ordem.

- **Dentro do atendimento** (`TemplateModal`): clicar em "Enviar" num modelo com
  variável **troca o diálogo** para o preenchimento daquele modelo, com
  **Voltar** e **Enviar**. A alternativa era abrir os campos dentro de cada
  linha da lista — são até 47 modelos numa conexão, e 4 campos por linha viraria
  uma parede de formulários para enviar um só. Modelo sem variável dispara
  direto, como sempre.
- **Para número novo** (`SendTemplateModal`): os campos aparecem sob o seletor.

Três detalhes:

1. **A dica de cada campo é o `example.body_text` que a própria Meta guarda no
   modelo** ("iPhone 13 Pro", "Troca de display", "500,00", "3 horas"). Sem ela
   o campo diria só "Variável 2", e caberia ao atendente deduzir o que entra ali
   lendo o texto do template.
2. **Variável em branco continua aparecendo como `{{n}}` na prévia.** Apagar o
   marcador deixaria uma frase que parece pronta e não está.
3. **Trocar de modelo zera os valores.** O `{{2}}` de um raramente quer dizer o
   mesmo do outro, e herdar encheria os campos do modelo seguinte com o valor do
   anterior.

---

## A tela de Templates: criar, sincronizar, e ver o que a Meta reprovou (2026-09-18)

Item **Templates** na Administração, logo abaixo de Conexões (`/templates`,
`pages/Templates`, só admin). Seletor de conexão (só aparece onde há mais de
uma), busca por nome ou texto, pílulas **Todos · Aprovados · Em análise ·
Reprovados** com a contagem, e os botões **Sincronizar** e **Novo template**
— o segundo reusa o `CreateTemplateModal`, que já existia na tela de Contatos.

### O que faltava não era criar: era VER

Criar, listar e sincronizar já existiam (`/official-templates/*`) desde antes.
O que nenhuma tela mostrava eram o **pendente** e o **reprovado**: as três
rotas filtravam `status === "APPROVED"` antes de responder, porque quem as
chamava ia ENVIAR — e é o certo para o modal de envio, o disparo para número
novo e o seletor do funil. Quem criava um template pelo painel ficava sem ter
para onde olhar até ele aparecer aprovado, e "criei e não apareceu" virava
chamado (a Onteck em 15/09: seis tentativas de envio contra um template
`PENDING`).

`?situacao=todas` na listagem e no sync devolve a lista inteira. **Sem o
parâmetro, o contrato antigo continua valendo** — tem teste que afirma que um
valor desconhecido cai no padrão e nunca em "todas": um chamador antigo não
pode passar a receber template que a Meta recusa.

- **A fonte é a Meta, não o banco.** O CRM não guarda cópia de template; a
  lista sai da Graph a cada carga (`quality_score` entrou nos `fields`) e
  Sincronizar relê — no iaSolution ele também força a busca no Hub. Cópia local
  envelheceria em silêncio: o aprovado às 10h continuaria "em análise" aqui.
- **Sincronizar limpa o cache do `TemplatePicker`**, senão o modelo
  recém-aprovado apareceria nesta tela e continuaria fora do seletor do funil
  e do modal de envio.
- **Reprovado, pausado e desativado caem no mesmo recorte**, "Reprovados".
  Pausado e desativado vieram de qualidade, não de revisão — mas para quem vai
  enviar dá no mesmo, e o selo da linha separa os três. `rejected_reason` vai
  traduzido na coluna Motivo com o código cru na dica, e o iaSolution passou a
  repassá-lo (`normalizeTemplate`).
- **O detalhe diz o que fazer.** Reprovado: "crie outro com nome diferente" —
  template recusado não se edita. Em análise: "espere; Utilidade sai em
  minutos, Marketing até 24 h".
- **Não há excluir.** Não foi pedido e não tem desfazer; um template apagado
  na Meta some de todo disparo que o referencia.

6 testes em `controllers/__tests__/OfficialTemplateController.situacao.spec.ts`.

## Template de carrossel (2026-10-23)

Template com 2 a 10 cards (imagem ou vídeo + texto + até 2 botões). Pedido do
Fabio: criar na aba Templates e enviar pelo botão Template, pela conversa e
pela campanha.

- **Regras da Meta** (conferidas na doc em 23/10): categoria **Marketing**
  apenas; 2 a 10 cards, número FIXO — o envio manda exatamente os N aprovados;
  todos com o mesmo formato de mídia; texto do card até 160 (se um tem, todos
  têm); de **1 a 2 botões** por card — o botão é OBRIGATÓRIO (subcódigo
  2388312, "Carousel Card Has No Button", visto na HQZ em 23/10; o resumo da
  doc dizia opcional) —, os mesmos, na mesma ordem, em todos os cards.
  Recusa na criação: o motivo vem em `error_user_msg` e vai para a tela por
  `helpers/motivoDaRecusaDoTemplate` (e para o log).
- **Criar**: `CreateTemplateModal` › Formato "Carrossel" (`CarrosselEditor`,
  regras em `frontend/helpers/carrosselDeTemplate`). Os botões são definidos
  uma vez; o **link** é por card (link fixo, sem `{{1}}`). Cada mídia sobe
  pelo `upload-sample` e o `create` grava uma linha por card em
  `TemplateMedias` com **`cardIndex`** (nulo = cabeçalho de template comum;
  dois índices únicos parciais). A amostra não volta da Meta: sem essas
  linhas o carrossel não sai.
- **Enviar**: `PrepararCarrosselService` lê a estrutura do template APROVADO
  (`buscarModeloDoTemplate`), acha a mídia de cada card (a da criação ou uma da
  biblioteca, escopada pela empresa e do mesmo tipo), sobe à Meta e monta
  `helpers/carrosselDoEnvio`. Resposta rápida leva `payload` (= texto do
  botão); link fixo não leva nada. Só conexão **oficial** (iaSolution não).
  Rotas: `sendTo` e `send` aceitam `carrossel: { cards: [{ mediaAssetId,
  variaveis }] }`. O `EnviarTemplatePeloCanal` não injeta `header` quando há
  `carousel`.
- **Conversa**: o corpo é o texto principal e os cards vão em
  `Messages.dataJson` (`{ carrossel: [{ formato, arquivo, texto, botoes }] }`),
  desenhados por `components/CarouselMessage`.
- **Campanha**: `CampaignChannels.carouselCards` (TEXT, JSON por card:
  `mediaAssetId` + variáveis no formato de `templateVariables`). Variáveis do
  card resolvidas contato a contato no `queues.ts`; a mídia sobe UMA vez por
  conexão+arquivo (`MidiaDoCarrosselService`, em memória — some num reinício e
  sobe de novo uma vez).
- **Não foi testado com a Meta de verdade** no dia: falta criar o primeiro
  carrossel e esperar a aprovação. Se o envio for recusado, os suspeitos são o
  `index` do botão como string (`"0"`, como no exemplo da doc) e o `payload`.

### Editar template e criar em várias conexões (2026-11-03)

- **Editar**: ícone de lápis na tela de Templates (só conexão `official`) abre
  o `CreateTemplateModal` preenchido (`template` prop, `camposDoTemplate`).
  `PUT /official-templates/:whatsappId/edit/:templateId` → `POST /{template_id}`
  na Graph com os componentes INTEIROS (a Meta substitui). O template é
  procurado na WABA da conexão pelo id; nome e idioma não mudam; categoria só
  muda em template NÃO aprovado. Volta para revisão e vale para toda conexão
  da mesma WABA. Limite da Meta: aprovado 1 edição/24 h e 10/30 dias.
  Cabeçalho de mídia exige escolher o arquivo de novo (o exemplo não é
  recuperável) e grava o arquivo novo em `TemplateMedia` de todas as conexões
  da WABA. Carrossel e botão de link/telefone não são editáveis por aqui.
- **Várias conexões**: o seletor de conexão é múltiplo; `whatsappIds` no
  `POST /official-templates/create` cria em série, UMA vez por WABA (a segunda
  conexão da mesma conta só ganha a mídia do envio, `mesmaContaDe`), e cada
  conexão falha sozinha com o motivo em `resultados`. Teto de 30.
  **Não provado com a Meta**: o handle do upload da amostra é usado em WABAs
  diferentes — é do app, deve valer; se a Meta recusar, o motivo aparece por
  conexão.

7 testes em `controllers/__tests__/OfficialTemplateController.criarEditar.spec.ts`.

### O histórico grava o arquivo do cabeçalho do template (2026-11-03)

Todo template era gravado como `mediaType: "conversation"`: a O.S. por template chegava ao cliente COM o PDF
(header DOCUMENT aprovado; a Meta não entrega sem ele), mas o balão dizia "Segue em anexo…" sem anexo, e a
equipe reenviava (Oficial TI, O.S. 0036). Desde `e4845aa`, `EnviarTemplatePeloCanal` aceita
`midiaDoHistorico: { mediaType, fileName }` (só o nome em `public/`) e os dois senders gravam
`mediaType`/`mediaUrl` com ele: a O.S. passa o próprio PDF; cabeçalho de `TemplateMedia` (campanha, funil,
automação) é preenchido sozinho (`helpers/midiaDoHistoricoDoTemplate.ts`). Mensagens antigas seguem sem o arquivo.

## O template da automação virava só o nome dele (2026-08-20)

A conversa mostrava `[Template enviado: avaliacao_google]` no lugar do texto. O
template **saiu certo** — a cliente do ticket 25762 (Jacell) recebeu e leu
(`ack 4`); o que estava errado era só o registro no CRM.

Os dois senders gravavam o `previewBody` que quem chamou mandasse junto, e sem
ele o rótulo. A **automação do Kanban** nunca mandou: o
`KanbanAutomationsModal` guarda só `{ templateName, languageCode }` e **nunca
existiu campo de corpo ali**. Ou seja, todo template de automação nascia assim,
desde sempre. Medido em 2026-08-20: **48 mensagens em 5 empresas** desde 12/08 —
25 na Jacell, 12 na Smart Case, 8 na RaphaTech, 2 na MacPhone, 1 na AlexCell.

O rótulo também virava o `Tickets.lastMessage`, então a **lista de
atendimentos** dizia a mesma coisa: o atendente abria a conversa sem ter como
saber o que foi dito ao cliente — nem para dar sequência, nem para conferir se
o link certo saiu.

### Guardar o corpo na automação seria pior

É o caminho óbvio: pedir o texto ao cadastrar a automação. Mas quem aprova e
edita o template é a **Meta**, e uma cópia gravada no CRM envelhece em
silêncio — o histórico passaria a afirmar um texto que o cliente não recebeu.
Rótulo confessa que não sabe; cópia velha mente.

Por isso o corpo é buscado **na fonte, no instante do envio**
(`services/TemplateServices/BuscarCorpoDoTemplateService`), e é aí que ele vira
fotografia legítima do que saiu.

- **Depois do envio, nunca antes.** Buscar primeiro atrasaria a mensagem do
  cliente por causa do registro no CRM.
- **O serviço NUNCA lança.** Ele roda dentro do `try` dos senders, cujo `catch`
  vira "o template não foi enviado" na tela — um erro aqui acusaria falha de
  quem acabou de entregar a mensagem. Falhando, sobra o rótulo: registro pior,
  nunca envio perdido.
- **Cache de 10 min por conexão**, senão cada disparo custaria uma volta à
  Graph. Template que não está na lista guardada é rebuscado **uma vez** — é
  justamente o recém-aprovado que alguém está estreando, e ele viraria rótulo
  pelos 10 minutos seguintes.
- **Só o `BODY`.** `HEADER` e `BUTTONS` não viram balão na conversa.
- **Os `{{n}}` são preenchidos pela ORDEM do `components` enviado**, que é como
  a Meta casa por posição — é o texto que o cliente leu. Marcador sem valor
  fica como está: frase pela metade não pode parecer pronta.
- **Nome sem o idioma ainda vale.** Recusar por causa de um `pt-BR` digitado
  com hífen devolveria o rótulo com o corpo ali, à mão.

`scripts/corrigirCorpoDeTemplatesGravados.ts` é o acerto do que já estava
gravado. Rodado em 2026-08-20: **48 de 48 corrigidas, 25 `lastMessage`**, zero
não resolvidas. Ticket órfão (`whatsappId` nulo, de conexão recriada) cai na
conexão oficial atual da **mesma empresa** — o corpo de `pronto_retirada`
carrega o endereço da loja, e atravessar empresa gravaria o endereço de outra.
O `lastMessage` só é reescrito quando ainda é aquele rótulo.

### Mais uma quebra de regex em SQL cru, e esta não deu erro nenhum

A primeira versão do script extraía o nome com
`substring(m.body from '\[Template enviado: (.*)\]')`. Dentro de um template
literal, `\[` é escape desconhecido e o **JavaScript descarta a barra**: o
Postgres recebeu `[Template enviado: (.*)]`, que é uma **classe de caracteres**
e casa uma letra. As 48 linhas voltaram com `templateName = "T"` e o script
relatou "template não mais aprovado" em todas — resultado plausível, nenhum
erro, e no `psql` a mesma consulta funciona.

É a mesma armadilha já anotada em `__tests__/SqlDosMarcadores.spec.ts`. A
defesa que de fato vale: **não escrever regex em SQL cru quando dá para ler o
campo e resolver em JavaScript.**

24 testes em `helpers/__tests__/corpoDoTemplate.spec.ts` e
`services/TemplateServices/__tests__/`, com os três templates reais da Jacell
como valor esperado.

---

## Por que a mensagem não saiu — o motivo vai para a TELA (2026-08-17)

`helpers/motivoDaFalhaNoEnvio.ts` traduz a recusa da Meta numa frase em
português, e os senders lançam **ela** no `AppError` em vez do
`ERR_SENDING_WAPP_MSG` de sempre.

Antes, os dez senders faziam a mesma coisa: logavam o erro real e lançavam a
chave genérica, que a tela traduz para _"Erro ao enviar mensagem do WhatsApp.
**Verifique a página de conexões**"_. A causa mais comum de falha é a **janela
de 24h fechada** — e nela essa frase manda olhar o lugar errado: a conexão está
perfeita, quem não pode receber é o contato. O atendente reenviava, reiniciava
a conexão, e a mensagem continuava não saindo sem nada na tela dizendo por quê.

- **Código desconhecido não vira frase inventada.** Cai no `error.message` da
  própria Meta (inglês, mas específico) e, sem ele, na chave antiga — a
  tradução de sempre continua valendo para tudo que não sabemos explicar.
- **A janela também é reconhecida pelo TEXTO**, não só pelo código: 131047 é o
  atual, 470 é o antigo, e o Instagram responde `#10` com subcódigo 2534022.
- **A frase do WhatsApp manda usar template; a do Instagram diz que não
  existe.** Lá não há HSM — mandar "envie um template" seria mandar fazer o
  impossível.
- **Erro de template fala de template.** 132001 (modelo inexistente ou não
  aprovado), 132015/132016 (pausado/desativado por qualidade) não mencionam
  janela: o problema não é o contato.
- Aplicado nos canais que falam com a Meta (`official`, `instagram`,
  `iasolution`). `uazapi` e `hub` não foram tocados — não têm janela de 24h e
  o formato de erro deles é outro.

15 testes em `helpers/__tests__/motivoDaFalhaNoEnvio.spec.ts`.

### O Enter limpa o campo NA HORA (2026-08-18)

O `POST /messages/:id` só responde depois que a Meta aceita a mensagem — o
controller espera o `SendWhatsAppMessage` de propósito, que é o que permite
mostrar o motivo da recusa. São a viagem até a VPS mais a da VPS até a Meta
(~100 ms só de TLS+RTT, medido), e durante todo esse tempo:

- o texto ficava **parado no campo**, porque ele só era limpo depois do `await`;
- o campo ficava **desabilitado** (`disableOption()` inclui `loading`), então
  não dava nem para começar a próxima frase.

Quem apertava Enter via a tela sem reagir. Agora o campo é limpo antes da
requisição e o envio segue em segundo plano; o balão aparece pelo socket, como
sempre.

**O texto continua não se perdendo numa falha** — a regra logo acima —, só que
agora ele **volta** ao campo em vez de nunca ter saído. E volta **só se o campo
continuar vazio**: a falha chega centenas de milissegundos depois, e nesse
intervalo a pessoa pode ter começado a escrever outra coisa. Sobrescrever
trocaria "texto perdido" por "texto apagado enquanto eu digitava", que é pior.
O updater funcional (`setInputMessage(atual => ...)`) lê o valor do momento, e
não um `inputMessage` capturado no início do envio.

**Envio duplicado não é risco**: o botão de enviar só existe enquanto há texto
no campo, e o `handleSendMessage` desiste com o campo vazio. Limpar antes é o
que fecha as duas portas.

O `loading` deixou de ser ligado no envio de texto — era ele que travava o
campo e o próprio Enter (`onKeyPress` desiste se `loading`). Áudio e anexo
continuam usando, porque ali a espera é do navegador e do upload.

### Na tela é um aviso FIXO, não um toast

`MessageInputCustom` guarda o motivo em `erroDeEnvio` e o desenha acima do
campo, em vermelho, com botão de fechar e `role="alert"`. O toast de 2s não
serve aqui: o motivo muda o que o atendente vai fazer em seguida (mandar
template), e não dá para depender de ele estar olhando a tela naquele instante.

**O texto digitado só é apagado quando a mensagem sai de verdade** — o mesmo
para o arquivo selecionado. Antes o campo era limpo no `finally`: a mensagem
não chegava ao cliente **e** ainda tinha de ser redigitada.

`errors/mensagemDoErro.js` é a implementação única de "qual foi o motivo",
usada pelo aviso e pelo `toastError`. Duas leituras divergiriam, e a
divergência apareceria como "o toast disse uma coisa e o aviso disse outra".

### A recusa quase sempre chega DEPOIS — e os quatro webhooks a descartavam

Testado na produção no mesmo dia (empresa 9, "Igor - IBTECH", contato
5511915656962, janela fechada havia 5 dias): **o envio não deu erro nenhum.**
A Meta **aceitou o POST**, devolveu wamid, a mensagem foi gravada com `ack: 1`
e ficou com o **reloginho para sempre**. A prova está no banco — a linha tinha
`updatedAt` **igual** ao `createdAt`: nenhum status jamais foi aplicado nela.

A causa é uma linha, repetida nos quatro webhooks (`official`, `iasolution`,
`hub`, `uazapi`):

```ts
if (ack > messageToUpdate.ack) { ... }   // failed → 0, e 0 nunca é > 1
```

Na escala do Baileys a **falha é o zero**, não o topo. Comparar com `>` puro
descarta toda recusa em silêncio: sem `update`, sem socket, sem log. É por isso
que o `ack 0` com bloqueio vermelho, feito em 2026-08-07, quase nunca aparecia
— o caminho que o produz estava fechado.

`helpers/ackDaMensagem.deveAplicarAck(atual, novo)` é a regra, agora única:

1. **Falha vence qualquer progresso** — é o único status que o atendente
   precisa ver, e chega depois do `sent`.
2. **Falha é terminal.** Um `delivered` atrasado, ou o reenvio de webhook que a
   Meta faz, apagaria o vermelho e a mensagem voltaria a parecer entregue.

**O motivo vem em `statuses[].errors[]`** e era jogado fora junto. Agora é
traduzido pelo mesmo `motivoDoErroDaMeta` do envio — a frase é a mesma pelos
dois caminhos —, gravado em **`Messages.failureReason`** (TEXT, migration
`20260817180000`) e logado como WARN com o payload cru.

O erro do webhook tem **`title`** onde a resposta HTTP tem `message`; o
tradutor lê os dois. Sem isso, `Re-engagement message` no `title` não seria
reconhecido e a janela viraria "a Meta recusou: ..." em inglês.

**Na conversa, o motivo é escrito dentro do balão** que falhou
(`MessagesList.renderFalhaDeEnvio`), não só no tooltip do bloqueio: ninguém
passa o mouse numa mensagem que acredita ter enviado. Sem motivo guardado
(toda falha anterior a 2026-08-17) fica só o bloqueio vermelho — não se
inventa a causa depois do fato.

**A mensagem de teste não foi corrigida retroativamente.** A Meta não reenvia
status antigo, e o motivo dela não está em lugar nenhum.

---

## O áudio do painel nunca saiu no canal oficial (2026-08-18)

`helpers/mimetypeDaMeta.ts`. O gravador do painel é o `mic-recorder-to-mp3`
(`MessageInputCustom.handleUploadAudio`) e ele rotula o blob como
**`audio/mp3`**. O arquivo é um MP3 perfeito — mas o mimetype canônico de MP3
é `audio/mpeg` (RFC 3003), e a Cloud API compara a **string exata** contra uma
lista fechada. Toda tentativa voltava com:

```
(#100) Param file must be a file with one of the following types:
audio/aac, audio/mp4, audio/mpeg, audio/amr, audio/ogg, audio/opus, ...
Received file of type 'audio/mp3'.
```

Provado no mesmo dia contra a Meta, com o arquivo real que falhou: o mesmo
`.mp3` foi recusado como `audio/mp3` e aceito como `audio/mpeg`, devolvendo
media id.

**Não era regressão — nunca funcionou.** Dos 2.059 áudios enviados no canal
oficial em toda a base, **zero** têm `origin: user`. Todos são `phone` (eco da
Coexistência, gravado no celular pelo app) ou nulos, anteriores ao campo. Só
aparece 2 vezes em 10 dias de log porque quase ninguém tenta — e quem tenta
desiste e digita, como aconteceu no ticket 24897 (Vini - MacPhone): a recusa
às 12:16:18 e o orçamento em texto às 12:17.

- **A normalização fica no BACKEND, não no gravador.** O mesmo ponto
  (`uploadOfficialMedia`) cobre também o `.mp3` anexado pelo botão de clipe e o
  `image/jpg`, que é igualmente comum — e não depende de o navegador do
  atendente pegar bundle novo. Por isso a correção não tocou no frontend.
- **Só o canal oficial passa mimetype à Meta.** O Instagram e o `iasolution`
  enviam por URL (a Meta busca o arquivo), e `hub`/`uazapi` têm formato
  próprio. Nenhum precisou de mudança.
- **Apelido do mesmo formato, e só isso.** `audio/webm` continua `audio/webm`:
  renomear para `ogg` faria a Meta **aceitar** o upload e entregar ao cliente um
  áudio que não toca — falha silenciosa, pior do que a recusa.
- **Os parâmetros são descartados** (`audio/ogg; codecs=opus` → `audio/ogg`):
  a comparação é pela string inteira, então o parâmetro derruba um tipo que ela
  aceitaria.
- Mimetype desconhecido volta como veio. Adivinhar formato esconderia o erro
  real.

8 testes em `helpers/__tests__/mimetypeDaMeta.spec.ts`, comparando contra a
lista que a própria Meta devolveu na recusa.

### E saía como arquivo de áudio, não como nota de voz (2026-08-18, mesmo dia)

`helpers/notaDeVoz.ts`. Resolvido o mimetype, o áudio saiu — mas chegou ao
cliente com cara de **áudio encaminhado**. Nota de voz e arquivo de áudio são
mensagens **diferentes** para o WhatsApp: a nota de voz baixa sozinha, mostra a
foto de quem falou, tem ícone de microfone e é transcrita; o arquivo chega como
anexo.

A Meta exige **duas** coisas, e falhavam as duas:

1. **Ogg com codec OPUS, mono.** MP3 nunca vira nota de voz, em circunstância
   nenhuma — e o gravador do painel produz MP3.
2. **`"voice": true`** dentro do objeto `audio` do envio.

**A conversão é no servidor porque o navegador não ajuda:** o Chrome não grava
Ogg/Opus, só WebM/Opus (o Firefox grava, e é justamente por isso que não dá
para decidir no cliente). No servidor o formato final é escolhido de uma vez
para todos os navegadores, sem lib nova no bundle e sem depender de o atendente
pegar frontend novo.

**O ffmpeg já estava no projeto** — `@ffmpeg-installer/ffmpeg`, que o canal
Baileys usa há tempos. É um build estático com `libopus` compilado, e roda no
`node:20-alpine` da imagem: conferido dentro do container de produção. **Não
confunda com o `puppeteer` e o `sharp`**, que estão no `package.json` e não
funcionam lá.

- **"Isto é uma gravação" tem UMA implementação:** `ehGravacaoDoPainel()`. A
  convenção do nome `audio-record-site` não é nova — o Baileys decide o `ptt`
  por ela desde sempre, e agora os dois canais fazem a mesma pergunta do mesmo
  jeito. Áudio **anexado pelo clipe continua chegando como arquivo**, que é o
  certo: virar nota de voz mudaria a mensagem que o cliente recebe.
- **Falha na conversão não impede o envio.** `converterParaNotaDeVoz` devolve
  `null` e a mensagem sai como arquivo de áudio, o comportamento de hoje. Áudio
  entregue com a aparência errada é melhor do que áudio não entregue.
- **`execFile`, não `exec`.** O nome do arquivo vem do `originalname` mandado
  pelo navegador (ver `config/upload.ts`, que só troca `/` e espaço), então
  passar por shell abriria injeção de comando pelo nome de um anexo.
- **24 kbps mono.** 30s de fala saem com ~96 KB, bem abaixo dos 512 KB acima
  dos quais o cliente troca o botão de tocar por um de baixar. `-ar 48000`
  porque o Opus opera internamente a 48 kHz de qualquer forma.
- **O `.ogg` substitui o original em `public/`**, e é ele que fica no
  `mediaUrl`: o painel toca no histórico exatamente o que o cliente ouviu. Ogg
  já tocava ali — todo áudio **recebido** é `.oga`.
- O sucesso é conferido **no arquivo**, não no código de saída: o ffmpeg sai
  com 0 e deixa arquivo vazio em alguns erros de codec.

Medido no áudio real que falhou: 497 KB de MP3 → **96 KB** de Ogg/Opus mono
48 kHz, aceitos no upload da Meta.

**Se um dia o `voice` for ignorado** (ele é recente, e a versão padrão da Graph
aqui é a `v21.0`), o áudio ainda chega como voz — a própria doc diz que
Ogg/OPUS é reconhecido como tal mesmo sem o campo; o que se perde são o
download automático, o ícone e a transcrição. O formato é o que manda.

6 testes em `helpers/__tests__/notaDeVoz.spec.ts`. O do formato confere o que o
ffmpeg **produziu de verdade** (sonda o arquivo e procura `opus` e `mono`), não
os argumentos que passamos.

### E o nome do arquivo aparecia embaixo do player (2026-08-21)

`audio-record-site-1787325912531.mp3` escrito sob o áudio, no balão — e, pior,
como **prévia da conversa na lista de atendimentos**. Levantado por um print do
Fabio.

Medido antes de mexer: **212 mensagens** em 4 empresas e **39 cards**, todas a
partir de **18/08** — a data não é coincidência, é o dia em que o áudio do
painel passou a funcionar (as duas subseções acima). O defeito nasceu junto com
a funcionalidade.

#### A causa era a LEGENDA, não o fallback

A primeira correção mexeu em `bodyMessage || media.originalname` nos senders —
certa como regra, errada no alvo. O nome nunca chegava ao fallback: o painel o
mandava **como legenda**, e legenda vence, corretamente.

```js
const filename = `audio-record-site-${new Date().getTime()}.mp3`;
formData.append("medias", blob, filename);
formData.append("body", filename);   // <- a causa
```

**Isso só apareceu porque foi conferido depois do deploy.** Com o backend já
corrigido no ar, **17 mensagens novas** continuaram com o nome, a última uma
hora depois — foi esse número que obrigou a procurar em outro lugar. Sem a
conferência, a correção teria sido dada como feita.

O nome do arquivo é a **convenção** que diz ao servidor que o áudio foi falado
no painel (`ehGravacaoDoPainel`), e é por ela que ele vira nota de voz. Ele
precisa ir no arquivo, e só nele.

#### As três peças, e nenhuma substitui a outra

| Onde | O que faz |
|---|---|
| `MessageInputCustom.handleUploadAudio` | para de mandar o nome como legenda |
| `corpoDaMidia`, nos senders | sem legenda, gravação do painel não usa o nome |
| `corpoDaMidia`, a guarda | legenda **igual** ao nome do arquivo não vira texto |

Sem a do backend, tirar o `body` faria o fallback gravar o nome do mesmo jeito.
Sem a do frontend, a legenda vence e nada muda. **E a guarda existe porque aba
aberta não recarrega sozinha**: o navegador do atendente fica dias com o bundle
antigo, e sem ela a correção só valeria para quem desse F5 — o nome
continuaria aparecendo em algumas conversas, sem ninguém entender por quê.

A guarda só dispara quando a legenda é EXATAMENTE o nome do arquivo; quem
digitou uma legenda de verdade continua sendo respeitado.

#### Vazio, e não um rótulo inventado

É o que o áudio **recebido** já produz: conferido, **153 atendimentos** cujo
último evento é um áudio do cliente estão com o card em branco. Um "Áudio" só
do lado enviado faria a mesma coisa aparecer de dois jeitos na mesma lista.

**Arquivo anexado pelo clipe continua mostrando o nome**, e de propósito:
"orcamento.pdf" diz alguma coisa no balão e no card. O `handleUploadMedia` não
foi tocado — o defeito era o nome técnico que o gravador inventa, não a ideia
de mostrar o nome de um arquivo que a pessoa escolheu.

De passagem, o mesmo padrão foi corrigido no **Instagram**. Lá o corpo do anexo
**não** leva a legenda: ela vai como mensagem separada, e passá-la aos dois a
faria aparecer duas vezes na conversa.

#### O histórico foi limpo

235 mensagens e 50 cards, em duas passadas (a segunda pegou o que entrou
durante a investigação). Conferido antes: **todas** tinham o corpo exatamente
no padrão `^audio-record-site-[0-9]+\.(mp3|ogg)$`, sem legenda misturada — não
havia informação a perder, e o arquivo continua no `mediaUrl`.

Provado com tráfego real depois do deploy: **7 áudios seguidos** gravados no
painel da IBTECH, todos com o corpo vazio, todos com `-voz.ogg` no arquivo (a
conversão para nota de voz seguiu intacta).

12 testes no total naquele arquivo.

---

## Transcrever áudio, rodando na PRÓPRIA VPS (2026-08-21)

Botão **"Transcrever áudio"** embaixo do player, na conversa. O texto fica
guardado na mensagem e aparece para quem mais estiver com aquele atendimento
aberto.

- Serviço próprio: **`crm-destaquese_transcricao`** (pasta `transcricao/` no
  repositório) — Python + `faster-whisper`, modelo **`medium`**.
- Backend: `services/TranscricaoServices/TranscreverAudioService.ts`,
  `POST /messages/:messageId/transcription` e
  `GET /messages-transcription/config`.
- Tela: `components/AudioTranscription`.
- Colunas `Messages.transcription` (TEXT) e `Messages.transcriptionStatus`.

### Por que LOCAL, e não a API paga

Medido em 2026-08-21 com áudios reais dos clientes, **antes** de escolher: o
`large-v3` rodado na VPS — que é o **mesmo modelo** que OpenAI e Groq vendem —
não transcreveu melhor que o `medium`. Pagar (~R$ 32/mês na OpenAI, ~R$ 4 no
Groq) não compraria qualidade, e mandaria o áudio do cliente para um terceiro.

A VPS aguenta com folga: 8 vCPUs, carga **0,27** e 23 GB livres no dia da
medição. Custo real por áudio, com o modelo já carregado: **~4 s**.

| | |
|---|---|
| Áudios recebidos | 147/dia (4.423 em 30 dias) |
| Duração média | 13,3 s |
| Onde mais chega | IBTECH 1.488 · Heisentech 835 · Ótica Ipês 586 |

### Sob demanda, não automático

Decisão do Fabio. São 147 áudios por dia e a maioria nunca precisa ser lida;
transcrever custa CPU da mesma máquina que roda o CRM. Quem precisa do texto
pede.

### O que os testes obrigaram a codificar

- **SEM `initial_prompt`.** Dar o vocabulário do negócio ao modelo parecia a
  melhoria óbvia — e o resultado foi ele devolver o **próprio prompt** como se
  fosse fala do cliente ("Fala-se de conserto, tecnica de celulares em
  Manaus"). Inventar uma frase que ninguém disse é pior do que errar um nome.
- **COM `vad_filter`.** Corta o silêncio antes de transcrever; sem ele o
  Whisper inventa texto em trecho mudo — o modo mais caro de errar, porque a
  frase inventada parece legítima.

### O limite, que é do material e não da configuração

Em áudio curto, com gíria regional e ruído, ele erra: nos testes "Camila" virou
**"câmera"** duas vezes, e o `large-v3` chegou a inventar "Fahel Acaminas".

Em áudio de cliente explicando um problema, sai limpo — e acerta até código de
modelo ("já chegou a outra, a do **A03**"). **Serve para saber do que o cliente
falou, não como registro literal**; número de série e endereço ainda precisam
ser ouvidos.

Por isso a tela escreve **"transcrição automática — pode conter erros"** junto
do texto, e não num tooltip: quem lê precisa saber disso no mesmo instante em
que lê. **Nenhuma regra do sistema olha esse campo** para decidir coisa alguma.

### Detalhes que não são preferência

- **O áudio NÃO trafega.** O container enxerga a mesma pasta de mídia do
  backend, montada **somente leitura**, e recebe só o NOME do arquivo — passado
  por `basename`, senão um valor estranho no banco escaparia da pasta. Somente
  leitura porque ali mora toda a mídia do CRM, e ela já custou 4.792 arquivos
  uma vez.
- **Não entra na rede do Traefik.** É serviço interno: só o backend fala com
  ele, e ele não fica exposto na internet.
- **O modelo entra NA IMAGEM** (por isso ela tem 4,4 GB). Baixado no primeiro
  pedido, quem clicasse primeiro esperaria 1,5 GB sem entender por quê — e o
  serviço passaria a depender do Hugging Face estar no ar para funcionar.
- **Uma transcrição por vez** (trava no serviço). O modelo já usa várias
  threads; N pedidos em paralelo deixariam todos lentos — inclusive o backend e
  o banco, que moram na mesma máquina.
- **4 das 8 vCPUs** (`THREADS`), pelo mesmo motivo.
- **Dois campos, não um.** `transcription` nula não distingue "ninguém pediu"
  de "não há fala": sem o status, a tela ofereceria o botão de novo num áudio
  que já se sabe ser silêncio.
- **É cache:** áudio já transcrito devolve o texto guardado, sem gastar CPU
  para produzir o mesmo resultado.
- **Sem o `TRANSCRICAO_URL` configurado o botão não existe**, em vez de falhar
  no clique — mesma régua da Agenda do Google e do Instagram.
- **Áudio sem fala reconhecida é `vazia`, não falha.** A diferença importa:
  falha convida a tentar de novo, silêncio não.
- **Arquivo que sumiu do servidor diz que sumiu** (`sem_arquivo`). Não é caso
  raro — 94,7% da mídia anterior ao bind mount de 2026-08-14 se perdeu.

### Para subir de novo (ou numa VPS nova)

```bash
cd /opt/atendimento_destaque_se
docker build -t crm-destaquese-transcricao:latest -f transcricao/Dockerfile transcricao/
docker stack deploy -c stack-crm-destaquese.yml crm-destaquese   # cria o serviço
docker service update --force crm-destaquese_backend             # pega a IMAGEM
```

O build baixa o modelo e demora; **o `pip install` precisa de `requests`
explícito** — o `faster-whisper` 1.0.3 o importa em `utils.py` e não o declara
como dependência, e sem ele o build morre no fim, na hora de baixar o modelo.

---

## Quem respondeu cada mensagem (2026-08-07)

`Messages.origin` + `Messages.userId`. Antes disto o banco **não registrava
autoria em lugar nenhum** — o Dashboard e os Relatórios inferem "IA" por
`Tickets.userId IS NULL`, que é uma aproximação no nível do ATENDIMENTO e não
serve para dizer, mensagem a mensagem, se quem respondeu foi uma pessoa.

| `origin` | quem | onde é definido |
|---|---|---|
| `user` | pessoa, pelo CRM (o `userId` diz quem) | `MessageController.store` |
| `phone` | pessoa, pelo app do celular | `HandleOfficialWebhook` (eco da Coexistência) |
| `ai` | o agente de IA | `MessageController.send` (`/api/messages/send`) |
| `system` | campanha, O.S., agendamento | reservado |
| NULO | anterior a 2026-08-07 | — |

**Nulo tem de continuar existindo.** As 21 mil mensagens já no banco não têm
como ser classificadas depois do fato; preencher qualquer valor nelas seria
inventar histórico. A tela mostra selo só onde há certeza.

### O selo em cada mensagem

`components/MessageAuthorBadge`:

| `origin` | ícone | tooltip |
|---|---|---|
| `user` | pessoa | "Respondida por «nome», pelo CRM" |
| `phone` | celular | "Respondida por uma pessoa, pelo celular" |
| `ai` | robô (`AndroidOutlined`) | "Respondida pelo agente de IA" |
| `system` | engrenagem | "Envio automático do sistema" |
| nulo | **nenhum** | — |

Todos com a mesma opacidade e o mesmo tamanho, de propósito: eles informam,
não hierarquizam. Dar destaque a um faria a conversa parecer cheia de avisos.

Mensagem sem `origin` continua sem selo, e isso não é esquecimento — é não
afirmar o que não se sabe.

**`SmartToy` não existe no MUI v4**; por isso o robô é `AndroidOutlined`.

Os 11 pontos de envio automático (aviso de O.S., PDF da O.S., avaliação e
despedida do ticket, encerramento por inatividade, automações do Kanban e as
ações do webhook) marcam `AUTOR_SISTEMA`. Foram ligados de uma vez porque selo
pela metade é pior do que nenhum: parte das mensagens automáticas com
engrenagem e parte sem leria como defeito.

### Como a autoria viaja

`helpers/autorDaMensagem.ts` define o tipo e os atalhos (`autorUsuario`,
`AUTOR_IA`, `AUTOR_CELULAR`, `AUTOR_SISTEMA`). O objeto atravessa
`SendWhatsAppMessage`/`SendWhatsAppMedia` até os 10 senders de canal, que o
espalham no `messageData` com `camposDoAutor(autor)`.

`camposDoAutor` devolve `{}` quando não há autor, de propósito: gravar
`origin: null` explicitamente por cima de um valor existente apagaria a
autoria numa regravação.

### A ressalva do Baileys

`phone` só é distinguível no canal `official`, onde a Coexistência entrega o
eco do celular num field próprio (`smb_message_echoes`). **No Baileys a
mensagem enviada pelo CRM e a enviada pelo celular voltam pelo mesmo eco** e
seriam indistinguíveis. Não afeta esta operação: medido em 2026-08-07, 100%
das 3.966 mensagens enviadas em 7 dias saíram pelo canal oficial, e não há
nenhuma conexão Baileys cadastrada. Se um dia houver, o `origin` dessas
mensagens nasce nulo — o que é honesto.

---

## O disparo de 10 mil contatos que derrubou o CRM (16/10, corrigido 19/10)

Clube do Bronze (empresa 79), campanha "para16" (id 9): **10.780 contatos**
da base, template `parabens_`. O backend parou de responder o `/health` às
14:48 (Brasília) e o Swarm o matou **10 vezes em 10 minutos**; cada container
novo morria em ~50 s porque a fila acumulada no Redis o travava de novo. Parou
quando as campanhas foram para CANCELADA direto no banco (14:58). Nenhuma
mensagem saiu. Os logs do dia se perderam no reboot de 17/10 — a reconstrução
saiu do `journalctl -u docker` (`unhealthy container`) e do banco.

Quatro defeitos em `queues.ts`, todos corrigidos:

| | o que era | hoje |
|---|---|---|
| carga por contato | `getCampaign` com a lista INTEIRA + todos os envios, 2× por contato: 350–570 ms de CPU e 974 KB **cada**, crescendo (quadrático) | `carregarCampanhaDoEnvio`: campanha, canais, conexão e o nome da lista |
| aviso de tela | o objeto inteiro (~1 MB) por socket, por contato | `avisarCampanhaNaTela`: campanha leve, no máximo 1 a cada 3 s (e sempre na mudança de status); as telas MESCLAM e o relatório relê as CONTAGENS (`GET /campaigns/:id/report`, `RelatorioDaCampanhaService`) a cada 10 s — o `GET /campaigns/:id` traz a lista e os envios inteiros |
| ritmo | `calculateDelay` dava o MESMO atraso a todos (`scheduledAt + 20 ms`) — 10.780 jobs prontos no mesmo instante | `helpers/ritmoDaCampanha`: posição × `messageInterval` (segundos) + pausa a cada `longerIntervalAfter`, piso de 250 ms, instante absoluto (`sairEm`) |
| duplicata | `handleVerifyCampaigns` (a cada 5 s) relia as PROGRAMADA da próxima hora e reenfileirava — e o `delay` ia nos dados, não nas opções: ~10 cópias do processamento | `UPDATE ... status='EM_ANDAMENTO' WHERE status='PROGRAMADA' RETURNING`, janela −5 min / +1 min, `jobId` fixo e `delay` de verdade |

**O quinto, achado no teste de carga local, é o mais grave para o negócio:**
`CampaignShipping.message` é NOT NULL e campanha só com template não tem
texto — o preparo falhava em TODO contato. Em 16/10 nenhum envio chegou a ser
criado (não foi ninguém apagando), e nenhuma campanha de template conseguiria
enviar, travamento ou não. Hoje o envio nasce com `message: ""`. Teste
repetível em `scripts/carga-campanha/`, com a tabela antes/depois.

E mais três, menores: o preparo, o disparo e o enfileiramento desistem se a
campanha está **CANCELADA** (o `CancelService` só tirava da fila o que já tinha
`jobId`, e estourava com job nulo); disparo de envio já resolvido é ignorado
(preparo reprocessado não manda duas vezes); e os ramos **oficial, SMS e
e-mail passaram a conferir a finalização** — só o ramo Baileys conferia, então
campanha oficial nunca virava FINALIZADA. A finalização conta no banco.

- **O ritmo padrão é lento de propósito**: sem `CampaignSettings`, 20 s entre
  mensagens + 60 s a cada 20 — 10 mil contatos levam ~3 dias. Ajuste em
  Campanhas › Configurações antes de um disparo grande.
- `CAMPAIGN_BATCH_SIZE=50` e `CAMPAIGN_RATE_LIMIT=10000` no stack file
  sobrepõem o padrão novo (200 / 500 ms): enfileirar 10 mil leva ~36 min. Não
  muda o ritmo de envio (que é absoluto), só quando os últimos preparos rodam.
- A campanha passa a EM_ANDAMENTO **um minuto antes** da hora marcada (a
  reserva), e daí em diante não é editável — cancelar e criar outra.

8 testes em `helpers/__tests__/ritmoDaCampanha.spec.ts` e 5 em `CampaignService/__tests__/RelatorioDaCampanhaService.spec.ts`. A conta de esperados é UMA (`contarEnviosEsperados`), usada pelo motor e pelo relatório.

### Deploy no meio da campanha reenviou o template a 1.350 clientes (29/10, corrigido 30/10)

Salve meu Cell (empresa 82), campanha 11 "CAPA PERSONALIZADA", 6.189
contatos, público `contacts`. Começou às 15:55 UTC e criava os envios a 300
por minuto; às 15:59:27 um deploy matou o backend com **1.350** preparados.
O Bull marcou o `ProcessCampaign` como travado e o container novo o rodou
**de novo, do zero**:

1. `materializarPublico` **apaga** os itens da lista antes de recriar;
2. a FK `CampaignShipping.contactId → ContactListItems` é **`ON DELETE SET
   NULL`**: os 1.350 envios ficaram sem contato;
3. o `findOrCreate` do preparo casa por `(campanha, contactId, canal)` — sem
   contato, nada casou, e nasceram 6.189 envios novos;
4. os 1.350 disparos antigos continuaram agendados no Redis e saíram.

Resultado: **1.350 clientes receberam o template duas vezes**, com ~5 min de
diferença (a ordem do público é estável, então a posição N era a mesma
pessoa nas duas levas). Não há como desfazer. O mesmo estrago aconteceria
com o botão **Reiniciar** (`RestartService`), que reenfileira o
`ProcessCampaign` do mesmo jeito.

**Três redes, e qualquer uma sozinha teria segurado as 1.350** (`64e1838`):

| rede | onde | o que faz |
|---|---|---|
| retomada | `handleProcessCampaign` + `helpers/retomadaDaCampanha` | campanha com envio criado **não refaz o público** e recomeça um lote antes do ponto em que parou |
| número | `handlePrepareContact` | mesmo número já resolvido no canal não recebe de novo; órfão pendente é **adotado** pelo contato recriado; disparo ainda na fila (`jobAindaVaiRodar`) não ganha um segundo |
| órfão | `handleDispatchCampaign` | envio com `contactId` nulo **não sai**: vira falha com "Contato saiu da lista da campanha (envio órfão)" |

- **A retomada mantém a partida ORIGINAL** (o `createdAt` do primeiro envio),
  não "agora": `inicioDaCampanha` devolve o relógio atual quando a hora
  marcada passou, e o ritmo pularia o tempo em que o backend ficou fora.
- **O offset volta um lote** porque o preparo roda atrás do enfileiramento;
  a sobreposição é inofensiva (o preparo reconhece o envio existente).
- **Finalização e relatório contam só envios com contato.** Contando os
  órfãos, a campanha 11 viraria FINALIZADA com ~1.350 ainda na fila
  (`FINALIZADA` não para o envio, mas a tela mentiria).
- E-mail fica fora da dedupe por número (não tem número).

**Antes de um deploy, confira campanha EM_ANDAMENTO enfileirando.** Com as
redes ela retoma sem reenviar, mas a retomada é a rede, não o plano.

8 testes em `helpers/__tests__/retomadaDaCampanha.spec.ts`.

### Abrir a edição de uma campanha grande derrubava o backend (30/10)

No dia seguinte, 12:14:35 UTC, alguém abriu a campanha 11 para editar. O
`GET /campaigns/:id` (`CampaignService/ShowService`) incluía **os envios e
os contatos da lista na mesma consulta** — dois `hasMany`, e o Postgres
devolve cada envio combinado com cada contato:

| | |
|---|---|
| envios × contatos | 7.539 × 6.189 ≈ **46,6 milhões de linhas** |
| efeito | Node travado ~40 s, 4 healthchecks estourados (3 s), container morto às 12:15:13 |
| alcance | o backend inteiro, todas as empresas |

Corrigido em `d2e2788`: a rota devolve só a campanha, o nome da lista e os
canais — **119 ms e 1 KB** na mesma campanha. A janela de edição
(`CampaignModal`) nunca usou envios nem contatos; o progresso tem rota
própria (`/campaigns/:id/report`). De quebra, o "salvar" deixou de mandar
milhares de registros de volta no corpo do `PUT`.

- **Não inclua dois `hasMany` irmãos na mesma consulta** de uma tabela que
  cresce com o público. Se precisar dos dois, `separate: true` ou consultas
  à parte.
- **Como reconhecer de novo:** log do backend mudo de repente (nada, nem
  webhook) e, no Postgres, `could not send data to client` com o
  `STATEMENT` na hora do kill — a consulta que estava sendo entregue é a
  culpada. `docker inspect <container morto>` mostra o
  `Health check exceeded timeout`. Era a única morte por healthcheck em 14
  dias.

---

## Custo da campanha na Meta: a tarifa é da PLATAFORMA (2026-11-11)

O popup de confirmação antes de agendar uma campanha mostra o custo estimado
(contatos × tarifa da categoria do template). **A tarifa é uma só para todas as
empresas e mora na Empresa 1.** Decisão do Fabio: é o preço cobrado do cliente,
não o custo que a Meta cobra.

| Categoria | R$/msg (Empresa 1, 2026-11-11) |
|---|---|
| Marketing | 0,3217 |
| Utilidade | 0,0350 |
| Autenticação | 0,0350 |

- Chaves `Settings.campaignRateMarketing`, `campaignRateUtility`,
  `campaignRateAuthentication`, **gravadas só com `companyId = 1`**. Regras em
  `helpers/custoDaCampanha.ts` (`EMPRESA_DAS_TARIFAS`, `CHAVE_DA_TARIFA`).
- `EstimarCustoDaCampanhaService` lê sempre a da Empresa 1, nunca a do token. A
  ordem é: tarifa da plataforma → o que a Meta cobrou (`pricing_analytics`, só
  consultado sem a da plataforma) → referência BR. Não há aviso de
  "divergência": a tarifa é preço de venda e difere da Meta de propósito.
- **Fora da Empresa 1 não se edita**: o `PUT /settings/campaignRate*` responde
  403, e Configurações › Opções mostra os campos travados, lidos de
  `GET /campaigns/cost-rates` (`{marketing, utility, authentication, editavel}`;
  `editavel` = admin da Empresa 1).
- **Empresa nova não precisa de nada**: sem linha própria, ela já usa a da
  Empresa 1. Não crie linha de tarifa por empresa: ninguém a lê.
- As linhas antigas das empresas 42 e 79 foram apagadas em 2026-11-11 (backup
  em `/root/backups/tarifas-campanha-antes-20261111-131019.csv`).

## Disparo em massa por template: o público vem da BASE (2026-09-04)

A campanha de WhatsApp passa a escolher quem recebe **filtrando os contatos**
— etiqueta, funil, conexão, período de cadastro, última vez que a pessoa
escreveu — e a preencher as variáveis `{{n}}` do template **contato a**
**contato**.

- Regras puras: `helpers/publicoDaCampanha.ts` e `helpers/variaveisDaCampanha.ts`.
- Serviço: `CampaignService/PublicoDaCampanhaService.ts` (contar e materializar).
- Prévia: `POST /campaigns/audience/preview`.
- Tela: `components/CampaignAudience` e `components/CampaignTemplateVariables`.
- Colunas `Campaigns.audienceSource` / `audienceFilters` e
  `CampaignChannels.templateVariables`.

### O motor já existia — faltava com QUEM falar

O disparo por template no canal oficial (`dispararCampanhaWhatsappOficial`)
está pronto desde a reforma multicanal de 01/09. Medido em 2026-09-04, antes
de escrever qualquer linha:

| | |
|---|---|
| campanhas na base inteira | **0** |
| envios (`CampaignShipping`) | **0** |
| contatos nas **listas de campanha** | **1**, chamado "teste" |
| contatos **reais** em `Contacts` | **139.643** (22.665 só na Ritech) |

A campanha só sabia falar com `ContactList` — um cadastro separado, alimentado
por importação de CSV. **Ninguém mantém a lista paralela**, e é por isso que o
módulo nunca foi usado: ele existia e não tinha com quem falar.

### E o template com variável era recusado pela Meta

O disparo mandava `templateName` e `templateLanguage` e **nenhum parâmetro**.
Template com `{{n}}` sem parâmetro é o erro **132000** — dos 47 templates
aprovados, **15 têm variável**, justamente os de marketing. Ou seja: quem
escolhesse um deles montaria uma campanha que falha contato a contato.

### O texto de reserva não é opcional, e o número é o motivo

Medido no mesmo dia: **45.871 dos 139.643 contatos (33%) têm o número no lugar
do nome** — **56,6% na IBTECH**. São contatos que nasceram de uma mensagem
recebida e que ninguém nomeou.

Sem guarda, um `"Olá {{1}}"` com o nome do contato mandaria **"Olá
5592933008264"** para um terço da base. Não é um caso raro a tratar depois: é
o caso comum. `ehNomeDeVerdade` recusa o que parece telefone e o valor cai no
`padrao` — que a tela **exige** quando a variável usa o nome.

E o vazio é pior que o número: **parâmetro em branco faz a Meta recusar a
mensagem inteira**. Por isso `resolverVariaveisDaCampanha` devolve `null` e o
disparo PULA o contato com o motivo no relatório, em vez de somar uma falha
que ninguém consegue explicar.

A tela mostra **quantos contatos daquele público** vão cair na reserva. É um
número que muda o que a pessoa escreve ali e que não há como descobrir sem
olhar contato a contato.

### O filtro é resolvido no DISPARO, e materializado na lista

O que se grava é o FILTRO, nunca a lista de contatos. Salvo na criação, ele
seria uma fotografia: quem virasse cliente no intervalo ficaria de fora, e quem
fosse marcado como "não perturbe" continuaria dentro — o caso em que o erro
custa caro.

No início do processamento, `materializarPublico` escreve o resultado na lista
da campanha. **Isso não é rodeio**: o motor inteiro fala com `ContactListItem`
— é para lá que `CampaignShipping.contactId` aponta, e é dele que saem os
lotes, o `PrepareContact` e o relatório. Trocar isso por `Contacts` mexeria na
chave estrangeira de uma tabela de histórico e em quatro etapas da fila para
chegar ao mesmo lugar. De quebra fica registrado quem exatamente recebeu.

- **Apaga o público anterior ANTES de escrever o novo.** Sem isso, dois
  disparos somariam os públicos e o segundo mandaria de novo para quem já
  recebeu.
- **A lista é REUSADA**, uma por campanha: criar outra por rodada encheria a
  tela de Listas.
- **Ordem estável na paginação.** Sem `ORDER BY`, `limit`+`offset` no Postgres
  repete e pula linhas entre páginas — o público sairia com gente duplicada e
  gente faltando, sem erro nenhum.
- **Falhar ao montar o público ABORTA a campanha.** Seguir com a lista
  ANTERIOR mandaria o disparo para o público de ontem, e a campanha diria
  "concluída".

### As etiquetas são do TICKET, e é isso que o filtro usa

Não existe `ContactTags` neste banco: quem carrega etiqueta é o atendimento, e
é assim que o Kanban, o agente de IA e a origem do lead marcam as coisas. Então
"contatos com a etiqueta X" é, necessariamente, "contatos que TÊM um
atendimento com a etiqueta X".

### O freio de "não perturbe" é a exclusão por etiqueta

**Não há descadastro de WhatsApp neste CRM** — há de SMS (`SmsOptOuts`) e de
e-mail (`EmailOptOuts`). Num disparo de marketing isso pesa: cliente incomodado
bloqueia o número, bloqueio derruba a qualidade na Meta, e a loja perde **o
número**, não a campanha.

`tagIdsExcluidos` é o que dá para ter sem tabela nova: a loja cria uma etiqueta
"Não perturbe" e a põe na exclusão. A tela diz isso com todas as letras, senão
ninguém descobre. **Um descadastro de verdade continua sendo o próximo passo.**

### Duas medições que mudaram o SQL, e nenhuma aparece em teste

O `where` é montado por `literal`, então ele foi extraído e rodado contra a
produção antes de subir. Duas coisas só apareceram assim:

1. **O modo "TODAS as etiquetas" custava 3.243 ms** contra 2,9 ms do "qualquer
   uma" — 1000×. A causa é o `count(DISTINCT …) = N` correlacionado, que o
   Postgres executa uma vez POR CONTATO em vez de virar semi-join; é a mesma
   armadilha que o relatório de atendimentos documenta. "Tem A e tem B" é
   `EXISTS(A) AND EXISTS(B)`: idêntico no resultado, **60,7 ms** no relógio.
2. **O filtro de interação custava 969 ms** descartando **2,25 milhões de
   linhas**. `Messages.contactId` **não tem índice** — a tabela só tem a chave
   primária e `(companyId, ticketId)`. Passando pelo TICKET, o banco usa
   `contactid_companyid_unique` e depois aquele índice: **45 ms**.

Medindo isso, apareceu também um erro de SEMÂNTICA: o filtro contava mensagem
NOSSA como interação. `fromMe = false` — a pergunta é "esta pessoa falou
comigo", e sem isso quem só RECEBEU a campanha do mês passado contaria como
quem interagiu, que é justamente a gente que o filtro existe para separar. O
número caiu de 2.280 para 2.141 contatos na Ritech.

Custo final, medido na produção com a consulta REAL que o helper monta: nenhum
filtro passa de **67 ms** sobre os 22.665 contatos da Ritech.

### Detalhes que não são preferência

- **A montagem dos parâmetros tem UMA implementação**
  (`montarComponentesDoCorpo`), a mesma do disparo avulso e da API externa. Uma
  segunda divergiria na ORDEM, e o cliente receberia o valor certo no lugar
  errado — sem erro nenhum.
- **As variáveis são resolvidas no DISPARO**, não no preparo: é lá que o
  contato daquele envio está carregado e onde dá para pular quem ficaria com
  variável vazia, com o motivo no relatório.
- **Grupo nunca entra no público.** A Cloud API não fala com grupo, e um jid de
  grupo viraria falha contato a contato.
- **`email` não é opção de variável.** 139.613 dos 139.643 contatos não têm
  e-mail: um campo que cai na reserva em 99,98% dos envios é uma armadilha com
  cara de opção.
- **Só os campos CONHECIDOS são gravados** (`serializarFiltros` peneira). Sem
  isso, um campo inventado no corpo ficaria no banco e passaria a ser lido no
  dia em que alguém acrescentasse um filtro com aquele nome.
- **`undefined` não mexe no filtro gravado.** A tela de campanhas não é o único
  caminho que faz `PUT` ali, e sem a guarda qualquer edição que não conheça o
  campo devolveria a campanha para a lista importada em silêncio.
- **`audienceSource` só é `contacts` quando dito com todas as letras**; valor
  de fora cai em `list`. "A base inteira" é o disparo mais caro que existe
  aqui e não pode acontecer por acidente.
- **A prévia passa pela MESMA peneira da gravação** antes de contar, senão a
  tela prometeria um número que o `salvar` não cumpre.
- **A empresa vem do token na prévia**, nunca do corpo: aceitá-lo transformaria
  a rota numa forma de contar a base de outro cliente do CRM, filtro a filtro.
- **JSON quebrado vira filtro VAZIO e fica no log** — e filtro vazio é "todo
  mundo". É por isso que a tela mostra o filtro por extenso ao lado do número.
- **O seletor de conexão só aparece onde há mais de uma**, a mesma régua do
  filtro da lista de atendimentos.
- **`Contact.count` para os sem nome, no BANCO.** Trazer 22 mil contatos para
  contar nomes em memória funciona no teste e derruba a produção.

### O que ele NÃO faz

- **Não tem descadastro de WhatsApp.** O freio é a etiqueta de exclusão.
- **Não respeita limite de tier da Meta.** O ritmo entre envios continua sendo
  o `messageInterval` de `CampaignSetting`; quantas conversas iniciadas por dia
  o número aguenta é decisão da Meta, e o CRM não a consulta.
- **Não filtra por origem do lead** (`TicketOrigins.plataforma`). O dado existe
  e o filtro é uma condição a mais no mesmo helper — ficou de fora por escopo,
  não por impedimento.

51 testes novos: 20 em `helpers/__tests__/publicoDaCampanha.spec.ts`, 18 em
`variaveisDaCampanha.spec.ts` e 13 em
`CampaignService/__tests__/PublicoDaCampanhaService.spec.ts`.

Schema provado contra a produção em transação revertida antes do deploy: as
três colunas com o tipo e o default certos, uma campanha gravada com filtro e o
JSON lido de volta pelo Postgres (`->> 'tagMode'`), o canal com as variáveis
lidas de volta (`primeiroNome` / `cliente`), e o CASCADE levando os canais junto
com a campanha apagada — zero órfãos.

## Campanhas por SMS (2026-08-07)

> **A REVENDA SAIU em 2026-09-02.** Não existe mais conta da plataforma, saldo
> em segmentos, teto diário, extrato nem painel de empresas. Cada empresa
> conecta a **própria conta** no provedor e paga direto a ele — ver "A conta de
> SMS é do cliente (BYOA)" logo abaixo. O que sobrou desta seção é o que vale
> para os dois modelos: a contagem de segmentos, o descadastro, o provedor
> trocável e o desvio do disparador.

Tela `/sms`, item na Administração.

### O que era a revenda, e por que ela saiu

A conta no provedor era **da plataforma** (credenciais em `SMS_PROVIDER` /
`SMS_API_KEY`) e cada empresa tinha um saldo em segmentos que a Destaque-se
liberava. `SmsBalances`, `SmsTransactions`, `SmsBalanceService`.

Ela morreu em três passos, e o último é o que importa:

1. **2026-08-25** — o "Liberar crédito" saiu (botão, rota `POST
   /sms/admin/credit` e `SmsBalanceService.creditar`), porque com o cliente
   pagando o provedor direto não há crédito nosso a liberar. `debitar` e
   `estornar` ficaram.
2. **A partir dali ela não tinha como ser abastecida.** O débito sempre falhava
   por saldo, e a empresa sem conta própria via **"sem saldo"** — uma frase que
   manda o lojista procurar dinheiro quando o que falta é conectar a conta.
3. **2026-09-02 — a remoção.** O que decidiu não foi a limpeza, foi um defeito
   silencioso: **`SMS_PROVIDER=simulado` era o valor no ar em produção**. Uma
   empresa sem conta própria caía no provedor de teste, que registra no log e
   **devolve sucesso sem mandar nada**. Se alguém tivesse creditado saldo ali, a
   campanha marcaria os contatos como entregues e nenhum telefone tocaria. É a
   falha mais cara possível neste módulo, porque parece que deu certo.

Hoje, sem conta conectada, `SendSmsService` devolve **`sem_conta`** e não chama
provedor nenhum. Dois testes existem só para travar o retorno daquele fallback
— um em `SendSmsService.byoa.spec.ts` e um em `podeEnviarSms.spec.ts`, este
último definindo `SMS_PROVIDER` de propósito para provar que ela é ignorada.

**Nada disso estava em uso.** Medido na produção antes de remover: 13 linhas em
`SmsBalances`, **12 delas com saldo 0 e desligadas**; a única ligada era a
empresa 1, com os **8 segmentos** do crédito de teste de 07/08; **1** transação
em toda a história; **zero** campanhas de SMS. As duas empresas que mandam SMS
(1 e 10) têm conta própria.

**O banco NÃO foi tocado.** `SmsBalances` e `SmsTransactions` continuam lá, sem
leitor nenhum, e as duas migrations que as criam ficaram — apagar migration que
já rodou não desfaz nada e a prosa delas descreve corretamente o passado. As 14
linhas foram exportadas para `/root/backups/sms-revenda-20260902-132653.sql`
antes de qualquer alteração. É o mesmo caminho do PEDRINHO em 28/08: remover o
código primeiro, apagar as linhas depois, com backup.

### Segmento, não mensagem — e acento dobra a conta

`helpers/smsSegments.ts`, com **12 testes**. Não é "dividir por 160":

| | GSM-7 | UCS-2 |
|---|---|---|
| 1 segmento | 160 | **70** |
| concatenado | 153/pedaço | 67/pedaço |

**Um único caractere fora do GSM-03.38 joga a mensagem inteira para UCS-2.**
"ã", "ç", "á", "õ", emoji e as aspas curvas que o Word insere sozinho fazem
isso; "à", "é", "ü", "ñ", "ö" **não** fazem. Medido no teste: os mesmos 140
caracteres custam **1 segmento sem acento e 3 com**.

Errar isso não dá erro em lugar nenhum — a mensagem sai e a fatura vem o
dobro. Por isso a conta tem **uma** implementação: o `POST /sms/preview` é o
mesmo código que cobra, e o contador da tela pergunta a ele em vez de contar
sozinho. Um contador próprio no frontend divergiria, e a divergência apareceria
como "a tela disse 1 SMS e vieram 2 na fatura".

### O débito condicional saiu — mas a técnica dele está viva

`SmsBalanceService.debitar` fazia `UPDATE ... WHERE balance >= N`, e zero linhas
afetadas queria dizer "não tinha saldo". Aquele arquivo não existe mais, e as
referências a ele foram repontadas — o exemplo canônico da mesma trava passou a
ser `MoveStockService`, com o cupom da roleta e o campo fixado da ficha ao lado.
A regra continua valendo em todos eles: **nunca ler-comparar-gravar**.

A Comtele responde **200 mesmo recusando**, com `Success: false` no corpo — ver
"Em provedor de mensageria, HTTP 200 não é entrega".

### Descadastro é obrigatório, e são duas camadas

Anatel exige saída em envio publicitário; a LGPD dá o direito de revogar. Com
`companyId` = descadastro daquele remetente. Com `companyId` **nulo** =
bloqueio global da Destaque-se (`POST /sms/admin/block`, super admin).

**Ele sobreviveu inteiro à remoção da revenda, e não por acaso.** O teto diário
e o interruptor por empresa existiam, textualmente, para proteger a reputação
da conta MASTER — com a conta sendo do cliente, ela não está mais em jogo e os
dois saíram. O descadastro não é controle de custo: vale igual, e é conferido
**antes de qualquer coisa** no `SendSmsService`, inclusive antes de contar
segmento.

O índice único é **parcial nos dois casos**: `(companyId, number)` não impede
dois bloqueios globais do mesmo número, porque NULL nunca é igual a NULL.

### Onde o disparador ramifica

`queues.ts`, em `handleDispatchCampaign`, **antes** do `GetWhatsappWbot` — que
derrubaria o disparo com "Wbot não encontrado" antes de chegar no envio.
Campanha de SMS não passa perto do Baileys, não tem mídia e não tem lista de
arquivos.

Contato que falha **não** recebe `deliveredAt`. Marcar assim mesmo deixaria a
campanha "100% concluída" com metade não enviada.

### Provedor trocável, e um simulado

`smsProvider.ts` tem uma interface e três implementações: **Comtele**,
**Dizparos** e **simulado**, que só registra no log.

Trocar de fornecedor de SMS é rotina. Amarrar o CRM a um seria repetir o que a
NotificaMe já representa no canal Hub.

**O simulado deixou de ser alcançável por variável de ambiente.** Ele existia
para exercitar saldo, débito, estorno e extrato sem conta no provedor — e foi
justamente ele, com `SMS_PROVIDER=simulado` em produção, que tornou a revenda
perigosa. Hoje só se chega nele por um caminho: uma conta de cliente cadastrada
com um `provider` que o CRM não conhece. Nesse caso `podeEnviarSms` responde
`provedor_de_teste` e a empresa aparece como **incapaz de enviar** — que é o
oposto de mandar para o vazio dizendo que deu certo.

### Variáveis: não há mais nenhuma

`SMS_PROVIDER` e `SMS_API_KEY` **não são lidas por lugar nenhum** desde
2026-09-02. A credencial é do cliente e mora em `SmsIntegrations`.

`SMS_PROVIDER=simulado` continua escrito no stack file da VPS, sem efeito. Não
foi removido de lá porque tirá-la exige um `stack deploy`, e uma variável que
ninguém lê não faz mal — mas **não a reintroduza no código**: ela era metade do
defeito descrito acima.

### O que o motor NÃO faz

Não recebe SMS (exigiria número dedicado) e não manda mídia.

---

## A conta de SMS é do cliente (BYOA) — 2026-08-25

Cada empresa conecta a **própria conta** no provedor, no cartão "Sua conta de
SMS" no topo da tela `/sms`. Ela contrata, ela paga direto ao provedor, e o
CRM só **envia** com a credencial dela.

- Tabela `SmsIntegrations` (uma por empresa); model `models/SmsIntegration.ts`.
- Regras: `services/SmsServices/SmsIntegrationService.ts`.
- Rotas `GET|PUT|DELETE /sms/integration`, `POST /sms/integration/test`,
  `GET /sms/integration/balance`.
- Tela: `components/SmsIntegrationCard`, montado em `pages/Sms`.

### Por que a revenda saiu do caminho principal

Ela obrigava a Destaque-se a **receber dinheiro de terceiros**: custodiar
saldo, conciliar pagamento, e emitir nota sobre um passivo (crédito pré-pago é
obrigação com o cliente, não receita — vira receita no consumo). Isso é
trabalho contábil e risco regulatório para ganhar margem em cima de um recurso
que, medido em 2026-08-25, **ninguém nunca usou**:

| | |
|---|---|
| Empresas com saldo | 7, e só **1** habilitada |
| Segmentos no sistema inteiro | **8** |
| Transações desde sempre | **1** — o crédito de teste de 07/08 |
| Débitos | **0** |
| Campanhas de SMS | **0** |

Com a conta sendo do cliente, nada disso existe. **A relação financeira e a
nota ficam entre ele e o provedor.**

O preço da decisão, e ele é real: **você perde a margem do SMS.** Com zero
envios, a margem perdida hoje é zero — mas a conta muda se um dia houver
volume.

### Só existe a conta do cliente, e `null` é a resposta honesta

`obterProvedorDaEmpresa(companyId)` resolve quem envia. Ele devolve **`null`**
quando não há integração ativa com chave — e `null` não tem substituto.

Até 2026-09-02 esse ramo caía nas credenciais da plataforma, com `contaDoCliente`
dizendo por qual caminho o envio tinha ido:

| | |
|---|---|
| Conta do **cliente** | envia com a chave dele, e o CRM **não mede nada** |
| ~~Conta da **plataforma**~~ | ~~debita segmentos antes, estorna se recusar~~ — SAIU |

**Devolver `null` em vez de um provedor padrão é a decisão.** Um padrão ali era
o `simulado`, que responde `ok: true` sem mandar nada; obrigando quem chama a
tratar a ausência, os três chamadores dizem a mesma coisa — `sem_conta`, com a
frase "conecte a conta" na tela em vez de "sem saldo".

**Não medir continua sendo o ponto.** Debitar no caminho do cliente bloquearia
envio que ele **já pagou** ao provedor. O `dailyLimit` foi junto: ele existia,
textualmente, para proteger a conta MASTER da Destaque-se — que não está mais em
jogo. A reputação do remetente é dele.

**O descadastro NÃO entra nessa ressalva** e continua conferido antes de tudo: é
exigência da Anatel e da LGPD, não controle financeiro. Tem teste com esse nome.

O remetente é o da integração: com conta própria, o alfanumérico é o que o
**cliente** homologou no provedor dele.

### A chave nunca sai por API

`SmsIntegrations` fica em tabela própria e **nunca em `Settings`** —
`GET /settings` devolve tudo para qualquer usuário logado, e esta chave
dispara SMS que o cliente paga. Mesma razão que já pôs o token do Minha Loja
Conectada em `StockIntegrations`.

A tela recebe só `hasKey`. **Salvar com o campo em branco mantém a guardada**:
sem isso, quem só quisesse mudar o remetente ou pausar o envio teria de pedir a
credencial ao cliente de novo — e o sintoma seria "parou de funcionar depois
que mexi no nome", o mesmo defeito que a edição do Instagram já teve.

Chave nova **limpa `lastError`/`lastCheckedAt`**: manter o diagnóstico velho
faria a tela acusar um problema que talvez já não exista.

### "Testar" consulta o SALDO — não manda mensagem

`consultarSaldo()` entrou na interface `ProvedorSms`. Consulta de saldo não
gasta SMS nem manda nada para ninguém: é o teste mais barato que prova que a
chave funciona, a mesma ideia do botão "Testar" das conversões da Meta.

**O saldo é do PROVEDOR, e a unidade é dele.** A Comtele responde em
**créditos**, não em reais — daí o campo `unidade` na resposta. Escrever "R$"
na tela afirmaria um valor que o provedor nunca disse. E o número não é
guardado aqui: dois números para a mesma coisa divergiriam, e o nosso
envelheceria a cada envio feito fora do CRM.

### O seletor de provedor existe desde já

Em BYOA o provedor é **relação comercial do cliente**, não nossa — não cabe ao
CRM eleger um vencedor. `PROVEDORES` em `SmsIntegrationService` é o catálogo, e
a tela desenha o seletor a partir dele. A Comtele é a primeira implementação
por já estar integrada e testada; Infobip e Zenvia entram como **mais uma
classe cada**, sem tocar em quem chama.

Para calibrar essa escolha: a Infobip publica cerca de **US$ 0,035 por SMS para
o Brasil** (~R$ 0,19 no câmbio de 2026-08), grosso modo o dobro do que
provedores domésticos costumam cobrar. Ela tem self-service pré-pago — a
suspeita de que seria só enterprise **não se confirmou** —, mas o preço é o que
decide para uma loja mandando SMS a números brasileiros.

### A Comtele tem DUAS APIs, e a chave de uma não vale na outra

Descoberto em 2026-08-25, na primeira conta real. A versão anterior deste
módulo falava só com a antiga, e uma chave do painel novo levava **401 em
tudo** — envio inclusive.

| | Antiga | **Nova** |
|---|---|---|
| Painel | `sms.comtele.com.br` | `portal.comtele.com.br` |
| Base | `sms.comtele.com.br/api/v2` | **`api.comtele.com.br`** |
| Header | `auth-key` | **`x-api-key`** |
| Envio | `POST /send` | **`POST /messages/sms/send`** |
| Saldo | não existe | **`GET /balance`** → `object.balance` |
| Rotas | — | **`GET /routes`** |
| Entregas | — | **`GET /reports/messages/sent`** |

**As duas chaves são GUID de 36 caracteres — não dá para distinguir olhando.**
Por isso `ComteleAuto` tenta a nova e cai na antiga **só quando a CREDENCIAL é
recusada**; erro de saldo, número ou rota é resposta legítima da API nova e não
deve ser reinterpretado por outra. Perguntar ao cliente em qual painel a conta
dele foi criada é perguntar algo que ele não sabe.

O palpite anterior (`/api/v2/credit` com `auth-key`) estava errado em **três
coisas ao mesmo tempo**: host, header e caminho. É o custo de escrever contra
documentação sem nunca ter visto o corpo da resposta.

### A rota tem PREÇO, e é escolha do cliente

`route` é obrigatório no envio e os valores são **da conta**. Na conta de teste:
`16 Marketing (R$ 0,10)` e `17 Premium (R$ 0,12)`, ambas produto
`SMS (shortcode)`.

O exemplo da documentação usa `17` — **cravá-lo escolheria o mais caro pelo
cliente**, e nem existiria numa conta com outro cadastro. Sem rota válida a
API responde 400 *"A rota informada não está cadastrada para o usuário"*. Por
isso ela é listada por `GET /routes` e guardada em `SmsIntegrations.routeId`,
com o preço à vista no seletor.

### Três armadilhas do contrato

1. **O erro vem em `hasError`, não no código HTTP.** 200 pode ser recusa — o
   mesmo formato de mentira que o `Success: false` da API antiga já obrigava a
   tratar, e que a Meta ensinou no canal oficial.
2. **Não existe campo de remetente no envio novo.** A API antiga tinha
   `Sender`. O `senderName` da integração só vale no caminho legado.
3. **`tag` e `custom` são obrigatórios.** Mandar string vazia num campo
   obrigatório é o tipo de coisa que um provedor aceita, cobra e não entrega
   sem dizer nada — os dois vão preenchidos.

### A Comtele exige IP AUTORIZADO, além da chave

Está na documentação do `/balance`: *"Disponível para clientes com chave de API
válida e IP autorizado"*. O `2.24.81.12` está liberado, e é por isso que
funciona.

**É uma dependência invisível:** se o IP da VPS mudar, o SMS para sem nada no
nosso código ter mudado, e o sintoma será 401 em tudo — idêntico ao de chave
errada. Se um dia isso acontecer, confira o IP no painel deles ANTES de
suspeitar da credencial.

### A aba Entregas existe porque o CRM não tem como saber

No BYOA o CRM **não debita nada**, então não há linha em `SmsTransactions` — e
até 2026-08-25 o código só registrava FALHA. Envio bem-sucedido não deixava
rastro nenhum.

Isso apareceu no primeiro problema real: um "enviei e não chegou" que custou
uma tarde. `GET /reports/messages/sent` respondeu em um comando o que nenhum
log nosso responderia — as três mensagens estavam **`Delivered`, com
confirmação no aparelho**. A confirmação vem da **operadora**, e só o provedor
a tem.

- O status vai **cru** na tela (`Delivered`), sem tradução: traduzir criaria um
  segundo vocabulário para a mesma coisa, e o painel deles diria outra palavra.
  O detalhe do provedor fica na dica do mouse.
- **Envio bem-sucedido passou a ir para o log** com número, rota, conta (do
  cliente ou da plataforma) e a resposta inteira da Comtele.
- `startDate` e `limit` são obrigatórios, e a data é simples (`yyyy-MM-dd`),
  não um instante ISO.

**"Entregue" pode não aparecer na caixa principal.** O produto é
`SMS (shortcode)` — número curto —, e muitos aparelhos jogam essas mensagens
em aba separada (Promoções, Transações, Spam). Antes de investigar o caminho,
procure lá.

### A mesma chave em duas empresas é o erro fácil de cometer

Em 2026-08-25 a Empresa 1 e a RaphaTech (10) ficaram com a **mesma** chave
colada, e o saldo das duas era idêntico porque era a mesma conta. Nesse estado
o cliente gasta o crédito da Destaque-se e o BYOA deixa de valer para ele — o
oposto do que o modelo existe para fazer. Não há trava no código: a chave é
opaca, e duas empresas podem legitimamente ter contas diferentes na mesma
Comtele.

**Não existe endpoint de bloqueio nem de opt-out na API** — sondados 16
caminhos, todos 404. O descadastro continua sendo o `SmsOptOuts` do CRM.

### Alerta de saldo baixo — proposto, NÃO construído

> **Não existe no código.** Está aqui porque a ideia foi levantada em
> 2026-08-25 e as armadilhas já foram mapeadas; escrever depois custaria
> redescobri-las.

A dor: no BYOA quem paga é o cliente, e ele descobre que o crédito acabou
**quando a campanha falha**. O `GET /balance` já está ligado — falta só avisar
antes.

O desenho seria: um limite por empresa (coluna em `SmsIntegrations`), um job
em `queues.ts` no mesmo formato do `InstagramTokenMonitor` e do
`OutrasUnidadesMonitor`, e um aviso no painel de quem tem a integração.

**Cinco coisas que o reflexo natural erra:**

1. **Crédito NÃO é mensagem.** O saldo vem em créditos e a Comtele cobra
   **mais de um a cada 153 caracteres** acima de 160 — está na doc do envio.
   Um limite de "10" não quer dizer 10 SMS, e a tela não pode sugerir que
   quer. O rótulo tem de falar em crédito, como o cartão de saldo já fala.
2. **O saldo custa uma chamada HTTP ao provedor.** Não pode ser conferido a
   cada abertura de tela — é job, com o valor guardado e a **data** do que foi
   guardado, como `Products.stockOtherUnitsAt` faz. E valor nulo é "nunca
   consultado", nunca zero: zero é uma afirmação.
3. **Duas empresas podem ter a MESMA chave** — aconteceu no primeiro dia (ver
   acima). O alerta dispararia nas duas, sobre o mesmo saldo. Não há trava
   possível; o texto do aviso é que precisa dizer "sua conta no provedor", e
   não "sua empresa".
4. **Não avise por SMS.** É irônico e gasta o crédito que está acabando. O
   lugar é o painel; e-mail, se um dia houver, é o segundo.
5. **Não realerte a cada rodada.** Sem marcar que já avisou, um saldo parado
   abaixo do limite vira aviso de hora em hora até virar ruído que ninguém lê
   — e aí ele não serve nem quando importa.

**O que ele NÃO resolve:** saldo suficiente não garante entrega. As três
mensagens de 2026-08-25 saíram com saldo sobrando e o cliente jurou que não
chegaram — quem responde isso é a aba Entregas, não o saldo.

---

Schema provado contra a produção em transação revertida antes de cada deploy.
20 testes em `services/SmsServices/__tests__/`.

---

## O status de entrega do SMS volta por webhook (2026-09-02)

Cada SMS que sai vira linha em **`SmsMessages`**, e o Dizparos devolve o
status dela num endereço público por empresa. A aba **Entregas** passou a ter
duas fontes: o relatório do provedor, quando ele tem um, e a nossa tabela
quando não tem.

- Régua: `helpers/statusDeSms.ts` (a escala, a tradução e a ordem).
- Escrita do envio: `SmsServices/RegistrarEnvioDeSmsService.ts`, chamado pelo
  `SendSmsService`.
- Recepção: `SmsServices/ReceberStatusDoDizparosService.ts` →
  `POST /public/sms/dizparos/:token` (`PublicSmsWebhookController`).
- Tabela `SmsMessages`; coluna `SmsIntegrations.webhookToken`.
- Tela: o endereço no `SmsIntegrationCard`, a lista em `pages/Sms`.

### O `reference` já era guardado no envio, e jogado fora no passo seguinte

`DizparosProvider.enviar` devolve `messages[0].reference` como `idExterno`
desde 31/08, com o comentário certo — *"é o que amarra o envio ao webhook de
status"*. Só que **ninguém gravava**: o `SendSmsService` devolvia aquele valor
para quem chamou, e quem chamou não tinha onde pôr.

No BYOA o CRM não debita nada, então não há linha em `SmsTransactions`: um SMS
enviado pela conta do cliente deixava rastro **só no log do container**, que
some. É o mesmo buraco que travou o diagnóstico de 2026-08-25 na Comtele, com o
cliente jurando que a mensagem não chegou.

### A régua do que vira linha: "chegou ao provedor"

Aceito ou recusado por ele. O que é barrado antes — número curto, descadastro,
sem saldo, teto diário — **não** vira linha: não houve mensagem, e esses
caminhos já têm registro próprio.

A recusa DO provedor vira, e é de propósito: "lista negra", "ANATEL inválida" e
"não perturbe" são a resposta à pergunta *por que o cliente não recebeu?*, que
é exatamente o que alguém vem procurar depois.

**A régua é do CRM, não do provedor.** A Comtele nova não devolve id de
mensagem (`object` vem nulo), então as linhas dela nascem sem `reference` e
nunca saem de `aceito`. Elas continuam ganhando o lugar por carregarem o que o
relatório do provedor não sabe: a campanha, a origem e a contagem de segmentos
— isto é, **quem no CRM causou aquele SMS**.

### A escala é UMA, e é do CRM

`aceito · enviando · enviado · entregue · nao_entregue · rejeitado`.

O Dizparos numera (2000 a 2004) e ainda tem uma **família separada** para
recusa de validação (1000 a 1006, lista negra e afins); a Comtele responde
palavras em inglês. Guardar o número cru dele na coluna faria o próximo
provedor pedir uma segunda coluna, e a tela um `if` por fornecedor. É a mesma
decisão já tomada no `ack` das mensagens.

**O código cru NÃO é jogado fora** (`statusCode`): a nossa escala colapsa de
propósito coisas que ele separa — "Lista negra" (1004) e "Rejeitado no broker"
(2004) são as duas `rejeitado`, e são problemas diferentes. Quem depura precisa
do número; quem olha a tela precisa da palavra.

### Falha vence progresso, e é terminal

`deveAplicarStatusDeSms` é a irmã de `deveAplicarAck`, e existe pelos mesmos
dois motivos:

1. **A falha chega DEPOIS do "enviado"** — o provedor aceita, avisa que enviou,
   e só então a operadora recusa. Um `novo > atual` puro descartaria toda
   recusa em silêncio, que foi o defeito de 2026-08-17 nos quatro webhooks de
   WhatsApp.
2. **Nada desfaz a falha.** A documentação deles diz que webhook com falha é
   **reprocessado até 3 vezes, com 5 minutos de intervalo** — o mesmo evento
   volta, e eventos antigos chegam depois dos novos. Sem esta regra, um
   "entregue" atrasado apagaria o vermelho.

De quebra é isso que torna o webhook **idempotente por construção**: reaplicar
o mesmo evento não muda nada, e a ordem de chegada deixa de importar. A guarda
por `webhook_event_id` (`lastEventId`) é economia, não a garantia.

### Quem é a empresa é o TOKEN, nunca o corpo

`SmsIntegrations.webhookToken`, 128 bits, um por empresa — o mesmo formato do
token da O.S. pública e do da roleta. O cliente cola
`https://api2.destaqueseagora.com.br/public/sms/dizparos/<token>` no painel do
provedor dele.

O caminho óbvio seria um endereço único achando a empresa pela `reference`.
Três coisas quebram isso:

1. O webhook de **homologação** (5000) não traz referência nenhuma.
2. O de **resposta** (3000) chama o mesmo campo de `sms_msg_id`.
3. Um endereço público que aceita "mude o status desta mensagem" sem provar
   nada é um alvo. Com o token, o alcance de quem não o tem é **zero** — e não
   "as mensagens cuja referência ele adivinhar".

O `companyId` entra na **busca** da mensagem, nunca numa conferência depois:
sem ele, um token vazado escreveria status na conta de outro cliente do CRM.

### O código HTTP da resposta é decisão de produto

Webhook que não responde 2xx é reprocessado 3 vezes. Isso transforma o código
numa escolha:

| situação | resposta | por quê |
|---|---|---|
| tratado, ou nada a fazer | **200** | repetir não muda nada |
| token que não existe | **404** | é o único jeito de uma URL colada errada aparecer **no painel deles**, que é onde quem configurou está olhando |
| erro nosso (banco fora) | **500** | é para isso que a retentativa deles existe |

Um 200 no token errado deixaria a configuração quebrada em silêncio, e o
sintoma seria "o status nunca atualiza".

### Os quatro webhooks, e o que fazemos com cada um

| tipo | o que é | o que fazemos |
|---|---|---|
| 2000–2004 | status de entrega | aplica na linha |
| 1000–1006 | recusa de validação | vira `rejeitado`, com o motivo |
| 3000 | o destinatário respondeu | guarda a resposta na linha |
| 5000 | campanha recusada na homologação | só log |

- **A resposta NÃO vira mensagem de ticket.** SMS não é canal do CRM — receber
  de verdade exigiria número dedicado. Criar ticket daqui inventaria uma
  conversa que ninguém pode continuar: responder exigiria outro SMS, sem
  histórico e sem janela. Ela aparece em Entregas, abaixo do texto enviado.
- **E não mexe no status de entrega.** Quem respondeu obviamente recebeu, mas
  afirmar `entregue` a partir disso escreveria uma confirmação de operadora que
  a operadora não deu.
- **O 5000 não tem dono possível**: não traz referência, e fala de campanha
  cadastrada no painel DELES, não dos envios que o CRM faz por API.
- **Tipo desconhecido não vira status inventado**, e vai para o log: o provedor
  pode acrescentar códigos, e chutar um deles carimbaria "entregue" numa
  mensagem que não foi.

### Mensagem desconhecida é caso NORMAL

A conta é do cliente: ele manda SMS pelo painel do provedor e por outras
ferramentas, e esses eventos chegam aqui igual. Também cai aí a janela de
milissegundos entre o provedor aceitar o envio e o CRM gravar a linha — o
registro é feito depois da resposta HTTP, e não há como ser antes: sem
`reference` não haveria o que casar.

### Não mirramos a lista negra do provedor para o nosso descadastro

Tentador, e deliberadamente não feito. `SmsOptOuts` é o registro **legal** do
CRM, que o admin vê e pode desfazer; a lista negra do broker é dele e pode
incluir número bloqueado por motivo que não é consentimento. Misturar os dois
faria a tela de descadastro afirmar uma decisão que ninguém tomou. O motivo
aparece em Entregas, e a decisão continua sendo de quem opera.

### A aba Entregas tem DUAS fontes, e a tela diz qual é

| fonte | quem tem | de onde vem o status |
|---|---|---|
| `provedor` | Comtele | relatório dele — a confirmação é da **operadora** |
| `crm` | Dizparos, e qualquer um sem relatório | os webhooks que recebemos |

O relatório do provedor vence quando existe: ele enxerga também o que foi
enviado **fora** do CRM, e foi ele que encerrou o diagnóstico de 2026-08-25.
A nossa tabela só enxerga o que saiu daqui — e dizer isso na tela é o que
impede alguém de concluir "o provedor não registrou" um envio que o cliente
fez pelo painel.

- **O método `listarEnviadas` ausente é a DECISÃO, não a lacuna.** É a ausência
  dele que faz o `enviadasRecentes` ler da nossa tabela. Implementá-lo no
  Dizparos faria a aba voltar a consultar um endpoint que não existe.
- **A coluna muda de pergunta com a fonte**: "Rota" no relatório do provedor,
  "Origem" na nossa tabela (a campanha, ou o que no CRM causou o envio).
- **Linha sem status diz "aguardando o provedor"**, senão "Aceito pelo
  provedor" se lê como um status que parou de avançar — quando o que houve foi
  o webhook nunca ter sido configurado.

### A cor saiu da tela para o servidor, e havia um defeito nela

`resultadoDoStatus` / `resultadoDoStatusCru`. A tela pintava com
`/deliver/i` e depois `/reject|fail|error/i`, **nessa ordem** — e isso está
errado nas duas línguas: **"Não entregue" contém "entregue"** e
**"Undelivered" contém "deliver"**. Os dois seriam pintados de VERDE, com a
tela afirmando entrega justamente onde não houve.

A recusa passou a ser conferida PRIMEIRO. Um teste pegou isto antes de subir.

### Detalhes que não são preferência

- **O registrador NUNCA lança.** Ele roda DEPOIS de a mensagem já ter sido
  entregue ao provedor e possivelmente cobrada: um erro ao ANOTAR não pode
  virar falha de envio, senão a campanha estorna saldo e o atendente reenvia,
  mandando duas.
- **`statusAt` nasce NULO**, e isso é uma afirmação: nenhum evento chegou
  ainda. Carimbar a hora do envio ali faria a tela dizer "status atualizado
  agora" sobre um status que é só o nosso palpite.
- **Referência vazia vira NULO**, nunca string vazia: o índice único é parcial
  e ignora nulos, mas trataria dois `""` como repetidos — e o segundo envio de
  uma empresa na Comtele falharia ao gravar.
- **O índice `(companyId, reference)` é ÚNICO e parcial.** Duas linhas com a
  mesma referência fariam o status cair numa delas ao acaso, e a outra
  mentiria para sempre.
- **O endereço só sai para ADMIN.** O token está DENTRO dele, e quem o tem
  forja status de entrega nas mensagens da empresa — corrompendo justamente a
  tela que alguém abre para descobrir por que um SMS não chegou. Como
  `GET /sms/integration` pede só `isAuth`, é o servidor que omite o campo, e a
  tela tem a guarda por cima. É o mesmo defeito que a URL do webhook de
  automação já teve morando em `Settings`, onde `GET /settings` a entregava a
  qualquer atendente logado.
- **O token é procurado SEM `active: true`.** Uma empresa que pausa a
  integração continua recebendo o status das mensagens que já saíram; recusar
  aqui congelaria essas linhas no último status conhecido.
- **`campaignId` é SET NULL e `companyId` é CASCADE**: apagar uma campanha não
  pode apagar o registro de que a mensagem saiu — é justamente quando alguém
  vai olhar.
- **O nome do provedor entra no CAMINHO** (`/public/sms/dizparos/<token>`), não
  só no token: o formato do corpo é dele, e um endereço genérico obrigaria a
  adivinhar de quem é o payload pelo formato. Provedor novo com webhook precisa
  de uma rota com o nome dele.
- **Sem `BACKEND_URL` o endereço é NULO**, nunca `undefined/public/...` — a
  mesma régua do `{{link}}` da O.S. Ele seria colado no painel do provedor e
  falharia em silêncio.
- **A tela usa o provedor SALVO, não o do seletor**: trocar o combo para
  Dizparos sem salvar mostraria o endereço de uma integração que ainda é
  Comtele, com a URL nula, e a tela acusaria falta de `BACKEND_URL` que não
  existe.
- **`helpers/copiarTexto` foi EXTRAÍDO** de `components/SharedContactCard`: o
  endereço é longo e vai ser copiado, e `navigator.clipboard` **não existe em
  contexto inseguro** — a segunda VPS já serviu o painel por http. Duas cópias
  divergiriam justamente no caminho antigo, que é o que quase ninguém testa.

### O que falta para valer em produção

1. **Rodar a migration** — ela sobe sozinha no start do backend.
2. **Cada empresa com Dizparos cola o endereço** no painel dela, em Webhooks.
   Enquanto isso não acontecer, os envios aparecem em Entregas **sem status
   nenhum** — e é isso que a tela escreve, em vez de deixar parecer defeito.
Schema provado contra a produção em transação revertida antes do deploy: o
backfill deu um token de 32 hexadecimais **por linha** (2 distintos em 2
integrações), duas mensagens sem referência conviveram, a referência repetida
na mesma empresa foi recusada pelo índice, a mesma referência em OUTRA empresa
passou (ele é escopado), `campaignId` saiu como `SET NULL` e `companyId` como
`CASCADE` — e apagar a empresa levou as mensagens dela junto.

32 testes em `helpers/__tests__/statusDeSms.spec.ts` (16),
`SmsServices/__tests__/ReceberStatusDoDizparosService.spec.ts` (12) e
`RegistrarEnvioDeSmsService.spec.ts` (4) — mais 3 do registro do envio em
`SendSmsService.byoa.spec.ts` e 4 do endereço em
`SmsIntegrationService.spec.ts`.

---

## ERP — fatia 3: link do cliente e DRE (2026-08-13)

Construída depois de comparar com o **InforOS** (`inforos.com.br`), sistema de
O.S. para assistência técnica que o Fabio usa como referência. A comparação
mostrou que o CRM já está **à frente no WhatsApp** — o InforOS vende "WhatsApp
Inbox" como diferencial, e aqui o atendimento multi-atendente com IA é o
produto. O que faltava mesmo era isto.

### Acompanhamento da O.S. pelo cliente

Página **pública** em `/os/<token>`: o cliente vê status, equipamento,
diagnóstico, orçamento, prazo e garantia — e **aprova ou reprova o orçamento**.
Sem login. O link vai na mensagem automática pela variável **`{{link}}`**.

- Backend: `services/ServiceOrderServices/PublicServiceOrderService.ts`,
  `routes/publicServiceOrderRoutes.ts` (**sem `isAuth`**, prefixo `/public`).
- Frontend: `pages/PublicServiceOrder`, rota **fora do `LoggedInLayout`** e sem
  `isPrivate` — quem abre não é usuário do CRM.

**Token, nunca o id.** `/os/57` seria adivinhável: trocar o número abriria a
O.S. de outro cliente, com nome, aparelho e valor. O token é
`gen_random_uuid()` sem hífens — 32 hexadecimais, 128 bits.

**A resposta é montada por INCLUSÃO, campo a campo.** Devolver o registro e
apagar dois campos é como o vazamento acontece: alguém acrescenta uma coluna no
model meses depois e ela sai pela rota pública sem ninguém notar. Ficam de fora,
com motivo: `devicePassword` (é a senha do aparelho — numa página sem login,
entregar o celular a quem tiver o link), `internalNotes` (recado entre
técnicos), `customerDocument`/`address`, `statusHistory` (nomes e horários
internos) e `checklist` (o estado do aparelho é do termo assinado).

**Token errado e O.S. inexistente respondem a mesma coisa.** Diferenciar
contaria a quem tenta adivinhar se chegou perto.

**A aprovação NÃO passa pelo `UpdateServiceOrderService`**, e é de propósito:
aquele serviço dispara baixa de estoque, conta a receber e aviso ao cliente, e
espera um `userId` de quem mexeu — aqui não há usuário logado. O público faz o
mínimo (status + histórico + emit) e grava `"Cliente (link público)"` no
histórico, em vez de parecer que um atendente mexeu. Só age em `orcamento`: sem
essa trava, alguém com o link reprovaria uma O.S. já concluída.

**Sem `FRONTEND_URL` a variável `{{link}}` vira vazio**, não
`"undefined/os/abc"` — a frase perde o link e continua fazendo sentido.

O backfill da migration usa `UPDATE ... gen_random_uuid()` por linha. Um
`DEFAULT` fixo daria o **mesmo** token para todas as O.S. existentes, e um link
abriria a ordem de qualquer um.

### DRE

`GET /finance/dre` (admin). Receitas e despesas por categoria, com participação
e comparação com o período anterior. Tela `/dre`.

- **Regime é escolha de quem lê**, e aparece na tela: **caixa** corta por
  `paidAt` (o que entrou e saiu), **competência** por `dueDate` (o que venceu).
  Os dois são legítimos e quase nunca iguais; mostrar um só, sem dizer qual, é
  como o relatório passa a "não bater".
- **A comparação usa a MESMA duração**, não "o mês anterior": um filtro de 10
  dias compara com os 10 dias anteriores. Durações diferentes produzem uma
  variação que não significa nada.
- **Variação percentual com base zero é `null`**, não `Infinity%` nem `NaN%`.
- **Despesa subindo troca a cor da seta.** Verde para "receita subiu" e para
  "despesa caiu".
- **Não é DRE contábil** (sem CMV, deduções, impostos, depreciação) — isso
  exigiria plano de contas e regime tributário. A tela diz isso no rodapé.

### O que já existia e não foi refeito

**As O.S. do contato aparecem no ticket desde 2026-07-27**: `ContactDrawer`
renderiza `ContactServiceOrders` com número, valor e status. É o que o InforOS
chama de "WhatsApp Inbox com as O.S. do cliente".

## ERP — fatia 2: caixa, compras, bancada e margem (2026-08-13)

Construído junto, na mesma leva do estoque. **Fiscal (NF-e/NFC-e), PDV
completo, folha e contabilidade ficaram de fora por decisão** — ver o fim desta
seção.

| Tela | Rota | O que é |
|---|---|---|
| **Caixa** | `/finance` | contas a receber e a pagar da LOJA |
| **Compras** | `/purchases` | entrada de mercadoria + fornecedores |
| **Margem** | `/margin` | quanto sobrou por O.S. (admin) |

### "Caixa", e não "Financeiro" — o nome importa

Já existe um item **Financeiro** na Administração: é a **cobrança da assinatura
do CRM** (`Invoices`), a Destaque-se faturando o cliente. O módulo novo é o
dinheiro da loja dele. Dois rótulos iguais no mesmo menu apontando para
dinheiros diferentes seria a confusão mais cara que essas telas poderiam
causar — daí **Caixa** na sidebar e no título.

`FinancialEntries`, uma tabela para as duas direções (`type`:
`receita`/`despesa`). Duas tabelas espelhadas dariam duas implementações de
listar, filtrar, baixar e somar — e o fluxo de caixa soma as duas juntas de
qualquer jeito.

- **`amount` é sempre POSITIVO**; o sinal vem do `type`. Negativo na despesa
  convida a somar a coluna e acertar por acidente.
- **`dueDate` e `paidAt` são coisas diferentes.** Vencimento é promessa,
  pagamento é fato; a diferença entre os dois é o que responde "quanto está
  atrasado". Dar baixa **nunca** apaga o vencimento, e desfazer é possível de
  propósito — o contrário seria apagar o lançamento e perder o histórico.
- **"Vencido" é EM ABERTO com vencimento no passado.** O que foi pago com
  atraso não é vencido; marcá-lo em vermelho para sempre encheria a tela de
  problema onde não há.
- **O período corta pelo vencimento**, não pela criação nem pelo pagamento — é
  a data que o lojista tem em mente ao perguntar "o que vence este mês".
- **Lista e resumo saem do mesmo `buildFinancialWhere`, na mesma requisição**
  (`Promise.all`). Resumo que não bate com a tabela embaixo é pior do que não
  ter resumo. Mesma regra dos Relatórios.
- **Saldo realizado e previsto são separados.** Misturar faz o lojista achar
  que tem dinheiro que ainda não recebeu.

**O.S. concluída lança o recebimento no Caixa** (`financeReceivableOnStatus`,
padrão `concluido`, `off` desliga). Guardas: uma por O.S. (índice único parcial
em `serviceOrderId`), valor zero não vira lançamento, e best-effort.

**Nasce JÁ RECEBIDO** (`paidAt` = hoje), decisão do Fabio em 2026-08-13: no
balcão o cliente retira e paga no mesmo ato, e obrigar alguém a dar baixa em
toda O.S. concluída seria trabalho repetido — e esquecido, deixando o Caixa
mostrando "a receber" um dinheiro que já entrou.

**Lançamento que JÁ EXISTE em aberto ganha baixa, em vez de virar um segundo.**
A trava de "um por O.S." continua (mover o card para frente e para trás cobraria
duas vezes), mas ela desistia em SILÊNCIO — e foi assim que os lançamentos
criados pela regra antiga ficaram presos em "a receber": reconcluir a O.S. não
fazia nada e não logava nada. Agora os dois caminhos logam, e o valor **não** é
mexido, só a baixa: o total pode ter sido corrigido à mão no Caixa, e
sobrescrever apagaria uma decisão de alguém.

**A ressalva, para quem for mexer:** o texto padrão do aviso de "concluído" diz
_"o serviço foi finalizado, você já pode vir fazer a retirada"_ — no fluxo
escrito, o cliente ainda não veio. Numa loja onde o aparelho fica dias
esperando retirada, isto conta dinheiro antes de ele entrar. A correção é de um
clique (desfazer baixa, na tela do Caixa) e não apaga nada.

### Compras: o custo médio é o ponto

`Suppliers`, `Purchases`, `PurchaseItems`, e `Products.avgCost`.

```
novoMedio = (saldoAntes * medioAtual + qtd * custoDaCompra) / (saldoAntes + qtd)
```

`costPrice` é o que o lojista **digitou**; `avgCost` é o que a peça **custou**.
Sem o médio a margem sai errada toda vez que o fornecedor muda de preço: compra
a tela por 90, depois por 130, e segue achando que lucra como no primeiro lote.

- **O denominador é o saldo ANTES.** Usar o já somado misturaria a quantidade
  nova dos dois lados e puxaria o médio para a última compra (o teste prova).
- **Saldo antes negativo** → o custo da compra vira o médio; a média explodiria
  ou inverteria de sinal.
- **Só `status = "recebida"` mexe no estoque.** Rascunho é a lista do que se
  pretende comprar; dar entrada nele encheria a prateleira de peça que não
  chegou. Receber é **irreversível** e a tela avisa: desfazer teria de estornar
  movimentos já consumidos por O.S.
- **O frete é rateado por VALOR, não por quantidade.** Um lote com uma placa
  cara e vinte parafusos não tem o mesmo frete por peça.
- **Item de compra EXIGE produto do catálogo**, ao contrário do item da O.S.:
  não existe entrada de coisa que não está cadastrada.

### Bancada e checklist

**Comissão de técnico foi construída e RETIRADA antes de qualquer deploy**
(decisão de 2026-08-13). Nenhuma coluna de comissão chegou ao banco — e por
isso não existe migration de remoção: não há o que remover. Se um dia voltar, a
decisão de projeto que valia era base **só sobre a mão de obra** (comissionar o
total premiaria o técnico pelo preço da peça, que ele não escolheu) e valor
**congelado** no fechamento.

- **`technicianId`** é quem está com o aparelho — diferente de `userId`, que é
  quem abriu a O.S. no balcão.
- **Checklist de entrada** (`ServiceOrders.checklist`, JSON) com **três
  estados**, e o terceiro importa: *não testado* ≠ *não funciona*. Aparelho que
  chega sem carga não tem como ter a câmera testada, e registrar isso como
  defeito criaria a discussão que o checklist existe para evitar. Vai impresso
  no PDF, e **só imprime o que foi preenchido**.
- **Termo de garantia** no PDF (`serviceOrderWarrantyTerms`, editável por
  empresa, `off` remove). O padrão cobre o que o CDC já garante e as exclusões
  usuais — **não é assessoria jurídica**, é ponto de partida.

### Margem: o número vem com a ressalva colada

`GET /reports/margin` (admin). Receita − custo das peças, por O.S. concluída,
cortando pelo `closedAt`. Mão de obra, aluguel e energia **não** entram: este
relatório responde "esse conserto pagou a peça?", não "a loja deu lucro no
mês" — para isso existe o Caixa.

**Só item com `productId` tem custo conhecido.** Texto livre entra na receita e
não no custo, o que **infla a margem**. Por isso o retorno traz `itensSemCusto`
por linha e `cobertura` no total, e a tela mostra um aviso em laranja quando a
cobertura é parcial. Omitir isso seria fácil e caro: o lojista tomaria decisão
de preço sobre um lucro que não existe.

O custo usa `avgCost` e cai para `costPrice` quando não há compra registrada.

### O que ficou de fora, e por quê

- **NF-e / NFC-e** — integração regulada (certificado A1, SEFAZ por estado,
  CFOP/NCM/CST, homologação). Semanas, via intermediador. Faz sentido quando
  houver volume de venda para notar.
- **PDV completo** — depende de estoque em uso e do caixa rodando.
- **Folha, contabilidade, patrimônio** — não é o que uma assistência de bairro
  compra.

8 testes novos (custo médio), somados aos 26 do estoque.

## Cobrar pelo WhatsApp e por SMS (2026-08-28)

`components/ChargeModal`: escolhe o cliente e os canais, mostra a mensagem já
preenchida e manda. O disparo é **manual, uma cobrança de cada vez** — decisão
do Fabio; régua automática fica para depois, e as colunas novas existem para
ela.

**São TRÊS portas de entrada, e o mesmo modal atende as três:**

| Onde | O que muda |
|---|---|
| Linha da conta a receber, no Caixa | valor, vencimento e descrição vêm do lançamento |
| Botão **Cobrar** no cabeçalho do Caixa | avulsa: escolhe cliente e valor na hora |
| Item **Cobrar cliente** no menu ⋮ da conversa | avulsa, com o contato já preenchido |

- Núcleo: `services/FinancialServices/EnviarCobrancaService.ts` (com lançamento)
  e `EnviarCobrancaAvulsaService.ts` (sem).
- Despacho pelos canais: `enviarPelosCanais`, a implementação única que os dois
  usam.
- Prévia: `PreviaDaCobrancaService.ts` → `GET /finance/charge-preview`.
- Envio: `POST /finance/:id/charge` e `POST /finance/charge`.
- Texto por empresa: `CobrancaSettingsService` (`Settings.financeChargeMessage`),
  `GET|PUT /finance/charge-settings` (gravar é só admin).
- Regras puras: `helpers/mensagemDeCobranca.ts`.
- Colunas `FinancialEntries.lastChargedAt` e `chargeCount`.

### A cobrança nasce na CONVERSA, não no Caixa

Foi a correção de rumo do Fabio no mesmo dia: exigir que o lançamento existisse
antes tornava o recurso inútil no momento em que ele é usado. O valor é
combinado no atendimento ("fica 120, pode ser sexta?"), e quem está ali não vai
trocar de tela, criar a conta a receber e voltar — vai mandar pelo WhatsApp
pessoal, e o Caixa nunca fica sabendo. É o mesmo buraco que o "Novo
compromisso" da Agenda veio fechar: o agente de IA escrevia na agenda e a
equipe não tinha por onde.

De quebra, cobrar de dentro da conversa é o único caminho em que **a janela de
24h costuma estar ABERTA** — sai texto livre, sem depender de template
aprovado.

### O interruptor "lançar no Caixa" nasce LIGADO

A cobrança avulsa **cria a conta a receber** por padrão e delega ao
`EnviarCobrancaService` — carimbo, trava de cliente e janela vêm de graça, sem
uma segunda cópia do envio. Desligado, é só a mensagem: nada entra no total "A
receber", nada aparece como vencido, e não há onde guardar quantas vezes se
cobrou (o retorno diz `chargeCount: 0`, em vez de afirmar um histórico que não
existe em lugar nenhum).

- **Lançar exige valor**; só mandar a mensagem, não. "Você tem um valor em
  aberto" é cobrança legítima quando o número já foi combinado na conversa, mas
  uma conta a receber de R$ 0 não diz nada a ninguém e ainda entra no total.
- **O lançamento FICA mesmo quando nada saiu.** Apagá-lo na falha perderia a
  dívida que a pessoa acabou de registrar por causa de uma janela de 24h
  fechada, e ela digitaria tudo de novo. O que não sobe é o carimbo.
- **Nasce em aberto** (`paidAt: null`) — o oposto do recebível da O.S., que
  nasce pago porque no balcão a retirada e o pagamento são o mesmo ato.
- **Ausente vale LIGADO** no controller: um cliente antigo que não conheça o
  campo não pode deixar de registrar a dívida em silêncio. Mesma régua do
  `assignmentAlert` e do `closeReasonRequired`.

### O cliente é escolhido DENTRO do modal, e é gravado

O seletor de contato aparece nas três portas, inclusive na linha do Caixa — é
ele que destrava o lançamento que nasceu sem cliente, e **são todos**. Sem isso
a pessoa teria de fechar o modal, abrir o Editar, salvar e voltar.

O contato escolhido é **gravado no lançamento**, não usado de passagem: cobrar
sem gravar faria reescolher o mesmo cliente a cada cobrança. O `companyId` entra
na BUSCA do contato — um id solto vincularia ao lançamento o cliente de outra
empresa do CRM. Mandar o mesmo contato que já está lá não regrava nada.

### A prévia é UMA, e é dirigida pelo CONTATO

Ela nasceu escopada num `FinancialEntry` e isso deixou de servir quando o
cliente virou escolhível dentro do modal: **janela de 24h e descadastro de SMS
são do contato**, não do lançamento, então a prévia tem de ser refeita a cada
troca. Manter as duas — uma por lançamento, outra por contato — daria duas
respostas para a mesma pergunta, e elas divergiriam no dia em que uma ganhasse
uma condição nova. `GET /finance/:id/charge` foi removida por isso.

Valor, vencimento e descrição vêm de quem chama: da linha do Caixa quando há
lançamento (a tela já os tem, sem custar requisição), do formulário quando é
avulsa.

### NÃO existe link de pagamento, e isso é escolha

Decisão do Fabio em 2026-08-28: **só a mensagem**. A cobrança AVISA da dívida;
o pagamento acontece fora do CRM. Sem gateway não há webhook, então **a baixa
no Caixa continua manual** — e o modal escreve isso, porque prometer uma
conciliação que não existe é pior do que não ter conciliação.

O branch `carteira-asaas` tem um `provedorDePagamento.ts` pronto (PIX, QR e
consulta de situação) se um dia isso mudar. Ele está amarrado à conta da
Destaque-se; no modelo de hoje a conta teria de ser **do cliente**, como já é a
do SMS desde 25/08.

### O recurso nasceu com ZERO lançamentos cobráveis, e isso foi medido antes

Medido na produção em 2026-08-28, antes de escrever uma linha:

| | |
|---|---|
| Lançamentos no banco inteiro | 127 (118 receitas) |
| **A receber em aberto** | **14**, todas na empresa 23 (Word Tech), todas vencidas |
| **Com cliente vinculado** | **0 de 127** |
| Vindas de O.S. | 2 |
| O.S. na base inteira | 11, uma concluída |

**O `contactId` existia em `FinancialEntries` desde que o Caixa nasceu, e
nenhuma tela o preenchia.** Um botão "Cobrar" sozinho não teria para quem
mandar em lançamento nenhum. Por isso a mudança começa no `FinancialEntryModal`,
que ganhou o campo **Cliente**, e na tabela, que ganhou a coluna — sem isso o
resto é enfeite.

O recebível gerado pela O.S. **nasce já pago** (`paidAt: hoje`, regra de
2026-08-13), então ele não entra na fila de cobrança: o que se cobra é o
lançamento em aberto, lançado à mão. Vale saber antes de estranhar que a O.S.
"não gera cobrança".

### A janela de 24h é a regra que desenha tudo

**As 21 conexões da base são `official`.** Cobrança é, por definição, a loja
falando primeiro com quem não escreveu — ou seja, com a janela fechada. Fora
dela a Meta só aceita **template aprovado na WABA daquela loja**, e não há
contorno.

Por isso o servidor decide, no instante do envio:

| | |
|---|---|
| Janela **aberta** | texto livre, com `origin: "system"` |
| Janela **fechada** | só template; sem template escolhido, **não manda** e diz por quê |

- **`janelaAberta()` entrou em `helpers/janelaDeConversa.ts`** (backend). Ele só
  sabia responder "este canal TEM janela?"; quem decide entre texto e template
  precisa saber se ela está aberta AGORA — e só o servidor pode responder isso,
  porque uma aba parada há horas desenha um indicador velho.
- **Sem entrada nenhuma a janela está FECHADA.** Cliente que nunca escreveu
  nunca abriu janela. Tratar "não sei" como aberta faria o CRM tentar texto
  livre e levar a recusa, com o lojista achando que a mensagem saiu.
- A prévia avisa **antes** de o modal abrir, e o modal carrega os templates
  aprovados daquela conexão. O ramo do servidor cobre a aba que atravessou a
  virada das 24h — o caso mais provável, porque a janela fecha sozinha.

### Um canal que falha não derruba o outro

O retorno diz o que aconteceu em **cada** canal, e a tela conta os dois. Lançar
na primeira recusa esconderia o sucesso do outro — e o lojista reenviaria,
mandando a segunda cobrança pelo canal que já tinha funcionado.

**O que LANÇA é pré-condição**: lançamento sem cliente, despesa, canal nenhum
escolhido, empresa com duas conexões e nenhuma escolhida. São coisas que a
pessoa corrige antes; devolvê-las como "falha de envio" mandaria procurar
defeito na conexão.

### O carimbo só sobe se ALGUMA mensagem saiu

`lastChargedAt` e `chargeCount` só são gravados quando um canal deu certo.
Marcando sempre, a lista diria "cobrado hoje" para uma cobrança que a Meta
recusou — e o lojista, confiando na coluna, não reenviaria. É o mesmo cuidado
do `conversionSentAt`, que volta a nulo quando o envio falha.

`chargeCount` é informação diferente do carimbo: uma vez é lembrete, três é
insistência. É também o que a régua automática vai ler para não repetir sozinha
o que uma pessoa já mandou à mão.

### Detalhes que não são preferência

- **Quem cobra ASSUME o atendimento**, pelo `AssumirTicketAoEnviarTemplateService`
  — o mesmo do disparo de template pelo painel, não uma segunda regra. Mandar a
  primeira mensagem já é assumir, e ele só promove `pending -> open`, nunca
  rouba ticket de outra pessoa. O cliente vai responder ("já paguei", "sexta eu
  passo") e essa resposta precisa ter dono.
- **O ticket é reaberto de propósito.** `FindOrCreateTicketService` devolve para
  `pending` um atendimento fechado, e aqui isso é o certo: uma conversa que não
  aparece para ninguém perderia a resposta.
- **A mesma frase vai pelos DOIS canais.** Textos separados por canal seriam
  duas configurações que ninguém mantém em sincronia, e o cliente receberia duas
  versões da mesma cobrança. Tem teste.
- **O texto é renderizado no SERVIDOR, mesmo já vindo pronto da prévia.**
  Renderizar de novo é inofensivo (não sobra `{{n}}` num texto já substituído) e
  cobre quem editou a mensagem no modal e digitou uma variável à mão, que sairia
  literal para o cliente.
- **Sem texto, vale o modelo gravado da empresa.** A régua vai chamar o serviço
  sem passar mensagem, e o padrão precisa sair de UM lugar: duas fontes fariam o
  cliente receber uma frase pelo botão e outra pelo job, com a loja tendo
  editado só uma.
- **O modelo padrão não tem acento, e isso é dinheiro.** Um único caractere fora
  do GSM-03.38 derruba o segmento de SMS de 160 para 70 caracteres. O padrão vai
  para todas as lojas; se ele custar o dobro, custa para todas. Tem teste que
  quebra se alguém acentuar.
- **Quem conta os segmentos é o SERVIDOR**, no mesmo código que cobra — o modal
  repergunta a cada meio segundo enquanto se digita. Um contador próprio na tela
  divergiria, e a divergência apareceria como "a tela disse 1 SMS e vieram 2 na
  fatura". O modal também mostra QUAIS caracteres dobraram a conta; só o preço
  dobrado, sem dizer o motivo, não permite corrigir.
- **O descadastro do SMS é conferido na prévia**, não só no envio: o
  `SendSmsService` já barra (Anatel e LGPD, e vale nos dois caminhos), mas
  descobrir no erro custa um clique que nunca ia funcionar.
- **SMS sem integração ativa aparece desabilitado com o motivo certo.** Sem
  isso, a revenda responderia "sem saldo" — e o lojista procuraria dinheiro
  quando o que falta é conectar a conta. São **2 empresas** com conta de SMS
  ativa; a revenda não tem mais como ser abastecida desde 25/08.
- **O vencimento é `DATEONLY` e NÃO passa por `Date`.** `new Date("2026-08-06")`
  é meia-noite UTC, o container roda em UTC e a loja vive em UTC-3: formatado
  pelo fuso local, o dia 6 vira 5. O cliente receberia a data errada e ninguém
  acharia o defeito, porque ela está certa no banco e na tela. Mesma classe de
  armadilha do `periodoDoRelatorio`.
- **Atraso nunca é negativo.** O que ainda não venceu tem atraso ZERO; "-3 dias
  em atraso" diria o oposto, e a frase sai para o cliente exatamente assim.
- **Só conta a RECEBER em aberto tem o botão na linha.** Cobrar o que já foi
  pago manda o cliente pagar duas vezes, e despesa é dívida da loja com o
  fornecedor. No menu ⋮ da conversa, ao contrário, **Cobrar vale em qualquer
  situação, inclusive no atendimento encerrado**: a dívida não some quando o
  atendimento fecha, e é justamente na conversa antiga que alguém vai atrás do
  valor em aberto. Mesma régua do exportar PDF.
- **Mais de uma conexão pede escolha.** A Ritech (empresa 21) é a única com duas
  — Varejo e Atacado —, e cobrar pelo número errado manda o cliente responder
  para a loja errada. Nas outras 15 a única conexão é escolhida sozinha.
- **`contactId` vazio vira NULO no `limpar`.** A coluna é INTEGER: sem isso,
  desvincular o cliente de um lançamento estouraria com _invalid input syntax
  for type integer_, e só na hora de salvar.

### De passagem: o envio de template tinha TRÊS cópias

`services/TemplateServices/EnviarTemplatePeloCanal.ts` é agora a implementação
única, usada pelo `OfficialTemplateController`, pela automação do Kanban e pela
cobrança.

Elas já divergiam: **só o controller conhecia a lista de canais com template**,
então uma automação apontada para uma conexão `uazapi` caía no sender oficial e
falhava com erro de token, longe da causa. A cobrança seria a terceira cópia.

54 testes em `helpers/__tests__/mensagemDeCobranca.spec.ts` (17),
`services/FinancialServices/__tests__/EnviarCobrancaService.spec.ts` (24) e
`__tests__/EnviarCobrancaAvulsaService.spec.ts` (13).

---

## Cobrança automática, e-mail e aniversário (2026-08-31)

A cobrança manual de 28/08 ganhou três coisas: um **terceiro canal** (e-mail,
conta do cliente), uma **régua** que cobra sozinha, e uma **API** para o sistema
de gestão do cliente consultar, registrar e dar baixa. Junto entrou a mensagem
de **feliz aniversário**, que reusa o mesmo despacho.

- Canal: `services/EmailServices/` (`emailProvider`, `SendEmailService`,
  `EmailIntegrationService`, `EmailOptOutService`), `helpers/emailDeCobranca.ts`.
- Régua: `helpers/reguaDeCobranca.ts` (as regras),
  `FinancialServices/ChargeRuleService.ts` (o cadastro) e
  `ExecutarReguaDeCobrancaService.ts` (o motor).
- API do ERP: `FinancialServices/CobrancasParaApiService.ts`,
  `controllers/ChargeApiController.ts`, `routes/chargeApiRoutes.ts`.
- Aniversário: `helpers/aniversario.ts`,
  `ContactServices/EnviarAniversarioService.ts`.
- Tabelas `EmailIntegrations`, `EmailOptOuts`, `ChargeRuleSteps`,
  `ChargeDispatches`; colunas `Contacts.birthDate` e `lastBirthdayGreetingAt`.
- Telas: Configurações › **Cobrança automática**, **E-mail** e **Aniversário**.

### O que foi medido ANTES de escrever, e cada número mudou o desenho

| | |
|---|---|
| Lançamentos financeiros | 136 (126 receitas) |
| A receber **em aberto** | **15** — 14 na empresa 23, 1 na 32 |
| **Com cliente vinculado** | **0 de 136** |
| **Já cobrados** (`chargeCount > 0`) | **0** — a cobrança manual nunca foi usada |
| Contatos | 95.987 · **com e-mail: 9** (0,009%) · com número: 100% |
| Conexões | **21, todas `official`** |
| Integrações de SMS ativas | 2 (empresas 1 e 10) |
| Campo de aniversário | **não existia em lugar nenhum** |

Três consequências que não são detalhe:

1. **A régua não teria em que agir.** Nenhum lançamento tem contato, e cobrar
   exige contato. É por isso que a API do ERP **registra** além de consultar, e
   por isso `sem_contato` é um motivo NOMEADO na simulação em vez de um
   silêncio — hoje é o número que a loja precisa ver.
2. **Template deixou de ser opcional.** Cobrança é a loja falando primeiro com
   quem não escreveu; com as 21 conexões em `official`, isso é janela de 24h
   fechada por construção. Uma etapa de WhatsApp sem template alcança só quem
   escreveu nas últimas 24h, e a tela diz isso na hora de salvar.
3. **O e-mail alcança 9 pessoas hoje.** O canal está pronto; o gargalo é
   captura de endereço, não envio. O modal distingue "sem conta conectada" de
   "este contato não tem e-mail" justamente porque o segundo vai ser a resposta
   quase sempre.

### É uma área do MENU, não uma aba de Configurações (2026-08-31)

`/cobrancas`, item **Cobranças** na sidebar logo abaixo do Caixa. Quatro abas
internas: **Histórico**, Régua de cobrança, Conta de e-mail e Aniversário.

Ela nasceu como três abas em Configurações e foi movida no mesmo dia, a pedido
do Fabio, em dois passos (três abas → uma aba → área própria). A razão é o que
ela contém: o **histórico é operacional** — alguém abre para ver se o cliente
foi avisado, do mesmo jeito que abre o Caixa ou os Relatórios. Configuração é o
que se toca uma vez; isto se consulta.

- **Admin**, mesma régua do Dashboard, dos Relatórios e do Ao vivo: mostra o que
  foi cobrado de TODOS os clientes e decide quanto a loja gasta. Quem não é
  admin vê a explicação e o caminho certo (o botão **Cobrar** no Caixa ou na
  conversa), em vez de uma tela vazia.
- **`GET /finance/charge-dispatches`** existe além de `/api/charges/history`
  porque são perguntas diferentes: aquela é por LANÇAMENTO e por `tokenAuth`
  (serve o ERP); esta é a lista da EMPRESA por `isAuth`. Servir as duas com uma
  rota obrigaria o painel a ter um token de conexão, que ele não tem.
- **O chip é por CANAL**, verde ou vermelho, com o motivo na dica. Um "falhou"
  único esconderia que o e-mail saiu e só o WhatsApp foi recusado — e o motivo é
  o que faz alguém agir: `janela_fechada` pede template, `sem_email` pede
  cadastro, `sem_integracao` pede conectar a conta.
- **`ReceiptOutlined`, e não `RequestQuoteOutlined`**: o segundo só existe no
  MUI v5 e este menu é v4. Mesma armadilha já anotada com o `SmartToy`.
- As três telas de configuração **não foram reescritas** — a página monta os
  mesmos componentes que estavam em Configurações.

13 testes em `FinancialServices/__tests__/ListarDisparosService.spec.ts`,
incluindo o `companyId` na consulta e nos dois contadores.

#### "Apago a etapa e ela volta" — a lixeira não gravava

Relatado pelo Fabio no mesmo dia, e o sintoma era exato: a lixeira da régua só
tirava a linha do estado local, e a exclusão só valia depois de clicar em
**Salvar régua**. Recarregar a tela trazia a etapa de volta, porque nada tinha
sido gravado.

Excluir agora **grava na hora** (confirma e faz o `PUT` com a lista já sem a
etapa). As demais edições continuam saindo no Salvar: ali a pessoa está
escrevendo e pode desistir — excluir é um ato acabado, e um ícone de lixeira
que precisa de um segundo clique em outro lugar não é uma lixeira.

#### A aba "A receber", e o cliente cadastrado no mesmo formulário

`GET /finance` (o MESMO do Caixa, não uma segunda consulta com outra régua) mais
`POST /finance/charges`, que cria o lançamento **junto com o cliente**.

O Caixa é o dinheiro da loja inteiro — receitas, despesas, DRE. Esta lista é o
recorte da cobrança: o que está em aberto, quem é o cliente, **por onde dá para
alcançá-lo** e quantas vezes já foi cobrado.

- **A coluna "Alcance" existe por causa dos números**: 9 dos 95.987 contatos têm
  e-mail. Ver "sem e-mail" na linha, antes de clicar em Cobrar, é diferente de
  descobrir no erro depois.
- **`CreateOrUpdateContactService` só grava `email` ao CRIAR** — no ramo de
  update ele mexe apenas em `profilePicUrl` e `whatsappId`. Como quase todo
  cliente já existe, sem gravar o e-mail à parte o valor digitado seria
  descartado em silêncio, e o canal continuaria dizendo "contato sem e-mail"
  para quem acabou de informá-lo. **Não** se resolve escrevendo naquele ramo:
  ele é o caminho de toda mensagem recebida e recebe `email: ""` por padrão —
  passaria a apagar o e-mail de todo mundo a cada mensagem.
- **O formulário PREENCHE os campos do cliente escolhido**, e é isso que torna a
  sobrescrita honesta: o e-mail atual fica à vista, então mudá-lo é uma edição
  deliberada. A tela avisa em laranja quando vai atualizar o cadastro.
- **O nome só é preenchido quando está vazio ou é o próprio número** — mesma
  trava do `SetContactNameFromAgentService`: nome posto por atendente não é
  sobrescrito por um formulário de cobrança.
- **O DDI é acrescentado no SERVIDOR** (`comDdiDoBrasil`), não só no campo:
  regra que mora só no navegador não é regra. Mesma decisão da roleta.
- **A aba "A receber" é a que abre**, e não o histórico: é o que alguém vem
  fazer aqui — ver quem deve e cobrar.

### O e-mail é conta do CLIENTE (BYOA), como o SMS

Decisão do Fabio em 2026-08-31. O argumento da revenda de SMS vale aqui
(custodiar dinheiro de terceiro), e há um maior: **reputação de envio é por
domínio**. Num SMTP único da Destaque-se, uma loja marcada como spam derrubaria
a entrega de cobrança das outras trinta — e o sintoma é silencioso, porque a
mensagem é aceita pelo servidor e some na caixa de spam de quem deveria pagar.

O segundo ganho é o remetente: uma cobrança de `financeiro@lojadocliente.com.br`
é aberta; a mesma vinda de `naoresponda@destaqueseagora.com.br` parece golpe.

**Não existe conta da plataforma neste canal.** Sem integração ativa a empresa
não manda e-mail, e a resposta separa os três casos (`sem_integracao`,
`desligada`, `incompleta`) porque pedem ações diferentes.

#### Dois provedores, e o SMTP não é legado (2026-08-31)

`PROVEDORES_DE_EMAIL` é o catálogo, e cada entrada traz os `campos` que aquele
provedor precisa — é o catálogo que dirige a tela e a validação, não um `if`
espalhado. Acrescentar provedor é uma entrada ali, uma classe e um `case`.

| | **Resend** | **SMTP** |
|---|---|---|
| Credencial | uma chave (`re_…`) | servidor, porta, SSL, usuário, senha |
| Para enviar do domínio da loja | **verificar o domínio por DNS** | nada, já funciona |
| Some a armadilha da senha de app do Gmail | sim | não |

**O Resend vem primeiro na lista, e o SMTP fica.** Quem não tem e-mail
configurado em lugar nenhum resolve com uma chave; mas a maioria das lojas
brasileiras já tem e-mail na hospedagem (cPanel, Hostinger), e ali o SMTP é
MENOS trabalho do que mexer em DNS. Eleger um vencedor obrigaria metade delas
ao caminho mais longo.

- **A credencial divide a coluna `password`.** É sempre UMA por integração;
  duas colunas nulas onde só uma é usada convidariam a gravar numa e ler da
  outra. O catálogo chama o campo de `credencial` justamente para a tela não
  dizer "senha" num provedor que usa chave de API.
- **`reply_to`, com underline.** A API do Resend não é camelCase nesse campo, e
  um `replyTo` seria **aceito e ignorado** — a resposta do cliente ("já paguei,
  segue o comprovante") voltaria para a caixa de disparo, que muitas lojas não
  leem. Tem teste com esse nome.
- **`to` é ARRAY**, não string.
- **O "Testar" do Resend lista os DOMÍNIOS**, e é aí que mora o ganho: ele
  descobre, antes do primeiro disparo, que o domínio do remetente não está
  verificado. Nesse caso responde `ok: true` **com `aviso`**, e a tela pinta em
  laranja — verde ali deixaria o envio falhar depois, longe de quem clicou. É a
  falha mais provável deste provedor.
- **A conferência de "incompleta" é por provedor** (`camposFaltando`). Cravar
  `!host` recusaria toda conta do Resend, pedindo um campo que a tela dele nem
  desenha.

23 testes em `EmailServices/__tests__/emailProvider.spec.ts`, incluindo o
formato do corpo que chega à API e o domínio pendente não contando como
verificado.

- **A senha nunca sai por API** — a tela recebe só `hasPassword`, e salvar com o
  campo em branco mantém a guardada. Mesma regra da chave do SMS.
- **"Testar" não manda e-mail para ninguém**: é handshake + AUTH (`verify` do
  nodemailer). O teste mais barato que prova a credencial é o que não produz
  efeito no mundo — a mesma ideia do "Testar" das conversões da Meta.
- **O erro do SMTP é traduzido.** `535 Username and Password not accepted` do
  Gmail lê como "a senha está errada" quando a senha está certa e o que falta é
  uma **senha de app**. Sem traduzir, isso vira chamado.
- **`secure` é coluna, não deduzido da porta.** 465 fala TLS desde o primeiro
  byte, 587 sobe com STARTTLS; adivinhar produz um erro de handshake que não diz
  o que fazer.

#### O descadastro protege o CANAL, não só o direito de quem recebe

`EmailOptOuts`, com `companyId` nulo = bloqueio global. Os dois índices únicos
são **parciais**, porque em SQL `NULL` nunca é igual a `NULL` e um índice só
deixaria o bloqueio global ser duplicado para sempre.

O link vai no rodapé **e** no cabeçalho `List-Unsubscribe` (+`-Post`, RFC 8058,
que é o que faz o Gmail desenhar o botão nativo). Sem ele o único botão que o
destinatário tem é o de **spam**, e essa marcação derruba a entrega de todo o
domínio da loja — inclusive dos e-mails que não são cobrança.

- **A rota de descadastro é pública e ASSINADA** (HMAC do par e-mail+empresa com
  o `JWT_SECRET`). Sem assinatura, um `curl` descadastraria qualquer cliente de
  qualquer loja e ela pararia de conseguir cobrar sem nada dizendo por quê. A
  conferência é em tempo constante (`timingSafeEqual`).
- **Sem prazo de validade**, ao contrário do `state` do OAuth: um e-mail de
  cobrança fica meses na caixa, e um link que vence devolve erro justamente a
  quem está exercendo um direito que a LGPD não deixa expirar.
- **Responde 200 mesmo com assinatura inválida.** Um 4xx deixaria uma tela de
  erro do navegador na frente de quem só quis sair da lista — e a próxima coisa
  que essa pessoa aperta é o botão de spam.
- **Ponto e `+tag` NÃO são normalizados.** O Gmail os ignora no roteamento e a
  maioria dos outros provedores não: tratar `joao.silva@` e `joaosilva@` como a
  mesma caixa bloquearia a caixa errada, calando uma cobrança legítima.

#### O segredo é lido SOB DEMANDA, e isso não é estilo

`config/auth` lança quando falta `JWT_SECRET` — certo no boot, errado como
efeito de import. Um `import authConfig` no topo do `EmailOptOutService` fazia
**toda a cadeia da cobrança exigir JWT_SECRET só para carregar**, e derrubou a
suíte inteira de `EnviarCobrancaService` com uma mensagem que não tem nada a ver
com cobrança. A alternativa era mockar `config/auth` em cada spec futuro que
tocasse cobrança. Ele **não** cai num padrão quando falta: chave previsível
tornaria a assinatura adivinhável.

### A régua: etapas por empresa, canais por etapa

`ChargeRuleSteps`, uma linha por etapa. `offsetDays` é relativo ao
**vencimento**, com sinal: `-3` é lembrete, `0` é o dia, `7` é atraso. Um campo
com sinal e não `quando` + `dias`, porque dois campos permitem gravar
"antes, -3" — uma contradição que alguém teria de interpretar, e interpretar
errado manda a cobrança no dia errado, calada.

**Os canais são por ETAPA** (decisão de 31/08): o lembrete de D-3 sai só por
e-mail, que não custa nada; a cobrança de D+15 sai pelos três. Canais fixos para
a régua inteira obrigariam a escolher entre gastar demais no lembrete e alcançar
de menos na cobrança velha.

#### A regra é "a mais avançada ainda não disparada"

Não é o dia exato, e não são todas as elegíveis. As duas alternativas óbvias
falham, cada uma para um lado:

| | |
|---|---|
| `diff === offsetDays` | o job não rodar num dia (deploy, Redis fora) **perde aquela etapa para sempre** |
| todas com `diff >= offsetDays` | um título cadastrado já vencido há 20 dias recebe as **quatro etapas no mesmo minuto** |

Pegando a mais avançada elegível que ainda não saiu, o dia perdido é recuperado
no dia seguinte e o título atrasado recebe **uma** cobrança — a que corresponde
ao estado dele.

Quem sabe o que já saiu é `ChargeDispatches`: `chargeCount` diz quantas vezes,
não QUAL etapa. Sem isso, D+7 dispararia todo dia enquanto a conta seguisse
vencida, porque "venceu há 7 dias ou mais" continua verdadeiro para sempre.

#### Ela nasce DESLIGADA, e é o oposto do `assignmentAlert`

Ausente = desligada, por empresa. Aqueles interruptores nascem ligados porque no
máximo mostram um aviso a mais; este **manda mensagem para o cliente da loja e
gasta dinheiro dela**. Ligar cobrança automática em 31 empresas por efeito de um
deploy é a surpresa cara que este projeto evita em toda parte.

Três guardas mais, e cada uma cobre um caso real:

- **Teto por rodada (50).** Uma loja que ligue a régua com 400 títulos vencidos
  dispararia 400 conversas iniciadas — cada uma cobrada pela Meta — antes de
  alguém desligar. Com teto, o primeiro engano cabe em 50 e a rodada seguinte é
  meia hora depois.
- **Não cobra vencido há mais de 90 dias.** É a guarda do dia em que a régua é
  LIGADA: quem importa o contas a receber histórico mandaria cobrança para gente
  que já pagou por fora ou nem é mais cliente.
- **Não cobra o que saiu nas últimas 24h.** O atendente combina o pagamento na
  conversa e cobra à mão; horas depois a etapa vence e o job manda outra,
  contradizendo o que acabou de ser combinado.

**Ligar com a régua vazia é recusado** — não faria nada e pareceria defeito.
Mesma régua da exigência de motivo de finalização.

#### A simulação existe porque mensagem enviada não se desfaz

`POST /finance/charge-rule/simulate` percorre e decide sem mandar nada e sem
gravar disparo, e a tela mostra quantas sairiam e **por que as outras ficaram de
fora**. É o `--simular` dos scripts de importação deste projeto.

#### Detalhes que não são preferência

- **A cascata para no primeiro canal que entregar**, e a ordem é fixa
  (`email → whatsapp → sms`), do mais barato para o mais caro. A ordem NÃO vem
  das chaves do objeto: ordem de propriedade é detalhe de quem montou o corpo da
  requisição, e ali ela decidiria quanto a loja paga.
- **O disparo MANUAL não usa cascata.** Quem escolheu os canais foi uma pessoa
  olhando a conversa; ignorar a escolha dela seria decidir por ela.
- **Na régua, o template só entra FORA da janela** (`templateSoForaDaJanela`), e
  a diferença é dinheiro: dentro das 24h a mensagem de atendimento não abre
  conversa cobrada e o template abre. O template da etapa é configurado uma vez
  e valeria para TODA cobrança — inclusive a dos clientes que escreveram hoje,
  que sairia de graça. No disparo manual continua valendo o template escolhido
  na tela, porque ali houve uma pessoa decidindo. Vale igual no aniversário.
- **O disparo é gravado mesmo quando falha**, e o carimbo do lançamento não.
  São coisas diferentes: o carimbo diz "já cobrado" na lista (e marcá-lo numa
  recusa faria o lojista não reenviar); o disparo registra a TENTATIVA, e sem a
  linha da falha a régua tentaria de novo todo dia contra um e-mail que não
  existe.
- **O disparo manual grava `stepOffsetDays` NULO.** A dedup casa por
  (lançamento, prazo), e carimbar um prazo ali faria uma cobrança manual
  bloquear uma etapa automática que ainda precisa sair.
- **Apagar a etapa não apaga o disparo** (`SET NULL` + `stepOffsetDays` e
  `stepName` copiados). Renumerar a régua não pode fazer D+7 sair de novo em
  quem já recebeu. É a mesma fotografia de `Tickets.closeReason`.
- **A régua grava a lista INTEIRA numa transação, validando ANTES de apagar.**
  Um erro de digitação na terceira etapa não pode zerar a régua da empresa.
  Mesma decisão do `AutomationWebhooks`.
- **Duas etapas no mesmo prazo são recusadas** — seriam duas cobranças no mesmo
  dia para o mesmo cliente. O índice único é a trava final; o serviço devolve
  TODOS os erros de uma vez, senão a pessoa salva quatro vezes para achar os
  quatro.
- **Teto de 10 etapas**: a partir de umas quatro a régua deixa de ser cobrança e
  vira perseguição, com custo em cada uma.
- **O job é de 30 em 30 minutos**, não de minuto em minuto: o prazo que
  interessa é de DIAS, e cada rodada custa dinheiro da loja.
- **Empresas em série e ordenadas por id**, como o `handleSincronizarCatalogos`:
  em paralelo, N empresas ligadas disparariam N × 50 mensagens ao mesmo tempo.
- **O motor NUNCA lança** — uma empresa com SMTP fora do ar não pode derrubar a
  cobrança das outras trinta.

### A API do ERP: consultar, registrar e DAR BAIXA

```
GET  /api/charges?situacao=abertas|vencidas|pagas|todas&desde=&ate=&telefone=
GET  /api/charges/history?id=123
POST /api/charges          { telefone, valor, vencimento, descricao, ... }
POST /api/charges/settle   { id, pagoEm, formaDePagamento }
```

`tokenAuth` (Bearer = token da CONEXÃO, ou token de API da aba API), como
`/api/products/search` e `/api/reports/summary`. **Não existe `companyId` na query string de propósito**:
aceitá-lo transformaria um token qualquer numa chave para o contas a receber de
todos os clientes do CRM.

Lembre que `tokenAuth` **substitui o `req.params` inteiro** por `{ whatsappId }`
— por isso o id da cobrança vem em `?id=` e no corpo, nunca da URL.

- **A baixa é o que impede a régua de cobrar quem já pagou.** Sem ela a
  integração seria de mão única: o ERP registra, o CRM cobra, o cliente paga no
  caixa da loja, e o CRM continua cobrando. É a falha mais cara possível aqui, e
  a única que o cliente percebe na hora.
- **Dar baixa no que já está pago é SUCESSO**, não erro: o ERP reenvia
  confirmação quando não recebe resposta a tempo. Mesma decisão do 410 do Google
  ao apagar compromisso.
- **A resposta é montada por INCLUSÃO**, campo a campo. `notes` (recado interno)
  e o `userId` de quem lançou ficam de fora. Devolver o registro e apagar o que
  não deve sair é como o vazamento acontece meses depois.
- **O telefone é procurado por TODAS as grafias do 9º dígito**
  (`brazilianNumberVariants`): o ERP guarda como cadastraram lá e o CRM como
  chegou pelo WhatsApp.
- **Data mal formatada é ERRO (400), não descarte.** `2026/08/06` é o engano
  mais comum de quem integra, e o `where` simplesmente não casaria nada — o ERP
  receberia lista vazia acreditando ter filtrado.
- **O contato é criado pelo `CreateOrUpdateContactService`**, que tem a regra do
  9º dígito e a trava contra sobrescrever nome posto por atendente.
- **`referenciaExterna` entra na descrição, não numa coluna.** Uma coluna
  exigiria índice único para servir de idempotência, e idempotência é decisão de
  contrato: sem combinar com o ERP o que é "a mesma fatura", o índice recusaria
  relançamentos legítimos.
- **O resumo é agregado no BANCO**, não somado sobre a página — somar a página
  daria o total da PÁGINA com cara de total geral.

### Aniversário: o campo não existia

`Contacts.birthDate` (`DATEONLY`) e `lastBirthdayGreetingAt`. Conferido em
31/08: nenhuma coluna, nenhum campo de ficha e nenhum campo personalizado em
toda a base falava de aniversário. **O recurso começa pelo dado** — sem ele o
job roda e não faz nada, e a tela diz isso em vez de deixar o admin concluir que
está quebrado.

- **Reusa o `enviarPelosCanais` da cobrança.** Ele já resolve a janela de 24h, o
  descadastro dos dois canais e o relato por canal; uma segunda implementação
  divergiria no silêncio — a felicitação ignorando um descadastro que a cobrança
  respeita, por exemplo.
- **Cascata SEMPRE, e não configurável.** Cobrança pelos três canais é
  insistência legítima; parabéns pelos três é constrangimento.
- **29 de fevereiro cai em 28 nos anos comuns.** Sem isso, quem nasceu nessa
  data receberia felicitação uma vez a cada quatro anos — a piada que essas
  pessoas ouvem a vida toda. Está no helper **e** no SQL, porque é o SQL que
  escolhe os candidatos.
- **O carimbo compara o ANO**, não 24 horas: o job pode ser rodado à mão no meio
  do dia, e no ano seguinte a pessoa precisa receber de novo.
- **O carimbo só sobe se ALGO entregou.** Marcando sempre, um SMTP fora do ar
  hoje faria a pessoa perder a felicitação do ano — e não há amanhã, o
  aniversário já passou.
- **O job é de HORA em hora**, no minuto 5: cada empresa escolhe a própria hora
  e o serviço compara com a hora local da loja. A hora cheia é onde todo cron se
  acumula, e este dispara mensagem para cliente.
- **A idade sai vazia quando o ano é palpite** (antes de 1900, ou no futuro).
  "Fazendo 126 anos" porque alguém digitou 1900 é pior do que uma frase sem
  idade — e o texto colapsa o espaço duplo que sobra.
- **O padrão não tem acento** (um caractere fora do GSM-03.38 derruba o segmento
  de SMS de 160 para 70) **e não promete desconto** que a loja não escolheu dar.
  Há teste que quebra nos dois casos.

### O fuso derrubou a primeira versão, e o teste é que pegou

`hoje.getDate()` lê o fuso do **processo** — em produção, UTC, porque o
container roda assim. Entre 21:00 e a meia-noite do Brasil o UTC já está no dia
seguinte: a régua dispararia a cobrança **um dia cedo, todo dia**, e a
felicitação sairia na véspera, todo ano. Sem erro em lugar nenhum.

Quem resolve é o **`diaCivil` do `periodoDoRelatorio`**, que já existia pelo
mesmo motivo — e agora a régua e o aniversário o reusam. Três implementações de
fuso divergiriam exatamente nas três horas em que o defeito aparece.

Os testes de fuso usam **02:30 UTC** de propósito: a 12:00 eles passam com a
implementação errada.

### O que este caminho NÃO faz

- **Não tem link de pagamento**, e a baixa continua manual no painel (o ERP dá
  baixa por API). Ver a seção de 28/08: sem gateway não há webhook, e prometer
  conciliação que não existe é pior do que não prometer.
- **Não manda e-mail sem a loja conectar conta própria.** Não há SMTP de
  plataforma neste canal, por decisão.
- **Não captura e-mail sozinho.** São 9 endereços em 95.987 contatos: o canal
  funciona e alcança pouco até alguém cadastrar.

87 testes novos: `helpers/__tests__/reguaDeCobranca.spec.ts` (33),
`aniversario.spec.ts` (28), `emailDeCobranca.spec.ts` (17) — mais 12 em
`EmailServices/__tests__/EmailOptOutService.spec.ts` e 9 em
`FinancialServices/__tests__/CascataDeCanais.spec.ts`.

Schema provado contra a produção em transação revertida antes do deploy: a conta
de e-mail única por empresa, os dois índices parciais do descadastro (inclusive
o segundo bloqueio global recusado), duas etapas no mesmo prazo recusadas, o
disparo sobrevivendo à etapa apagada com a fotografia do prazo, o disparo indo
junto com o lançamento (CASCADE), 29/02 aceito e 30/02 recusado pelo próprio
tipo, e a consulta dos aniversariantes usando o índice de dia+mês
(`Index Scan using contacts_birthday_day_month`).

---

## Estoque — consulta pelo agente de IA (2026-08-13)

`GET /api/products/search?q=tela+iphone+11`, autenticada por **`tokenAuth`**
(Bearer = token da CONEXÃO), como `/api/kanban/lead`. Serve para o agente
responder "vocês têm tela de iPhone 11? quanto custa?" sem inventar.

```json
{ "products": [ { "name": "...", "sku": "...", "unit": "UN",
                  "price": 389.9, "available": true } ], "count": 1 }
```

**SÓ LEITURA, por decisão.** O agente não movimenta estoque: um modelo que erra
a quantidade corrompe o saldo em silêncio, e não há ganho — a baixa acontece
pela O.S., que uma pessoa controla.

**`tokenAuth` SUBSTITUI o `req.params` inteiro** por `{ whatsappId }`. Uma rota
`/api/products/:id` perderia o `:id` antes do controller. É por isso que todas
as rotas externas leem de `req.query` ou do corpo — não da URL.

Quatro decisões que mudam o resultado prático:

1. **Todos os termos precisam bater, em qualquer ordem.** Um `ILIKE` da frase
   inteira acharia "Tela iPhone 11 Original" mas **não** "iPhone 11 — tela
   original". O cliente não escreve como o cadastro. A busca quebra em
   palavras e exige todas, em nome, código ou categoria.
   **Acento não conta, nos dois sentidos** (2026-08-17): "camera" acha
   "CÂMERA" e "câmera" acha "CAMERA". Quem digita é o cliente pelo WhatsApp e
   ele não acentua; quem cadastrou acentuou às vezes — dos 95 produtos da Tupã
   que falam de "botão", **81 estão escritos "BOTAO"** e 14 com til. Com busca
   sensível a acento, cada grafia esconde a outra e o agente responde "não
   temos" para peça que está na prateleira.

   `helpers/buscaSemAcento` normaliza os **dois lados** pelo mesmo mapa: o
   termo digitado por `semAcento()` e a coluna por
   `translate(lower(coluna), ...)` no banco. Por isso a comparação é `Op.like`
   e não `Op.iLike` — o `lower` já aconteceu dos dois lados. Um mapa só, e
   exportado: se as duas normalizações divergirem, a busca falha exatamente
   nos caracteres em que discordarem, sem erro em lugar nenhum.

   **`translate` e não a extensão `unaccent`**, embora ela seja mais completa e
   esteja disponível no Postgres desta VPS: `unaccent` precisa de
   `CREATE EXTENSION`, que entraria como migration — e o `docker-entrypoint.sh`
   **engole erro de migration de propósito**. Onde o `CREATE EXTENSION`
   falhasse por permissão, o backend subiria normal e **toda** consulta do
   agente passaria a dar 500 com _function unaccent does not exist_, longe da
   causa. `translate` é nativa: não tem como faltar.

   A busca da **tela de Estoque** (`listProducts`) usa o mesmo helper desde
   2026-08-17: lá quem digita é o lojista, mas o cadastro é o mesmo — buscando
   "botão" ele veria 14 dos 95 e concluiria que o resto não existe, com a busca
   escondendo o próprio estoque dele. Ela procura também no `barcode`.

   **Desde 2026-09-15 ela também exige cada palavra, em qualquer ordem.** Até
   ali casava a **frase inteira**, com o argumento de que "quem olha o próprio
   cadastro digita como cadastrou". Não digita: a Tupã tem 15 produtos com
   "dock" no nome e a tela achava **zero** para "dock carga" — o cadastro é
   "CARCAÇA C/ DOCK DE CARGA" e "DOCK DE CARGA IPHONE 11 PRO". A queixa chegou
   como "a pesquisa não está achando dock de carga no estoque", com dez peças
   na prateleira. A busca do agente já era assim desde o início; a tela era a
   segunda régua, e divergia justamente onde ninguém olha.

   **E a palavra pode não existir no cadastro** (mesmo dia, segunda queixa).
   Na Alfa Distribuidora (empresa 33) o conector de carga é `C-C FLEX
   <modelo>` — é assim que o Nex exporta —, em 274 itens, e "dock" não
   aparece em NENHUM dos 2.446 produtos dela. Quebrar em palavras não ajuda
   quando a palavra não está lá. `StockServices/termosDeBusca.ts` é o
   vocabulário: cada termo digitado vira as variantes que a loja e o cliente
   usam para a mesma peça (dentro do termo basta UMA, entre termos valem
   TODOS), e a tela e o agente passam pelo mesmo. Medido nas mensagens de 60
   dias: "conector de carga" 163, "dock" 131, "flex de carga" 67, "doc de
   carga" 61. E o cadastro abrevia — na Alfa "SAM" está em 575 itens contra
   152 "SAMSUNG", "IPH" em 133 —, então `samsung`, `iphone` e `bateria`
   aprendem a forma curta. **É uma lista separada do `GRUPOS` do
   `exactPart`, de propósito**: lá agrupar demais é inofensivo; aqui cada
   variante vira `LIKE '%…%'`, e "tela" expandido para "frontal" traria
   "CAMERA FRONTAL" de volta — o defeito que o `exactPart` matou. O teste
   confere que toda variante daqui é reconhecida lá.
2. **Busca vazia é ERRO (400), não lista vazia.** Devolver `[]` faria o agente
   dizer "não temos" para uma pergunta que ele nunca chegou a fazer.
3. **O saldo exato sai por PADRÃO** (desde 2026-08-18); `?quantidade=false`
   esconde. Era o contrário, para não expor posição de estoque — mas quem
   recebe a resposta é o agente da própria loja, e o que ele conta ao cliente
   é decisão do prompt dele. Ver "O que o agente recebe" na seção do Minha
   Loja Conectada. Serviço nunca expõe saldo — mão de obra não acaba.
4. **A empresa vem da CONEXÃO**, nunca do que o chamador mandou — é o que
   impede o token de uma loja ler o catálogo de outra. Teto de 10 resultados
   (máximo 25): resposta grande infla o prompt sem ajudar.

15 testes em `__tests__/SearchProductsForAgentService.spec.ts`.

**Falta decidir com o cliente:** se o agente informa PREÇO ou só
disponibilidade. Preço desatualizado dito pelo agente prende a loja àquele
número na frente do cliente.

## Alimentar o estoque de fora: planilha, Minha Loja Conectada e Nex (2026-08-18)

Botão **"Alimentar estoque"** na tela `/products` (só admin). Três abas, três
caminhos, **um núcleo**: `services/StockServices/SincronizarEstoqueService.ts`.

| Caminho | Direção | Entrada | Serviço |
|---|---|---|---|
| Planilha | a tela envia | CSV, XLS ou XLSX | `ImportarPlanilhaDeEstoqueService` |
| Minha Loja Conectada | o CRM **puxa** | catálogo da API deles | `SincronizarComMlcService` |
| Nex | o CRM **puxa** logando pela loja | catálogo lido do sistema deles | `SincronizarComNexService` |

Os três traduzem para `ProdutoExterno` (`produtoExterno.ts`) e entregam ao
mesmo sincronizador. Implementações separadas divergiriam justamente no que é
silencioso — uma criaria produto que a outra pula, uma escreveria preço que a
outra preserva —, e a divergência apareceria como "importei pelo CSV e deu
outro resultado". Mesma regra do `buildWhere` dos Relatórios.

### O saldo entra como AJUSTE, nunca como entrada

A quantidade que vem de fora é o saldo **que passa a valer** — é uma contagem
física feita em outro sistema. `MoveStockService` tipo `"ajuste"` já é
exatamente isso, e guarda a **diferença** no razão.

`entrada` estaria errado: ele SOMA ao que existe, e cada rodada dobraria o
saldo. E como ajuste sem diferença não vira linha, sincronizar de hora em hora
não polui o extrato — a segunda rodada de uma sincronização correta mostra
**zero saldos ajustados**, que é a resposta certa.

### Os nomes REAIS dos campos (medidos em 2026-08-18)

A documentação publicada **não tem um único exemplo de resposta** — a collection
do Postman traz os endpoints e zero corpos salvos. Estes nomes vieram da
instalação da Tupã (`tigrecellpaulinia.minhalojaconectada.net.br`), e os 18
campos aparecem em **100% dos 5.059 produtos**:

```
id  referencia  cod_barra  descricao  descricaoCompleta  marca  categoria
medida  preco_venda  qtde_disponivel  estoque_minimo  garantia  peso
altura  largura  comprimento  imagem  variacoes
```

**Três não são os óbvios, e é neles que o parser errou:**

| O que é | Nome real | O que eu procurava |
|---|---|---|
| quantidade | **`qtde_disponivel`** | `qtde`, `quantidade`, `estoque`, `saldo`... |
| código de barras | **`cod_barra`** (singular) | `codigo_barras`, `barras`, `ean`... |
| unidade | **`medida`** | `unidade`, `un`, `sigla`... |

Outros achados do mesmo levantamento, para não procurar no lugar errado:

- **Paginação é Laravel**: `{data, links, meta.last_page}`. `per_page=200`
  devolve 26 páginas.
- **`variacoes` existe mas está vazio em todos os 5.059.** Se um dia houver
  produto com variação, **confira se o saldo está no pai ou nas variações** —
  hoje não há como saber, e ler só o pai poderia devolver zero para um produto
  que tem estoque.
- **Nenhum preço usa vírgula** (`"5.00"`, string com ponto decimal). O
  `paraNumero` trata os dois formatos, mas é bom saber que aqui o caso pt-BR
  não aparece.
- **Nenhuma `referencia` vazia e nenhuma repetida** nos 5.059 — a chave é
  confiável nesta base.
- **Não vem custo.** `avgCost`/`costPrice` continuam sendo do CRM.

### O `null` da quantidade se pagou no primeiro dia

A primeira sincronização em produção (2026-08-18, 16:42) processou os 5.059
itens e contou **os 5.059 como "sem quantidade"**, porque `qtde_disponivel` não
estava na lista de nomes:

```json
{"total":5059,"criados":392,"atualizados":52,"saldoAjustado":0,
 "semQuantidade":5059,"naoVieram":3,"falhas":[]}
```

**Nada foi zerado** — é exatamente o que a regra do `null` existe para fazer.
Se o campo ausente tivesse virado `0`, aquela rodada teria zerado o estoque
inteiro da loja **sem dar erro em lugar nenhum**, e o agente de IA passaria a
responder "não temos" para 5.059 produtos. O sintoma real foi bem mais barato:
o saldo simplesmente não mudou, e o número na tela (`semQuantidade: 5059`)
apontou a causa exata.

Cada campo aceita uma **lista de nomes**, e o botão **"Testar"** devolve o
**registro cru** mais o mapa de `camposReconhecidos` — é ali que se descobre o
nome de verdade numa chamada só. **Não enxugue a lista de aliases**: cada nome
é uma instalação que já funcionou. O teste
`produtoExterno.spec.ts > "o payload real do Minha Loja Conectada"` guarda o
item real e quebra se alguém tirar um.

`estoque_minimo` é lido para `Products.minStock`, e **só na criação** — como a
categoria e a unidade. Ele decide o alerta de "Repor" na tela, e sobrescrevê-lo
a cada rodada apagaria o número que o lojista ajustou aqui.

**Cuidado com `estoque_minimo` vs `estoque`:** a comparação é por chave
**inteira**, não por pedaço. Fosse por substring, o mínimo viraria o saldo e
todo produto ficaria com o estoque do alerta. Tem teste.

### O saldo NEGATIVO da origem é dado, não erro (2026-08-19)

155 dos 5.059 itens da Tupã vêm com `qtde_disponivel` abaixo de zero (medido:
`000016` = -2, `000719` = -3, `000877` = -1). É peça vendida sem entrada
registrada no sistema da loja — o mesmo significado que o saldo negativo tem
aqui, e o motivo de ele aparecer em vermelho na tela.

`MoveStockService` recusava qualquer quantidade negativa, então cada um desses
virava **`ERR_STOCK_QUANTITY_MUST_BE_POSITIVE`** no relatório da sincronização
e o produto ficava com saldo **zero** — um número que a loja não tem e que não
bate com o sistema dela.

- **A recusa continua valendo para entrada e saída**, onde a direção está no
  TIPO e negativo seria erro de quem chamou. Em **ajuste** o número é o saldo
  QUE PASSA A VALER, e -2 é uma afirmação legítima.
- **Só quem declara `permitirNegativo` recebe isso**: a sincronização e a
  consulta de outras unidades, que espelham a origem. O movimento feito à mão
  continua recusando — quem digita na tela está afirmando que contou.
- Zero e negativo dão o mesmo `available: false` para o agente de IA; a
  diferença é para o dono do estoque, que compara com o sistema dele.

### Duas quantidades: a desta unidade e a das outras (2026-08-18)

A Tigrecell tem mais de uma unidade, e a mesma peça pode estar zerada aqui e
cheia lá. As duas quantidades ficam **separadas**, nunca somadas:

| Onde | O que é | Quem manda nele |
|---|---|---|
| `Products.stock` | o que está NESTA prateleira | `MoveStockService`, como sempre |
| `Products.stockOtherUnits` | somado nas OUTRAS unidades | `ConsultarOutrasUnidadesService` |
| `Products.stockOtherUnitsAt` | quando aquilo foi consultado | idem |

**Uma linha por produto, e não uma por unidade.** O caminho óbvio seria uma
tabela `ProductStockByUnit` — e ela duplicaria o catálogo: 5.059 produtos × N
unidades de linhas para guardar um número que vive no sistema do cliente e muda
a cada venda. O produto continua sendo uma linha; a quantidade de fora é uma
coluna ao lado da de dentro.

**Somar seria o erro caro.** `stock` decide o `available` do agente de IA e a
baixa automática pela O.S. Somando, o agente diria "temos" de uma peça que está
em outra cidade — o cliente viria buscar e não teria —, e a O.S. daria baixa
numa peça que ninguém tem em mãos. Separadas, a resposta honesta aparece
sozinha: *"tenho 3 aqui e 8 na Tigre Cell, posso transferir"*.

**`NULL` não é zero.** `NULL` = nunca consultado; zero = consultado, e nenhuma
outra unidade tem. Zerar por padrão faria a tela afirmar que a peça não existe
em outro lugar sem nunca ter perguntado — que é justamente a afirmação que a
coluna existe para poder fazer.

**O detalhe por unidade não é guardado.** O nome da filial e a repartição vêm na
resposta da consulta e são usados na hora (toast do painel, `otherUnits` para o
agente). Guardá-los seria manter o mesmo número em dois lugares, e um
envelheceria diferente do outro.

#### Por que é sob demanda, e não uma sincronização

O saldo por unidade só existe no endpoint de **detalhe**
(`/api/v1/produto/?ref=`), que atende **um produto por chamada**. A listagem não
traz — e nenhum parâmetro dela destrava (testados `unidades`,
`disponibilidade`, `detalhado`, `with` em 2026-08-18).

E o teto da API é **60 chamadas por minuto** (`x-ratelimit-limit: 60`, medido no
cabeçalho). Varrer os 5.059 produtos levaria **~85 minutos** consumindo a cota
inteira — a mesma que a sincronização do saldo local usa. Foi assim que
descobrimos: uma amostragem com 4 chamadas em paralelo perdeu **125 de 180**
requisições para 429.

Não precisa varrer: o cliente pergunta de UMA peça. Uma chamada no momento da
pergunta responde com dado fresco e sobra cota.

- **Cache de 120s** (`VALIDADE_EM_SEGUNDOS`), com a idade em
  `stockOtherUnitsAt`: o mesmo atendimento pergunta a mesma coisa duas vezes, e
  sem cache uma conversa agitada gastaria a cota sozinha.
- **Teto de 3 consultas por busca do agente** (`MAX_CONSULTAS_DE_UNIDADE`), e
  **só para o que está zerado aqui** — é o único caso em que a resposta muda.
  Produto com saldo local já é um "temos".
- **Falha nunca derruba a resposta.** Um 429 viraria silêncio no WhatsApp; o
  saldo local já responde "tem ou não tem" e a outra unidade é um extra. O
  campo simplesmente não vem, e o agente **não** deve dizer "não tem em outra
  unidade" quando o que houve foi não ter conseguido perguntar.
- **O saldo local vem de carona.** A mesma resposta traz `disponivel`, mais novo
  que a última sincronização — aplicado por `MoveStockService` tipo "ajuste",
  nunca por escrita direta. Ajuste sem diferença não cria linha, então perguntar
  dez vezes pela mesma peça não polui o extrato.

No detalhe o saldo local se chama **`disponivel`**, e não `qtde_disponivel` como
na listagem: dois nomes para a mesma coisa na mesma API. É por isso que todo o
conhecimento sobre nome de campo mora em `produtoExterno.ts`
(`saldoPorUnidade`), e não espalhado em quem chama.

**`disponivel_outras_unidades` é usado como total exato, não a soma de
`disponibilidade`.** Somar a lista daria o mesmo número hoje, mas se a API um dia
omitir uma unidade (permissão, filial inativa), a soma mentiria para baixo em
silêncio — e "não tem em outra unidade" é uma afirmação cara. Quando o campo não
vem, aí sim a soma da lista é o melhor palpite.

#### Para aparecer sem clique: job noturno, e não consulta na hora

A tela de Estoque tem duas colunas — **Nesta unidade** e **Outras unidades** — e
o número da segunda tem de estar lá quando a página carrega. Consultar ao montar
a tela não serve: cada linha custa uma chamada, e uma página mais um scroll
estouraria o teto de 60/min em segundos, derrubando de quebra a sincronização do
saldo local (mesmo token).

`PreencherOutrasUnidadesService` percorre o catálogo em ritmo lento —
`PAUSA_ENTRE_CHAMADAS = 1200ms`, ou 50/min com 10 de folga — no job
`OutrasUnidadesMonitor`, **todos os dias às 3h**.

**O ritmo real medido em produção é 33 produtos por minuto, não 50** — a pausa
soma com a latência da chamada (~0,6s) e a gravação. Os 5.062 produtos da Tupã
levam **~2h30**. A pausa NÃO foi encurtada de propósito: sobra quase metade da
cota para a sincronização do saldo local, que usa o mesmo token.

- **Os nunca consultados vêm primeiro** (`stockOtherUnitsAt ASC NULLS FIRST`).
  É o que faz uma rodada interrompida por deploy continuar de onde parou, sem
  guardar posição em lugar nenhum — e é o que a tela precisa, porque produto sem
  data é o que aparece vazio.
- **Desiste depois de 5 falhas seguidas.** Falha isolada é peça que não existe
  lá; cinco em sequência é cota estourada ou token revogado, e insistir 5.000
  vezes só enche o log. Pulado (`nao_encontrado`) **não** conta para esse limite,
  senão um trecho do catálogo ausente no outro sistema derrubaria a rodada
  inteira.
- **Uma rodada por empresa**, com o `Set` liberado no `finally`: sem isso uma
  exceção deixaria a empresa travada e o botão nunca voltaria a funcionar.
- **`POST /products/integration/other-units/fill`** começa e responde na hora,
  sem `await` — 2h30 de requisição HTTP morreria no timeout do Traefik e o
  trabalho feito iria junto. A promessa solta tem `catch` porque rejeição não
  tratada derruba o processo no Node, e derrubar o backend por causa de um
  preenchimento de estoque seria trocar um número vazio na tela por uma queda
  geral.
- **O progresso sai no `GET /products/integration`**
  (`outrasUnidades: {total, preenchidos, emAndamento}`) contando quem tem
  **data** — é a data que separa "consultado e não tem" de "nunca perguntamos".
  A tela mostra "1.203 de 5.062" e a estimativa em minutos, porque "vai levar um
  tempo" não ajuda ninguém a decidir se espera.
- **Travessão, e não "0", quando a coluna é nula.** Zero afirmaria que nenhuma
  outra unidade tem a peça, e essa afirmação só pode ser feita depois de
  perguntar.

A pausa é injetável (`pausaMs`) só para o teste não esperar 1,2s por produto; o
job usa o padrão.

#### O que o agente recebe

```json
{ "name": "...", "available": false, "quantity": 0,
  "availableOtherUnits": true, "quantityOtherUnits": 8 }
```

**Os dois números vêm por padrão** desde 2026-08-18, e `quantidade=false`
esconde os dois (os booleanos ficam).

Era o contrário: o saldo exato só saía com `quantidade=true`, com o argumento
de que "temos 3 unidades" convida o cliente a pedir para separar uma. **A régua
estava errada** — quem recebe esta resposta é o agente da PRÓPRIA loja, e o que
ele conta ao cliente é decisão do prompt dele, não desta API. Esconder o número
do dono do estoque não protegia ninguém; só deixava o agente sem saber se dava
para vender uma peça ou quarenta.

E os dois seguem a MESMA flag porque a frase que o agente precisa dizer é
inteira: *"tenho 2 aqui e mais 8 na outra unidade"*. Uma régua para cada número
deixaria a resposta pela metade — foi exatamente o que aconteceu quando só o
saldo local estava atrás da flag.

**O número sai para TODOS os resultados, e não só para os três consultados ao
vivo.** Ele vem de dois lugares, nesta ordem:

1. a consulta ao vivo, quando o produto foi um dos (no máximo três) zerados que
   valeu a pena perguntar agora;
2. a coluna `stockOtherUnits`, preenchida pelo job das 3h — **que não custa
   chamada nenhuma**.

Antes de a coluna entrar na resposta, o agente recebia a informação para três
produtos e ficava **mudo sobre os outros sete da mesma busca** — silêncio que
ele lê como "não tem em lugar nenhum", quando ninguém tinha perguntado.

- **A consulta ao vivo vence a coluna** quando existe: a coluna pode ter horas,
  e quem acabou de perguntar tem o número de agora.
- **Consulta que falhou cai de volta na coluna.** Cota estourada não apaga o que
  já se sabia; número velho é melhor do que silêncio.
- **Coluna nula continua sem afirmar nada**, e zero continua sendo afirmação.
- **Serviço nunca fala de outra unidade** — mão de obra não fica guardada em
  filial.

**A ordenação desempata pela outra unidade.** `stock DESC`, depois
`stockOtherUnits DESC NULLS LAST`, depois nome. Nesta base quase tudo empata em
zero no saldo local, e sem o desempate a peça que existe na outra loja se perdia
abaixo do teto de 10 resultados. O `NULLS LAST` é explícito porque no Postgres o
padrão do `DESC` é NULLS FIRST: sem ele, produto **nunca consultado** subiria na
frente de quem comprovadamente tem 8 na outra loja.

**O NOME da filial não sai para o agente**, e isso foi decidido testando em
produção. Ele não é gravado (seria o mesmo número de `stockOtherUnits` guardado
duas vezes), então vinha só nas consultas novas e desaparecia nas que caíam no
cache de 120s: o agente diria "na Tigre Cell" numa pergunta e "em outra unidade"
na seguinte, sem nada ter mudado. Campo que aparece e some conforme o cache é
pior do que campo que não existe. O nome continua saindo no **painel**, onde o
botão força consulta nova sempre.

### Outras cinco decisões que não são preferência

1. **O código é a chave, e item sem código é pulado.** Sem ele o produto
   entraria de novo a cada rodada e em duas semanas o catálogo teria a mesma
   peça dezenas de vezes. Casar por **nome** seria pior: "TELA A11" e "TELA A11
   ORIGINAL" são produtos diferentes, e o encontro errado gravaria o saldo de
   um no outro.
2. **O nome nunca é sobrescrito** — salvo com a chave **"Atualizar nome e
   categoria pelo sistema de origem"** ligada (`updateNames`). Quem renomeou
   uma peça aqui fez isso para achá-la, e a descrição do fornecedor costuma
   ser a abreviada. Preço só muda com `updatePrices` ligado — saldo é fato
   contado lá, preço é decisão de alguém.

   **A chave existia desde 27/08 e o Nex não a repassava** (só o Minha Loja
   Conectada). Apareceu em 2026-09-15 na Alfa: a loja renomeou no Nex os 274
   conectores de `C-C FLEX` para `DOCK CARGA` e a categoria de "CONECTOR DE
   CARGA" para "DOCK CARGA"; o CRM seguiu com os dois nomes velhos e "dock"
   achava zero — dois dias de "a pesquisa não acha", com o nome certo no
   sistema de origem e ninguém cuidando de nome no CRM. A chave passou a
   cobrir a **categoria** junto (é campo de busca) e ganhou o interruptor na
   tela, nas duas origens. Ligada na Alfa no mesmo dia. Categoria vazia na
   origem não apaga a daqui.
3. **O que existe aqui e não veio é CONTADO, nunca desativado.** Um filtro
   errado do lado de lá, ou uma página que falhou no meio da paginação,
   devolveriam "faltou tudo" — e desativar em massa apagaria o catálogo, com o
   agente de IA respondendo "não temos" para a prateleira inteira.
4. **Falha no meio da paginação não grava nada.** O erro vai para
   `lastError` e a rodada inteira é abortada, pelo mesmo motivo do item
   anterior.
5. **`per_page` máximo é 200** (está na doc), e o laço tem teto de 200 páginas:
   uma API que ignorasse o parâmetro `page` devolveria a primeira página para
   sempre e o processo giraria até o timeout.

### O token mora em `StockIntegrations`, nunca em `Settings`

`GET /settings` devolve tudo para qualquer usuário logado, e este token lê o
cadastro inteiro da loja e **emite nota** no sistema dela. A tela recebe só
`hasToken`; salvar com o campo em branco mantém o guardado. Uma por empresa
(índice único em `companyId`), como em `GoogleCredentials`.

**Não existe endpoint de login na API deles**: o Bearer é emitido pelo
fornecedor e colado na tela. `GET /api/versao` é o único endpoint **sem
token** — por isso o "Testar" chama ele primeiro, para separar "endereço
errado" de "token errado" antes de qualquer outra coisa.

### Como descobrir o endereço

É o **mesmo endereço com que o cliente entra no sistema dele** — o que está na
barra do navegador quando ele abre o Minha Loja Conectada. Não existe host
único: cada loja tem o seu. O da Tupã é
`https://tigrecellpaulinia.minhalojaconectada.net.br` — repare no **`.net.br`**,
não `.com.br`, e no subdomínio que é o nome da loja, não o da empresa no CRM.

Para conferir um palpite sem token nenhum, `GET /api/versao` é público:

```bash
curl -s https://<palpite>/api/versao        # responde a versão = endereço certo
```

É o que o botão "Testar" faz primeiro, e é o que separa "endereço errado" de
"token errado".

A base é `https://{url-do-sistema}`, **um endereço por loja** (a API é
instalada no cliente), e não um host único da fornecedora — daí a URL ficar na
credencial da empresa e não em variável de ambiente. `normalizarBaseUrl` tira
a barra final e um `/api/v1` colado por engano: os dois produziriam 404, que a
tela leria como "token errado".

### É polling, e não tem como ser outra coisa

A API não tem webhook: nada avisa o CRM quando uma venda baixa uma peça lá.
Entre uma rodada e outra o saldo daqui está atrasado — é estrutural, não é
defeito a corrigir. Hoje a sincronização é **manual** (botão "Puxar estoque
agora"); um job periódico é acréscimo de uma chamada no `queues.ts`.

### O conflito com a baixa por O.S. — decisão em aberto

Sincronizando, **dois sistemas escrevem o mesmo saldo**: a baixa automática da
O.S. (`stockConsumeOnStatus`) mexe num número que o Minha Loja Conectada não
sabe que mudou, e a próxima sincronização desfaz. Na empresa que sincroniza, o
certo é `stockConsumeOnStatus = off` — o CRM vira espelho de leitura e quem
manda no saldo é a loja. Enquanto isso não for decidido, o comportamento é o
que está descrito: a última rodada vence.

### A Tupã e o saldo 1

A empresa 18 tem 4.670 produtos importados de PDF com **saldo fictício de 1**
(ver a seção do catálogo). A sincronização com o Minha Loja Conectada é o que
troca essa ficção por número contado — os códigos batem porque o `sku` daqui
veio do mesmo cadastro.

### A rodada noturna sincroniza UMA origem por empresa (2026-08-28)

`handleSincronizarCatalogos` no `queues.ts`, cron
`0 2,8,10,12,14,16,18,20 * * *`. Ele existe porque a sincronização só
acontecia pelo botão do painel e ficou 8 dias sem ninguém apertar (Tigre,
27/08): 41 produtos nunca entraram e a IA respondeu "sem estoque" para peça
com 3 na prateleira.

> **Passou a rodar também DURANTE O DIA (2026-11-19).** Era só às 2h, e o
> saldo que a IA lê (`Products.stock`) ficava um dia inteiro parado: a bateria
> reposta de manhã, que estava em falta, só aparecia na madrugada seguinte —
> respondida como "sem estoque" o dia todo. Agora há a varredura completa das
> 2h mais uma a cada 2h das 8h às 20h. A varredura é barata (MLC/SmartPOS/
> GestãoClick são HTTP; o Nex abre um Chromium, ~30s) e o saldo entra como
> **ajuste**, então rodada que não muda nada não vira linha no razão —
> repetir não polui o extrato. O **03:00–05:30 fica de fora de propósito**: é
> a janela do `Preencher` (outras unidades), que divide o mesmo token do MLC.
> Para apertar ou afrouxar a cadência, é uma linha no cron — mas lembre da
> armadilha do Bull abaixo: trocar o cron exige remover o repeatable antigo.

**Ele nasceu chamando o serviço do Minha Loja Conectada para TODA integração
ativa**, fosse ela qual fosse. Medido no log das 02:00 de 2026-08-28, a
primeira madrugada em que rodou:

```
[CatalogoSync] empresa 1:  Conecte o Minha Loja Conectada antes de sincronizar...
[CatalogoSync] empresa 28: Conecte o Minha Loja Conectada antes de sincronizar...
[CatalogoSync] empresa 18: 0 criados, 0 atualizados, 0 saldos   ← a única MLC
[CatalogoSync] empresa 28: Conecte o Minha Loja Conectada antes de sincronizar...
```

Ou seja: **a empresa que usa Nex nunca era sincronizada** — exatamente a dor
que o job veio resolver —, e cada linha de outra origem virava erro no log. A
28 aparecia duas vezes porque o laço era por LINHA e ela tinha duas ativas.

A decisão saiu para um arquivo próprio,
`StockServices/origemDaSincronizacao.planejarSincronizacao` (8 testes), e não
ficou dentro do `queues.ts`: aquele arquivo importa o sistema inteiro, e a
regra deixaria de ser testável. Mesma extração que o `numeroBrasileiro` sofreu ao
sair do `FindContactByNumber`.

- **A origem escolhe o serviço** (`SINCRONIZAR_POR_ORIGEM`, a fonte única).
  Origem que não sincroniza catálogo fica de fora **sem virar erro** — ela
  existe para outra coisa.
- **Uma rodada por EMPRESA, nunca por linha.** O índice único é
  `(companyId, provider)`, então a mesma empresa pode ter duas origens ativas.
  Rodar as duas é dois sistemas escrevendo o mesmo saldo, com a última
  vencendo — o conflito que a seção do Minha Loja Conectada já descreve com a
  baixa por O.S., e que aparece como "o saldo muda sozinho".
- **Ambiguidade é recusada EM VOZ ALTA**, nunca resolvida por precedência.
  Empresa com duas origens ativas não sincroniza nenhuma e sai um WARN com o
  nome delas. Escolher uma calada trocaria a fonte de estoque da empresa sem
  ninguém pedir, e o sintoma seria o catálogo mudando de madrugada. Hoje
  nenhuma empresa está nesse estado.
- **A ordem é estável** (por `companyId`), e não a que o banco devolveu: um
  log de madrugada só é comparável com o da véspera assim.

**O `handleOutrasUnidades` (3h) NÃO foi mexido.** Ele também percorre toda
integração ativa, mas o `PreencherOutrasUnidadesService` desiste calado quando
não há Minha Loja Conectada naquela empresa — custa uma consulta à toa por
empresa de Nex, e nada mais. É outro assunto, e mexer nele mudaria o job que
leva 2h30 na Tupã.

27 testes em `services/StockServices/__tests__/produtoExterno.spec.ts` e
`SincronizarEstoqueService.spec.ts`.

## SmartPOS: a quinta origem do estoque (2026-09-24)

Aba **SmartPOS** no "Alimentar estoque". O CRM **puxa** o catálogo pela API
deles (`https://api.smartpos.app/v1`, `GET /products?page=&size=&archived=false`)
e entrega ao mesmo `SincronizarEstoqueService`, com `origem: "smartpos"`.

- Cliente e tradução: `StockServices/smartposApi.ts`; laço:
  `SincronizarComSmartposService.ts`; rotas `/products/integration/smartpos`
  (GET/PUT/DELETE, `/test`, `/sync`), só admin; entra no job das 02:00 pelo
  `SINCRONIZAR_POR_ORIGEM` e pelo `ORIGENS_QUE_SINCRONIZAM`.
- **A chave tem duas metades**, nos cabeçalhos `X-Api-Key-Id` e
  `X-Api-Key-Secret`, criadas na SmartPOS em Configurações › SmartPOS API.
  Colunas próprias (`StockIntegrations.apiKeyId` / `apiKeySecret`, migration
  `20260924120000`); o segredo entra **cifrado** e nunca volta pela tela.
- **A doc publicada NÃO tem quantidade em estoque.** Nem a listagem nem o
  detalhe trazem saldo; só `noStock` — que no exemplo da própria doc é "sem
  controle de estoque", não "acabou" — e um `PUT /products/stock/{id}` de
  escrita. A quantidade é procurada em nomes prováveis (`QUANTIDADE` em
  `smartposApi.ts`, e somando variantes só se todas tiverem) e na falta vira
  `null`: o núcleo **não toca no saldo**. O botão **Testar** mostra o registro
  cru — é ali que se descobre, na primeira chave real, se o campo existe.
- **Chave = `alphaCode`**; sem ele, `smartpos-<id>`. Nunca o EAN.
- É **origem-snapshot**: produto arquivado lá (fora da carga) sai daqui, com a
  mesma trava de 20% das outras.
- Preço e custo nascem **ligados** (PDV sempre tem preço), ao contrário do Nex.

13 testes em `__tests__/smartposApi.spec.ts` e
`SincronizarComSmartposService.spec.ts`.

## O PEDRINHO saiu (2026-08-28)

Existiu por um dia. Era a terceira origem do estoque e a única em que **o
CRM não chamava ninguém**: o PEDRINHO, uma automação rodando na máquina da
loja, lia a exportação do **Nextar** e empurrava o catálogo para
`POST /api/stock/push`, autenticado por um token de entrada (`pdr_...`) que
o CRM emitia e mostrava na tela.

**O Nex resolve a mesma coisa sem instalar nada na loja** — o CRM entra com
o login do lojista e puxa. Manter as duas deixaria dois sistemas escrevendo
o mesmo saldo, e a última rodada mandaria: exatamente o conflito que a seção
do Minha Loja Conectada já descreve com a baixa por O.S.

Medido no banco antes de remover — **ninguém dependia dele**:

| Empresa | Origem | Último envio |
|---|---|---|
| 1 (a nossa) | `pedrinho` | 27/08 19:51 — o teste |
| 28 | `pedrinho` | **nunca** |
| 28 | `nex` | 27/08 21:07 |

Ou seja: o único cliente que chegou a ter o PEDRINHO configurado nunca
enviou por ele e já estava puxando pelo Nex.

### O que saiu, e o que ficou

Saíram a aba do modal, `ReceberEstoqueDoPedrinhoService`, o middleware
`stockPushAuth`, a rota `POST /api/stock/push`, as três de
`/products/integration/pedrinho`, o `stockIntegration` do `Request` do
Express e a origem `"pedrinho"` de `OrigemDoEstoque`.

**O banco NÃO foi tocado, e isso é decisão.** A coluna `inboundToken` e as
duas linhas com `provider = 'pedrinho'` continuam lá, sem leitor nenhum —
o token não autentica mais nada porque o middleware que o consultava não
existe. Desfazer a migration `20260827200000` seria pior do que deixá-las: o
`down` dela devolve o índice único **só em `companyId`**, e com ele a mesma
empresa deixaria de poder ter Minha Loja Conectada e Nex ao mesmo tempo.

**As duas linhas foram apagadas em 2026-08-28** (empresas 1 e 28), com a
tabela inteira exportada antes para
`/root/backups/stock-integrations-20260828-131800.csv`. Elas eram também o
motivo de a empresa 28 aparecer duas vezes na rodada noturna do catálogo —
ver a seção dela acima. Sobraram três integrações: 1 e 28 no Nex, 18 no Minha
Loja Conectada.

```sql
-- o que foi executado, em transação, depois de um ensaio com ROLLBACK
DELETE FROM "StockIntegrations" WHERE provider = 'pedrinho';
```

**Os movimentos antigos continuam legíveis.** `StockMovements.reason` guarda
o rótulo copiado (`"Enviado pelo PEDRINHO"`) como texto, então o extrato do
produto segue dizendo de onde aquele saldo veio — mesma razão de
`Tickets.closeReason` ser uma fotografia e não um join.

### O que o Nextar ensinou, e continua valendo

O aprendizado que sobrevive à remoção está nos **aliases de coluna** de
`produtoExterno.ts`, que a planilha e o Nex usam igual. Dois casos medidos:

- **`Preço de custo` não casava.** O alias era `preco_custo`, e a coluna do
  Nextar normaliza para `preco_de_custo`. Todo produto entrava com custo
  `null`, sem erro em lugar nenhum, e o estrago só apareceria no relatório de
  Margem — com a loja vendo lucro de 100% no catálogo inteiro. É a irmã do
  caso `qtde_disponivel` de 2026-08-18: **não enxugue a lista de aliases**.
- **`Estoque reservado` não pode casar com `Estoque`.** A comparação é por
  chave INTEIRA, não por pedaço — fosse por substring, o reservado viraria o
  saldo.

O `.exe` do PEDRINHO (bundle PyInstaller, sem fonte em lugar nenhum) e a
pasta `PEDRINHO 2-1/` na raiz do repositório não são mais usados por nada
aqui; ela nunca esteve versionada.

## Catálogo da Tupã importado de PDF (2026-08-17)

4.670 produtos cadastrados na empresa **18 (Tupa - Distribuidora)** a partir de
um PDF de 110 páginas. O script é
`backend/src/scripts/importarCatalogoDeProdutos.ts`:

```bash
docker cp catalogo.json <container>:/tmp/catalogo.json
docker exec <container> node dist/scripts/importarCatalogoDeProdutos.js \
  /tmp/catalogo.json 18 --saldo=1 [--simular]
```

**Rodar de novo é seguro**: produto cujo `sku` já existe é pulado, nunca
atualizado — reimportar não duplica nem sobrescreve preço corrigido na tela.
Ele **não** faz `INSERT` com saldo: o produto nasce zerado e o saldo entra por
`MoveStockService`, então os 4.670 movimentos no razão explicam os 4.670
saldos.

### O saldo 1 é FICÇÃO, e isso vai aparecer

O PDF tem **Código, Descrição e Preço — nenhuma quantidade**. É uma lista de
preços, não uma contagem. O saldo 1 foi escolha do Fabio em 2026-08-17 para
destravar o agente de IA: `SearchProductsForAgentService` só responde
`available: true` quando `stock > 0`, então com saldo 0 o agente diria "não
temos" para os 4.670 itens.

Consequências, para quem for mexer nisso depois:

- **Relatório de margem e extrato de estoque falam de um saldo que ninguém
  contou.** A primeira contagem física corrige, e o razão vai mostrar o
  ajuste.
- **A baixa por O.S. leva o saldo a 0 na primeira peça vendida** e o agente
  passa a dizer que não tem. Não é defeito do código — é o saldo fictício
  acabando.
- Se um dia isso incomodar, o certo não é inflar o número: é uma marcação de
  "não controla saldo" no produto, que faz `available` valer `true` sem
  inventar quantidade.

### O que a extração do PDF ensinou

`pdftotext -table` (colunas), nunca `-raw` nem `-layout`. Três armadilhas, e
todas escondiam erro que passaria despercebido:

1. **A largura da coluna muda de página para página**, e o cabeçalho só é
   redesenhado quando a categoria muda (29 de 110 páginas). Cortar pela posição
   lida no cabeçalho partiu **2.148 itens no meio da palavra** ("002214 FLEX P"
   / "OWER E40"). O corte certo é o primeiro intervalo de 2+ espaços.
2. **Código comprido quebra para a linha de baixo**, sozinho. Ele é do item
   ANTERIOR. Prova de que a remontagem está certa: os 1.060 códigos de 13
   dígitos passam **todos** no dígito verificador EAN-13.
3. **Título de categoria curto ("IC", "COLA") cabe inteiro na coluna do
   código** e se disfarça de sobra de código — o que separa os dois é que
   sobra de código é só dígito. Sem isso, 51 das 66 categorias sumiam e o
   título virava sufixo do código do item anterior.

O total confere com o que o próprio PDF declara no rodapé: **4670 Registros**.

**Não truncar código longo.** 5 itens ficaram com 15 a 18 dígitos, e os 13
primeiros formam EAN-13 válido — o que convidava a cortar. A simulação provou
que cortar **perde produto**: `2076625919551` é o "ALTO FALANTE A11", e o
"ALTO FALANTE G22" truncado viraria o mesmo número, sendo pulado como
repetido. Quatro produtos sumiriam em silêncio. Sku esquisito se conserta na
tela; produto que nunca chegou não deixa rastro.

**Sempre `--simular` antes.** Foi a simulação que revelou os 4 pulados.

Dois detalhes do dado do cliente, que não são erro nosso: **6 produtos se
chamam "NADA"** e **12 estão com preço 0** (inclusive um chamado "FRETE").
Foram importados como estão — corrigir na tela é de quem conhece o negócio.
O cabeçalho do PDF diz "TIGRECELL DISTIBUIDORA", não Tupã; o Fabio confirmou
que o destino é a empresa 18.

## ERP — fatia 1: estoque (2026-08-13)

Primeira fatia de ERP. Tela `/products` ("Estoque" na sidebar): catálogo de
peças e serviços por empresa, com saldo, mínimo e razão de movimentos.

- Tabelas `Products` e `StockMovements`; `ServiceOrderItems` ganhou
  `productId` **opcional**.
- Backend: `services/StockServices/` — `MoveStockService` (o núcleo),
  `ProductServices` (CRUD e listagem), `ConsumeServiceOrderStockService`
  (baixa pela O.S.).
- Rotas `/products*`. As de nome fixo (`/products/movements`,
  `/products/stock-settings`) vêm **antes** de `/products/:id` — a mesma
  armadilha de "notifications", "logo" e "board".
- Frontend: `pages/Products`, `components/ProductModal`,
  `components/StockMovementModal`, `components/ProductPicker`.

**Escopo decidido em 2026-08-13:** só estoque, **sem emissão fiscal**.
Compras, financeiro da loja e PDV ficaram para depois.

### O saldo só muda por `MoveStockService`

É o **único** caminho que escreve em `Products.stock`, e ele usa
`UPDATE ... WHERE stock >= :qtd` — a mesma trava do cupom da roleta e do campo
fixado da ficha, pelo mesmo motivo. Ler o saldo, comparar em JavaScript e gravar deixa uma
janela entre a leitura e a escrita: dois atendentes dando baixa na última peça
ao mesmo tempo passariam os dois pela comparação. Quem chega depois afeta zero
linhas e desiste.

**Não escreva `produto.stock = x; produto.save()` em lugar nenhum.** `stock`
também não está nos campos graváveis do `PUT /products/:id`: saldo que muda sem
linha no razão deixa o extrato mentindo.

**`returning: true`, não `reload()`.** O `balanceAfter` do razão precisa ser o
valor exato resultante **daquele** movimento; um reload leria o saldo já
alterado por outra transação e o extrato mostraria uma conta que não fecha.

**"ajuste" é contagem física:** a quantidade informada é o saldo que passa a
valer, e o razão guarda a **diferença**. Gravar o valor absoluto faria a soma do
extrato divergir do saldo. Ajuste que não muda nada não vira linha.

### A baixa pela O.S.

Configurável em `Settings`, chave **`stockConsumeOnStatus`**. Padrão
`aprovado` — é quando a oficina começa o serviço e a peça sai da prateleira. Em
"concluído" o saldo ficaria alto durante todo o conserto; em "orçamento" cairia
por causa de um orçamento que o cliente ainda pode recusar. `off` desliga.

Três regras que evitam estrago:

1. **Só itens com `productId`.** Texto livre é ignorado — é isso que deixa o
   recurso nascer ligado sem quebrar nada. Medido em 2026-08-13: **todos** os
   itens em produção são texto livre (na verdade não há item nenhum).
2. **Uma vez por O.S.** A trava é o próprio razão: se já existe movimento com
   aquele `serviceOrderId`, não faz nada. Sem isso, mover o card para
   "aprovado", voltar e aprovar de novo baixaria a peça duas vezes — e estoque
   que some sozinho é o tipo de bug que ninguém liga ao Kanban.
3. **Nunca derruba a mudança de status.** Best-effort, como o aviso ao cliente.

**Aqui o saldo PODE ficar negativo** (`permitirNegativo`), diferente do
movimento feito à mão. Recusar travaria o conserto por um cadastro incompleto; o
negativo é o sinal de que faltou dar entrada em alguma coisa, aparece em
vermelho na lista e vai para o log. Movimento manual **nunca** usa isso — quem
digita o número está afirmando que contou.

### "Puxar peça do estoque" na O.S. (2026-10-26)

Campo próprio acima dos itens do orçamento (`components/StockPartPicker`). Busca
`GET /products?onlyParts=true` — tipo diferente de serviço, **inclusive peça
zerada** (pedido do Fabio no mesmo dia: a oficina orça a peça que vai
encomendar; o saldo vai em vermelho) — e escolher ACRESCENTA a linha como peça, com
`productId` (o vínculo que dá baixa). Peça já no orçamento soma 1 na mesma
linha; passar do saldo só avisa, porque a baixa pela O.S. aceita negativo. O
`ProductPicker` da linha continua (texto livre e catálogo inteiro).

### Detalhes que já foram provados no Postgres

Validado em 2026-08-13 contra o banco de produção, dentro de transação
revertida (nada persistiu):

- **Índice único parcial** `(companyId, sku) WHERE sku IS NOT NULL AND sku <> ''`:
  dois produtos sem código convivem, o mesmo código em empresas diferentes
  convive, e o repetido na mesma empresa é recusado. Sem o parcial, `''` de dois
  cadastros colidiria sem motivo — por isso o serviço converte string vazia em
  nulo.
- **O `UPDATE` condicional** recusou tirar 5 de um saldo 2 (ficou 2) e aceitou
  tirar 2 de 2 (ficou 0).

### Duas coisas que não são preferência

- **`DELETE /products/:id` DESATIVA, não apaga** — e continua sendo o caminho
  recomendado: o produto aparece em O.S. e movimentos antigos. Apagar de
  verdade existe desde 2026-08-19, por outra rota (ver a seção abaixo).
- **`productId` no item da O.S. é opcional.** A oficina orça coisa fora do
  catálogo o tempo todo ("cola", "taxa de urgência"); exigir cadastro para orçar
  travaria o balcão. O `ProductPicker` é `freeSolo`, e digitar por cima **desfaz
  o vínculo** — manter o `productId` daria baixa numa peça que ninguém escolheu.

### A tela pagina; a API do agente não (2026-08-19)

`/products` deixou de rolar infinito e passou a ter páginas, com o rodapé
dizendo **"1–20 de 5.059"** e um seletor de **20 / 50 / 100** por página.

- **`listProducts` ganhou `pageSize`; `SearchProductsForAgentService` não foi
  tocado.** São serviços diferentes para leitores diferentes: a tela é do
  lojista, a consulta do agente responde ao cliente pelo WhatsApp e continua
  com 10 por padrão e 25 no máximo. Nenhum parâmetro da tela chega lá.
- **Teto de 100 no servidor** (`PAGINA_MAXIMA`). O número vem da query string:
  sem teto, `pageSize=999999` montaria o catálogo inteiro num JSON só.
- **A resposta devolve o `pageSize` que VALEU**, não o pedido. A tela desenha
  o seletor com ele — pedindo 999999 e recebendo 100, anunciar "999999 por
  página" seria mentir sobre o que está na tela.
- **A lista é substituída, não acumulada** (`SET` no reducer). Acumular era do
  rolar infinito; mantido, a página 2 apareceria embaixo da 1 e o rodapé
  contaria 40 linhas como "21–40".
- **O debounce de 500ms é do TEXTO digitado, não do carregamento.** Estava no
  fetch; assim, trocar de página também esperava meio segundo, e tabela parada
  depois do clique é o que faz a pessoa clicar de novo.
- **Trocar de página zera a seleção**, pela mesma razão de o filtro zerar: a
  seleção é do que se está vendo.
- **O rodapé fica FORA do `Paper` que rola** — dentro, desceria com a tabela e
  seria preciso rolar 100 linhas para trocar de página.

### Excluir de verdade, um ou vários (2026-08-19)

Caixa de seleção por linha na tela `/products` e ícone de lixeira ao lado do
Desativar — os dois passam por **`POST /products/delete`** com uma lista de
ids, mesmo quando é um item só. Duas implementações divergiriam justamente no
que é silencioso (uma conferindo a compra e a outra não), e a divergência
apareceria como "apaguei um a um e deu certo; em massa sumiu a compra".
`RemoverProdutosService`, só admin, mesma régua do desativar.

**O que vai junto, medido em produção em 2026-08-19** (5.065 produtos, 9.612
movimentos, **zero** itens de O.S. com produto vinculado e **zero** itens de
compra — hoje nada está preso):

| Referência | FK | O que acontece |
|---|---|---|
| `StockMovements.productId` | `CASCADE` | o extrato do produto é apagado com ele |
| `ServiceOrderItems.productId` | `SET NULL` | **a O.S. antiga continua legível** — a `description` é o que sai no PDF; perde só o custo que alimenta a Margem |
| `PurchaseItems.productId` | `CASCADE` | apagaria a LINHA da compra — por isso não apaga (abaixo) |

- **Produto citado numa compra NÃO é apagado.** O `CASCADE` levaria o item
  junto e o total daquela compra deixaria de bater com a soma dos itens, em
  silêncio, meses depois de alguém conferir a nota do fornecedor. Ele volta em
  `bloqueados[]` com o motivo, e a tela escreve a frase. Como não há nenhum
  item de compra na base, na prática o botão apaga tudo — a trava existe para
  o dia em que houver.
- **A resposta diz `apagados`, `bloqueados` e `naoEncontrados`.** Um "excluído
  com sucesso" depois de o backend ter barrado metade leria como sucesso e
  deixaria o lojista procurando o que mudou. Mesma régua do modelo de Kanban,
  que relata `criadas` e `puladas`.
- **Lista vazia é erro (400)**, não "apaguei zero": sucesso sem efeito esconde
  o bug de quem chamou.
- **A seleção morre ao mudar a busca ou o filtro.** Ela é feita olhando a
  lista; ficar viva por trás de outra busca é o caminho para excluir o que não
  se está vendo — e aqui não tem volta.
- **O alcance é o que está carregado na tela** (o "selecionar todos" do
  cabeçalho marca os que vieram, não os N do filtro). Foi decisão do Fabio em
  2026-08-19: um botão que apaga 5.000 produtos que ninguém viu é diferente
  demais de um que apaga os 20 da tela.
- **O `companyId` entra na busca E no `destroy`.** Sem ele no segundo passo, o
  id solto apagaria o catálogo de outra empresa.
- **Produto que ainda existe no Minha Loja Conectada VOLTA** no próximo "Puxar
  estoque agora": a sincronização cria o que não encontra pelo código. Apagar
  aqui não apaga lá. Para sumir de vez, apague no sistema de origem também —
  ou **desative**, que é estável: o `SincronizarEstoqueService` não escreve
  `active` em lugar nenhum, então produto desativado não volta sozinho. (O job
  das 3h não recria nada: ele só preenche outras unidades.)

9 testes em `__tests__/RemoverProdutosService.spec.ts`.

### Os campos fiscais existem sem emissão

`ncm`, `unit` e `origin` nasceram junto embora não haja NF-e. Acrescentá-los
depois obrigaria a revisar um catálogo já com milhares de itens, um a um.

**CFOP não está no produto de propósito:** ele descreve a **operação** (venda
dentro do estado, remessa para conserto, devolução), não o produto — o mesmo
item sai com CFOP diferente conforme o que se faz com ele.

26 testes em `services/StockServices/__tests__/`.

## Aparelhos usados: compra, estoque por IMEI e revenda (2026-11-16)

Pedido da Oficial TI (briefing + `Termos_Oficial_TI.pdf`). Tela `/aparelhos-usados`
(menu Loja). Tabelas `UsedDevices` (uma linha por aparelho e por passagem pela
loja) e `UsedDeviceCosts`; migration `20261116120000`. Regras puras em
`helpers/aparelhoUsado.ts`; serviço `UsedDeviceServices/UsedDeviceService.ts`;
termos em `TermosDoAparelhoPdf.ts` (PDFKit, logo e cor da O.S.).

- **Compra** (`POST /used-devices`): vendedor, aparelho (IMEI 1 obrigatório,
  Luhn só AVISA), condições e valor pago. O valor pago é o custo base e vira
  **despesa paga** no Caixa ("Compra de aparelhos usados"). A tela baixa o termo
  de aquisição na hora.
- **Custos antes da revenda** (`POST /used-devices/:id/costs`): peça do estoque
  sai pelo `MoveStockService` (custo = `avgCost || costPrice`, fotografado) e
  **não** vira despesa (já foi paga em Compras); custo avulso vira despesa
  ("Manutenção de aparelhos usados") salvo se desmarcado. Remover devolve a
  peça / apaga a despesa. Só com o aparelho disponível.
- **Venda** (`POST /used-devices/:id/sell`): busca entre os disponíveis por
  IMEI/modelo; `UPDATE ... WHERE status='disponivel'` (dois cliques não vendem
  duas vezes); receita paga no Caixa ("Venda de aparelhos usados"); forma de
  pagamento da lista do Caixa. Garantia padrão e cidade do termo em
  `Settings.usedDeviceWarrantyDays` / `usedDeviceTermCity` (botão Termos, admin).
- **Sigilo de custo**: `serializar(aparelho, admin)` só põe valor pago, custos,
  custo total e lucro para ADMIN (mesma régua da Margem); o socket leva só o id;
  o termo de venda é gerado do objeto serializado SEM custo.
- **Lucro**: `MarginReportService` devolve `aparelhos` (venda − compra − custos,
  por `soldAt`); a tela Margem mostra a seção só quando há venda no período.
- Admin: desfazer venda (receita sai do Caixa) e cancelar compra (peças voltam,
  despesas saem, linha fica `cancelado`). IMEI é único entre os DISPONÍVEIS
  (índice parcial): recomprar um aparelho já vendido é linha nova.

15 testes em `helpers/__tests__/aparelhoUsado.spec.ts` e
`UsedDeviceServices/__tests__/UsedDevice.spec.ts`.

### Fotos do aparelho na compra e na venda (2026-11-17)

Pedido da Oficial TI. Tabela `UsedDevicePhotos` (`stage` = `compra` | `venda`,
migration `20261117120000`), regras em `helpers/fotoDoAparelho.ts`, serviço
`UsedDeviceServices/FotosDoAparelhoService.ts`, rotas
`POST /used-devices/:id/photos` (multipart `photos` + `stage`) e
`DELETE /used-devices/:id/photos/:photoId`. Tela: `components/UsedDevicePhotos`,
nos modais de compra e venda e no detalhe.

- **Vão no ANEXO do termo**, numa página depois das assinaturas (grade de 3).
  Compra → termo de aquisição; venda → termo de venda.
- **A foto da venda só entra depois da venda** (o servidor recusa antes): os
  modais guardam as fotos no navegador e sobem logo depois de registrar, ANTES
  de oferecer o termo. Falhou o upload: a compra/venda vale e o toast manda
  adicionar no detalhe.
- **Reduzida no navegador** (`helpers/reduzirFoto.js`, 1600px, JPEG, sem
  recorte: a borda pode ter o arranhão). O tipo é conferido pelos BYTES (JPEG
  ou PNG — o PDFKit só desenha esses); HEIC é recusado com o motivo.
- Upload em MEMÓRIA, gravado em `public/` só depois de conferido, com nome
  aleatório (`public/` é servido sem login). Até 9 por etapa, 3 MB cada.
- "Tirar foto": câmera no celular (`capture`), webcam no computador
  (`getUserMedia`), arquivo se não houver webcam.
- Apaga quem tirou ou admin.

4 testes em `UsedDeviceServices/__tests__/FotosDoAparelho.spec.ts` (o PDF é
gerado com um PNG de verdade).

## Entregas e buscas com motoboy, ao vivo (2026-11-16)

Tela `/entregas` (menu Loja), item "Entrega ou busca com motoboy" no ⋮ da
conversa, e a página pública do cliente `/entrega/<token>`. Tabelas `Couriers`,
`Deliveries`, `CourierPositions` (migration `20261116150000`). Regras puras em
`helpers/entregaMotoboy.ts`; serviços em `services/DeliveryServices/`.

- **O celular é configurado por QR** (botão "Mostrar QR para o app" em
  Motoboys, lido pelo ícone de QR DENTRO do app, não pela câmera). O app
  (Flutter, `traccar/traccar-client`, `configuration_service.dart`) lê um link
  http(s): origem+caminho viram o Server URL e a query vira a configuração. O
  QR leva `id`, `accuracy=high`, `interval=10`, `distance=0`, `angle=0`,
  `buffer=true`, `stop_detection=false`, `wakelock=true`. Escanear só muda a
  configuração; quem envia é o **Service status** ligado (o botão "Enviar
  localização" manda mesmo com ele desligado — foi o que confundiu o 1º teste).
- **`stop_detection=false` é decisão do Fabio (16/11): mandar sempre.** De
  fábrica o app pausa o GPS após 60 s parado e só volta ao se mexer/andar
  100 m; de fábrica também manda a cada 300 s. Custo: bateria — o motoboy liga
  o serviço no expediente e desliga no fim. (`heartbeat` só vale com a pausa
  ligada, e o Android o espaça no modo soneca.)
- **"App conectado"**: `Couriers.lastSeenAt` (migration `20261116170000`) é
  gravado a cada contato do app, com ou sem entrega (no máximo a cada 30 s),
  SEM a posição; a tela de Motoboys relê a cada 10 s. Identificador
  desconhecido/desativado e pedido ilegível viram WARN `[rastreio]` (1 a cada
  10 min por chave); o registro de notificação do app (`id` +
  `notificationToken`, sem posição) responde 200 calado.
- **A posição vem do app Traccar Client** (gratuito, Android e iPhone, roda em
  segundo plano). Conferido no código do SDK (`HttpUploader.kt`): POST de
  FORMULÁRIO no endereço configurado, sem mexer no caminho; campos `id`, `lat`,
  `lon`, `timestamp` (segundos), `speed` (NÓS), `bearing`, `accuracy`, `batt`;
  qualquer 2xx é sucesso, e ele guarda e reenvia o que não subiu. No app:
  Server URL = `<BACKEND_URL>/public/rastreio`, Device identifier = o
  `trackerToken` do motoboy (128 bits, único no sistema). `lerPosicao` aceita
  também query (versões antigas) e JSON.
- **Só grava durante entrega em andamento** (`a_caminho`/`chegando`); fora disso
  a posição é descartada com 200 (erro faria o app reenviar para sempre), e
  ponto anterior à saída também. Posições com mais de 30 dias são podadas (a
  cada hora, no próprio recebimento).
- **Destino sem geocodificação**: a localização que o cliente mandou na conversa,
  link do Maps colado (`extrairCoordenadas`) ou clique no mapa — o endereço não
  vai a serviço de terceiro. Com destino, a 300 m vira "chegando" sozinho e o
  cliente é avisado uma vez (`UPDATE ... WHERE status='a_caminho'`).
- **Mensagens** (saiu com o link, chegando, concluída) por texto livre na
  conversa, com `AUTOR_SISTEMA`; fora da janela de 24h não tenta — a tela diz o
  motivo e copia o link.
- **Página pública** montada por inclusão: primeiro nome do motoboy, posição,
  trajeto, distância. A posição só sai com a entrega em andamento.
- **Mapa**: Leaflet 1.9.4 carregado do cdnjs com SRI (`helpers/mapa.js`), NÃO é
  dependência do package.json (o `yarn.lock` da VPS não pode ser mexido); tiles
  do OpenStreetMap com atribuição. Rótulo e dica do marcador são escapados.
- Cadastrar motoboy e ver o identificador: admin. Criar, despachar e encerrar:
  qualquer usuário.

12 testes em `helpers/__tests__/entregaMotoboy.spec.ts` e
`DeliveryServices/__tests__/ReceberPosicaoService.spec.ts`.

## Ordem de Serviço (O.S.)

Módulo criado em 2026-07-27 (commit `92a5653`). Gera uma O.S. a partir de um
atendimento, com orçamento por itens e envio do PDF ao cliente.
Doc completa: `docs/CHANGELOG-2026-07-27.md`.

- Tabelas `ServiceOrders` + `ServiceOrderItems`; número **sequencial por
  empresa** (índice único `(companyId, number)` + retry na violação, sem lock).
- Fluxo: `aberto → avaliacao → orcamento → aprovado|reprovado → concluido →
  garantia`. Transições livres, só a lista é validada; `statusHistory` guarda
  status + data + usuário.
- Rotas em `/service-orders*`. Criar/editar: qualquer usuário logado da empresa.
  **Excluir: só admin.**
- **Aviso automático ao cliente:** mudar o status dispara uma mensagem de texto
  no WhatsApp, se aquele status estiver ligado. Configurável por empresa no
  botão **"Avisos"** da página de O.S. (só admin salva): quais status avisam e
  o texto de cada um, com variáveis `{{numero}}`, `{{cliente}}`, `{{status}}`,
  `{{equipamento}}`, `{{marca}}`, `{{modelo}}`, `{{previsao}}`, `{{total}}`.
  - Guardado em `Settings`, chave **`serviceOrderNotifications`**, um JSON por
    empresa (a coluna `value` é TEXT, cabe). Sem registro = padrões de
    `serviceOrderNotifications.ts` (avaliação e concluído ligados).
  - Rotas `GET|PUT /service-orders/notifications` — declaradas **antes** de
    `/service-orders/:id`, senão "notifications" vira um id.
  - Envio best-effort: falha (sem ticket, conexão fora, janela de 24h fechada
    no canal oficial) não derruba a atualização do status, só loga.
  - Só a **alteração** avisa. Criar uma O.S. já num status ligado não dispara
    nada.
- Frontend: página `/service-orders`, item na sidebar, "Gerar ordem de serviço"
  no menu do ticket e histórico no drawer do contato.

### Quadro por situação (2026-08-13)

A tela `/service-orders` tem duas visões, num alternador no cabeçalho: **Lista**
e **Quadro**. O quadro é um Kanban com uma coluna por status do fluxo; arrastar
o cartão muda o status. A escolha fica em `localStorage`
(`serviceOrdersView`).

- Backend: `GET /service-orders/board` →
  `services/ServiceOrderServices/ListServiceOrderBoardService.ts`. Declarada
  **antes** de `/service-orders/:id`, senão "board" vira um id — mesma
  armadilha de "notifications" e "logo".
- Frontend: `components/ServiceOrderBoard`.

**As colunas NÃO são configuráveis.** São os status de
`serviceOrderStatus.ts`, que o backend já valida na gravação — não há o que
criar, renomear ou reordenar. É o oposto do Kanban de atendimentos, onde a
coluna é uma etiqueta do usuário. Mexer no fluxo é mexer naquele arquivo, e o
quadro acompanha sozinho.

**Mover um cartão NÃO tem rota própria: usa o `PUT /service-orders/:id` de
sempre, com `{ status }`.** É o `UpdateServiceOrderService` que carimba o
`statusHistory`, marca `approvedAt`/`closedAt` e dispara o aviso ao cliente.
Uma segunda implementação da troca de status faria o quadro e a tela de edição
se comportarem diferente, e a diferença seria silenciosa — o cartão mudaria de
coluna sem histórico e sem avisar ninguém.

**Arrastar dispara WhatsApp para o cliente.** Depende do status: os avisos são
configuráveis por empresa (botão "Avisos"). O modal já avisava antes de salvar;
o quadro precisa avisar mais, porque arrastar é muito mais fácil de fazer sem
querer do que abrir um modal e trocar um seletor — e a mensagem não se desfaz.
Por isso a coluna que avisa tem um sino no cabeçalho, o item do menu "mover"
também, e o toast pós-movimento diz **"o cliente foi avisado no WhatsApp"** em
vez de só "movida".

**O filtro tem UMA implementação:** `serviceOrderFilters.buildServiceOrderWhere`,
usada pela listagem e pelo quadro. Duas construções do mesmo `where` divergem, e
a divergência apareceria como "busquei 'iPhone', a lista achou 8 e o quadro
achou 6". Mesma regra do `buildWhere` dos Relatórios.

Quatro detalhes que não são preferência:

1. **O quadro ignora o filtro por situação.** Escolher um status deixaria as
   outras seis colunas vazias sem explicação, então o seletor some na visão de
   quadro e o `status` não é repassado ao construtor do filtro.
2. **Coluna vazia continua aparecendo.** Ela é um passo do fluxo mesmo sem
   ninguém nela; sumir com "Reprovado" esconderia para onde arrastar.
3. **50 por coluna, e o cabeçalho mostra o total real** ("50 de 312"). O quadro
   não pagina — Kanban com "carregar mais" dentro da coluna não é Kanban —, mas
   dizer "50" quando há 312 esconderia o tamanho da fila. Em 2026-08-13 a base
   inteira tinha 5 O.S.; uma assistência movimentada faz dezenas por semana e
   "Concluído" só cresce.
4. **Não restrinja `attributes` no `findAndCountAll`.** Com `limit` + o include
   de `items` (hasMany), o Sequelize pagina numa subconsulta e junta por fora: o
   que não estiver selecionado some da subconsulta e o JOIN estoura. É a mesma
   armadilha dos Relatórios, e aqui o seguro é não ter `attributes` nenhum.

**Arrastar não alcança teclado nem leitor de tela**, por isso cada cartão tem um
botão "mover para outra etapa" com o mesmo comando em menu. Não remova achando
que é redundante.

12 testes em `__tests__/ListServiceOrderBoardService.spec.ts`, incluindo um que
falha se aparecer escrita no serviço do quadro — o sinal de que alguém criou uma
segunda via da troca de status.

### Logo da empresa no PDF (2026-07-30)

Cada empresa pode subir a própria logo, que aparece no cabeçalho do PDF.
Botão **"Logo"** na página de O.S. (só admin), ao lado de "Avisos".

- Guardada em `Settings`, chave **`serviceOrderLogo`**; o arquivo vai para
  `public/` com o id da empresa no nome (`os-logo-<companyId>-<ts>.png`) — o
  multer usa o nome original, e duas empresas subindo "logo.png" se
  sobrescreveriam.
- Rotas `GET|POST|DELETE /service-orders/logo`, declaradas **antes** de
  `/service-orders/:id`, senão "logo" vira um id.
- **Com logo o cabeçalho fica BRANCO** e o roxo vira um filete de 3pt. Não é
  preferência: logo é arte de terceiro, quase sempre desenhada para papel
  branco e com texto escuro — sobre a faixa roxa sólida ela sumiria, que é a
  mesma armadilha da marca Destaque-se descrita mais acima. Sem logo, nada
  muda: segue a faixa roxa com o nome da empresa.
- **PNG ou JPG apenas** — o PDFKit não desenha webp nem svg. A validação é no
  upload de propósito: aceitar outro formato só quebraria na hora de gerar o
  PDF, com a O.S. já criada.
- **Limite de 600 KB, e o limite é sobre o PDF.** O PDFKit **embute a imagem
  como está**, sem redimensionar: a arte original de 876 KB levou o PDF de
  3,5 KB para 901 KB — e esse PDF vai ao cliente por WhatsApp. Não dá para
  reduzir no servidor: **a imagem `node:20-alpine` não tem `sharp`**
  (conferido dentro do container; ele existe só no `node_modules` local, como
  dependência transitiva). Mesma família da armadilha do puppeteer abaixo.
- Falha ao desenhar a imagem não impede a emissão: loga e sai sem a logo.

**A cor também é da empresa (2026-10-13).** O mesmo botão (agora "Logo e
cor") tem o seletor; `Settings.serviceOrderColor`, rotas
`GET|PUT /service-orders/color` (gravar é admin; `null` volta ao roxo). Regra
em `helpers/corDaOs.ts`: a cor pinta a faixa e o filete; o texto da faixa é
branco ou tinta, o que contrastar mais; títulos e total usam a cor escurecida
no mesmo tom até 4,5:1 contra o branco — senão um amarelo some no papel.
Valor que não é cor é recusado (400), nunca gravado. Só o PDF da O.S. usa;
a página pública `/os/<token>` e o PDF da conversa seguem no roxo.

### Duas armadilhas que já custaram caro

1. **Nada de puppeteer para gerar PDF.** O `puppeteer` está no `package.json`
   mas a imagem do backend (`node:20-alpine`) não tem Chromium. O PDF da O.S.
   usa **PDFKit** (JS puro). Pela mesma razão, **não conte com `sharp`**: ele
   também não está na imagem.
2. **O PDF vai na RAIZ de `public/`, nunca em subpasta.** Ao enviar mídia, os
   senders gravam `mediaUrl: path.basename(media.path)` e o frontend monta
   `${BACKEND_URL}/public/<arquivo>`. Numa subpasta o envio funciona, mas o
   download da mensagem dentro do CRM quebra sem erro visível.

Para enviar arquivo pelo ticket, reuse **`SendWhatsAppMedia`** — é o dispatcher
que resolve o canal (official/uazapi/hub/iasolution/baileys). Ele só consome
`path`, `mimetype` e `originalname`, então basta um `Express.Multer.File`
mínimo. No canal oficial o envio depende da **janela de 24h** estar aberta.

### Enviar a O.S. ao cliente: o telefone é o quarto degrau (2026-09-10)

Enviar uma O.S. do balcão dava **`ERR_SERVICE_ORDER_NO_TICKET_TO_SEND`**, a
chave crua na tela — nem tradução ela tinha. Seis tentativas falharam em 72 h na
Leo Cell (empresa 29).

O envio precisa de um **ticket**: é ele que carrega a conexão. A busca tinha três
degraus — ticket informado → ticket de origem da O.S. → último atendimento do
contato — e desistia quando os três eram nulos. **Esse é o caso normal:** o
`ServiceOrderModal` tinha só "Nome" e "Telefone" como texto livre, então a O.S.
do balcão nascia sem contato e sem ticket.

| | |
|---|---|
| O.S. na base inteira | 30 |
| **Sem contato vinculado** | **27 (90%)** |
| Leo Cell, desde 06/09 | 15 O.S., todas digitadas à mão |
| Telefones que **já existiam** como contato | **7 de 13** |

E o `customerPhone` estava ali, preenchido, e nunca era usado.

#### O quarto degrau acha o contato que já existe

`ResolverDestinoDaOsService` — a implementação única, usada pelo envio **e** pelo
aviso de status. O quarto degrau normaliza o telefone (`telefoneDaOs`) e procura
por `FindContactByNumber`, **tolerante ao 9º dígito**.

A tolerância não é luxo: o contato do Rodrigo está gravado como `558387143679` e
o telefone da O.S. dele é `5583987143679`. Busca exata criaria um **segundo**
contato para a mesma pessoa — o defeito que já custou 43 mesclagens à mão em
2026-07-17 e 137 em 2026-08-31. Um número da base está como `8399857-3477`, com
hífen e sem o 55, e é por isso que a normalização vem antes de qualquer consulta.

**Abaixo de 12 dígitos é recusado**, com o motivo na tela: o que falta é o DDD, e
adivinhar o da loja acerta na maioria e manda a O.S. de um cliente para um
estranho no dia em que erra. Mesma régua do `numeroDeDestinoDoTemplate`.

#### Amarrar o contato NÃO termina o trabalho: a janela de 24h é o teto

Medido no instante em que cada O.S. foi criada: a janela estava **fechada em 13
das 15**. O balcão atende quem entrou na loja, não quem acabou de escrever no
WhatsApp — aqui a janela fechada é o caso **normal**, não a exceção.

| | |
|---|---|
| janela **aberta** | mídia livre, o caminho de sempre |
| janela **fechada** | template aprovado, com o PDF no header de **DOCUMENTO** |
| fechada e **sem template** | o **link público** da O.S., para copiar |

Fora da janela a Meta recusa mídia livre, e a única forma de entregar um arquivo
é um template cujo modelo aprovado tenha header `DOCUMENT`. Não é escolha nossa.

#### O header de documento vai por `id`, nunca por `link`

`helpers/variaveisDeTemplate.componenteDeDocumento`. Os dois formatos são
aceitos, e o `link` seria mais curto — o PDF já mora na raiz de `public/`, com
URL pública. Mas aí a entrega passaria a depender de **a Meta alcançar o nosso
host** no instante do envio: um Traefik reiniciando no meio de um deploy e a
mensagem falha por um motivo que não tem nada a ver com ela. Com o `id`
(`uploadOfficialMedia`, o mesmo caminho de todo anexo do painel) o arquivo já
está lá dentro antes de o template ser disparado.

O `filename` é o que o cliente vê no balão; sem ele o WhatsApp mostra o hash da
mídia na Meta, e o cliente recebe um anexo que não diz que é a O.S. dele.

**A ordem entre header e body não importa** — a Meta casa por `type`, e
`parametrosDoCorpo` também acha o body pelo tipo. É bom que não importe.

#### O template nasce DESLIGADO, por empresa

`Settings.serviceOrderTemplate`, configurado no botão **Avisos** da tela de O.S.
(só admin). Ele custa **conversa iniciada pela empresa** e depende de um modelo
aprovado na WABA daquela loja — que o CRM não cria nem confere. Ligado por
padrão, o deploy passaria a cobrar conversa de 30 empresas apontando para um
template inexistente, e a falha apareceria como "a O.S. parou de enviar".

- **Ligado sem nome de template volta a desligado.** Mesma decisão do "ligado sem
  link não liga" da avaliação do Google na roleta.
- **As variáveis são o NOME da variável da O.S.** (`cliente`, `numero`), na ordem
  das posições `{{1}}`, `{{2}}`… A Meta casa por **posição**: trocar a ordem manda
  o número da O.S. no lugar do nome do cliente, sem erro nenhum.
- **Variável desconhecida é descartada na gravação.** Parâmetro vazio faz a Meta
  recusar a mensagem INTEIRA com um `132000` que não diz qual faltou.
- **Variável que resolveria vazia recusa o envio, nomeando-a** — em vez de
  preencher com um "-", que faria o cliente receber "Sua O.S. do aparelho - está
  pronta" sem quem clicou saber por quê. Mesma decisão do disparo em massa.

#### O ATENDIMENTO só é aberto quando há por onde mandar

`FindOrCreateTicketService` abre o ticket em `pending`, ou seja **na fila
FixIA**. Criá-lo junto com o contato encheria a fila de cards de gente que entrou
na loja e nunca escreveu — e para nada, porque sem template a mensagem não sai.

Por isso o resolvedor **só procura** atendimento; quem abre é
`abrirAtendimentoParaOs`, depois de o envio confirmar que tem por onde. Contato
sem atendimento é, por construção, contato com a **janela fechada**: nunca houve
mensagem nenhuma.

**Atendimento que já existe é reaproveitado como está, inclusive fechado** — é o
que o 3º degrau já fazia desde 2026-07-27. Passá-lo pelo
`FindOrCreateTicketService` o reabriria em `pending`. A resposta do cliente
reabre sozinha, pelo webhook.

#### A rota responde 200 quando não deu, e isso é deliberado

`POST /service-orders/:id/send` devolve `{ ok, via, motivo, mensagem, link }`.
Os casos que não são erro de programa — janela fechada, telefone pela metade —
pedem uma **ação** de quem clicou, e ela costuma ser copiar o link público. Um
`AppError` viraria um toast de dois segundos com uma URL longa dentro,
impossível de copiar; foi por um caminho parecido que a chave crua ficou dois
meses na tela.

Falha de verdade (a Meta recusando) continua lançando, já com a frase do
`motivoDaFalhaNoEnvio`. **O upload do PDF é envolvido à parte**: ele acontece
FORA do sender, então não herda o tratamento dele — e um axios cru chegaria na
tela como `ERR_INTERNAL_SERVER_ERROR`.

Os **dois** botões de enviar (o do modal e o ícone da lista) passam pelo mesmo
`enviarOrdemDeServico` e pelo mesmo `components/ServiceOrderSendResult`. Até
2026-09-10 um mostrava a chave crua e o outro um toast de sucesso que não tinha
acontecido.

#### De quebra: o aviso de status estava morto em 27 das 30 O.S.

`NotifyServiceOrderStatusService` usa o mesmo resolvedor e, sem contato, desistia
com uma linha de log. A Leo Cell vinha mudando status de "avaliação" e "garantia"
acreditando que o cliente era avisado.

Ele resolve o destino com **`criarContato: false`**, e a diferença não é
preciosismo: criar cadastro é efeito que ninguém pediu ao trocar um status, e o
aviso é texto livre — que a janela de 24h recusa de qualquer forma num contato
que nunca escreveu. Mas ele passou a **alcançar** quem já é contato, que eram 7
dos 13 na Leo Cell.

#### Três extrações, pelo motivo de sempre

`config/auth` **lança** sem `JWT_SECRET` — certo no boot, errado como efeito de
import: testar exigiria mockar meio sistema.

| saiu de | para | por quê |
|---|---|---|
| `EnviarCobrancaService.ultimaEntradaDoTicket` | `MessageServices/UltimaEntradaDoTicketService` | o envio da O.S. precisa da mesma pergunta |
| `serviceOrderNotifications` (o mapa de valores) | `ServiceOrderServices/valoresDaOs` | o aviso e o template precisam do MESMO vocabulário |
| — | — | `EnviarCobrancaService` **reexporta**, então nada de quem importava de lá mudou |

**`resolveServiceOrderTicketId` foi REMOVIDO do `helpers`.** Deixá-lo daria duas
implementações do mesmo degrau, e a divergência apareceria como "o PDF vai e o
aviso de status não".

#### Na tela

- O modal ganhou o **seletor de contato do CRM**, e a O.S. passa a nascer
  amarrada. Não é `freeSolo` (ao contrário do `SendTemplateModal`): ali o campo
  **é** o destino, aqui o telefone tem campo próprio e um número digitado no
  seletor não viraria vínculo nenhum — só pareceria que virou.
- **O telefone digitado NÃO é normalizado na gravação.** Ele é impresso no PDF que
  vai para a mão do cliente, e "5583998573477" no lugar de "(83) 99857-3477"
  piora o documento. Quem normaliza para enviar é o servidor; a tela **mostra**
  embaixo do campo o número que vai ser usado, e avisa quando falta o DDD.
- A O.S. aberta de um atendimento já vem com `contactId` (menu do ticket, ficha
  do contato) e mostra a ficha do vínculo em vez do seletor vazio — que
  convidaria a escolher outro contato por cima do certo.
- O contato descoberto no envio é gravado na O.S. e **emitido pelo socket**, então
  a linha da lista e o cartão do quadro mostram o vínculo sem F5.

#### O Instagram é uma divergência conhecida, e ela ficou

Ele **tem** janela de 24h e **não tem template nenhum** (passadas as 24h não há
forma de reabrir a conversa, nem pagando), mas `canalTemJanela` só conhece o
`official` — ele nasceu para o indicador da tela. Então o envio segue pela mídia
e é a Meta quem recusa, com a frase que o `motivoDaFalhaNoEnvio` já escreve para
o subcódigo 2534022.

Ensinar o helper sobre o Instagram mexeria no Painel Ao vivo e na lista de
atendimentos, que é outro assunto. **Há teste travando o comportamento de hoje**:
o dia em que alguém mexer nisso, ele quebra — e aí se decide, em vez de o CRM
passar a montar template para um canal que não aceita nenhum.

#### O que este caminho NÃO faz

- **Não APROVA o template.** Criar, ele cria desde 2026-09-10 (botão "Criar o
  template da O.S.", no diálogo de envio e em Avisos); a revisão é da Meta.
- **Não manda o link sozinho** quando a janela está fechada: mandar o link também
  é uma mensagem, e a Meta recusa igual. A tela entrega o link para a pessoa.
- **Não escolhe a conexão pela O.S.** Ela não tem campo que diga por qual número o
  cliente veio; onde há mais de uma (só a Ritech), vale a mais recente conectada.
  Quem quiser outra manda pelo "Enviar" de dentro do atendimento certo.

63 testes em `ServiceOrderServices/__tests__/` (`ResolverDestinoDaOsService`,
`SendServiceOrderPdfService`, `serviceOrderTemplate`) e 12 acrescentados ao
`helpers/__tests__/variaveisDeTemplate.spec.ts`.

#### "Não existe" era template EM ANÁLISE — e a tela não tinha como dizer (2026-09-15)

O chamado chegou como *"não está aparecendo a opção para criar o template"*.
No log, a Onteck (empresa 49) tinha criado o `ordem_de_servico` pelo painel às
10:36 e tentado enviar a O.S. 79 **seis vezes** até as 10:54, lendo em todas:
*"este modelo não existe nesta conta ou não está aprovado"*. Na Graph o
template estava lá — **`PENDING`**, ainda às 11:08. (Os carimbos do log do
backend são em horário de Brasília; o banco e o `date` da VPS são UTC.)

A Meta responde **`132001`** ("does not exist in the translation") para
template pendente, igual ao inexistente. E o diálogo de envio só oferecia
criar no motivo `janela_fechada`; em `template_recusado` não oferecia — o que
estava CERTO (criar de novo o mesmo nome falha com "nome em uso") — mas sem
dizer por quê. A pessoa procurava o botão que resolveria e ele não existia,
porque o que resolvia era **esperar**.

`helpers/templateDaOs.situacaoDoTemplateNaMeta` (puro) e
`ServiceOrderServices/StatusDoTemplateDaOsService` (a consulta à WABA, que
**nunca lança**) separam o que o `132001` mistura:

| situação | o que a tela faz |
|---|---|
| `em_analise` (`PENDING`/`IN_APPEAL`) | "já foi criado, espere"; **não** oferece criar |
| `reprovado` (`REJECTED`/`DISABLED`/`PAUSED`, com o `rejected_reason`) | "crie outro com nome diferente"; oferece criar |
| `sem_documento` (aprovado, mas sem `HEADER DOCUMENT`) | idem — aprovado que não carrega PDF não serve |
| `nao_existe` (ou só em outro idioma) | oferece criar |

- **A consulta só custa DEPOIS da recusa** no envio, e ao abrir Avisos
  (`GET /service-orders/template` devolve `statusNaMeta`). Não é feita antes
  de cada envio: uma vez aprovado, o caminho feliz não paga a Graph.
- **O idioma decide.** O mesmo nome pode existir em vários idiomas com status
  próprios; o envio pede o configurado, e template só em `en_US` é, para o
  envio em `pt_BR`, um que não existe — que é literalmente o que a Meta diz.
- **`rejected_reason` entrou no `fields` do `listOfficialTemplates`.** Sem ele
  "reprovado" viria sem o motivo, e o motivo é o que diz o que consertar.
- **A tela só mostra o status do nome GRAVADO** (`statusNaMeta.nome ===
  template.name`): quem troca o nome no campo está falando de outro template.
- Motivos novos do envio: `template_em_analise` e `template_reprovado`; o
  `template_recusado` fica para o que a consulta não classificou.

Provado em produção no dia, contra a conta real da Onteck:
`{"situacao":"em_analise"}`. **O que sobrou é da Meta**: o template continua
pendente meia hora depois — UTILITY costuma sair em minutos. Se passar de 24h,
vale olhar a qualidade da WABA e o exemplo do cabeçalho no Gerenciador.

14 testes: 10 em `helpers/__tests__/templateDaOs.spec.ts` e 4 em
`SendServiceOrderPdfService.spec.ts`.

#### "Com a janela aberta também não envia" — e a janela tinha fechado 37 min antes (mesmo dia)

A segunda queixa do mesmo chamado. O cliente da O.S. 79 tinha escrito às
**09:59 da véspera** (`Messages.createdAt` 12:59 UTC); a primeira tentativa de
envio foi às **10:36**. Vinte e cinco horas — a janela estava fechada por 37
minutos, e nada na tela dizia isso: quem olha a conversa vê "ontem de manhã"
e conclui que está dentro.

O diálogo passou a escrever **quando o cliente falou por último**
(`quandoOClienteEscreveu`, em horário de Brasília — o servidor roda em UTC e a
hora crua faria 09:59 virar 12:59, piorando a conta), e o resultado leva
`ultimaEntrada`. Cliente que nunca escreveu diz isso, em vez de uma data
inventada.

**E há um bloqueio atrás deste, que é da conta e não do CRM.** As três
automações de status dessa O.S. (10:28) falharam com **131042** — a WABA da
Onteck está **sem forma de pagamento** no Gerenciador de Negócios. Conversa
iniciada pela empresa é cobrada, então **mesmo depois de a Meta aprovar o
`ordem_de_servico`, o template vai ser recusado** até o responsável configurar
o faturamento. Responder dentro das 24h continua funcionando sem isso. Ver a
memória `template-131042-sem-pagamento`.

3 testes a mais em `SendServiceOrderPdfService.spec.ts`.

### A O.S. do cliente à vista no atendimento (2026-09-18)

Pedido do Fabio, a partir de um print de outro CRM: **quando o lead tem O.S.,
mostrar no ticket**. Três coisas, e uma régua só:

| onde | o quê |
|---|---|
| card da lista de atendimentos | chip **O.S. 0042 · Em avaliação**, na cor do status, antes das etiquetas |
| faixa de filtros da lista | interruptor **Com O.S.**, vale em todas as abas |
| ao lado da conversa | painel **Contexto do atendimento**: número, situação, equipamento, entrada, previsão, orçamento, problema relatado, **Abrir O.S.** e **Enviar PDF** |

- Card: `ListTicketsService` pendura `ticket.serviceOrder` por
  `setDataValue`, vindo de `ServiceOrderServices/OsEmAndamentoPorContatoService`
  — uma consulta em LOTE pelos contatos da página, o mesmo caminho das
  etiquetas e da janela de 24h. É um RESUMO montado por inclusão: nada de
  `internalNotes` nem `devicePassword` viajando com 40 cards.
- Filtro: `comOs=true` em `GET /tickets`, subconsulta em `Op.and`
  (`"Ticket"."contactId" IN (SELECT "contactId" FROM "ServiceOrders" ...)`).
- Painel: `components/TicketServiceOrderPanel`, que busca por conta própria
  (`GET /service-orders?contactId=&emAndamento=true`) e escuta o socket
  `serviceOrder`. Mora DENTRO do `mainWrapper` do `Ticket`, ao lado da coluna
  da conversa — um irmão entre o Paper e o `ContactDrawer` seria puxado pelo
  `marginRight: -drawerWidth`. Some com a gaveta aberta (ela já lista as O.S.)
  e abaixo de `md`.

#### "Em andamento" tem UMA casa, e é o servidor

`STATUS_QUE_ENCERRAM = ["concluido", "reprovado"]` saiu de
`CriarOsPelaAutomacaoService` para `serviceOrderStatus.ts` (reexportada de
lá). `garantia` é em andamento: o aparelho voltou. O chip, o filtro, o painel
e a automação que recusa uma segunda O.S. leem a mesma constante; o frontend
**não** reescreve a lista — pergunta `emAndamento=true` e pronto. Duas listas
divergiriam no silêncio: o card mostrando uma O.S. que a automação considera
fechada.

#### O vínculo é o CONTATO, não o ticket

A O.S. do balcão nasce sem ticket (27 das 30 em 2026-09-10) e ganha o contato
no envio; a do menu da conversa nasce com os dois. Pelo contato os dois casos
aparecem — e o mesmo cliente com atendimento em duas conexões (Ritech) vê a
O.S. nos dois cards, porque ela é dele, não do número. Contato com mais de
uma em andamento fica com a **mais recente** e o "+N em andamento" ao lado.

#### O socket não traz o `serviceOrder`, e isso foi tratado

O ticket que chega por `company-<id>-ticket` vem do model cru. Card já
montado: o reducer MESCLA e o chip fica. Card NOVO na aba "Com O.S.": a lista
pergunta ao servidor antes de montar (`despachar`), senão entraria sem ter
como saber se pertence à aba. E quando uma O.S. muda
(`company-<id>-serviceOrder`), a lista reconsulta a O.S. em andamento do
contato — o registro do evento sozinho não responde "qual é a em andamento
AGORA?" (a que fechou pode não ser a única). Uma requisição por evento, só
onde o contato está montado; O.S. é coisa de dezenas por empresa.

Sem O.S., o painel não existe: a conversa fica com a largura inteira. Um
painel dizendo "nenhuma O.S." roubaria 264px de todo atendimento para dizer
nada.

#### A O.S. do balcão passou a nascer AMARRADA ao contato (mesmo dia)

Primeiro teste do Fabio: criou uma O.S. na Empresa 1 e ela não apareceu no
ticket. A O.S. 116 nasceu com `11915656962` e `contactId` nulo, com o contato
`5511915656962` existindo desde sempre — o modal só amarrava pelo seletor
(que ninguém usa com o cliente na frente), e a busca pelo telefone só rodava
na hora de ENVIAR (o 4º degrau do `ResolverDestinoDaOsService`).

`ContatoDaOsPeloTelefoneService`: `CreateServiceOrderService` e
`UpdateServiceOrderService` procuram o contato pelo telefone digitado
(`telefoneDaOs` + `FindContactByNumber`, tolerante ao 9º dígito) quando não há
contato. **Só acha, nunca cria** — criar num "Salvar" seria efeito que ninguém
pediu; quem cria é o envio, com uma pessoa clicando. Contato escolhido ou
herdado do atendimento nunca é trocado por um telefone corrigido; `contactId`
explícito no payload (inclusive nulo) vale como veio. Telefone sem DDD não é
procurado. Nunca lança.

`telefoneDaOs` saiu do resolvedor para `ServiceOrderServices/telefoneDaOs.ts`
(reexportada de lá): o resolvedor importa o `FindOrCreateTicketService`, que
arrasta meio sistema.

Medido no dia: **83 O.S. sem contato** na base, 69 com DDD, **28 cujo telefone
casa com um contato existente**. A 116 foi amarrada à mão e as outras **27**
por um `UPDATE` pela mesma régua (pedido do Fabio), com ensaio em `ROLLBACK`
antes e a tabela exportada para `/root/backups/os-sem-contato-antes-*.csv`.
Todas com **um** candidato só — nenhuma ambígua. Três casam por telefone com
nome diferente ("Ingrid Eduarda" → contato "Samara Eugenia", "Luis Fernando"
→ "Luzia da Silva Paz"): é o mesmo número, e é para ele que a O.S. seria
enviada de qualquer jeito. Sobram 55 sem contato: sem DDD ou sem cadastro.

10 testes em `__tests__/ContatoDaOsPeloTelefoneService.spec.ts` (6) e
`CreateServiceOrderService.vinculo.spec.ts` (4).

#### O filtro virou a fileira de pílulas do print

O interruptor "Com O.S." (e o "Só não lidos" da Equipe) viraram **Todas ·
Não lidas · Com O.S.**, na primeira linha da faixa de filtros — um estado só
(`recorte`), porque são excludentes. "Não lidas" só aparece na Equipe e volta
para "Todas" ao trocar de aba. Chaves `ticketsList.recorte.*` nos três
idiomas; `onlyUnread`/`onlyWithOs` saíram.

16 testes em `ServiceOrderServices/__tests__/OsEmAndamentoPorContatoService.spec.ts`
(6), `serviceOrderFilters.spec.ts` (4) e
`TicketServices/__tests__/ListTicketsService.comOs.spec.ts` (6) — o do filtro
olha a string que chega ao driver.

---

## Pausar uma empresa: a equipe dela perde o acesso ao CRM (2026-11-09)

Configurações › Empresas (super-admin): botão **Pausar / Reativar** em cada
linha, e o campo Status do cadastro virou **Ativa / Pausada (sem acesso)**. É
o `Companies.status`, que existia desde o atendechat e **nada lia**.

- Régua única em `helpers/empresaPausada.ts`. Pausada = `status === false`.
  **A Empresa 1 (administradora) nunca é pausada** — o servidor recusa e a tela
  não oferece; pausá-la trancaria do lado de fora quem reativa as outras.
- **Onde corta:** login (`AuthUserService`, DEPOIS da senha, para não confirmar
  e-mail), toda requisição autenticada (`isAuth`, agora async), a renovação do
  token (`RefreshTokenService`) e a conexão do socket. Resposta 403
  `ERR_COMPANY_PAUSED`; o frontend (`useAuth`) desloga com o motivo na tela.
- **Quem está com o painel aberto sai na hora:** `UpdateCompanyService` emite
  `company-<id>-paused` e desconecta os sockets da empresa.
- **O agente de IA também para** (pedido do Fabio, mesmo dia): a API externa
  por token (`tokenAuth`) responde 403 `ERR_COMPANY_PAUSED`, e nada vai ao
  agente — `DispatchOfficialIntegration` (oficial, Instagram, Messenger,
  Telegram), `DispatchUazapiIntegration` e `DispatchAutomationWebhook` saem
  calados. n8n e qualquer integração por token param junto.
- **O que continua:** os webhooks de ENTRADA (as mensagens dos clientes são
  gravadas normalmente, para nada se perder) e os jobs internos. O canal
  iaSolution tem agente próprio no Hub e não passa por estes despachos.
- A visita somente leitura do super-admin continua entrando na empresa pausada.
- `isAuth` guarda a situação por 30 s por empresa; pausar pelo painel esquece
  na hora. Só mudança feita direto no banco leva até 30 s.

## Excluir empresa estourava: FK sem índice (2026-10-14)

`DELETE /companies/:id` (só super) não concluía para a Thiago - Dtudo1pouco (id
45). Não era permissão nem rota: **`Messages.contactId` é FK com ON DELETE
CASCADE e não tinha índice**, então cada contato apagado varria a tabela inteira
de mensagens. Simulado em transação revertida: apagar os contatos passava de
100 s (e de 2 min no teste anterior); depois do índice, 0,17 s.

- Migration `20261014120000-messages-contactid-index`: `CREATE INDEX
  CONCURRENTLY` (fora de transação, sem travar a entrada de mensagens).
- `DeleteCompanyService` apaga em transação, em ordem explícita, em SQL: no
  banco as FKs de `Users`, `Contacts`, `Tickets`, `Messages`, `Whatsapps`,
  `Settings`, `Queues`, `TicketTraking`, `UserRatings`, `QueueIntegrations` são
  **SET NULL** (deixariam órfãos) e a de `Prompts` é **NO ACTION** (recusa o
  delete). O `destroy()` do Sequelize com `hooks: true` nas associações também
  apagava linha a linha.
- **Apagar as mensagens antes NÃO resolve**: a checagem da FK por contato roda
  mesmo sem linha para apagar. Só o índice resolve.
- Para medir sem apagar nada: `BEGIN; DELETE ...; ROLLBACK;` com `	iming`, e
  `statement_timeout` para não deixar a consulta presa em produção. Um laço de
  "tentar apagar todas as empresas" é pesado demais — foi cancelado.

## A assinatura saiu do CRM: sem vencimento, plano ou recorrência (2026-08-17)

Decisão do Fabio. Os três campos existiam no cadastro da empresa e **mandavam
em comportamento** — não eram rótulo:

| | O que fazia | O que vale agora |
|---|---|---|
| **Vencimento** | **recusava o login** ("Opss! Sua assinatura venceu"), aparecia na saudação da barra e alimentava o gerador de faturas | nada; quem não deve operar é desligado pelo `status` |
| **Recorrência** | cadastro, Signup e o botão que empurrava o vencimento | nada |
| **Plano** | teto de **usuários e conexões** (recusa no backend) e **escondia o menu**: Campanhas, Kanban, Integrações e API externa | nada; toda empresa vê tudo, sem teto |

**As colunas continuam no banco** (`Companies.dueDate`, `recurrence`,
`planId`), com o que já estava gravado, e as tabelas `Plans` e `Invoices`
seguem de pé — o histórico de faturas continua na tela do Financeiro. O que
acabou foi o **efeito**, não o dado: reverter é reativar código, não recuperar
informação perdida. Por isso não há migration.

Onde ficava o comportamento, e onde ele foi embora:

- `hooks/useAuth.js` — o `if (before === true)` que decidia quem entrava. Uma
  data passando sozinha, sem ninguém decidir nada, punha o cliente na rua.
  Saiu junto o `companyDueDate` do `localStorage` e o `cshow`, que era gravado
  ali e lido só pelo menu.
- `services/UserServices/CreateUserService` e
  `WhatsappService/CreateWhatsAppService` — liam `company.plan.users` e
  `company.plan.connections`. **Empresa sem plano passou a ser o normal**, e
  esse código quebraria com "cannot read property users of null" antes mesmo
  da validação. Não bastava parar de preencher o campo.
- `layout/MainListItems.js` — buscava `getPlanCompany` e escondia item de
  menu. Quem limita o que cada PESSOA vê continua sendo o perfil
  (admin × atendente).
- `pages/Prompts`, `pages/QueueIntegration`, `pages/MessagesAPI` — cada uma
  redirecionava para `/` se o plano não tivesse o recurso. Tinham de sair
  junto: com o item visível no menu e o guard de pé, o clique levaria a uma
  tela que expulsa o usuário.
- `queues.ts` — `handleInvoiceCreate()` **desligado**. Ele varria
  `Company.findAll()` **a cada 5 segundos** e inseria fatura para toda empresa
  a menos de 20 dias do vencimento: 17 mil varreduras por dia para quase
  sempre não fazer nada.

Duas consequências que valem saber antes de estranhar:

1. **Campanhas agora aparece para todos.** O interruptor "Campanhas" no
   cadastro da empresa grava o setting `campaignsEnabled`, mas quem escondia o
   menu era o plano — o setting já era decorativo antes disto (o `cshow` era
   escrito e nunca lido de verdade).
2. **A tela de Planos continua existindo** na Administração e ainda salva
   planos. Ela não produz mais efeito nenhum; ficou como cadastro órfão. Se
   incomodar, é remoção de rota e item de menu — não de dado.

### O checkout Efí que sobrou foi removido em 2026-08-25

O que morreu em 17/08 foi o **efeito** do vencimento. O caminho de **cobrança**
ficou de pé, herdado do atendechat, e era pior do que órfão: `POST
/subscription/webhook` respondia **200 a uma requisição anônima em produção**
(conferido antes de remover).

Ele não funcionava — `certs/` só tem o arquivo
`coloque_seus_certificado_aqui` e não há variável `GERENCIANET_*` no stack
file —, mas guardava dois defeitos que entrariam no ar **juntos** no dia em que
alguém largasse um certificado ali para "ativar pagamento":

1. **O preço vinha do cliente.** `createSubscription` lia `price` do
   `req.body` e criava a cobrança PIX com aquele valor: quem abrisse o DevTools
   pagava um centavo por um mês.
2. **O webhook não era idempotente.** Fazia `dueDate + 30 dias` a cada
   chamada, sem registrar o `txid` consumido — e gateway reenvia webhook por
   design, sempre que não recebe 200 a tempo.

Saíram `SubscriptionController`, `subScriptionRoutes`, `config/Gn.ts` e o
caminho de frontend que dependia deles: o botão PAGAR do Financeiro,
`SubscriptionModal`, `CheckoutPage` e a página `/subscription`. Remover a rota
e deixar o botão daria 404. O Financeiro ficou como **histórico de faturas**,
que é o que ele já era na prática.

Provado depois do deploy: `POST /subscription/webhook` agora responde **404**.

O SDK `gn-api-sdk-typescript` segue no `package.json`, sem uso — tirá-lo mexe
no `yarn.lock`, que tem modificação local antiga na VPS.

**Não traga cobrança de volta sem ler antes** o branch `carteira-asaas`: ele
tem uma carteira pré-paga completa (preço decidido no servidor, idempotência
por índice único, reconsulta na API do provedor antes de creditar, débito
condicional), com o schema já provado contra a produção. Ela não subiu porque
a decisão foi o cliente pagar o provedor de SMS direto — ver "A conta de SMS é
do cliente (BYOA)".

---

## Atribuir atendimento avisa quem recebeu (2026-08-21)

A ação **"Vincular Responsável"** da automação do Kanban passou a abrir o
atendimento de verdade, e quem recebe um atendimento — por automação **ou** por
transferência manual — vê uma faixa no canto do painel: *"Atendimento
atribuído a você"*, com o nome do contato e o botão **Abrir conversa**.

- Aviso: `services/TicketServices/NotificarAtribuicaoService.ts`, chamado pelo
  `UpdateTicketService`.
- Tela: `components/TicketAssignedAlert`, montado no `layout/index.js`.
- A ação: `services/KanbanAutomationServices/ExecuteAutomationActionsService.ts`.

### O `assign_user` fazia três coisas erradas de uma vez, e nenhuma dava erro

Ele era um `ticket.update({ userId })` cru:

1. **Não mexia no status.** O ticket continuava `pending` com o nome da pessoa
   pendurado, ou seja, ficava na aba **FixIA** e **não aparecia na Equipe**
   dela. Na prática ela era marcada, não chamada.
2. **Não disparava `ticket.assigned`**, o evento que **pausa o agente de IA** —
   então o robô seguia respondendo por cima de quem acabara de receber a
   conversa, que é exatamente o que atribuir deveria impedir.
3. **Não deixava marcador na linha do tempo**, e depois ninguém explicava por
   que aquele atendimento era de quem era.

É a mesma regra já escrita em cinco lugares deste arquivo: **passa pelo
`UpdateTicketService`, nunca por um `update` próprio.**

**Trocar isso não quebrou ninguém, e isso foi medido:** das **21 automações
ativas em produção, as 21 são `template`** — nenhuma empresa usava
`assign_user`. É por isso que a correção pôde mudar o comportamento em vez de
nascer atrás de mais um interruptor.

**Só promove `pending -> open`.** Atendimento já aberto troca de dono e mais
nada, e **`closed` NÃO é reaberto**: automação de coluna ressuscitando
atendimento encerrado é surpresa cara, e quem quer retomar reabre na tela.

### O `update` do socket não era aviso

O `UpdateTicketService` já emitia `action: "update"` para a sala `user-<id>` do
novo dono, e é isso que faz o card aparecer na aba Equipe. Só que aparecer numa
lista não é ser avisada: quem está com outra conversa aberta não olha a coluna
da esquerda, e a notificação do CRM (`NotificationsPopOver`) escuta
`appMessage` — ela só dispara na **próxima mensagem do cliente**. O
atendimento chegava calado e ficava parado até alguém topar com ele.

### Detalhes que não são preferência

- **O aviso mora no `UpdateTicketService`, não em quem chama.** Atribuir tem
  dois caminhos (transferência manual e automação); duas implementações
  divergiriam justamente no silêncio — um caminho avisaria e o outro não, sem
  nada na tela dizendo por quê.
- **Nunca avisa quem fez a ação.** Aceitar o próprio atendimento também atribui
  o ticket a alguém; um popup ali seria o sistema anunciando o clique que a
  pessoa acabou de dar. A comparação é `actionUserId === ticket.userId`.
- **Evento próprio (`company-<id>-ticketAssigned`), não um campo a mais no
  `ticket`.** Quatro telas escutam `company-<id>-ticket` e reagem a `action`;
  este sai só para a sala `user-<id>` do destinatário.
- **Faixa, não diálogo.** Quem recebe um atendimento quase sempre está no meio
  de outra conversa; um modal no centro obrigaria a fechar antes de terminar a
  frase que estava digitando, e dois seguidos empilhariam. A faixa tem **fila**
  (dois atendimentos em segundos não se sobrescrevem) e **não fecha no clique
  fora** — voltar a digitar apagaria o aviso.
- **A notificação do sistema só sai com a aba em SEGUNDO PLANO.** Com a aba
  visível a faixa já está na frente da pessoa, e as duas juntas seriam dois
  avisos para a mesma coisa.
- **Som é cortesia**: navegador que bloqueia autoplay não pode derrubar o
  aviso, então o `play()` vai dentro de `try`.
- **NUNCA lança.** Roda no fim de transferir, aceitar e arrastar card: um erro
  ao AVISAR não pode desfazer a atribuição que já aconteceu.
- **A linha do tempo não credita quem não fez nada.** A automação abre o
  atendimento em nome de quem recebeu, e aí `ticket.user` é essa pessoa — sem
  tratar, a conversa escreveria *"Karine aceitou o atendimento"* num aceite em
  que a Karine não fez nada. Com `actionOrigin: "system"`, o marcador escreve
  **"Atendimento atribuído automaticamente a Karine"**. Quem clicou tem `via`
  nulo e continua sendo creditado.

### Dois níveis de ajuste, e os dois nascem LIGADOS

| Onde | Chave | Alcance |
|---|---|---|
| Configurações › Opções › **ATRIBUIÇÃO DE ATENDIMENTO** | `Settings.assignmentAlert` | a empresa inteira |
| Caixa na própria ação da automação | `notify` na ação | aquela automação |

**Ausente = ligado nos dois.** O popup só existe para quem RECEBEU o
atendimento, então o padrão útil é avisar; e as automações salvas antes desta
caixa existir não têm o campo — silenciá-las seria mudar o comportamento delas
sem ninguém pedir. Só o `"disabled"` explícito desliga.

O **responsável já era selecionável** no `AutomationBuilderModal` desde sempre
("Vincular Responsável" → lista de usuários da empresa). Não há nome cravado em
lugar nenhum do código.

### O caso que motivou (Richardson - Ritech, empresa 21)

Duas conexões e dois agentes: **Varejo (33)** → `richardson-ritech-varejo` e
**Atacado (34)** → `richardson-ritech`. Quando o cliente procura o produto da
outra ponta, os dois agentes mandavam o **número da outra loja**:

> *"…temos um número exclusivo pra quem quer comprar aparelhos: 55 62 4108-1100"*

O caminho para trocar isso por uma pessoa é: coluna nova no Kanban →
automação `on_enter` com **Vincular Responsável = Karine** (usuária 54) → o
agente chama `mover_funil` para aquela coluna em vez de mandar o número.

**A ressalva que vale antes de prometer isso ao cliente:** nesta empresa a
equipe quase não usa o painel. Medido em 2026-08-21, nas mensagens enviadas da
empresa 21 — **56.120 pelo celular** (eco da Coexistência), 90 pelo agente de
IA e **67 digitadas no CRM**. Chamar alguém *dentro do CRM* só resolve se essa
pessoa olhar o painel; é a mesma armadilha já anotada na Tupã.

### Provado em produção, e como testar de novo

Verificado em 2026-08-21 na Ritech: o Carlos viu a faixa na tela. O disparo
foi pela **API externa**, sem se passar por nenhum usuário —
`POST /api/kanban/move` com o token da CONEXÃO e `{ticketId, tagId}` move o
card, a automação `on_enter` roda, e o popup sai para a sala do responsável.

Use o contato **"⚪️ Cliente Teste"** (empresa 21, ticket 41343, encerrado
desde fevereiro e sem dono): nenhum cliente real é tocado.

**O agente de IA se pausa e marca o contato com a etiqueta "IA Pausada"** — ela
aparece um segundo depois, porque o `ticket.assigned` manda o robô sair de
cena. Em produção é o comportamento certo; num TESTE ele fica pausado até
alguém encerrar ou devolver o atendimento. O desfazer é mandar o mesmo evento
que o CRM mandaria:

```bash
curl -X POST "<url do AutomationWebhooks da empresa>" -H 'Content-Type: application/json' \
  -d '{"event":"ticket.closed","number":"<telefone>","ticketId":<id>,"companyId":<id>}'
# responde: {"acao":"retomar","pausado":false} — e o agente tira a etiqueta sozinho
```

Se um contato REAL "parar de receber resposta do agente" logo depois de uma
transferência, é isto — e a saída é finalizar ou devolver o atendimento.

**Duas coisas que não são código e derrubam o teste:** o responsável escolhido
na automação precisa estar com o painel ABERTO (o aviso é ao vivo, não fica
guardado — `Users.online` responde isso), e a aba dele precisa ter o código do
deploy em que o popup entrou.

21 testes em `TicketServices/__tests__/NotificarAtribuicaoService.spec.ts` (8),
`KanbanAutomationServices/__tests__/ExecuteAutomationActionsService.assignUser.spec.ts`
(8) e `TicketServices/__tests__/UpdateTicketService.aviso.spec.ts` (5).

---

## Avisar no painel sem atribuir o card (2026-08-31)

Ação **"Avisar no painel (popup)"** nas automações do Kanban: o card entra na
coluna e as pessoas **escolhidas na automação** veem a faixa de aviso, com o
nome do contato e o botão "Abrir conversa". Ligável e desligável coluna a
coluna, no mesmo modal onde as automações já são montadas.

- Serviço: `services/TicketServices/AvisarNoPainelService.ts`.
- Ação: `case "notify"` do `ExecuteAutomationActionsService`.
- Evento: `company-<id>-ticketNotice`, na sala `user-<id>` de cada escolhido.
- Tela: `components/TicketAssignedAlert` (o terceiro tipo de aviso) e
  `components/AutomationBuilderModal` (o formulário).

### O popup só existia de CARONA na atribuição

Era essa a dor. Para ter o aviso era preciso usar **"Vincular Responsável"**, e
atribuir faz três coisas além de avisar: troca o dono, joga o card na aba
**Equipe** daquela pessoa e dispara `ticket.assigned`, que **PAUSA o agente de
IA**. Quem só queria ser avisado pagava por três efeitos que não pediu.

O caso que motivou, medido na Ritech (empresa 21) em 2026-08-31:

| coluna | ação salva | o que acontecia |
|---|---|---|
| Aparelhos (250) | `assign_user` com `userId: 55` | atribuía à Evillyn **e** avisava |
| **Varejo (216)** | `assign_user` **sem `userId`** | **nada** — nem atribuía, nem avisava |

A automação da Varejo estava montada pela metade e o card entrava calado. O
`case "assign_user"` é `if (a.userId)` — sem id, ele não faz nada e não loga,
que é exatamente o silêncio que esta ação veio quebrar.

### São TRÊS avisos agora, e a fila é uma só

| evento | tipo | quem recebe |
|---|---|---|
| `ticketAssigned` | `atribuicao` | quem RECEBEU o atendimento |
| `ticketSupport` | `suporte` | a empresa inteira |
| **`ticketNotice`** | **`coluna`** | **quem a automação escolheu** |

O terceiro entra no mesmo `TicketAssignedAlert` em vez de ganhar componente
próprio: dois componentes, cada um com a própria faixa, empilhariam duas caixas
na mesma tela e a segunda taparia a primeira. A fila já existia para isso.

**O título saiu para `tituloDoAviso`, uma implementação só.** Ele é escrito em
dois lugares — a faixa e a notificação do sistema — e com três tipos os dois
ternários encadeados divergiriam no primeiro tipo novo: a faixa diria uma coisa
e a notificação do Windows outra, para o mesmo acontecimento.

### Por que os destinatários são ESCOLHIDOS, e não "todo mundo"

Decisão do Fabio em 2026-08-31. O aviso de Suporte é para a empresa inteira
porque ali ninguém é dono ainda — é a definição da fila de handoff. Aqui a
coluna tem um responsável de fato (na Ritech, quem cuida de varejo), e a
empresa tem **10 usuários**: avisar todos viraria ruído para quem não trata
aquela coluna, e ruído que aparece toda vez é ruído que se aprende a ignorar.

### O `companyId` entra na BUSCA dos usuários

**O payload leva o NOME DO CONTATO.** Um id de outra empresa colado na
automação mandaria o nome do cliente de um assinante para a tela de outro — sem
erro, sem tela que mostre, sem ninguém para notar. A conferência é a mesma
régua do `closeReasonId` e do `contactId` da cobrança: o `companyId` vai no
`where` da consulta, nunca num `if` depois dela. Tem teste com esse nome.

Pelo mesmo motivo o `emit` é **um por destinatário**, na sala `user-<id>`.
Mandar para `company-<id>-mainchannel` e filtrar na tela entregaria o nome do
contato ao navegador de quem não é destinatário: **a tela esconde, a rede não.**

### Detalhes que não são preferência

- **Não tem interruptor por empresa**, ao contrário dos outros dois avisos.
  Aqueles nascem LIGADOS e o interruptor existe para desligar o que veio de
  graça; este só existe se alguém montou a ação — já é opt-in. Um
  `assignmentAlert` desligado silenciando isto apagaria uma configuração
  explícita, e "ATRIBUIÇÃO DE ATENDIMENTO" não descreve um aviso de coluna.
- **Ninguém é avisado do clique que acabou de dar.** `actionUserId` passou a
  atravessar `RunEnterAutomationsService` → `ExecuteAutomationActionsService`,
  vindo do `KanbanAutomationController.trigger` (arrastar o card) e do
  `SetTicketStageService` (mover pela tela do ticket). Onde não há pessoa — a
  API externa que o agente de IA chama (`MoveKanbanCardService`) e as
  automações por tempo — ele chega **nulo** e não há o que filtrar. O filtro
  final é na tela, e deixou de ser exclusivo do aviso de Suporte.
- **O nome da coluna vem de um `include`, não de `auto.name`.** O texto padrão
  é "Card entrou em Varejo"; usar o nome da automação daria certo nesta base
  por **coincidência** — em todas as empresas a automação se chama como a
  coluna —, e erraria no primeiro cliente que as nomeasse diferente.
- **O texto da automação vence o padrão**, e é isso que o torna útil: quem
  escreve ali quis instruir ("Cliente de varejo, responder em 5 min"), não
  repetir o nome da coluna. Texto em branco vira `null` no payload, nunca
  string vazia — `""` passaria pelo `||` da tela e deixaria o título vazio.
- **Lista vazia é WARN, não silêncio.** É o defeito que a Varejo já teve: ação
  montada pela metade, nada acontecendo, nenhum rastro de por quê.
- **NUNCA lança.** Roda no meio da fila de ações, entre mandar template e mover
  card: um erro ao AVISAR não pode desfazer o que já aconteceu nem derrubar a
  ação seguinte. Tem teste que põe a ação seguinte depois de uma falha.
- **`userIds` é a lista; `userId` sozinho é aceito na leitura**, porque é o
  formato que a mão escreve ao copiar a ação de atribuir ao lado. A tela sempre
  grava a lista.
- **Não há whitelist de tipos de ação no backend** — o campo `actions` é JSON
  puro. Por isso a ação nova não precisou de migration nem de mudança na
  gravação.

### O que ele NÃO faz

Não atribui, não muda status, não move o card de aba e **não pausa o agente de
IA** — para isso continua existindo "Vincular Responsável". E quem estiver com
o painel fechado na hora não vê nada: o aviso é ao vivo, não fica guardado
(`Users.online` responde quem estava lá). É a mesma ressalva do popup de
atribuição, e ela pesa mais na Ritech, onde a equipe quase não usa o painel —
56.120 respostas pelo celular contra 67 digitadas no CRM.

17 testes em `TicketServices/__tests__/AvisarNoPainelService.spec.ts` (11) e
`KanbanAutomationServices/__tests__/ExecuteAutomationActionsService.notify.spec.ts`
(6), incluindo o que falha se a ação voltar a atribuir o card.

**Os dois specs antigos de `ExecuteAutomationActionsService` passaram a mockar
o `AvisarNoPainelService`** pelo mesmo motivo que já mockavam os outros: ele
fala com o socket, e o socket puxa a configuração de JWT, que não existe no
ambiente de teste. Sem o mock a suíte não **carrega** — não é um teste que
falha, é o arquivo que não abre.

## Criar a O.S. ao entrar na coluna (2026-09-11)

Ação **"Criar ordem de serviço"** nas automações do Kanban (Configurações da
Coluna › Automações). O card entra na coluna — Agendado, Aparelho na loja — e
a O.S. nasce amarrada ao atendimento e ao contato, sem ninguém abrir o modal.
Pedido do Fabio: *"quando o cliente for para a coluna agendado, criar uma O.S.
automaticamente"*.

- Serviço: `ServiceOrderServices/CriarOsPelaAutomacaoService.ts`; a ação é o
  `case "create_service_order"` do `ExecuteAutomationActionsService`.
- Campos da ação: situação inicial (`aberto` por padrão) e o problema
  relatado (texto livre).

### Uma O.S. em andamento por atendimento, e o motivo fica na execução

Arrastar o card para fora e de volta — ou o mesmo lead passando duas vezes
pela coluna — abriria duas O.S. para o mesmo conserto, e a segunda apareceria
no balcão como serviço que ninguém pediu. Havendo O.S. daquele atendimento
que ainda não terminou (`concluido`/`reprovado` são os únicos que encerram),
**não cria outra**, e a gaveta de execuções mostra *"já tem a O.S. nº 3 em
andamento"*. Registrada como falha, pela régua já escrita: ação que não fez
nada não é sucesso, senão a pessoa procura a segunda O.S. que nunca existiu.

O.S. já encerrada **não** trava: o ticket é um por contato por conexão e só
reabre, então o cliente que volta meses depois com outro aparelho está no
mesmo atendimento — e isso é um conserto novo.

### A ficha do cliente preenche o que a conversa já disse

| campo da O.S. | de onde vem |
|---|---|
| cliente e telefone | o contato do atendimento |
| `reportedIssue` | o texto da ação; em branco, a ficha **"Interesse"** |
| `model` | a ficha **"Aparelho/modelo"** |
| `address` | a ficha **"Endereço"** |

É a segunda memória que o agente de IA e a equipe dividem
(`ContactAgentFields`): "iPhone 11" e "trocar a tela" já estão lá quando o
agente agenda. Sem ler dali, a O.S. nasceria só com nome e telefone e alguém
digitaria de novo. Os nomes são os `CAMPOS_SUGERIDOS`; empresa que renomeou
a ficha simplesmente não preenche esses três — a O.S. nasce do mesmo jeito.

### Detalhes que não são preferência

- **NUNCA lança.** Roda entre mandar template e mover card: falhar ao abrir a
  O.S. não pode desfazer a troca de coluna nem derrubar a ação seguinte.
- **Não mexe no atendimento** — nem status, nem dono, nem agente de IA. Para
  isso existem as ações vizinhas.
- **O histórico da O.S. diz quem abriu**: `CreateServiceOrderService` ganhou
  `openedByName`, gravado como *"Automação «Agendado»"* onde iria o nome da
  pessoa. Sem isso a primeira linha ficaria em branco.
- **Criar não avisa o cliente.** Os avisos de O.S. só disparam na ALTERAÇÃO
  de status (regra de 2026-07-27); nascer já em `avaliacao` não manda
  mensagem. O modal escreve isso embaixo do campo.
- **Situação fora da lista cai em `aberto`**, nunca em erro: uma ação salva
  com um valor velho não pode parar de abrir O.S. em silêncio.
- **O `companyId` entra na busca da O.S. em andamento**: um `ticketId` solto
  não pode enxergar a O.S. de outra empresa e concluir que "já existe".
- **`body` é aceito no lugar de `reportedIssue`** — é o campo que a mão
  escreve copiando a ação vizinha.

**Os seis specs de `ExecuteAutomationActionsService` passaram a mockar o
serviço novo** pelo motivo de sempre: o import arrasta `config/auth`, que
lança sem `JWT_SECRET`, e sem o mock a suíte não carrega.

15 testes em `ServiceOrderServices/__tests__/CriarOsPelaAutomacaoService.spec.ts`
(10) e `KanbanAutomationServices/__tests__/ExecuteAutomationActionsService.serviceOrder.spec.ts` (5).

## Criar a O.S. ao agendar — o interruptor (2026-09-18)

Configurações › Opções › **ORDEM DE SERVIÇO › Criar a O.S. ao agendar**
(`Settings.serviceOrderOnSchedule`, `enabled`/`disabled`, **nasce
desligado**). Ligado, o agendamento abre a O.S. sozinho. Pedido do Fabio.

- Régua pura em `helpers/agendamentoDoCard.ts`; quem cria é
  `ServiceOrderServices/CriarOsAoAgendarService`, que **passa pelo
  `CriarOsPelaAutomacaoService`** — o mesmo da ação de coluna. Vem de lá a
  trava de uma O.S. em andamento por atendimento e o preenchimento pela ficha
  (aparelho, endereço, interesse). Empresa que já tem a ação "Criar ordem de
  serviço" na coluna Agendado não ganha duas.
- **"Agendou" são os DOIS sinais do relatório** (`ReportService/agendamento`):
  o campo **"Data de agendamento"** (escrito pelo agente por
  `/api/kanban/custom-fields`, ou pelo painel) e a entrada na coluna
  **"Agendado"**. Os ganchos estão em `SetTicketCustomFieldsService`, no
  `upsert` do `TicketCustomFieldController` e no
  `SetTicketKanbanColumnService` (só quando o card MUDOU de coluna). Uma
  régua própria divergiria da do relatório: "o relatório conta e a O.S. não
  nasceu".
- **A data agendada vira a previsão de entrega** (`deliveryForecast`) quando
  dá para ler — ISO ou `dd/mm/aaaa [hh:mm]`. O que não der para ler fica
  nulo, nunca a data de hoje. O histórico da O.S. diz "Automação «Agendamento»".
- Nasce desligado porque ligado por padrão abriria O.S. em toda empresa em que
  o agente agenda — a IBTECH agenda dezenas por semana sem usar O.S.
- Nunca lança: roda dentro da gravação do campo e do arrastar do card.
- **Quatro specs passaram a mockar o serviço** (`SetKanbanValueService`,
  `SetTicketKanbanColumnService.*`, `MoveKanbanCardService`): o import
  arrasta `config/auth`, que lança sem `JWT_SECRET`.

12 testes em `helpers/__tests__/agendamentoDoCard.spec.ts` (5) e
`ServiceOrderServices/__tests__/CriarOsAoAgendarService.spec.ts` (5), mais
os que já existiam.

### A O.S. automática lê tipo, marca, modelo e problema relatado (2026-09-18, mesmo dia)

`ServiceOrderServices/camposDaOsPelaFicha.ts`: o mapeamento nome → campo da
O.S., usado pelo `CriarOsPelaAutomacaoService` (a ação de coluna E o
interruptor de agendamento passam por ele). Duas fontes, nesta ordem: a
**ficha do cliente** (`ContactAgentFields`, por contato) e os **campos do
card** (`TicketCustomFields`, por atendimento). Cada campo aceita vários
nomes, do preferido ao vago:

| campo da O.S. | nomes aceitos |
|---|---|
| `equipmentType` | Tipo de equipamento › Tipo de aparelho › Equipamento › Tipo |
| `brand` | Marca |
| `model` | Modelo › Aparelho/modelo › Aparelho › Produto |
| `reportedIssue` | (texto da ação) › Problema relatado › Problema › Defeito › Interesse › Serviço |
| `address` | Endereço |

**Quem grava os quatro é o AGENTE, nos campos do CARD** (decisão do Fabio no
mesmo dia: "o agente não está preenchendo a ficha"). No repositório
`agente-atendimento-whatsapp`, `extrairDadosDoEquipamento` (`lib/classificar.ts`)
lê da conversa tipo, marca, modelo e o problema nas palavras do cliente — só
o que foi DITO, temperatura 0 — e `montarCamposCrm` os manda **no mesmo POST**
de `/api/kanban/custom-fields` que leva a "Data de agendamento". O mesmo POST
não é detalhe: o CRM abre a O.S. no instante em que a data é gravada, lendo
os campos do card, e um segundo POST chegaria tarde. Os nomes padrão do
agente (`CAMPOS_CRM_PADRAO`) são os aliases daqui; mudar um lado sem o outro
faz a O.S. nascer sem aquele campo, calada.

Medido antes de escrever: não existia "Marca", "Tipo de equipamento" nem
"Problema relatado" em lugar nenhum da base — a ficha tem "Aparelho/modelo"
(28) e "Interesse" (37), o card tem "Serviço" (75) e "Resumo da conversa"
(5.828). Os quatro nomes também entraram nos `CAMPOS_SUGERIDOS` da ficha,
para a empresa que preferir que a EQUIPE os mantenha por contato.

**O agente MOVE o card antes de gravar os campos**, e a O.S. nasce nesse
movimento — vazia, um segundo antes de os campos chegarem (O.S. 127 da MM
IMPORTS, 16:31:49 contra 16:31:50). Por isso o `CriarOsAoAgendarService`
chama o serviço com `completarExistente: true`: havendo O.S. em andamento, ele
**preenche o que estiver em branco** (tipo, marca, modelo, problema, endereço,
previsão) a partir da ficha e do card — nunca por cima do que uma pessoa
digitou — e avisa a tela. A ação de coluna do Kanban continua sem completar,
como era. Funciona em qualquer ordem de chegada.

**A data do agente vem como `"sexta, 11/07 às 14:00"`** (ou `"quinta, 18/09
de manhã"` na loja que agenda por período) — `dataAgendada` lê esse rótulo:
tira o dia da semana, aceita `dd/mm` sem ano (o ano é o mais próximo no
futuro) e não inventa hora para "de manhã".

O "Resumo da conversa" do card **não** entra como problema relatado de
propósito: é anotação para a equipe, e o `reportedIssue` vai impresso no PDF
que o cliente recebe.

4 testes em `__tests__/camposDaOsPelaFicha.spec.ts` e 1 a mais no
`CriarOsPelaAutomacaoService.spec.ts`.

## Finalizar o atendimento ao entrar na coluna (2026-09-15)

Ação **"Finalizar atendimento"** nas automações do Kanban, com o **motivo da
finalização** escolhido na própria ação (a mesma lista do modal de Finalizar,
que alimenta o relatório de motivos) e uma observação opcional. Pedido do
Fabio: a coluna "Fechado" encerrando o ticket sozinha.

- `case "close_ticket"` do `ExecuteAutomationActionsService`; campos da ação:
  `closeReasonId` e `closeNote`.

### Passa pelo `UpdateTicketService`, e é isso que faz o resto acontecer

Um `ticket.update({ status: "closed" })` cru fecharia o status e mais nada. Pelo
serviço, a finalização é a mesma do botão: grava o motivo (vínculo + nome
copiado + observação), manda a mensagem de encerramento e a avaliação que a
CONEXÃO tiver configuradas, tira o card da coluna Suporte, carimba a linha do
tempo e despacha **`ticket.closed` — que RETOMA o agente de IA**. Sem isso o
robô ficaria pausado naquele contato para sempre, o defeito que o fechamento
por inatividade já teve.

### A exigência de motivo é da tela, não do servidor

`actionUserId` vai nulo (ninguém clicou), e é por isso que o
`ResolverMotivoDeFinalizacaoService` **não exige** motivo neste caminho — a
exigência é para pessoa. Quem faz valer o interruptor da empresa é o
`AutomationBuilderModal`: com `required` vindo de `GET /ticket-close-reasons`,
o Salvar recusa a ação sem motivo e a opção "Sem motivo" nem aparece. Sem
isso, a empresa que obriga motivo no botão teria a coluna mais usada
finalizando sem motivo nenhum.

### Detalhes que não são preferência

- **`actionOrigin: "system"`** — a linha do tempo escreve "Atendimento
  encerrado automaticamente" em vez de creditar alguém.
- **Já finalizado não é tocado**, e a execução diz isso (`ok: false`, "já
  estava finalizado") — mesma régua da O.S. em andamento: ação que não fez
  nada não conta como "rodou".
- **O retorno do `UpdateTicketService` é CONFERIDO**: ele engole o próprio erro
  e devolve `undefined`, e sem conferir um atendimento que continuou aberto
  contaria como finalizado.
- **Com a avaliação ligada na conexão o status ainda não muda** — o serviço
  manda a pergunta e retorna; o ticket fecha quando a nota chega. É sucesso,
  com o motivo explicando a espera na gaveta de execuções.
- **Motivo apagado ou desativado depois de salvo** vira falha com frase
  legível ("edite a automação"), não a chave `ERR_CLOSE_REASON_*`.
- **O card continua na coluna.** Só a etiqueta de Suporte sai, como em todo
  fechamento. O Kanban mostra fechados (5.502 na IBTECH); nada some do quadro.
- Cliente que escreve de novo reabre em `pending` pelo webhook, como sempre;
  se o card ainda estiver na coluna, a automação só roda de novo quando ele
  SAIR e VOLTAR.

7 testes em
`KanbanAutomationServices/__tests__/ExecuteAutomationActionsService.closeTicket.spec.ts`.

## Distribuir os leads novos por percentual (2026-09-03)

O atendimento **nasce com dono**, na proporção que o admin configurou. Régua em
Configurações › Opções › **DISTRIBUIÇÃO AUTOMÁTICA**: uma linha por atendente,
com o peso e o percentual que ele representa ao lado.

- Regra pura: `helpers/distribuicaoPorPeso.ts`.
- Núcleo: `services/TicketDistributionServices/DistribuirAtendimentoService.ts`.
- Cadastro: `ListarDistribuicaoService`, `SalvarDistribuicaoService`.
- Rotas `GET|PUT /ticket-distribution` e `POST /ticket-distribution/reset`, **só admin**.
- Tela: `components/Settings/DistribuicaoAutomatica.js`.
- Tabela `TicketDistributionRules`; a bandeira `naoPausarAgente` no `UpdateTicketService`.

### O gancho é o `nasceuAgora`, e ele já existia

Os cinco webhooks de entrada (`official`, `hub`, `iasolution`, `instagram`,
`uazapi`) já recebiam a bandeira do `FindOrCreateTicketService` para marcar o
lead orgânico. É o mesmo ponto e a mesma razão: isto acontece **uma vez**, na
primeira mensagem. Rodando em toda mensagem, cada uma das centenas de milhares
que chegam pagaria a leitura dos interruptores para descobrir que o ticket já
tem dono.

**Roda DEPOIS da origem e da etiqueta orgânica**, de propósito: ele atribui e
emite socket, então o card só aparece com dono quando já está classificado.

**Conversa REABERTA não é redistribuída.** O `FindOrCreateTicketService` limpa
o `userId` de quem volta de `closed`, mas ele não nasceu: quem escreve de novo
depois de meses não é um lead novo para efeito de rateio, e redistribuir
tiraria a conversa de quem já a conhecia. Mesma régua do lead orgânico.

### Determinístico, e não sorteado — a proporção vale a CADA passo

O reflexo é sortear com pesos, e ele erra onde dói. Medido em 2026-09-03, as
empresas abrem de **12 a 66 atendimentos novos por dia**:

| | |
|---|---|
| Igor - IBTECH | 65,7/dia |
| Richardson - Ritech | 29,3/dia |
| Maycon - Loja Conectados | 25,9/dia |
| Bruno - Referência Cell | 12,1/dia |

Num 50/30/20 aleatório, um dia de 10 leads sai 7/2/1 com frequência alta — e é
o dia que a equipe vê. Quem está de fora não tem como saber que a régua está
correta: parece defeito, e a reclamação é diária.

`escolherProximo` usa o **menor custo marginal**: ganha quem minimiza
`(recebidos + 1) / peso`. É o método D'Hondt, o mesmo da distribuição
proporcional de cadeiras. Com 50/30/20 os dez primeiros saem **exatamente
5/3/2**, e o mesmo vale para qualquer prefixo — há teste que percorre de 1 a 60
e exige que ninguém fique um lead inteiro à frente da própria cota.

Os empates são resolvidos (menos recebidos, depois menor `userId`), e por isso
o resultado é reproduzível: sem uma ordem total, duas chamadas com o mesmo
estado devolveriam pessoas diferentes conforme a ordem em que o banco entregou
as linhas, e o teste que prova a sequência não seria escrevível.

### Pausar o agente de IA é ESCOLHA da empresa, e o padrão é não pausar

Esta é a decisão cara. Todo caminho que dá dono a um atendimento despacha
`ticket.accepted` (se ele virou `open`) ou `ticket.assigned` (se já era
aberto), e os dois mandam o agente **pausar naquele contato**. Isso é certo
quando uma PESSOA aceitou — é o handoff. Aqui não há pessoa: o rateio atribui
na primeira mensagem, antes de qualquer humano entrar.

Em 14 das 16 empresas com agente é o robô que atende primeiro. Ligado por
padrão, isto silenciaria a IA em **todo lead novo** já no dia do deploy, e o
sintoma seria a operação inteira parando de responder.

`naoPausarAgente` no `UpdateTicketService` suprime **só o webhook** — a linha
do tempo, o socket, o popup de atribuição e a saída da coluna Suporte
continuam, porque o atendimento MUDOU e esconder isso da tela seria um segundo
defeito. Mesma forma do `paraFilaDeSuporte`, que já suprime o `ticket.returned`
pelo motivo espelhado.

### Os três ajustes, todos no lado conservador

| chave (`Settings`) | ausente | o que muda |
|---|---|---|
| `distribuicaoAutomatica` | **desligado** | liga o rateio |
| `distribuicaoPausaAgente` | **desligado** | se atribuir pausa o agente de IA |
| `distribuicaoStatus` | **`pending`** | em que aba o atendimento nasce |

`pending` deixa o card na **FixIA** com o nome de quem vai pegar — ele continua
na fila de todos, e ninguém precisa olhar a aba de outra pessoa para saber que
existe. `open` manda direto para a **Equipe** do atendente, e o preço é a aba
Equipe mostrar a cada um só o que é dele: um lead que a pessoa não olhar fica
invisível para o resto.

> **No Painel Ao vivo, `pending` é decidido ANTES do dono.** O card distribuído
> em `pending` aparece na coluna **Pendentes**, não na do atendente. Não é
> defeito: um atendimento em espera é da fila, e inverter faria o pendente com
> nome sumir dela.

### Não há `profile` na régua, e isso foi medido

O reflexo é rular por `profile = 'user'`. Em 2026-09-03, de 31 empresas ativas
**só 4 têm alguém com esse perfil** — o padrão do model é `admin`, e quase todo
atendente da base está gravado assim. Filtrar por perfil deixaria o rateio
vazio em 27 empresas, sem nada dizendo por quê. Quem escolhe é o admin.

### Os contadores são zerados quando a COMPOSIÇÃO muda

`assignedCount` é o que mantém a proporção entre uma gravação e outra. Zerar
sempre que alguém aperta Salvar puniria quem abriu a tela e saiu sem mudar
nada; não zerar nunca abre o buraco oposto e pior: **quem entra numa régua
velha tem contador zero contra as centenas dos veteranos, e recebe TODOS os
leads até alcançá-los** — dias de fila desviada para uma pessoa só, que é
exatamente como um rateio quebrado se parece.

`composicaoMudou` compara o conjunto de pessoas, os pesos e o estado ativo;
ordem não conta. O botão **Zerar contagem** existe para o caso legítimo em que
a composição não mudou e o admin quer recomeçar (alguém voltou de férias) — sem
ele a única forma seria mexer num peso e desfazer, que funciona por acidente e
ninguém descobre sozinho.

### Detalhes que não são preferência

- **O contador de não lidas é RESTAURADO.** O `UpdateTicketService` começa por
  `SetTicketMessagesAsRead`, que zera `unreadMessages` — honesto no botão
  Aceitar, apertado por quem acabou de ler a conversa, e desonesto aqui: a
  mensagem do cliente chegou há milissegundos. Sem restaurar, o rateio apagaria
  o badge de "escreveu e ninguém respondeu" em **todo lead novo**, justamente o
  sinal pelo qual a fila é trabalhada. Restaura o valor EXATO, com `silent` para
  não recarimbar o `updatedAt`. É a mesma correção que o
  `DespausarAgenteInativoService` já documenta.
- **A trava é do BANCO, e serializa por empresa.** `FOR UPDATE` sobre as linhas
  da empresa: duas mensagens no mesmo instante leriam os mesmos contadores e
  escolheriam a mesma pessoa, e leads chegam em rajada. `ORDER BY id` no lock
  não é enfeite — sem ordem fixa, duas transações travam uma na outra.
- **O contador sobe ANTES de o atendimento ser atribuído.** A ordem inversa é
  tentadora (só contar o que deu certo) e é o lado errado do erro: contar a mais
  faz uma pessoa pular a vez, um lead que a régua corrige sozinha na rodada
  seguinte; contar depois e falhar no meio faria a MESMA pessoa ser escolhida de
  novo, e de novo, concentrando a fila em quem justamente não conseguiu receber.
- **Credita ao SISTEMA na linha do tempo** (`actionOrigin: "system"`). Sem isso
  a conversa escreveria "Fulano aceitou o atendimento" — e o Fulano não clicou
  em nada, foi escalado. A tela já sabe escrever os dois casos: "Atendimento
  atribuído automaticamente a Fulano" e "Atendimento atribuído a Fulano".
- **NUNCA lança.** Roda no webhook depois de a mensagem já estar gravada: um
  erro ao ESCOLHER um dono não pode custar o recebimento. O preço de falhar é um
  atendimento sem dono, que é o comportamento de antes disto existir.
- **CONFERE o retorno do `UpdateTicketService`.** Ele engole o próprio erro e
  devolve `undefined`; sem conferir, um atendimento que não mudou seria contado
  como distribuído — foi assim que um script relatou "3 movidos, 0 falhas" com
  os três parados.
- **Régua vazia com o interruptor ligado deixa RASTRO** (WARN). Sair calado
  reproduziria o defeito da automação "Vincular Responsável" da Ritech, montada
  sem usuário: o card entrava na coluna, nada acontecia, e não havia como
  descobrir por quê.
- **Lista com gente e ninguém ativo é RECUSADA na gravação.** Ela é
  indistinguível de régua vazia para o sorteio, mas na tela PARECE configurada —
  as linhas estão lá, com os pesos. Lista vazia continua valendo: é assim que se
  desliga o rateio sem mexer no interruptor.
- **`weight` é relativo, não porcentagem.** Porcentagem obriga a somar 100 na
  tela, e a soma que não fecha vira um estado inválido que alguém salva sem
  perceber — a mesma armadilha da roleta premiada. O percentual é calculado no
  SERVIDOR e mostrado ao lado de cada linha, porque "peso 5" não responde a
  pergunta que o admin está fazendo.
- **`userId` é CASCADE, nunca SET NULL.** Uma linha de rateio sem dono não
  descreve mais nada, e um `userId` nulo sorteado atribuiria o atendimento a
  ninguém — calado, porque o `UpdateTicketService` aceita nulo como "sem dono".
- **A lista é gravada INTEIRA, numa transação, validada ANTES de apagar.** Um
  peso digitado errado na terceira linha não pode deixar a empresa sem régua
  nenhuma — e régua vazia com o interruptor ligado não distribui nada e não diz
  por quê. Mesma decisão do `AutomationWebhooks` e da régua de cobrança.
- **Todos os erros de validação voltam de uma vez**, senão a pessoa salva quatro
  vezes para achar os quatro.
- **O `companyId` entra na BUSCA dos usuários**, não numa checagem depois: sem
  isso um id solto poria no rateio alguém de outro cliente do CRM, e essa pessoa
  passaria a receber os atendimentos desta empresa com o nome do contato junto.
- **Só admin, inclusive para LER.** A régua diz quanto do movimento cai em cada
  pessoa — informação de gestão, da mesma classe do Dashboard, dos Relatórios e
  do Painel Ao vivo. E quem pudesse gravar mudaria a própria fatia.

### O que ele NÃO faz

- **Não olha se a pessoa está online.** `Users.online` existe, mas fora do
  expediente ninguém está — e o filtro faria a fila da noite inteira nascer sem
  dono, que é o oposto do pedido. Se um dia for preciso, o lugar é
  `escolherProximo`, filtrando antes de calcular.
- **Não redistribui o que já existe.** A régua vale para o que nasce daqui em
  diante; a fila acumulada continua onde está.
- **Não equilibra por CARGA.** Ele conta quantos cada um recebeu, não quantos
  cada um tem em aberto. Quem acumula atendimento sem fechar continua recebendo
  a fatia dele.

53 testes em `helpers/__tests__/distribuicaoPorPeso.spec.ts` (23),
`TicketDistributionServices/__tests__/DistribuirAtendimentoService.spec.ts` (16)
e `SalvarDistribuicaoService.spec.ts` (14).

Schema provado contra a produção em transação revertida antes do deploy: as
linhas gravadas com usuários reais da Ritech, a mesma pessoa duas vezes recusada
pelo índice, o índice escopado por empresa (o mesmo `userId` em outra empresa
passa), o usuário apagado levando as linhas de rateio junto (CASCADE), e a
consulta do sorteio usando o índice `ticket_distribution_company_active`.


## Pausar o agente de IA arrastando o card (2026-08-31)

Ações **"Pausar o agente de IA"** e **"Retomar o agente de IA"** nas automações
do Kanban. O card entra na coluna e o robô se cala (ou volta) **naquele
contato** — sem trocar o dono do atendimento, sem mudar status, sem mover de
aba.

- Serviço: `services/TicketServices/ControlarAgenteDeIaService.ts`.
- Ações: `case "agent_pause"` / `"agent_resume"` do `ExecuteAutomationActionsService`.
- Derivação do endereço: `helpers/urlDoAgente.ts`.
- Tela: as duas entradas no `AutomationBuilderModal`.

> **Corrigido duas vezes no mesmo dia.** A primeira versão chamava o agente
> DIRETO em `/pausar`; a segunda tentou o evento legado de coluna. O que vale é
> a seção **"O caminho é o EVENTO, com nome próprio"**, logo abaixo — o resto
> desta seção descreve a mecânica que continua igual (a ação no Kanban, por
> conexão, best-effort), mas **a entrega mudou**.

### O caminho é o EVENTO, com nome próprio (2026-08-31)

Decisão do Fabio, em duas correções seguidas: *"para pausar deve ser enviado um
webhook para o agente de IA, igual é feito com o botão aceitar"* e, depois,
*"deixar as ações e usar o pausar por elas, ao invés de usar no painel do
agente"*.

Ou seja: **a configuração fica na ação do Kanban; a entrega vai pelo canal de
evento.**

#### O que o canal de evento traz que a chamada direta não trazia

| | `/pausar` (direto) | `/evento` (este) |
|---|---|---|
| etiqueta **"IA Pausada"** no contato | não | **sim** |
| fila de retentativa se o agente estiver fora | não | **sim** |
| auditoria "por que o lead X não pausou?" | não | **sim**, 40 eventos |
| ao RETOMAR, leva ao bot o que o atendente escreveu | não | **sim** |

A última é a que mais pesa, e o caso está escrito no repositório do agente:
**Wellington/carlos, 13/08** — o atendente mandou o orçamento (12x 82,83 /
R$ 899 à vista) às 13:27, o card foi para "Orçamento Enviado" às 13:28:31 e o
bot **reassumiu a negociação sem saber que preço tinha sido dado**. A fala do
atendente só existe no CRM; é o caminho de evento que a importa para o histórico
do agente antes de soltá-lo.

#### `agent.pause` tem nome próprio, e isso não é preciosismo

Daria para pausar mandando `ticket.assigned`, que o agente **já** mapeia — sem
tocar no repositório dele. Seria uma mentira cara: o `/evento` grava CADA evento
num registro de auditoria, e é nele que se olha para responder "por que o lead X
não pausou?". Um `ticket.assigned` que nunca foi uma atribuição envenena
justamente a ferramenta de diagnóstico.

Os outros eventos são **fatos** ("alguém assumiu", "encerrou") de que a pausa é
consequência. Estes dois são a **intenção**, dita por quem montou a automação.

#### As duas mudanças no repositório do agente

`agente-atendimento-whatsapp`, e as duas são pequenas:

1. **`lib/crm.ts`, `acaoPorEvento`**: `agent.pause` → pausar, `agent.resume` →
   retomar. Sem isto o evento é **ignorado em silêncio** — evento fora da lista
   dele não faz nada, e o sintoma seria uma coluna que não pausa sem erro em
   lugar nenhum.
2. **`app/api/crm/[clienteId]/evento/route.ts`**: a coluna passa a ser lida do
   payload SEMPRE, e não só no evento legado. Ela não serve só para *decidir*:
   quando a ação já vem decidida, é o nome da coluna que faz `motivoPausa` virar
   `"crm-coluna"` e que dispara a importação da fala do atendente na retomada.

**A LISTA de colunas do painel do agente (`crm-pausa-colunas`) continua valendo
só para o CRM legado.** Consultá-la aqui daria duas configurações para a mesma
coisa — foi por isso que o caminho "configura no painel do agente" foi
descartado.

> **Deploy é em DOIS lugares.** O CRM na VPS e o agente na Vercel (push no
> `main` do repo dele). Subir só o CRM faz a ação virar um evento que ninguém
> escuta — e, de novo, **sem erro nenhum**.

#### O payload, e por que cada campo está ali

```json
{ "event": "agent.pause", "numero": "5511987654321",
  "toStep": "Pausar IA", "ticketId": 42, "uuid": "…", "companyId": 21 }
```

- **`numero`, como STRING.** O `/evento` resolve o telefone em três degraus —
  payload, cache, e por fim `GET /ticket?uuid` na API do CRM. O terceiro é o
  único que depende da rede, e é o do incidente de **31/07** (Claudio/iC Store):
  a chamada bateu num 502, o evento morreu, o lead nunca travou e o follow-up
  cutucou três vezes por cima do atendente. O comentário no agente dizia *"caso
  o CRM passe a mandar — hoje não manda"*. Agora manda.

  O agente procura recursivamente uma chave que case com
  `/(phone|telefone|numero|celular|whats|msisdn|number|mobile)/i` cujo valor seja
  **string** com 8+ dígitos. `ticketId` é número e não entra. Há teste que roda a
  MESMA busca sobre o payload, e outro que afirma que **nenhum outro campo** casa
  com a régua — um segundo campo casando entregaria o valor errado, porque a
  busca fica com o primeiro.
- **`toStep`** é o nome que o agente já lê para a coluna.
- **`uuid`** alimenta o cache de tickets do agente e a auditoria.

#### Detalhes que não são preferência

- **Por CONEXÃO**, via `DispatchAutomationWebhook`: os webhooks daquela conexão
  mais os globais. A Ritech tem duas conexões e dois agentes.
- **Sem webhook naquela conexão, a ação avisa alto.** O
  `DispatchAutomationWebhook` sai calado quando não há destino; aqui isso viraria
  "o card se moveu e o robô continua respondendo" sem rastro. Por isso a lista é
  conferida antes.
- **De passagem, o segredo saiu do log do disparo.** O
  `DispatchAutomationWebhook` logava a URL inteira, e o `?secret=` aparecia em
  texto puro em produção — dava para lê-lo num `docker service logs`. Agora
  passa por `ocultarSegredo`; host e caminho continuam lá, que é o que responde
  "qual destino falhou?".
- **`derivarUrlsDoAgente` foi removido**: ele servia à chamada direta e ficou sem
  leitor. `derivarUrlDoAgente` fica, porque a ficha o usa.

25 testes no CRM — 12 em `TicketServices/__tests__/ControlarAgenteDeIaService.spec.ts`,
8 em `helpers/__tests__/urlDoAgente.spec.ts` e 5 em
`KanbanAutomationServices/__tests__/ExecuteAutomationActionsService.agente.spec.ts`
— e 2 no agente, em `tests/unit.test.ts`.

### O que a primeira versão fazia, e por que fica registrado

Ela chamava `POST …/api/crm/<cliente>/pausar` direto, derivando o endereço do
webhook de eventos (`helpers/urlDoAgente`, que continua servindo à ficha). O
achado que a destravou vale de qualquer jeito: **o endpoint já existia**, e o
comentário no topo dele dizia com todas as letras *"O botão do CRM dispara um
webhook pra …"* — botão que nunca tinha sido construído.

As subseções que a descreviam saíram daqui em vez de ficarem como "leia com
ressalva". Uma delas afirmava que **a etiqueta "IA Pausada" não é aplicada** —
verdade para o caminho direto, e o oposto do que vale hoje. Documentação que
contradiz o código custa mais do que documentação que falta.

Para calibrar o tamanho do que essa etiqueta representa: ela está em 18
empresas — Heisentech 440 cards, Referência Cell 439, Jacell 348, AlexCell 282,
IBTECH 282, Ritech 215.

### O que este caminho NÃO faz

- **Não é um botão na conversa.** Foi a alternativa avaliada e descartada em
  2026-08-31: o mesmo endpoint serve, e o dia em que alguém quiser o botão, o
  serviço já está pronto — falta só a rota e o item de menu.
- **Não desliga o agente da empresa inteira.** Esse ON/OFF existe, mas no painel
  do próprio agente (`ativo`, em `lib/types.ts`) — não há rota do CRM para ele, e
  ligá-lo daqui exigiria mexer no repositório do agente e um deploy na Vercel.
- **Não sobrevive ao `ticket.returned`** — *a menos que a coluna trave.* Se o
  atendimento for devolvido para a fila (inclusive pelo job das 3 h,
  `DespausarAgenteInativoService`), o agente **retoma**, porque é isso que
  aquele evento quer dizer.

  > Desde 2026-09-04 há como fazer a pausa durar: marcar a coluna com
  > **`Tags.manterAgentePausado`** fecha as três portas de retomada enquanto o
  > card estiver lá. Ver a seção logo abaixo.

## Ligar o follow-up do agente pela automação (2026-10-30)

Ação **"Iniciar follow-up do agente de IA"** (`agent_followup`) nas automações
do Kanban. O card entra na coluna (ou outro gatilho dispara) e o agente da
conexão daquele atendimento tira a pausa do contato e agenda a 1ª cutucada da
cadência de follow-up. Pedido do Fabio.

- CRM: `case "agent_followup"` do `ExecuteAutomationActionsService` →
  `ControlarAgenteDeIaService` com `acao: "followup"` → evento
  **`agent.followup`**, pelo mesmo canal (`DispatchAutomationWebhook`, por
  conexão) e com o mesmo payload (`numero`, `toStep`, `ticketId`, `uuid`) do
  pausar/retomar. Aceita também pela API de configuração de funil.
- Agente (`agente-atendimento-whatsapp`, commit `fca3813`):
  `app/api/crm/[clienteId]/evento/route.ts` trata `agent.followup` pelo MESMO
  `ativarFollowupPorColuna` (`lib/followup-coluna.ts`) que o CRM antigo ligava
  pelo evento de coluna (Smart Pro, 22/10). A ordem já vem decidida: a lista
  `colunasQueAtivam` do painel do agente não é consultada.

### O CRM só dá a ordem; a cadência é do agente

Etapas, intervalos, textos, templates fora da janela e o que acontece quando o
cliente responde (`transferirSeResponder`) são da aba **Follow-up do painel do
agente**. **Follow-up desligado lá = a ordem é ignorada**, e o motivo fica no
log de eventos do agente (`ignorado: follow-up desligado no cliente`), não no
CRM: para o CRM o evento saiu. Sem webhook de agente na conexão, a gaveta de
execuções mostra a falha, como no pausar.

### Detalhes que não são preferência

- **Vale para atendimento ACEITO**, ao contrário do "Retomar" (que é recusado
  em `open` desde o caso IBTECH 216721). É o caso de uso: o vendedor larga numa
  coluna o lead que sumiu e o agente assume as cutucadas.
- **`agent.followup` entra em `EVENTOS_QUE_RETOMAM_O_AGENTE`**: ligar o
  follow-up tira a pausa, então a coluna marcada "Manter o agente de IA pausado"
  segura também esta ordem.
- **A cutucada marca o eco SEMPRE ao mover o card** (`moverAoCutucar`, em
  `app/api/jobs/followup/route.ts` do agente). Antes marcava só quando a coluna
  de cutucar estava em `colunasQueAtivam`; no CRM novo quem liga é a automação
  da coluna, que aquela lista não enxerga, e a movida da cutucada voltaria como
  `agent.followup` e religaria a cadência. Ainda há o teto de 2 religações por
  lead enquanto ele não responde (`MAX_ATIVACOES`).
- **O preço da trava de eco**: uma ordem de follow-up que chegue até 10–20 min
  depois de uma cutucada daquele contato é ignorada ("eco da movida feita pela
  cutucada do agente"). Nesse caso a cadência já está rodando.
- **Deploy em DOIS lugares, agente primeiro.** Só o CRM no ar faz a ação virar
  um evento que o agente não reconhece e ignora sem erro.

Testes: `agent_followup` em `ExecuteAutomationActionsService.agente.spec.ts`;
o despacho com atendimento aceito em `ControlarAgenteDeIaService.spec.ts`; a
lista de eventos em `AgenteTravadoPelaColunaService.spec.ts`. **Ainda não foi
provado com card real** (no ar desde 30/10, CRM `5a9e57f`).

## A coluna que mantém o agente pausado (2026-09-04)

Interruptor **"Manter o agente de IA pausado nesta coluna"** em Configurações
da Coluna › Configurações Gerais, no Kanban. Enquanto o card estiver ali,
**nada despausa o agente**; só SAIR da coluna o solta.

- Coluna: `Tags.manterAgentePausado` (BOOLEAN, nasce `false`).
- Régua e saída: `services/TicketServices/AgenteTravadoPelaColunaService.ts`.
- A guarda: dentro do `DispatchAutomationWebhook`.
- Tela: `components/ColumnConfigModal`, aba Configurações Gerais.

### São TRÊS portas de retomada, e elas não tinham como ser fechadas

Aceitar um atendimento PAUSA o agente naquele contato. Retomam:

| porta | quem dispara |
|---|---|
| `ticket.returned` | devolver para a fila — inclusive o job das 3 h |
| `ticket.closed` | finalizar o atendimento |
| `agent.resume` | a ação "Retomar o agente de IA" de uma automação |

Não havia como fechá-las para um lead específico. Um card em "Negociação" ou
"Financeiro" — etapas em que quem fala é gente — voltava a ter o robô
respondendo assim que alguém encerrasse o atendimento, ou depois de três horas
paradas.

A única coluna que já tinha isso era a **Suporte**, cravada pelo NOME dentro do
`paraFilaDeSuporte`. Isto é a mesma ideia virada em configuração, coluna a
coluna.

### A guarda mora no `DispatchAutomationWebhook`, e isso é o desenho

Os três eventos saem por lá — é o gargalo único de tudo que fala com o agente.
Conferindo ali, nenhum caminho escapa, **inclusive os que ainda não existem**:
um evento de retomada novo nasce coberto. Espalhada pelos três chamadores, a
régua divergiria — um respeitaria a trava e o outro não, e o sintoma seria "às
vezes o robô volta sozinho".

Ela devolve `{ despachado, bloqueadoPelaColuna }`, e o segundo campo não é
enfeite: a gaveta de execuções precisa distinguir **"não havia agente
configurado"** de **"a coluna segura o agente"**. São diagnósticos opostos — um
pede que alguém cadastre o webhook, o outro é a configuração funcionando como
foi pedida —, e quem abre a gaveta está atrás de "por que o robô não voltou?".

**Os eventos que PAUSAM continuam passando.** Numa coluna cuja regra é "fique
pausado", pausar é o comportamento desejado; bloqueá-los deixaria o agente
falando justamente ali.

### Só SAIR da coluna solta o robô

A saída é o gatilho, e é ela que impede a trava de virar armadilha: sem uma
porta de saída, um card esquecido numa coluna dessas ficaria com a IA muda para
sempre e ninguém ligaria o sintoma à coluna.

`retomarAgenteAoSairDaColuna` é chamada pelos **dois** caminhos que tiram o card
de uma coluna — a troca (`SetTicketKanbanColumnService`, por onde passam o
arrastar, a API externa e a ação `move_column`) e a saída do funil
(`SetTicketStageService` com `tagId` nulo, o único que não passa pelo primeiro).

- **DEPOIS de o vínculo novo estar gravado**, e a ordem é o ponto: o
  `agent.resume` passa pela mesma guarda, que consulta a coluna ATUAL do card.
  Disparado antes, ele veria a coluna travada e **engoliria a própria
  retomada**. Tem teste que afirma a ordem.
- **Travada → travada não solta nada.** Duas etapas humanas em sequência;
  soltar no meio poria o robô a responder entre "Negociação" e "Financeiro".
- **O nome da coluna de DESTINO vai como `toStep`.** É por ele que o agente
  reconhece o motivo da pausa e importa a fala do atendente antes de voltar a
  falar — sem isso o robô reassume a negociação sem saber que preço foi dado (o
  caso Wellington/carlos, 13/08).

### O job de despausa PULA esses atendimentos

Não bastava deixar o `ticket.returned` ser engolido na frente: devolver mexe no
atendimento de verdade — o status vai para `pending` e o dono some. O card
cairia na FixIA **sem gente e sem robô**, órfão dos dois lados, que é pior do
que o problema que aquele job existe para resolver.

A consulta é em LOTE, como a de `MAX(createdAt)` que ele já faz: são até 200
candidatos por rodada, de dez em dez minutos.

**Falhar ao conferir ADIA a rodada inteira** — o inverso do "na dúvida siga" do
resto do sistema, e de propósito: seguir aqui significa acordar o robô numa
fila humana, e adiar custa dez minutos. O preço dos dois erros não é o mesmo.

### Detalhes que não são preferência

- **`agenteTravadoPelaColuna` responde NÃO na dúvida.** Ela roda no caminho de
  eventos, que é best-effort. Respondendo "travado" numa falha de banco, uma
  instabilidade engoliria um `ticket.closed` e o contato ficaria pausado sem
  ninguém ter configurado nada — o defeito mais difícil de diagnosticar que
  esta função poderia produzir. É a régua oposta à do job, e cada uma erra para
  o lado barato do seu caminho.
- **`retomarAgenteAoSairDaColuna` NUNCA rejeita**, e a garantia mora nela, não
  em quem chama. Os dois chamadores a disparam sem `await` — falar com o agente
  não pode segurar o arrastar do card —, e no Node uma promessa flutuante que
  rejeita **derruba o processo**. Deixar o `catch` para cada chamador é a
  obrigação que o terceiro esquece; foi o teste que pegou isto.
- **O `include` da consulta é `required: true`.** Sem ele o JOIN vira LEFT e a
  consulta devolve TODOS os tickets — ou seja, o sistema inteiro travado de uma
  vez, calado. Tem teste com esse nome.
- **O id volta do driver como string às vezes**, e o `Set` é montado com
  `Number(...)`: um conjunto de strings não casaria com o `has(9)` de quem
  pergunta, e a trava simplesmente não valeria.
- **A coluna NÃO é regravada quando o campo não vem no corpo** (`undefined` não
  mexe). A tela de Etiquetas e o seletor de etapa salvam pela mesma rota e não
  conhecem este campo: sem a guarda, editar o nome ou a cor destravaria a
  coluna em silêncio.
- **A conversão é por lista de valores verdadeiros, não `Boolean(...)`**:
  `Boolean("false")` é `true`, e um cliente que mandasse a string travaria a
  coluna justamente ao tentar destravá-la.
- **O modal recebe a tag INTEIRA** (`{ ...tag }`), e não `{id, name, color}`
  escolhidos a dedo. Enquanto foi assim, qualquer configuração nova da coluna
  nasceria desligada no modal — e o Salvar a gravaria desligada, desfazendo o
  que alguém tinha ligado.
- **Coluna nova nasce destravada, e a duplicada também.** Herdar a trava numa
  cópia seria o tipo de efeito que ninguém procura ao clicar em "duplicar".
- **Não marque a coluna Suporte.** Ela já tem a trava própria na ENTRADA
  (`paraFilaDeSuporte`), e o `RemoverEtiquetaDeSuporteService` tira a etiqueta
  dela ao aceitar, devolver e finalizar — ou seja, o card sairia da coluna por
  um caminho que não passa pela retomada, e o agente ficaria pausado sem coluna
  nenhuma para alguém arrastar e destravar.

### O que ela NÃO faz

**Não pausa o agente** — só impede que ele seja retomado. Um lead que chegue à
coluna com o agente ainda ativo continua sendo respondido por ele. Quem pausa é
a ação **"Pausar o agente de IA"** da aba Automações, na mesma coluna; duas
configurações para a mesma coisa é o que este projeto evita em toda parte.

A expectativa natural é a errada, e por isso a tela **escreve isso embaixo do
interruptor** em vez de deixar a descoberta para o primeiro chamado.

32 testes novos: 15 em
`TicketServices/__tests__/AgenteTravadoPelaColunaService.spec.ts`, 5 em
`SetTicketKanbanColumnService.travaDoAgente.spec.ts`, 9 acrescentados ao
`DispatchAutomationWebhook.spec.ts` e 3 ao
`DespausarAgenteInativoService.spec.ts`.

Schema provado contra a produção em transação revertida antes do deploy
(2026-09-04): a coluna criada como `boolean NOT NULL DEFAULT false`, as **189**
colunas de Kanban da base nascendo destravadas, e a consulta do serviço
devolvendo **os 68 cards da coluna travada e nenhum dos 71 da livre** — as duas
são da mesma empresa e do mesmo quadro (Ritech: "Proposta enviada" contra
"Fechado"). O escopo por empresa deu **0** e a coluna não sobreviveu ao
`ROLLBACK`.

**O mesmo ensaio mediu o preço do `required: false`**: com `LEFT JOIN` a
consulta devolve **148** — todos os cards das duas colunas —, ou seja, o quadro
inteiro travado de uma vez e calado. É por isso que existe teste afirmando o
`required: true`.

Custo: **3,0 ms** com `TicketTags` inteira em memória (17.887 linhas). São dois
`Seq Scan` naquela tabela, que não tem índice em `ticketId` — irrelevante neste
tamanho, e vale saber antes de estranhar o plano.

### Reaberto pelo cliente com o agente calado vai para o SUPORTE (2026-11-10)

A trava tinha um buraco do outro lado: o cliente escreve num atendimento
**fechado**, o `FindOrCreateTicketService` reabre em `pending` sem dono — a aba
**FixIA** — e o agente, pausado, não responde. Ninguém via. RC Tech (empresa
52), 5511999524042: card em "Orçamento enviado" (automação pausa o agente,
02/11), finalizado em 06/11, o cliente mandou 9 mensagens em 22 h sem resposta.
No dia, 16 leads da RC Tech estavam assim.

`SuporteAoReabrirComAgenteCaladoService`, chamado na reabertura: se o ticket
tem a etiqueta **"IA Pausada"** (o agente a tira quando é retomado; ficou = não
vai falar) ou qualquer coluna/etiqueta com `manterAgentePausado`, ele vai pelo
`EnviarParaSuporteService` (etiqueta, linha do tempo, aviso no painel,
automações "ao entrar").

- **Só mensagem recebida** (`unreadMessages ≠ 0`): avisos da loja (O.S.,
  cobrança, template, campanha) reabrem com 0 e ficam de fora.
- **Não solta o agente**: a pausa foi decisão de alguém; o Suporte só garante
  que uma pessoa veja.
- **Nunca lança, e na dúvida não manda**: está no caminho de toda mensagem
  recebida.

Testes: `SuporteAoReabrirComAgenteCaladoService.spec.ts` (9) e
`FindOrCreateTicketService.agenteCalado.spec.ts` (4).



## Ligar para o lead: o número vai para o celular pelo ntfy (2026-09-02)

Um ícone de telefone no card do Kanban e o item **"Enviar número para o
celular"** no menu ⋮ do atendimento. O número do lead chega como notificação no
celular de quem está inscrito no tópico da empresa, e um toque abre o discador.

- Regras puras: `helpers/avisoDeLigacao.ts` (o que é telefone, e o payload).
- Fala com o ntfy: `NtfyServices/NtfyIntegrationService.publicar`.
- A ação: `NtfyServices/EnviarNumeroParaNtfyService` →
  `POST /tickets/:ticketId/ntfy`.
- Configuração: `GET|PUT|DELETE /ntfy/integration`, `.../test`, `.../topic`.
- Tabela `NtfyIntegrations`; tela em Configurações › Opções › **LIGAR PELO
  CELULAR (ntfy)**.

### Um tópico por EMPRESA, e a empresa inteira recebe

Decisão do Fabio. A alternativa era um tópico por usuário — o número cairia só
no celular de quem clicou —, e foi descartada porque exige que cada atendente
configure o dele antes de o botão servir para alguma coisa.

**O preço é real e vale saber antes de reclamar dele:** todo mundo inscrito
recebe todo clique. Numa equipe grande isso vira ruído, e ruído que aparece
sempre se aprende a ignorar. Se um dia incomodar, o caminho é uma coluna
`userId` nullable na mesma tabela (nula = o tópico da empresa), não uma segunda
tabela.

### No ntfy.sh público, o nome do tópico É a senha

Quem souber o tópico assina e passa a ler **todo número que a loja despachar** —
e número de cliente é dado pessoal. É a razão de três decisões:

1. A tela **gera um tópico aleatório** (128 bits, prefixo `crm-`) em vez de
   deixar alguém digitar "destaquese", que se adivinha na primeira tentativa.
2. O tópico **não sai por API para quem não é admin**, junto com o token —
   `paraTela(integracao, comSegredos)`. É a mesma régua que tirou a URL do
   webhook de automação de `GET /settings`, onde qualquer atendente a via.
3. A tela **avisa em laranja** quando o servidor é o público, em vez de deixar
   o risco implícito.

O `serverUrl` é coluna justamente para isso: trocar por um ntfy próprio é
mudar um campo, sem uma linha de código alterada.

### O corpo da notificação é SÓ o número, e é isso que faz o recurso servir

O pedido foi "copiar o número e fazer uma ligação". Um toque longo na
notificação copia o **corpo inteiro**: com "Carlos Silva — +55 11 …" ali, o que
vai para a área de transferência é uma frase, e a pessoa tem de editar o texto
dentro do discador — exatamente o trabalho que o botão veio tirar.

Então o nome vai no **título** e o corpo é o número e mais nada. Conferido
contra o ntfy real: `GET /<topico>/raw` devolve exatamente o corpo, e devolveu
`+55 11 91565-6962`.

**Três caminhos para a mesma ligação, de propósito:** o `Click` (tocar na
notificação) e o botão **Ligar** abrem o discador por `tel:`; o corpo cobre o
aparelho em que nenhum dos dois funciona. Prometer só o `tel:` seria apostar
num comportamento de app que não controlamos.

### O `tel:` quase ficou de fora, e o teste é que pegou

A primeira versão montava `click` e a ação com o número em E.164 **sem o
esquema** (`+5511…` em vez de `tel:+5511…`). Sem ele aquilo não é URL, e tocar
na notificação não faz nada — sem erro em lugar nenhum, porque o ntfy aceita a
string do mesmo jeito.

Foi com `tel:` que o formato foi validado contra o servidor real, e é isso que
o teste afirma. O ntfy aceita esquema não-http tanto no `Click` quanto na
`Actions` — conferido, não deduzido.

### 15 dígitos é o que separa telefone de identificador

`Contact.number` nem sempre é telefone: no canal Instagram ele guarda o
**IGSID, de 17 dígitos**. O mesmo dado já enganou o envio de SMS e o público da
Meta ("um hash que não casa com ninguém"), mas ali o estrago é silencioso.
Aqui seria visível: a notificação chega, a pessoa aperta ligar, e o discador
abre com algo que não existe.

E.164 cabe em 15 dígitos, então a régua não é um palpite. O piso é 8 (fixo
brasileiro sem DDD). Grupo também é recusado — o "número" é um jid.

### Este aviso LANÇA, ao contrário de todos os outros do sistema

O registrador da linha do tempo, o webhook de automação, o popup de atribuição:
todos são best-effort e engolem o próprio erro, porque rodam no meio de outra
coisa e um erro ao AVISAR não pode desfazer o que aconteceu.

Aqui é o contrário — **o aviso é a ação**. Alguém apertou um botão para receber
um número no celular e vai ficar olhando o aparelho. Engolir a falha faria a
pessoa esperar uma notificação que nunca vem e concluir que o telefone está com
problema. O motivo volta e a tela o escreve: sem configuração, desligada, sem
contato, número não discável, grupo, ou a recusa do servidor **com o detalhe**
(token, URL e limite de uso pedem ações diferentes).

As frases moram no controller, não no serviço — mesmo arranjo do
`motivoDaFalhaNoEnvio`: a régua não sabe português, e assim continua testável
sem depender de texto.

### Detalhes que não são preferência

- **O `companyId` entra na BUSCA do ticket**, nunca numa conferência depois:
  sem ele, um id solto mandaria o telefone do cliente de outra empresa do CRM
  para o celular desta.
- **O número NÃO vai para o log.** É dado pessoal, e o log do container é lido
  por quem tem acesso à VPS, fica em disco e não expira. O log diz qual ticket;
  quem precisa do número tem o CRM.
- **"Testar" manda uma notificação de VERDADE.** Diferente do SMS, onde o teste
  consulta saldo e não gasta nada, aqui não há nada barato para consultar — e o
  que a pessoa precisa saber não é se a credencial vale, é **se o celular dela
  apita**.
- **No Kanban é ÍCONE, não um terceiro botão com rótulo.** O código já
  registrava que duas ações cheias lado a lado competem entre si; uma terceira
  com texto faria a mais usada ("Conversar") encolher. Com `Tooltip` e
  `aria-label`, como o resto do sistema.
- **O clique do ícone para no botão** (`stopPropagation`): o card inteiro é
  clicável, e sem isso abrir o discador viria junto com abrir os detalhes.
- **Sem estado de "carregando" no card.** Ele é montado às centenas; um estado
  por card redesenharia o quadro a cada clique, e a chamada é de milissegundos.
- **No menu ⋮ vale em QUALQUER situação**, inclusive no atendimento encerrado —
  mesma régua do exportar PDF e do cobrar: o número do cliente continua sendo o
  dele depois de fechado, e ligar para retorno ou pós-venda é caso comum.
- **A permissão decide o FETCH, não só o que se desenha.** O `Can` gateia a
  renderização mas os hooks rodam de qualquer jeito, e a rota é de admin — sem
  a guarda, todo atendente que abrisse Configurações levaria um 403 vindo de um
  cartão que ele nem vê. A régua sai do `check` exportado pelo `Can`, nunca de
  um `profile === "admin"` escrito ali.
- **Token em branco mantém o guardado**, mesma regra da chave do SMS: sem isso,
  trocar só o tópico exigiria pedir o token de novo.
- **Barra no fim da URL é removida.** `https://ntfy.sh//topico` é outro tópico
  para o ntfy, e o sintoma seria "configurei e não chega nada", com tudo
  parecendo certo na tela.
- **`Content-Type: text/plain; charset=utf-8`**: o nome vai no título e tem
  acento. Sem o charset, servidor e app podem ler como latin1.

### O que ele NÃO faz

- **Não liga.** Ele leva o número até o celular; discar é o toque de quem
  recebeu. Ligar de dentro do CRM seria telefonia (SIP/WebRTC), outro assunto.
- **Não sabe se alguém recebeu.** O ntfy publica no tópico; quem não estiver
  inscrito não recebe, e o servidor não distingue os dois casos para nós.
- **Não registra o clique.** Não há tabela de "quem pediu para ligar em quem" —
  se um dia isso for pedido, o lugar é `TicketEvents`, que já é a linha do
  tempo do atendimento.

23 testes em `helpers/__tests__/avisoDeLigacao.spec.ts` (14) e
`NtfyServices/__tests__/EnviarNumeroParaNtfyService.spec.ts` (9).

O formato foi provado contra o ntfy.sh real antes de escrever o código: um
`POST` com `Title`, `Click: tel:` e duas `Actions` foi aceito, e o `/json` do
tópico devolveu tudo já quebrado em `{action, label, url}`.

---

## Ligar pelo CRM: Digital Vox, conta da loja (2026-09-29)

Botão **Ligar agora** no card do Kanban (ícone ao lado do ntfy), nos detalhes
do card e no menu ⋮ do atendimento. O provedor toca primeiro o **ramal ou
celular do atendente** (`Users.voipPhone`) e, quando ele atende, chama o
cliente. Decisões do Fabio: **conta da loja** (BYOA, como o SMS), gravação
**sem cópia no disco** (o disco é o teto da VPS), e o atendente cadastra
**ramal OU celular** ("aceitar os dois").

Nasceu com a Directcall e, no mesmo dia, virou **Digital Vox** — NextBilling
sobre Asterisk. A Directcall saiu inteira. A documentação são três PDFs que a
Digital Vox mandou (click2call, CDR, gravações); **um deles traz um API TOKEN
real no rodapé — não o redistribua.**

### O provedor é um encaixe

`services/VoipServices/provedorDeVoz.ts` define `ProvedorDeVoz`; o da Digital
Vox é `digitalVox.ts`, registrado em `PROVEDORES`. Tudo o mais (conta, tabela,
régua de status, botão, marcadores, relatório) não depende de provedor.
Provedor novo = um objeto a mais no catálogo.

### Como a Digital Vox funciona, e o que isso obrigou

| | |
|---|---|
| Ligar | `POST {servidor}/api/click2call/update/TOKEN/KEY` `{device_id, src, dst}` |
| Resposta | só `OK` ou código (`DEVICE_NOT_FOUND`, `INVALID_SRC`, `AUTH_INVALID`, `MALFORMED_REQUEST`) — **sem id da ligação** |
| Status | **não há webhook** |
| Resultado | `GET /api/cdr/TOKEN/KEY?date_ini&time_ini&date_end&time_end` — `calldate`, `destination`, `real_duration`, `total_price` |
| Gravação | `GET /api/recording/TOKEN/KEY` lista (`record_id`); `?id_record=N&is_download=1` baixa — **só com a chave** |

- **Sem webhook e sem id → consulta.** `VerificarLigacoesService`, job
  `voipMonitor` de minuto em minuto: pergunta o CDR para as ligações em
  curso (a partir de 20 s do clique) e acha a do CRM pelo **destino** (últimos
  8 dígitos) e pelo **horário** (a partir de 2 min antes do clique, a mais
  perto). `real_duration > 0` = atendida. Sem registro em 30 min vira "não
  atendida" com o motivo — é o atendente que não atendeu o próprio aparelho.
  Teto de 50 por rodada; um provedor fora do ar não derruba o job.
- **HTTP 200 não é sucesso**: `error: 1` / `reason` no corpo é recusa, e o
  motivo vai em português para a tela.
- **src e dst vão no formato de discagem nacional** (`0` + DDD + número),
  que é o do exemplo da documentação; ramal vai como está.
  **Não foi provado com a conta real** — se a Digital Vox recusar, o formato
  mora em `paraDiscagemNacional`.
- **Horário do Brasil** nos filtros e no `calldate` (`dataEHoraDoBrasil`,
  `instanteDoBrasil`): o container roda em UTC.
- **Gravação**: a referência guardada é `digitalvox:<record_id>` e o áudio é
  repassado por `GET /calls/:id/recording` sob demanda, só quando alguém clica
  em "Ouvir gravação" — nada no disco, nada viaja no socket.
- **Conta**: TOKEN em `clientId`, KEY em `clientSecret` (cifrada), mais
  `deviceId` (a linha que paga) e `serverUrl` (padrão
  `https://sip1.digitalvoxtelecom.com.br`), migration `20260929200000`.
  "Testar" consulta o CDR da última hora com limite 1 — não liga para
  ninguém — e avisa se falta o `device_id`.

### O resto, que vale para qualquer provedor

- `Calls`: uma linha por ligação, criada **antes** de chamar o provedor (a
  recusa fica registrada como `falhou`). Duplo clique em 60 s não liga de
  novo. A ação **lança** o motivo na tela, como o ntfy.
- `aplicarAviso` (em `ReceberStatusDaLigacaoService`) é o caminho único do
  resultado, venha de webhook ou de consulta: final é terminal, o resto só
  avança; ao terminar vira `call_ended` na conversa.
- Linha do tempo: `call_placed` e `call_ended`. Relatório de vendedores e
  Metas contam `call_placed` junto do `call_requested` do ntfy.
- O webhook genérico `/public/voip/:provider/:token` continua para provedor
  que avise; a Digital Vox responde 404 ali (ela não tem `interpretarAviso`).

### O que confirmar com a conta real

1. o formato de `src`/`dst` (`0`+DDD ou `55`+DDD);
2. se `src` aceita **celular** externo ou só ramal/linha IP;
3. se o CDR traz uma linha por perna (atendente e cliente) — a busca pelo
   destino do cliente pega a certa, mas vale olhar;
4. o `content-type` do download da gravação.

### Dois modos de ligar: `softphone` (padrão) e `api` (2026-09-29)

`VoipIntegrations.dialMode`, escolhido em **TELEFONIA › Como ligar**:

- **`softphone`** — o CRM cria a `Call`, registra o `call_placed` e devolve
  `discar` (0 + DDD + número); o navegador abre `sip:<numero>` e o **MicroSIP**
  do PC disca pela linha da loja. Ramal/celular no usuário NÃO é exigido. O
  resultado vem igual: o `voipMonitor` acha a ligação no CDR pelo destino e
  horário. O PC precisa ter o MicroSIP como programa dos links `sip:`/`tel:`
  (o instalador silencioso do winget NÃO registra — foi feito à mão em
  `HKCU\Software\Classes\sip`).
- **`api`** — o click2call do provedor. **Na Digital Vox ele responde
  `{"error":0,"reason":"OK"}` e não origina nada**: nenhum INVITE chega ao
  ramal registrado e o CDR fica vazio (testado 29/09 com device_id 54121). Em
  aberto com o Italo: device_id certo / click2call habilitado / formato do `src`.
  E o caminho é `/api/click2call/TOKEN/KEY` — o `/click2call/update/` do PDF
  dá 401 AUTH_INVALID com credencial válida.

**CDR real ≠ documentação:** vem `duration` (sem `real_duration`), e é o tempo
COBRADO, mínimo 30 s — ligação de 3 s sai "30". A duração real do card sai do
`size` da lista de gravações (MP3 8 kbps: 1 KB ≈ 1 s), em `acharGravacao`.

**Atendida = conversa ≥ 10 s** (`MINIMO_ATENDIDA_S`). Cliente que não atende
cai na caixa postal/mensagem da operadora: o registro EXISTE no CDR (30 s
cobrados) e há gravação de 2–8 s — sem o piso, virava "atendida" (29/09: 8
falsas, 1 real de 78 s). **Um registro é de UMA ligação**: a chave
`calldate|destino` vai para `Calls.externalId`, e o monitor passa os já
ocupados (`ocupados`) — quatro cliques para o mesmo número tinham ficado os
quatro com a única ligação que saiu. Janela: 30 s antes a 2 min depois do clique.

### A conta da Destaque-se na Digital Vox, e as quatro credenciais que não se misturam

Ativada em 2026-09-29 (Italo, Digital Vox). A mensagem de ativação traz
coisas de natureza diferente, e colar uma no lugar da outra é o erro fácil:

| O que veio | Para que serve | Vai no CRM? |
|---|---|---|
| Número **(11) 5205-0575** | a linha que aparece para o cliente e paga | não |
| Ramal **usuário `54121`** + senha + domínio **`177.11.50.217`** | registrar o app **Vox Phone** (ou MicroSIP) | só o `54121`, em **Usuários › Ramal ou celular** |
| Painel **sip1.digitalvoxtelecom.com.br** (usuário `Destaque-se`) | relatórios e gravações, e onde se acham a KEY e o device_id | não |
| **API TOKEN + API KEY** | o CRM falar com a API (`/api/.../TOKEN/KEY`) | sim, no cartão TELEFONIA |

As senhas NÃO ficam neste arquivo — ele vai para o git.

- **O API TOKEN** estava no rodapé do PDF de gravações; **a API KEY não
  veio** (campo em branco) e sai do painel ou do Italo.
- **O `device_id` é o ID INTERNO da linha**, um inteiro que aparece no painel
  (lista de Linhas IP, ou na URL ao editar a linha). Não é o número de
  telefone e provavelmente não é o usuário do ramal. Errado, ele só aparece no
  clique: "a linha (device_id) não existe na Digital Vox" — nenhuma ligação
  sai. O "Testar" NÃO o confere.
- **O campo Servidor fica EM BRANCO.** No primeiro teste (empresa 1) ele foi
  preenchido com `177.11.50.217` — o domínio do RAMAL — e a API recusou com
  `Hostname/IP does not match certificate's altnames`: o certificado HTTPS é
  do nome `sip1.digitalvoxtelecom.com.br`, não do IP. Em branco vale o padrão.

## Webhook de automação: os eventos que pausam e retomam o agente de IA

Configurado em `Settings.automationWebhookUrl` (por empresa). Quem envia é
`DispatchAutomationWebhook` — **best-effort**: erro é logado e engolido, nunca
derruba a ação do atendente. Em 2026-08-17 havia 12 empresas com ele ligado,
todas apontando para o agente da casa
(`agente-atendimento-whatsapp.vercel.app/api/crm/<cliente>/evento`).

| Evento | Quando | O que o agente faz |
|---|---|---|
| `ticket.accepted` | `pending → open` (Aceitar) | **pausa** |
| `ticket.assigned` | trocou de atendente num ticket já aberto | **pausa** |
| `ticket.returned` | `open → pending` (Retornar para a fila) | **retoma** |
| `ticket.closed` | qualquer status → `closed` | **retoma** |
| `message.received` | mensagem recebida | — |

**Quem decide a ação é o agente, não o CRM** — o mapa vive em `lib/crm.ts` do
repositório `agente-atendimento-whatsapp` (`acaoPorEvento`), que também aceita
`ticket.resolved` e o vocabulário MAIÚSCULO do CRM legado. **Evento fora dessa
lista é ignorado em silêncio**: acrescentar um nome novo aqui não faz nada até
ele ser tratado lá.

### Um webhook POR CONEXÃO (2026-08-20)

Tabela `AutomationWebhooks`: uma linha por destino, com `whatsappId` **nulo =
todas as conexões** ou preenchido = só aquela. Tela em Configurações › Opções ›
AUTOMAÇÃO (IA), com botão **Adicionar** e um seletor de conexão por linha.
Rotas `GET|PUT /automation-webhooks`, **só admin**.

**Por que deixou de ser um campo de texto por empresa.** Um cliente (Ritech)
vai ter DUAS conexões e dois agentes — as duas integrações já estão criadas,
"Sistema Destaque-se Varejo" e "Sistema Destaque-se Atacado". Os eventos que
pausam e retomam a IA saíam de um endereço único: ou um dos agentes nunca era
pausado, ou os dois recebiam tudo e o agente errado pausava um contato que não
é dele — o que acontece de verdade quando o mesmo cliente fala com os dois
números da loja.

**A regra é a UNIÃO** (`webhooksParaAConexao`): os webhooks daquela conexão
**mais** os globais. Sem a união, ligar um agente numa conexão específica
desligaria o n8n global daquela conexão sem ninguém pedir.

**Evento sem conexão só alcança os globais.** Mandar para todas as conexões um
evento que não se sabe de quem é acordaria o agente errado — exatamente o
defeito que a tabela existe para corrigir. Por isso os cinco pontos de disparo
passam o `whatsappId` (`ticket.whatsappId` nos eventos de ticket, `whatsapp.id`
no `message.received` do iaSolution), e ele também entra no payload: o agente
passa a saber de qual conexão veio.

- **`whatsappId` é `CASCADE`, nunca `SET NULL`.** Apagar uma conexão tem de
  apagar os webhooks dela; com `SET NULL` a linha específica viraria GLOBAL, e
  o agente daquele número passaria a receber, calado, os eventos de todas as
  outras conexões da empresa. O default confortável é o errado aqui.
- **A lista é gravada INTEIRA, numa transação.** A tela sabe dizer o estado
  final e só isso; reconciliar linha a linha obrigaria a tratar "sumiu da lista"
  como remoção, o mesmo trabalho com mais formas de errar. Sem a transação, uma
  falha depois do `destroy` deixaria a empresa **sem webhook nenhum** — o agente
  pararia de ser pausado e ninguém ligaria uma coisa à outra.
- **Valida tudo ANTES de apagar.** Um erro de digitação na segunda linha não
  pode zerar a configuração da empresa. Tem teste.
- **O `companyId` entra na BUSCA das conexões**, não numa checagem depois: sem
  isso um id solto amarraria o webhook de um cliente à conexão de outro, e os
  eventos daquele número vazariam para o agente errado.
- **Teto de 5.** Toda mensagem recebida vira um POST por endereço, e são
  **4.333 mensagens recebidas em 24h** (medido em 2026-08-20).
- **O mesmo endereço em conexões diferentes é legítimo**; repetido na mesma
  conexão é recusado — faria o agente responder duas vezes ao cliente.
- **Os envios saem em PARALELO e cada um falha sozinho**, com o próprio log
  **contendo a URL**. Em fila, um n8n fora do ar seguraria os 15s de timeout e o
  agente receberia o evento atrasado por causa de outro destino.

**Isto fechou uma exposição real.** O valor morava em `Settings`, e
`GET /settings` devolve tudo para qualquer usuário logado — a URL do agente
carrega o `?secret=` dentro dela, então qualquer atendente conseguia o segredo
que fala com o agente em nome da empresa. A rota nova é de admin, inclusive
para ler.

**A migração traz o que já estava configurado** e apaga a chave antiga: 16
empresas viram 16 linhas globais, o comportamento idêntico ao de antes. Provado
contra a produção em transação revertida antes do deploy. A Ritech ficou de
fora porque o valor dela está vazio — é o correto. O `down` devolve as linhas
globais ao formato antigo; as específicas de conexão viram globais, porque o
campo antigo não sabia falar de conexão.

**A ficha do cliente lê da mesma tabela** e fica com o primeiro endereço
terminado em `/evento` — a assinatura do agente. Ela é do CONTATO, não da
conexão (a memória do agente é por telefone), então varre a lista inteira em vez
de escolher por conexão; numa empresa com dois agentes, o primeiro cadastrado
recebe. `Settings.agentFichaUrl` sobrepõe tudo, se um dia isso incomodar.

24 testes em `AutomationWebhookServices/__tests__/`,
`TicketServices/__tests__/DispatchAutomationWebhook.spec.ts` e
`helpers/__tests__/webhooksDeAutomacao.spec.ts`, mais 3 da derivação da ficha.

### Atendente não-admin via a lista VAZIA (2026-08-19)

Sintoma: usuários criados como `user` na IBTECH (empresa 9) não viam conversa
nenhuma — em aba nenhuma. Admin via tudo.

**Não era permissão.** Com um token real da atendente, `GET /tickets` devolveu
os mesmos tickets do admin, `GET /tickets/u/<uuid>` deu 200 e as mensagens
vieram. O backend nunca negou nada.

**A lista chegava e era jogada fora no cliente.** `TicketsListCustom` fazia:

```js
const filteredTickets = tickets.filter(t => queueIds.indexOf(t.queueId) > -1);
if (profile === "user") dispatch({ payload: filteredTickets });
else                    dispatch({ payload: tickets });
```

`queueId` **nulo nunca está numa lista de ids**, então todo ticket sem fila era
descartado — e na IBTECH os 641 pendentes são todos sem fila, com os
atendentes sem fila nenhuma. 586 conversas chegavam, zero apareciam. O admin
não sofria porque caía no `else`.

- **Havia TRÊS regras sobre isso no mesmo arquivo**, e elas discordavam: esta
  (descartava), `shouldUpdateTicket` (aceitava `!ticket.queueId`) e a de
  `appMessage` (descartava explicitamente `data.ticket.queue === null`, o que
  também impedia a mensagem nova de atualizar o card). Agora é uma só:
  `pertenceAoFiltroDeFila`, usada nos três pontos e para todos os perfis.
- **Quem decide o que o atendente pode ver é o BACKEND**, que já filtra por
  `queueId IN (as filas enviadas) OR queueId IS NULL` e por `userId`. O filtro
  do cliente é só o seletor de filas da tela — uma segunda implementação da
  regra de acesso, com critério diferente, foi exatamente o que produziu o bug.
- **A aba Equipe mostra só os atendimentos da própria pessoa**, e isso não é
  defeito: o interruptor "Todos" é `tickets-manager:showall` em `rules.js`, que
  só o admin tem.

#### O socket reapresentava um token vencido para sempre (2026-08-20)

Sintoma: a tela **para de receber qualquer evento** — o card não sai da lista ao
finalizar, mensagem nova não aparece, nada se move — e só o F5 resolve. No
backend, `[libs/socket.ts] Error decoding token: jwt expired`, várias vezes no
mesmo minuto.

**O `query` do socket.io é montado UMA vez, na criação, e reusado em toda
tentativa de reconexão** — inclusive as automáticas, que são a maioria (queda de
rede, notebook que dormiu, backend reiniciado num deploy). O token novo já
estava no `localStorage` (o interceptor do axios o renova), só não estava sendo
lido: o navegador reapresentava o vencido indefinidamente e o servidor derrubava
a conexão. O F5 "resolvia" porque recarrega o app com o token já renovado.

`SocketContext.js`:

- **`reconnect_attempt` relê o `localStorage` e reescreve o `query`.** É o ponto
  que conserta o caso comum.
- **`io server disconnect` é tratado à parte**: aí o servidor nos derrubou e o
  socket.io **não** reconecta sozinho — a reconexão tem de partir do nosso
  código. Nas outras razões (`transport close`, `ping timeout`) ele reconecta
  por conta própria e o `reconnect_attempt` já cuida do token.
- **`Date.now() - 180` descontava 180 MILISSEGUNDOS** de um valor em ms. A
  margem pretendida era de 3 minutos e valia dois décimos de segundo. Agora é
  `MARGEM_DO_TOKEN`, explicitamente em ms.
- **O reload acontece UMA vez** (`recarregarUmaVez`). Sem a trava, um token que
  não renova produz reload em laço: a tela pisca para sempre, que é pior do que
  congelada.
- **O token nunca é guardado numa variável de closure** — é sempre relido. Foi
  exatamente a closure que prendeu o token vencido.

Sem teste: o frontend não tem infraestrutura de teste neste projeto.

#### O buraco que sobrou: o token renovado não era GUARDADO (2026-08-28)

A correção acima cuidava da reconexão. Faltava a **abertura**, e por isso o
sintoma continuou aparecendo: a lista parava de se mexer sozinha e o card não
saía da Equipe ao finalizar.

```js
const { data } = await api.post("/auth/refresh_token");
api.defaults.headers.Authorization = `Bearer ${data.token}`;   // não vale nada
```

**Não vale nada porque o interceptor de REQUISIÇÃO sobrescreve esse cabeçalho**
com o que estiver no `localStorage`, a cada chamada. E é o `localStorage` que o
`SocketManager` lê para abrir a conexão. O token novo não chegava a lugar
nenhum — só o login e o interceptor de RESPOSTA gravavam ali.

**O HTTP se conserta sozinho e por isso a tela parecia boa:** 403 "Invalid
token" → renova → grava no `localStorage` → repete a chamada. **O socket não
tem esse caminho de volta**: ele lê o token UMA vez, ao abrir. A aba subia, a
lista carregava pela API, e não chegava evento nenhum.

Com o token já vencido era pior: o `getSocket` mandava recarregar a página, o
que **queima a trava de 30s do `recarregarUmaVez`** — no carregamento seguinte
a recarga é suprimida, ele devolve um `DummySocket`, e a aba fica sem tempo real
até alguém apertar F5 **de novo**. Daí o "só o segundo F5 resolve".

Medido na produção em 45 minutos, antes de corrigir:

| | |
|---|---|
| Conexões de socket | 88 |
| **Recusadas com `jwt expired`** | **7 (8%)** |
| Requisições HTTP recusadas por token vencido | 66 |

- **`guardarToken` é o caminho único.** Login, renovação de abertura e
  interceptor de resposta passam por ele, e ele grava no `localStorage` —
  que é quem os dois leitores consultam.
- **Ele é chamado ANTES do `setUser`.** Os efeitos que abrem socket dependem de
  `user` e disparam de novo quando ele chega; gravando depois, reabririam a
  conexão com o token velho.
- **O token é renovado a cada 10 min com a aba aberta**, mais no
  `visibilitychange`. Sem isso ele só era renovado quando alguma requisição
  levava 403 — e **aba parada não faz requisição nenhuma**: passados os 15
  minutos de vida do JWT, a primeira reconexão apresenta um token vencido.
  **10 e não 14** porque o navegador atrasa temporizador de aba em segundo
  plano. A carência de 2 min impede que alternar de aba vire enxurrada.
- **O `getSocket` não recarrega mais na ABERTURA.** Ali o app está subindo e o
  `useAuth` já disparou a renovação; recarregar atropela a própria renovação e
  queima a trava. Devolve `DummySocket` sem tocar em `currentCompanyId`, e a
  próxima tentativa abre. A recarga continua no caminho da **reconexão**, onde
  token vencido significa que a renovação falhou de verdade.
- **`RefreshTokenService` NÃO incrementa `tokenVersion`** (conferido antes de
  pôr o relógio): renovar de tempos em tempos não derruba as outras abas.

#### O que ainda faltava: o token vivia 15 MINUTOS (2026-08-31)

As duas correções acima consertaram a **renovação**. Nenhuma delas mexeu no que
tornava a renovação necessária a cada quarto de hora — e essa era a raiz da
queixa "deixei a aba aberta e ela para de atualizar, ou desloga".

| | antes | agora |
|---|---|---|
| Token de acesso (`JWT_EXPIRES_IN`) | **15m** | **8h** — uma jornada |
| Refresh (`JWT_REFRESH_EXPIRES_IN`) | 7d | **30d** |
| Cookie `jrt` | **sem prazo** (morria ao fechar o navegador) | `maxAge` = o do refresh |

Os dois prazos saem de variável de ambiente, com esses valores como padrão.

##### O navegador CONGELA aba em segundo plano, e aí não há relógio que salve

É o furo que o relógio de renovação não podia cobrir. Pelo Page Lifecycle, aba
em segundo plano é congelada: **nenhum `setInterval` roda**. Com token de 15
minutos, meia hora em outra aba bastava para o token guardado vencer sem
ninguém ter tocado em nada — e a primeira reconexão do socket era recusada com
"jwt expired".

Com 8 horas, a aba de quem passou o dia no painel simplesmente não atravessa o
vencimento. A renovação continua existindo e é ela que torna a sessão
indefinida; o prazo maior é o que lhe dá margem em vez de corrida.

##### O cookie do refresh não tinha prazo, e essa era a metade "desloga"

Sem `maxAge`, o `jrt` é cookie de **sessão**: some quando a janela fecha,
inclusive quando o Chrome se reinicia sozinho para atualizar. O token dentro
dele valia dias e o portador durava até o fim do expediente — na manhã seguinte
não havia o que renovar, o primeiro 403 não tinha como virar token novo, e a
pessoa caía no login sem nada ter expirado de verdade.

`helpers/duracaoParaMs` existe para o prazo não ficar escrito em dois lugares:
o JWT vence por `authConfig.refreshExpiresIn` e o cookie some por
`refreshExpiresInMs`, derivado do mesmo valor. **Cookie e token têm de vencer
juntos** — cookie sobrevivendo ao JWT devolve `ERR_SESSION_EXPIRED` na
renovação, JWT sobrevivendo ao cookie não tem por onde ser apresentado, e os
dois terminam deslogado sem dizer por quê.

**String precisa de unidade** (`8h`, `30d`), e isso não é rigor à toa: o
`jsonwebtoken` lê a string `"900"` como 900 **milissegundos** e o número `900`
como 900 **segundos**. Recusando a grafia ambígua, não há como as duas leituras
discordarem por três ordens de grandeza. Duração ilegível **derruba o boot**, em
vez de virar 500 na cara de quem está tentando entrar — `sign()` só reclamaria
na hora de emitir o token.

##### A reconexão do socket RENOVA antes de recarregar

Era o contrário: token vencido na reconexão mandava recarregar a página.
Recarregar leva junto o que a pessoa estava digitando e pisca a tela inteira por
causa de um cabeçalho — e era o caminho **comum** da aba parada, não a exceção.

Agora `renovarToken()` roda primeiro: a tentativa em curso falha, o socket.io
tenta de novo em segundos, e aí o token novo já está no `opts.query`. A recarga
virou último recurso, para quando nem a renovação funciona — aí a sessão acabou
de verdade. Mesma ordem no `io server disconnect`.

##### `helpers/tokenDaSessao` é a implementação única

Guardar, ler, decidir se venceu e renovar moravam em dois arquivos com as regras
escritas duas vezes — o `useAuth` de um lado, o `SocketContext` do outro. Duas
cópias divergem, e a divergência aparece do jeito mais caro: uma acha que o
token vale e a outra acha que não, e a tela fica sem tempo real sem nada dizendo
por quê.

- **A margem de renovação é uma FRAÇÃO da vida do token** (25%, piso de 5 min),
  lida do `exp` que o próprio token declara. Com número cravado, mudar
  `JWT_EXPIRES_IN` no servidor não daria folga nenhuma a mais aqui, e baixá-lo
  faria a conta renovar tarde demais.
- **`renovarToken` é deduplicado.** São quatro gatilhos e eles disparam juntos
  no pior momento — quando o notebook acorda, os quatro acontecem no mesmo
  segundo. Sem a trava, cada um abriria um `POST /auth/refresh_token` e cada
  resposta reescreveria o `localStorage` enquanto o socket lê de lá.
- **Ele nunca lança e nunca desloga.** Quem chama está no meio de reconectar um
  socket; quem decide o logout continua sendo o interceptor de resposta do
  `useAuth`, quando a renovação deixa de ser possível.

##### Quatro gatilhos, e o `focus` não é redundante

| gatilho | o que só ele pega |
|---|---|
| relógio (1 min, e quase sempre não faz nada) | a aba visível que ninguém toca |
| `visibilitychange` | voltar para a aba depois de um tempo em outra |
| **`focus`** | voltar para a **janela** sem trocar de aba |
| `online` | a rede voltando, ou o notebook acordando |

Uma aba que continua **visível** enquanto a pessoa usa outro programa não
dispara `visibilitychange` — e é exatamente essa a aba deixada aberta o dia
inteiro, que é o caso da queixa. O relógio pergunta de minuto em minuto mas só
chama o servidor quando `precisaRenovar` diz que sim: a pergunta é uma
decodificação de JWT, sem rede.

##### O preço, e ele é real

`isAuth` **não confere `tokenVersion`** — só o refresh confere. Um token já
emitido continua valendo até vencer, mesmo depois de a pessoa sair ou de ser
desligada. Essa janela era de até 15 minutos e passa a ser de até 8 horas.
Cortar acesso na hora exigiria derrubar a sessão, e **esse botão não existe**
hoje (o `logout` só limpa o cookie e marca `online: false`; não incrementa
`tokenVersion`). Vale saber antes de precisar.

Quem quiser o comportamento antigo põe `JWT_EXPIRES_IN=15m` no stack file — sem
tocar em código.

27 testes: 10 em `helpers/__tests__/duracaoParaMs.spec.ts` e
`SendRefreshToken.spec.ts` (que prova o acoplamento cookie↔token, não só o
número), e 17 em `frontend/src/helpers/__tests__/tokenDaSessao.test.js`.

#### O card só saía da Equipe pelo `delete`, que não chegava a todo mundo

`UpdateTicketService` manda o `delete` para as salas do status **ANTIGO** — e
quem não é admin entra nelas **pelas FILAS**. Como praticamente nenhum
atendimento tem fila (2.209 de 2.209 em aberto, medido em 2026-08-19), para o
atendente comum aquele evento não chegava a lugar nenhum, e o atendimento
finalizado ficava parado na aba.

O `update`, esse, chega: ele sai também para a sala do próprio usuário e para a
do ticket. Então a lista passou a tirar o card quando o `update` traz um status
que **não é o da aba**. É seguro por construção — o payload está dizendo que o
atendimento agora é de outro status — e barato: ticket que não está montado sai
de graça, o reducer não acha e devolve o mesmo estado. `status` indefinido é a
aba de Busca, que mistura os status de propósito e não tem de onde sair.

**O backend não foi tocado.** Alargar as salas do `delete` mexeria no que os
três outros emissores fazem; corrigir do lado que já recebe o evento não mexe.

#### E o número da aba ficava parado, mesmo com o socket saudável

Desde 2026-08-26 o badge é o `count` do servidor enquanto houver mais páginas —
uma **fotografia da última consulta**. Finalizar tirava o card e o número não se
mexia. Não é caso raro: **14 das 19 empresas** têm mais de 40 atendimentos em
aberto (Heisentech 426, Referência Cell 411, Ótica Ipês 374).

O estado do reducer virou `{ lista, ajuste }`: `ajuste` é o que o **socket**
somou ou subtraiu desde a consulta (+1 quando um atendimento entra na aba, −1
quando sai), e o badge é `count + ajuste`. A consulta seguinte zera o ajuste,
porque o `count` que vem com ela já conta tudo. Piso em zero — o ajuste
descreve o que a TELA viu sair, e quem reconcilia é a consulta.

**O estado inicial é uma FUNÇÃO, não uma constante.** Os ramos alteram `lista`
no lugar (`push`, `splice`, `unshift`), como sempre fizeram; um objeto único
seria mutado pela primeira carga, e as **três listas montadas ao mesmo tempo**
(FixIA, Suporte e Equipe) dividiriam o mesmo array.

#### O tempo real do não-admin (corrigido no mesmo dia)

Quem não é admin recebe tempo real pelas salas de FILA, não pelas da empresa.
Havia dois buracos em `libs/socket.ts`, e os dois estavam do lado de ENTRAR na
sala — os emissores já falavam com elas há tempos:

1. **`joinTickets` só aceitava `pending`.** Em `open` e `closed` o servidor
   registrava _"cannot subscribe"_ e a lista do atendente nunca mais se mexia:
   aceitar um atendimento não movia o card de aba e mensagem em conversa aberta
   não subia o card. Agora entra em qualquer status, e o `leaveTickets` espelha.
2. **`joinChatBox` recusava ticket SEM DONO.** Atendimento em espera tem
   `userId` nulo, então o atendente via a conversa (a API deixa ler) e o join
   era negado — a sala do ticket é justamente por onde a mensagem nova chega.
   Ticket de OUTRO atendente continua recusado: aquilo é privacidade.

**A sala do "sem fila" era GLOBAL, e isso foi corrigido junto.**
`queue-null-pending` não tem empresa no nome — todo não-admin com
`allTicket: "enabled"`, de qualquer cliente do CRM, estava na mesma sala e
recebia o payload dos outros. Não aparecia na tela (o nome do EVENTO leva o
`companyId` e o frontend só escuta o da própria empresa), mas a mensagem
trafegava para o navegador errado. Ampliar o join para `open`/`closed` sem
resolver isso teria multiplicado o vazamento por três.

`libs/salasDeSocket.salaDeFila(companyId, queueId, sufixo)` é a fonte única:
`queue-<id>-<sufixo>` quando há fila (o id já é único) e
`company-<companyId>-queue-null-<sufixo>` quando não há. Usada nos 20 pontos
de emissão e nos 8 de entrada/saída. **Os dois lados são servidor**, então não
existe frontend antigo para acompanhar — a troca é atômica no deploy.

5 testes em `libs/__tests__/salasDeSocket.spec.ts`.

### As abas se chamam FixIA e Equipe (2026-08-19)

Decisão do Fabio. **Só o RÓTULO mudou** — no banco, na API, nos webhooks e no
agente continua `pending` e `open`:

| Onde aparece | Era | É |
|---|---|---|
| Aba da lista de atendimentos (`pending` sem a etiqueta Suporte) | Aguardando | **FixIA** |
| Aba da lista de atendimentos (`open`) | Atendendo | **Equipe** |
| Cartão do Dashboard | Aguardando / Em conversa | **FixIA** / **Equipe** |
| Relatórios: filtro, coluna e cartão | Aguardando / Em atendimento | **FixIA** / **Equipe** |

- **O vocabulário é um só, e por isso as três telas mudaram juntas.** Renomear
  só as abas deixaria o Relatório chamando de "Aguardando" o que a tela ao
  lado chama de "FixIA" — é assim que um relatório passa a "não bater".
- **Nada decide comportamento pelo rótulo.** A lista filtra por `status`, o
  agente recebe `ticket.accepted`/`ticket.returned`, e a aba **Suporte** é
  decidida pelo NOME DA ETIQUETA "Suporte" — essa sim é regra por nome, e não
  foi tocada.
- **`ticketsList.pendingHeader`/`assignedHeader` só existem no
  `TicketsManagerTabs`**; os cartões têm chaves próprias
  (`dashboard.counters.waiting`/`inTalk`) e os Relatórios usam
  `helpers/reports.STATUS_LABELS`. São três arquivos, não um.
- **O rótulo é global, não por empresa.** Das 16 empresas ativas, 14 têm o
  agente de IA ligado; as outras 2 veem "FixIA" mesmo sem usar agente. Se um
  dia incomodar, o caminho é um `Settings` por empresa — não espalhar o nome
  em mais lugares.
- `FixIA` é nome próprio e fica igual em pt/en/es; "Equipe" vira `Team`/
  `Equipo`.

### Quem responde ASSUME: de FixIA para Equipe (2026-08-19)

As duas abas separam quem está tocando a conversa, mas o ticket só virava
`open` pelo botão **Aceitar** — e numa operação em que o agente de IA atende
primeiro, ninguém aperta Aceitar: a pessoa simplesmente responde. Medido na
IBTECH (empresa 9) em 2026-08-19: **643 pendentes e 1 aberto**, com 744
mensagens de autoria humana nos últimos 7 dias. As duas abas mostravam a mesma
coisa.

`MessageController.store` agora chama `AssumirTicketAoResponderService`, que
promove o pendente a `open` com o atendente que respondeu.

- **Passa pelo `UpdateTicketService`, nunca por um `update` próprio.** É ele
  que emite o `delete` da sala antiga e o `update` da nova — o que move o card
  de aba na tela de todo mundo — e é ele que dispara `ticket.accepted`, o
  evento que **pausa o agente de IA**. Um update cru deixaria o robô
  respondendo por cima do atendente, que é justamente o que assumir deveria
  impedir.
- **Depois do envio, não antes.** Recusa da Meta (janela de 24h) lança antes, e
  o ticket não muda de aba por uma resposta que o cliente nunca recebeu.
- **Só `pending -> open`.** Responder num ticket que já é de alguém não pode
  reatribuí-lo a quem digitou.
- **Best-effort**: falhar não derruba o `POST /messages/:id`, que já entregou a
  mensagem.
- **É por empresa (`assumirAoResponder`), e nasce DESLIGADA.** Ligada só na 9.
  Onde o dono responde pelo celular, o eco da Coexistência chega como autoria
  de pessoa e isto mandaria a operação inteira para Equipe de uma vez — na Tupã
  são 11.672 mensagens assim em 30 dias.

8 testes em `__tests__/AssumirTicketAoResponderService.spec.ts`.

#### O acerto do que já estava lá

`scripts/reclassificarAtendimentosPorAutoria.ts <companyId> [--simular]`
classifica pela **última resposta** de cada pendente. Rodado na empresa 9:
**351 movidos, 0 falhas** — 378 em Equipe, todos com atendente, e 268 em FixIA.

- **A assinatura no corpo vale mais que o `origin`.** O log do agente marca
  `role: assistant` em tudo que sai da conta, inclusive no que o ATENDENTE
  digitou, e `lerCsvDoAgente` traduz isso para `origin: "ai"`. Medido: **981
  mensagens marcadas como IA trazem assinatura de pessoa**. Confiar só no
  `origin` deixaria 275 tickets de atendente parados na aba da IA.
- **Sem assinatura e sem `origin`, não move.** As importações anteriores a
  2026-08-07 não têm autoria (102 tickets); mover às cegas encheria a Equipe de
  conversa que ninguém está tocando.
- **Nome que não é usuário do CRM fica em FixIA** (55: Camila 38, Inara 6,
  Administrador 5, CAYSTON 3…). Ticket `open` sem `userId` é pior do que
  parece: a aba Equipe mostra ao atendente só o que é dele, então ele ficaria
  **invisível para a equipe inteira**, e os Relatórios contam `userId IS NULL`
  como "IA". Criado o login, rodar de novo resolve.
- `nomeNaAssinatura` é a fonte única e `temAssinaturaDeAtendente` deriva dela:
  com réguas separadas, a mensagem contaria como humana e o nome não seria
  achado — exatamente o ticket órfão descrito acima.

#### O selo de robô nas mensagens que eram de pessoa (2026-08-19)

`scripts/corrigirAutoriaDeMensagensImportadas.ts <companyId> [--simular]`.

O export do agente marca `role: "assistant"` em tudo que SAI da conta —
inclusive no que o atendente digitou, que vai com a assinatura no corpo — e
`lerCsvDoAgente` traduz isso para `origin: "ai"` sem olhar o corpo. Na conversa,
isso creditava ao robô o trabalho de quatro atendentes. Rodado na empresa 9:

| | |
|---|---|
| `origin: ai` com assinatura de pessoa → `user` | **981** |
| `origin: user` sem `userId`, com nome de quem tem login → vinculado | **21.232** |
| Selo passou a dizer o nome | Nathalye 16.670 · Matheus 3.934 · Jamili 1.509 |
| Continuam "uma pessoa", sem nome | 30.193 (Gabriel Batista 23.160 e outros sem login) |

- **O corpo NÃO é tocado.** A assinatura continua legível — é a única prova de
  autoria que este histórico tem, e apagá-la destruiria a evidência que o
  próprio script usa.
- **`origin: ai` SEM assinatura não é tocado**: é o agente de verdade. A
  assinatura é o que separa os dois, e por isso a regra é a mesma
  `nomeNaAssinatura` que decide a aba do atendimento — com duas réguas, a
  mensagem viraria `user` aqui e continuaria contando como IA lá, e o ticket
  ficaria numa aba que contradiz o selo dentro dele.
- **A mesma pessoa assina de oito jeitos.** "Nathalye Alves", "Nathalye",
  "NATHALYE", "Nathalye A.", "NATHALYE ALVES", "Nathalye alves", "Nathalye A",
  "nathalye" — 16.313 mensagens. Por isso o casamento aceita o **primeiro
  nome**, mas só quando ele é único entre os usuários da empresa: com duas
  Marias na equipe, creditar à errada é pior do que não creditar a ninguém.
- `Messages.userId` **não alimenta Relatório nem Dashboard** (conferido antes de
  escrever em massa): ele é só o nome no tooltip do selo.

#### Atendimento de quem não tem login: `--atendente-padrao`

46 pendentes tinham resposta de gente que nunca teve login neste CRM (Camila 32,
Administrador 5, Inara Rafaela 4, CAYSTON SILVA 2, Gabriel 2). Eles ficavam em
FixIA pela regra acima — ticket em Equipe sem `userId` é invisível para a equipe
inteira. Quando aquelas pessoas já saíram, a conversa precisa de um dono vivo, e
a escolha é de quem opera: `--atendente-padrao=<userId>` manda esses casos para
Equipe naquele nome. Decisão do Fabio em 2026-08-19: foram para **Matheus
Andrade** (supervisão), e não para quem já estava com a maior fila.

O id é conferido contra a **empresa**, não só contra a tabela: um id de outra
empresa gravaria como atendente alguém que nem enxerga esses tickets.

#### Esvaziar o FixIA: o lead tem dono, o resto esfriou (2026-08-19)

Depois da primeira passada ainda restavam 211 pendentes, e o Fabio apontou:
"tem muitos contatos lá ainda". A leitura das últimas mensagens explicou o
acúmulo — *"Ta bom vou compra outra muita obrigada"*, *"Ok, obrigado"*, *"Deus
abençoe"*, *"Tranquilo"*. **Não era cliente esperando: eram conversas
encerradas que ninguém fechou.** O critério "o cliente falou por último" as
contava como pendentes.

Três números que enquadram o problema:

| | |
|---|---|
| Sem movimento há mais de 2 dias | 121 de 211 |
| Com a **janela de 24h da Meta fechada** (ninguém consegue responder) | **164** |
| Que algum atendente já respondeu alguma vez | 64 |

**O FixIA nunca se limpa sozinho.** `ClosedAllOpenTickets` varre só
`status: "open"` e depende de `Whatsapps.expiresTicket`, que está **0 em todas
as conexões** — desligado. O que cai em `pending` fica lá até alguém fechar à
mão; foi por isso que a equipe encerrou 109 na unha no mesmo dia.

A limpeza foi em dois passos, e eles respondem perguntas diferentes:

1. **`--criterio=ultimo-usuario`** — 64 para Equipe. Procura no histórico
   inteiro a última mensagem de um USUÁRIO deste CRM: o lead é de quem o vinha
   tratando, mesmo que a IA tenha respondido depois. O critério padrão
   (`ultima-resposta`) responde outra coisa — quem está com a conversa AGORA —
   e por isso os dois convivem. Decisão do Fabio: estes vieram de outro
   sistema, e cada um vai para quem o atendia (Jamili 34, Nathalye 26,
   Matheus 4).
2. **`fecharAtendimentosInativos --horas=48 --sem-dono`** — 88 encerrados. Só
   o que nenhum atendente tocou e esfriou. Atendimento com dono não é
   arquivado: o lugar dele é a aba Equipe, e quem trata disso é o passo 1.

Resultado: **643 → 59 em FixIA**, todos com movimento nas últimas 48h, e 249 em
Equipe, todos com atendente.

- **Fechar não fala com o cliente, e foi conferido antes**: `complationMessage`
  e `ratingMessage` vazios, `userRating` `disabled`. O script **aborta** se
  alguma conexão tiver esses campos preenchidos — sem essa trava, uma limpeza
  vira disparo em massa. Confirmado depois: zero mensagens `system` no período.
- **Fechar não perde nada.** Cliente que volta a escrever reabre o atendimento
  em `pending` com a conversa inteira, e `ticket.closed` **retoma o agente**.
- **A IA continua trabalhando, e não pisa no atendente.** Nos 30 minutos
  seguintes ela respondeu 22 vezes; as 6 que caíram em tickets `open` são
  todas **anteriores** ao instante em que o ticket virou `open` — conferido
  comparando `Messages.createdAt` com `Tickets.updatedAt`. Nenhuma resposta do
  robô depois de a equipe assumir.

#### Fechamento automático: existe, funciona, e está DESLIGADO por decisão (2026-08-19)

> **Quem fecha atendimento são os atendentes.** Decisão do Fabio em
> 2026-08-19, tomada depois de ver o job rodar: `expiresTicket` está **0 nas 13
> conexões**, e é assim que deve ficar. O que está descrito abaixo é o
> comportamento que aparece *se* alguém preencher aquele campo — não o que está
> valendo hoje.

Ele chegou a ficar ligado por alguns minutos na conexão 19 (2880 minutos = 48h)
e encerrou **4 pendentes** parados havia mais de dois dias, sem mandar mensagem
a ninguém. Depois foi desligado. Os 4 continuam fechados: cliente que voltar a
escrever reabre o atendimento com a conversa inteira, então não há o que
desfazer.

`ClosedAllOpenTickets` passou a varrer **`pending` além de `open`** — antes a
aba FixIA não se limpava nem com o prazo configurado. As correções abaixo ficam
no código: elas não fazem nada com o prazo em 0, e o dia em que alguém ligar,
liga já consertado.

**O prazo é em MINUTOS.** É o que a tela sempre prometeu; o comentário no
código dizia "tempo em horas" enquanto fazia `setMinutes`, e quem configurasse
pela doc erraria por 60x — para o lado de fechar conversa viva. O rótulo também
mudou de "Encerrar chats abertos" para "Encerrar atendimentos parados", porque
agora não é só `open`.

**A régua é inatividade, não quem falou por último.** A versão anterior exigia
`ticket.fromMe` e, em `pending`, isso não fecharia quase nada: o que entope a
fila são despedidas do cliente ("Ok, obrigado", "Deus abençoe") que ninguém
encerrou, e nelas quem falou por último foi ele.

Três defeitos que apareceram ao ler o job para mexer nele — todos silenciosos:

1. **Fechava com `ticket.update` cru, então `ticket.closed` nunca saía.** O
   agente de IA ficava **pausado para sempre** nos atendimentos que o job
   encerrava: o cliente voltava a escrever e não recebia resposta de ninguém.
   Hoje passa pelo `UpdateTicketService`. Provado no primeiro ciclo real: 4
   fechamentos, 4 eventos `ticket.closed`.
2. **O socket ia para `io.to("open")`**, que não é sala de ninguém (o padrão é
   `company-<id>-<status>`) — o card só sumia da tela no F5.
3. **`forEach(async …)` não espera nada**: todos os fechamentos disparavam de
   uma vez, cada um com consulta, envio e webhook. Virou laço sequencial.

**Sem conexão com prazo, o job sai antes de tocar em `Tickets`.** Ele roda de
minuto em minuto para TODAS as empresas; sem esse atalho, passaria a varrer
atendimento de 13 conexões a cada 60 segundos para não fazer nada.

Primeiro ciclo real, medido: previa 0 `open` e 4 `pending`, e foi exatamente
isso — sem nenhuma mensagem enviada a cliente (as conexões não têm
`expiresInactiveMessage`, `complationMessage` nem avaliação).

**Como desligar, se um dia for ligado de novo:** `expiresTicket = 0` na
conexão. É o interruptor, e vale no ciclo seguinte (o job roda de minuto em
minuto) — não precisa de deploy.

#### `--usuario=N`: a aba Equipe também não se limpa sozinha (2026-08-31)

Pelo mesmo motivo do FixIA — `expiresTicket` em 0 —, uma atribuição em massa
deixa centenas de leads no nome de uma pessoa **para sempre**. Foi o que o
`--atendente-padrao=41` do `reclassificarAtendimentosPorAutoria` fez em 19/08:
o Matheus Andrade ficou com **161 atendimentos abertos** na empresa 9, nenhum
com movimento nos 12 dias seguintes.

```bash
node dist/scripts/fecharAtendimentosInativos.js 9 --status=open --horas=72 --usuario=41
```

Rodado em 2026-08-31: **141 fechados, 0 falhas**, sobrando 20 (todos com
movimento nas últimas 72h). **Zero mensagens saíram** — conferido no minuto
seguinte, e é o que a trava do script já garantia (`complationMessage` e
`ratingMessage` vazios, `userRating` `disabled`).

- **`--usuario` e `--sem-dono` são recusados JUNTOS.** São recortes opostos —
  um pega o que ninguém tratou, o outro o que uma pessoa tratou — e juntos
  devolvem sempre vazio, que se lê como "não havia nada a fechar".
- **O id é conferido contra a EMPRESA**, não só contra a tabela: um id de outro
  cliente do CRM fecharia zero e o relatório diria "nada a fazer", escondendo o
  erro de digitação.
- A lista dos ids fechados vai para `/root/backups/` antes, então dá para
  desfazer.

**E o FixIA volta a acumular sem isso.** É o custo aceito da decisão: a fila é
limpa pelos atendentes, e de tempos em tempos vale rodar
`fecharAtendimentosInativos --simular` só para ver o tamanho do acúmulo antes
de decidir qualquer coisa.

10 testes em `__tests__/wbotClosedTickets.spec.ts`.


#### O que sobra em FixIA é o que deve sobrar

Depois das duas passadas, na empresa 9: **zero** tickets de pessoa em FixIA.
Restam 117 em que a IA respondeu por último e 92 sem autoria nenhuma
(importados do CRM antigo, 12 a 15/08, quase todos disparos automáticos).

A prova de que a separação funciona está no tráfego, não no status: nos 90
minutos seguintes a IA respondeu **119 mensagens, todas em `pending`, e nenhuma
em `open`** — onde a equipe assumiu, o `ticket.accepted` pausou o agente, que é
exatamente o desenho.

**O passivo que a separação revelou:** 93 conversas em FixIA e 61 em Equipe
estavam com o CLIENTE esperando resposta (114 delas há mais de 24h). Não foi a
mudança que criou isso — era o que estava escondido enquanto tudo morava numa
aba só.

#### Duas armadilhas de script que custaram uma rodada falsa

1. **`UpdateTicketService` ENGOLE o próprio erro**: loga e devolve `undefined`.
   Quem chama e não confere o retorno conta como sucesso um ticket que não saiu
   do lugar — o script relatou *"3 movidos, 0 falhas"* com os três ainda
   `pending` no banco. **Confira `resultado?.ticket?.status`.**
2. **Script CLI não tem socket.io**: `getIO()` lança "Socket IO not
   initialized" e o catch acima transforma isso em silêncio. `initIO` sobre um
   `http.createServer()` que nunca escuta resolve. **Os emits caem no vazio** —
   não há adapter de Redis, o socket é local ao processo —, então banco e
   webhook ficam corretos e quem está com a tela aberta vê a mudança no F5.

E o de sempre: **script termina com `process.exit`**. Sem ele o pool do
Sequelize segura o processo, e o Node não descarrega o buffer do stdout quando
a saída é um pipe — o script parece travado sem imprimir nada, com o trabalho
já feito.

### Devolver tira o ticket da fila de SUPORTE (2026-08-18)

**A aba "Suporte" da lista de atendimentos é `pending` COM a etiqueta
"Suporte"; a aba FixIA (ex-"Aguardando") é `pending` SEM ela**
(`TicketsManagerTabs`). As duas
são o mesmo status — o que as separa é a etiqueta. A mesma etiqueta também
decide a coluna "Suporte" do Kanban.

Até aqui o botão **Retornar** mexia só em `status` e `userId`: o atendimento
voltava para `pending`, mas com a etiqueta intacta reaparecia na aba
**Suporte** — nunca na aba FixIA. Quem devolvia via o ticket voltar para a
mesma fila de onde tinha acabado de tirá-lo.

Agora a transição `open -> pending` chama
`RemoverEtiquetaDeSuporteService`.

#### Só a etiqueta de Suporte, e isso foi corrigido no caminho

A primeira versão limpava **todas** as etiquetas de coluna do Kanban. O Fabio
corrigiu: "Suporte" é **fila de espera** (alguém precisa pegar), mas "Agendado",
"Serviço finalizado" e "Fechado" são **etapas do funil** — apagá-las ao devolver
jogaria fora onde o lead estava, que é justamente o que aquelas colunas guardam.

Por isso o serviço é próprio e **não** passa pelo `SetTicketKanbanColumnService`:
aquele é o "trocar de coluna" (tira de todas, põe em uma), e aqui a operação é
sair de UMA etiqueta preservando as outras. Forçar as duas regras no mesmo
serviço faria a próxima pessoa ter de descobrir qual delas está em jogo.

#### A regra do nome tem de ser a MESMA dos dois lados

Não há coluna no banco marcando "esta é a etiqueta de suporte". A aba acha a
etiqueta pelo **nome**, em minúsculas e sem espaços nas pontas — e o serviço usa
exatamente a mesma regra (`NOME_DA_ETIQUETA_DE_SUPORTE`). Divergir aqui faria a
aba mostrar o ticket e o Retornar não conseguir tirá-lo de lá. Tem teste com
`"SUPORTE"`, `" Suporte "` e `"suporte"`.

Conferido em 2026-08-18: as 14 etiquetas chamadas "Suporte" na base têm
`kanban = 1` e nenhuma empresa tem duas com esse nome.

#### Detalhes

- **Aceitar TAMBÉM tira da fila — desde 2026-08-21.** Até aqui não tirava, com
  o argumento de preservar a informação de que o atendimento veio do suporte.
  Só que a aba e a COLUNA são a mesma etiqueta: o aceite tirava da aba (pelo
  status) e deixava o card parado na coluna Suporte do Kanban, então a fila de
  handoff mostrava como pendente o que alguém já tinha pegado. Medido no dia da
  correção: **362 cards `open` na coluna Suporte, em 12 empresas**, contra 55
  `pending` — só 13% da coluna era fila de verdade. Quem quiser saber que o
  atendimento passou pelo suporte tem a linha do tempo.

  Sem coluna, o card cai na raia padrão do quadro, que se chama **"Em aberto"**
  (`lane0` em `pages/Kanban`) — ela **não é uma etiqueta cadastrada**, e
  nenhuma das 18 empresas tem coluna com esse nome. Não há o que criar.

  Vale para os três caminhos de aceite: o botão, o aceite pelo celular
  (`AcceptTicketFromPhoneReply`) e o `AssumirTicketAoResponder`.

  **Não dispara automação de coluna:** sair do Suporte é reclassificação
  interna, não acontecimento de negócio; um `on_enter` pendurado ali mandaria
  template ao cliente a cada aceite.

  **Finalizar continua não mexendo na etiqueta** (tem teste): o atendimento
  encerrado guarda onde estava, e ninguém mais vai mover aquele card.
- **A condição é `open -> pending`**, a mesma do evento `ticket.returned`, e não
  `status === "pending"` solto: trocar de fila na espera não é devolução.
- **Best-effort.** Falhar não impede a devolução: ticket na aba errada é
  incômodo, botão que não funciona é um atendimento preso com quem já saiu.
- **Só emite para a tela quando removeu de verdade.** Um emit por devolução de
  ticket que nunca esteve em Suporte é trabalho para todo mundo com a tela
  aberta, para nada.
- **O que pode desfazer o efeito:** `ticket.returned` RETOMA o agente de IA. Se
  o agente voltar a etiquetar o ticket como "Suporte", ele reaparece na aba — e
  aí a correção é do lado do agente.

### Entrar na coluna Suporte DEVOLVE o atendimento para a fila (2026-09-02)

O contrário da seção acima, e o buraco que ela deixava. A queixa foi *"movi um
card no Kanban para Suporte e ele não entrou na aba Suporte em Atendimentos"*.

Não era tempo real nem socket: o atendimento **não estava em condição de
aparecer ali**. As duas metades erravam o alvo em direções opostas:

| ação | status | etiqueta | onde caía |
|---|---|---|---|
| arrastar o card para Suporte | continua `open` | posta | **Equipe** |
| botão Retornar | vira `pending` | **removida** (seção acima) | **FixIA** |

Nenhuma das duas chega em `pending` **+** etiqueta, que é a régua da aba. Ou
seja: **não havia caminho nenhum para pôr de volta na fila de Suporte um
atendimento já aceito.**

Agora `SetTicketKanbanColumnService` devolve para `pending` com `userId: null`
ao entrar na coluna Suporte. Passa pelo `UpdateTicketService`, nunca por um
`ticket.update` cru — é ele que emite o `delete` da sala antiga e o `update` da
nova (o que move o card de aba na tela de todo mundo) e carimba a linha do
tempo.

#### A bandeira `paraFilaDeSuporte` desliga as DUAS coisas que o Retornar faz

1. **A etiqueta FICA.** Removê-la desfaria exatamente o que se pediu.
2. **`ticket.returned` NÃO é despachado**, ou seja **o agente de IA continua
   pausado**. Mandar para o suporte é pedir uma PESSOA; acordar o robô para
   responder por cima de uma fila humana é o oposto. O
   `DespausarAgenteInativoService` continua sendo a rede se ninguém pegar.

**Só de `open`.** Quem já está `pending` é o caso normal (a IA mandando para o
suporte, não há o que devolver), e `closed` não é ressuscitado por um arrastar
de card. Best-effort: falhar não desfaz a troca de coluna, que já aconteceu.

#### A automação `move_column` era uma SEGUNDA implementação

A correção acima subiu e **continuou não funcionando** para um caso. O que
fechou o diagnóstico foi contar, e não ler código — das 7 entradas na coluna
Suporte depois daquele deploy:

| | |
|---|---|
| passaram pelo `SetTicketKanbanColumnService` | **6 → viraram `pending`** |
| **não** passaram | **1 → ficou `open`** |

A que falhou (ticket 60986, Ritech) era a única **sem evento `column_changed`**
na linha do tempo — o carimbo mora no mesmo `if`, então ele é o teste de "esta
troca passou pelo serviço?". E `KanbanAutomationRuns` mostrou quem a moveu: a
automação "Varejo", com a ação `move_column`.

O `case "move_column"` do `ExecuteAutomationActionsService` era uma **cópia**
da troca de coluna — lia as colunas do quadro, apagava as outras tags e criava
a de destino na mão. Movia o card e mais nada: sem linha do tempo, sem carimbar
o `pipelineId`, sem o aviso de entrada no Suporte, sem as conversões de
Meta/Google e sem a devolução para a fila.

É literalmente a divergência que o comentário do `SetTicketKanbanColumnService`
já prometia evitar. A cópia é antiga; ela só apareceu quando o serviço ganhou
um comportamento que ela não tinha — **uma segunda implementação não dói no dia
em que nasce, dói no dia em que a primeira muda.**

Hoje `move_column` chama o serviço, com `actionUserId: null` (automação não tem
pessoa por trás). Ele **não dispara automações** — quem chama decide —, então
não há laço.

> **O que está provado, e o que não está.** O caminho do ARRASTAR foi medido em
> produção (as 6 acima, mais uma depois da correção). A metade da AUTOMAÇÃO tem
> teste e ainda **não foi observada em produção**: nenhuma automação com
> `move_column` rodou desde o deploy.

11 testes: 7 em `TicketServices/__tests__/SetTicketKanbanColumnService.suporte.spec.ts`
e 4 em `KanbanAutomationServices/__tests__/ExecuteAutomationActionsService.moveColumn.spec.ts`
— um deles afirma que `TicketTag` **não** é escrito na mão, para a cópia não
voltar.

**Sete specs passaram a mockar serviços novos** (`UpdateTicketService`,
`SetTicketKanbanColumnService`): os imports arrastam `config/auth`, que LANÇA
sem `JWT_SECRET`. Sem o mock a suíte nem **carrega** — não é um teste que
falha, é o arquivo que não abre.

### `ticket.returned` (2026-08-17)

Existe porque era um buraco: aceitar pausava o agente, encerrar retomava, mas
**devolver para a fila não mandava evento nenhum**. O atendente saía do
atendimento, ninguém assumia, e o agente continuava pausado — o cliente
escrevia e não recebia resposta de humano NEM de robô.

- A condição é a transição **`open → pending`**, não `status === "pending"`
  solto: é o que o botão faz. Ticket que já estava em `pending` e só mudou de
  fila não é devolução e não deve mexer no agente.
- **`userId` vai nulo de propósito** — é o estado real depois da devolução.
  Quem devolveu vai em **`previousUserId`**, campo que só este evento tem.

**O buraco irmão continua aberto, e é decisão em aberto:** reabrir um ticket
fechado (`closed → open`) só dispara `ticket.assigned` se quem reabre for
DIFERENTE de quem estava no ticket. Reabrindo o próprio ticket não sai evento,
o agente segue retomado e os dois respondem o mesmo cliente.

12 testes em `TicketServices/__tests__/` cobrem qual evento sai em cada
transição — inclusive os que **não** devem sair.

---

## O agente ficava pausado PARA SEMPRE naquele contato (2026-08-28)

Atendimento em **Equipe** sem nenhuma mensagem pelo prazo configurado volta
sozinho para **FixIA**, e com isso o agente de IA é retomado naquele contato.
Interruptor por empresa em Configurações › Opções › AUTOMAÇÃO (IA), ao lado da
lista de webhooks.

- Núcleo: `services/TicketServices/DespausarAgenteInativoService.ts`.
- Job: `agenteInativoMonitor` no `queues.ts`, cron `*/10 * * * *`.
- Chaves: `Settings.despausarAgenteInativo` (`enabled`/`disabled`) e
  `Settings.despausarAgenteHoras` (inteiro, 1 a 168, padrão **3**).

### Aceitar pausa, devolver retoma — e devolver era só um botão

O agente pausa em `ticket.accepted` e retoma em `ticket.returned` / 
`ticket.closed`. Só que devolver dependia de alguém apertar **Retornar**, e
ninguém aperta. O atendente fala com o cliente, a conversa morre, e o contato
fica com o robô mudo: o lead volta a escrever dias depois e não encontra
atendente (o card está em Equipe, no nome de alguém) **nem** agente.

Medido antes de escrever, em 2026-08-28:

| | |
|---|---|
| Atendimentos em `open` | **2.956** |
| Parados há mais de 3h | **2.708** |
| Parados há mais de 24h | ~2.300 |
| Maior fila numa empresa | 409 (Referência Cell), 408 (Heisentech), 363 (Ótica) |

**Não é caso raro: é o estado normal da operação.** Como o fechamento
automático por inatividade está desligado por decisão (`expiresTicket = 0` nas
conexões), nada esvaziava a aba Equipe.

### Alcance: todos os `open`, com dono ou sem

Decisão do Fabio em 2026-08-28. Só **~250 dos 2.956** têm `userId` — o resto
foi aceito pelo eco da Coexistência (`AcceptTicketFromPhoneReply`), que não
traz identidade. **Nos dois casos o agente foi pausado**, então recortar por
"tem atendente" deixaria de fora justamente as lojas que atendem pelo
aparelho, que é onde o passivo está.

#### … a menos que a empresa peça para PRESERVAR o vendedor (2026-09-16)

`Settings.despausarAgentePreservaAtendente` (`enabled`/`disabled`), o
terceiro seletor do bloco AUTOMAÇÃO (IA): **"Atendimento com vendedor
atribuído → Manter com o vendedor"**. Pedido do Fabio.

Ligado, o `open` com `userId` preenchido **nem vira candidato** — fica em
Equipe no nome da pessoa e o agente continua pausado; só o sem dono (o aceite
pelo celular, que é a maioria) volta para a fila. É a diferença entre "o robô
calou e ninguém está olhando" e "alguém assumiu de propósito e quer ficar com
o lead até o fim".

- **Ausente = desligado**, o comportamento de antes: nascer ligada mudaria num
  deploy o que o job já faz nas empresas que o ligaram, e o sintoma seria "o
  agente parou de voltar" sem ninguém ter mexido.
- **O filtro é no `where`, não em memória.** Uma peneira depois da leitura
  devolveria zero para sempre numa empresa cujos 200 candidatos mais parados
  fossem todos de vendedor — os mesmos 200 viriam sempre na frente. Mesma
  armadilha que `CANDIDATOS_POR_RODADA` existe para evitar.
- O preço: com isto ligado, o atendimento de um vendedor que esfriou fica com
  o robô mudo até alguém finalizar ou devolver à mão. É o que foi pedido, e a
  tela escreve isso.

3 testes a mais no spec do serviço (29 no total).

### A régua é a última INTERAÇÃO, e ela exige as DUAS medidas

O candidato sai por `Tickets.updatedAt` (barato, indexado) e é **conferido
contra a última mensagem** do atendimento. Os dois passos são necessários, e
isso foi medido:

- **`updatedAt` sozinho mente para o lado perigoso**: **118 dos 2.956** abertos
  têm mensagem gravada DEPOIS dele. Por ele, essas conversas parecem paradas —
  e devolver conversa viva põe o robô respondendo por cima do atendente, o pior
  defeito que esta função pode ter.
- **A última mensagem sozinha mentiria para o outro lado**: quem acabasse de
  aceitar um atendimento parado há dias seria despachado no minuto seguinte,
  sem chance de trabalhar.

Exigindo os dois, o instante que vale é o mais RECENTE — sempre o lado
conservador. A conferência é **uma consulta agregada por lote**
(`MAX(createdAt) GROUP BY ticketId`), a mesma forma do `PainelAoVivoService`,
que mede 68 ms sobre as 446 mil mensagens da IBTECH; um `findOne` por ticket
seriam 200 consultas a cada dez minutos, para sempre.

### Teto de 50 por rodada, e por que ele existe

Ligar o interruptor numa empresa com 409 vencidos dispararia 409 webhooks
contra o agente dela de uma vez — e 2.708 se todas ligassem juntas. Com 50 a
cada 10 minutos a maior fila drena em ~1h20, e o passivo é evento único: no dia
seguinte a rodada devolve um punhado.

**O job lê 4× o teto em candidatos**, e isso não é folga por gosto: lendo
exatamente 50, uma empresa cujos 50 mais antigos tivessem todos conversa
recente não devolveria nada — nem nessa rodada nem em nenhuma das seguintes,
porque os mesmos 50 viriam sempre na frente. O job travaria em silêncio.

### Detalhes que não são preferência

- **Passa pelo `UpdateTicketService`, nunca por um `update` próprio.** É ele
  que dispara o `ticket.returned` — o evento que RETOMA o agente, que é a razão
  de tudo isto existir —, tira o card da coluna **Suporte**, faz o atendimento
  cair na aba FixIA e emite os sockets que movem o card na tela de quem estiver
  com ela aberta. Um `ticket.update({status:"pending"})` cru mudaria o status no
  banco e deixaria o agente pausado, ou seja, não faria nada do que foi pedido.
- **Nasce DESLIGADO, ao contrário do `assignmentAlert`.** Ligar devolve
  centenas de atendimentos e reativa o robô em centenas de conversas: é decisão
  de quem opera, não efeito de um deploy.
- **A linha do tempo não credita quem não fez nada.** A devolução vai com
  `actionOrigin: "system"`, e o `returned` passou a gravar `via` no payload e a
  deixar o autor NULO nesse caso — sem isso o fallback para `oldUserId`
  escreveria *"Fulano devolveu o atendimento para a fila"* num momento em que o
  Fulano estava dormindo. O marcador escreve **"Devolvido para a fila por
  inatividade — estava com Fulano"**. É a mesma armadilha que a automação
  "Vincular Responsável" já obrigou a tratar no aceite.
- **Nada é dito ao cliente.** Devolver é reclassificação interna; um aviso
  seria o CRM anunciando ao cliente que o atendimento dele esfriou. Conferido
  linha a linha: o bloco de "mensagem automática de transferência" do
  `UpdateTicketService` exige `!isNil(userId)` ou `!isNil(queueId)`, e aqui os
  dois são nulos.
- **O contador de não lidas é RESTAURADO depois da devolução.** O
  `UpdateTicketService` começa por `SetTicketMessagesAsRead`, que zera
  `unreadMessages` — honesto no botão Retornar, apertado por quem acabou de ler
  a conversa, e desonesto aqui: o job não leu nada. Medido: **1.843 dos 2.717**
  vencidos têm o contador em 1, e sem isso a primeira rodada apagaria o badge
  de "cliente escreveu e ninguém respondeu" em quase dois mil cards, justamente
  na aba onde a equipe procura o que atender.

  Restaura o **valor exato**, nunca um recontado. Reusar o
  `MarcarComoNaoLidoService` era o caminho óbvio e está errado: ele tem
  **piso 1**, porque a intenção de quem clica no botão é ver o card marcado —
  e aqui isso inventaria badge nas 874 conversas cuja última mensagem foi
  NOSSA, ou seja, em que quem deve resposta é o cliente.
- **O retorno do `UpdateTicketService` é CONFERIDO.** Ele engole o próprio erro
  e devolve `undefined`: sem conferir, o resumo diria "devolvido" para um
  atendimento que continua em Equipe com o agente pausado. É o defeito que fez
  um script de reclassificação relatar "3 movidos, 0 falhas" com os três
  parados.
- **Prazo inválido NÃO cai no padrão**: a empresa fica de fora e sai um WARN.
  Um "0,5" digitado por engano caindo calado em 3h faria a empresa operar com
  um prazo que ninguém configurou, sem como descobrir por quê. A tela recusa o
  valor antes, com o motivo à vista.
- **Mensagem `importedHistory` não conta como interação.** Ela é gravada com a
  data ORIGINAL — nunca seria "recente" e, quando fosse (uma importação rodando
  hoje), afirmaria conversa onde ninguém falou.
- **Só `open`, e não-grupo.** `pending` e `closed` já estão com o agente
  retomado: devolvê-los seria mais um evento para o agente sem nada ter mudado.
- **Fila de job própria**, não uma carona no `userMonitor` (que roda de minuto
  em minuto): misturar transformaria o teto por rodada numa rajada dez vezes
  maior.
- **Empresas em série e ordenadas por id**, pela mesma razão do
  `handleSincronizarCatalogos`: em paralelo, N empresas ligadas disparariam
  N × 50 webhooks ao mesmo tempo, e ordem estável é o que torna o log de uma
  rodada comparável com o da anterior.

### O que ele NÃO resolve

O atendimento devolvido vai para **FixIA, que também não se limpa sozinha** —
o fechamento automático está desligado. Ou seja, isto transfere o acúmulo de
uma aba para a outra; o que muda, e é o pedido, é que o **agente volta a
atender** aquele contato. Quem quiser esvaziar a fila de verdade liga o
`expiresTicket` da conexão ou roda o `fecharAtendimentosInativos`.

23 testes em
`TicketServices/__tests__/DespausarAgenteInativoService.spec.ts`.

---

---

## A ficha do cliente: a segunda memória, dividida com o agente (2026-08-20)

Na gaveta do atendimento, um bloco **Ficha do cliente** com os campos que a
empresa cadastrou (Nome, Endereço, Aparelho/modelo, Interesse, Forma de
pagamento, Observação da equipe). O agente de IA lê e preenche; o que uma
pessoa salva ali fica **fixado** e ele nunca mais reescreve.

### Não dá para ser um campo só — e é isto que decide o desenho

O agente já guardava memória sobre cada lead, em `leads.observacoes` no
Supabase. Só que ela é **texto livre reescrito inteiro** a cada classificação
(`lib/classificar.ts`, cujo prompt manda INCORPORAR o que for novo à memória
atual e descartar ruído; `lib/atendimento.ts` grava por cima). Roda nos 4
primeiros turnos e depois a cada 3.

Editar aquele texto pelo CRM não protegeria nada: a próxima mensagem do cliente
apagaria ou parafrasearia o que a pessoa digitou, **sem erro em lugar nenhum**.
Não existe como proteger um pedaço de um texto que um modelo reescreve.

Daí campos com DONO, e a memória livre **intocada** — ela continua sendo o que
o agente anota sozinho sobre a conversa.

| | Quem escreve | Quem lê |
|---|---|---|
| `leads.observacoes` (a de sempre) | só o agente | agente |
| `ContactAgentFields` / `lead_ficha` | agente **e** equipe, campo a campo | os dois |

### A trava é uma condição no WHERE, não um `if`

```ts
ContactAgentField.update({ value }, { where: { id, pinned: false } })
```

Zero linhas afetadas = alguém fixou, e o agente desiste. Não é
ler-comparar-gravar: entre a leitura e a escrita cabe um atendente clicando em
Salvar. Mesma técnica do `MoveStockService`.
No Supabase é `.eq("travado", false)` seguido de um insert que não faz nada em
caso de conflito.

**A instrução no prompt existe também**, mas como cortesia: ela evita o modelo
gastar um turno tentando gravar um campo que vai ser recusado. Ela nunca é a
garantia — modelo desobedece, coluna não.

### O agente ENXERGA a ficha: é um segundo bloco no prompt

Abaixo do `# Memória sobre este cliente` de sempre entra
`# Ficha do cliente (confirmada pela equipe)`, com precedência escrita com
todas as letras (`lib/ficha.ts`). As duas memórias **vão** se contradizer — a
livre é a impressão do modelo sobre a conversa, a ficha é o que alguém conferiu
— e sem dizer qual vale, o modelo escolhe a que estiver mais perto no texto.

O ganho prático está numa frase do bloco: **não perguntar ao cliente o que já
está escrito ali**. Alguém digita o endereço no CRM e o agente para de pedir.

**A ficha entra também no `classificarLead`.** Sem isso a memória livre carrega
a informação velha para frente e a contradição volta sozinha três turnos
depois: a ficha corrigindo o prompt e a memória dizendo o contrário.

### Os dois trajetos reusam o que já existia

| Direção | Rota | Autenticação |
|---|---|---|
| Agente → CRM | `POST /api/leads/ficha` | `tokenAuth` (token da CONEXÃO), como `/api/kanban/lead` |
| CRM → Agente | `POST {agente}/api/crm/<clienteId>/ficha` | `CRM_SECRET`, como o `pausar`/`retomar` |

**O CRM já sabia o endereço, o cliente e o segredo do agente**: os três estão
dentro do `automationWebhookUrl` que cada empresa tem em `Settings`
(`.../api/crm/<cliente>/evento?secret=...`). `derivarUrlDaFicha` troca o último
segmento por `ficha` — zero configuração nova nas empresas já ligadas.
`agentFichaUrl` sobrepõe, para o dia em que alguma apontar para outro lugar.

O segredo **não foi movido nem duplicado** para uma chave nova: ele já mora
naquela URL, e `GET /settings` devolve tudo para qualquer usuário logado — uma
segunda cópia só aumentaria a superfície do mesmo problema.

### A resposta do agente para o CRM devolve a ficha INTEIRA, e isso é o auto-conserto

O `POST /api/leads/ficha` responde com todos os campos e o `pinned` de cada um.
É por aí que o agente descobre o que a equipe fixou **sem depender do push de
ida ter chegado**: se ele falhou (deploy, rede, empresa sem webhook), a
primeira gravação do agente traz de volta a versão que vale, e o campo travado
passa a ser respeitado sem ninguém fazer nada.

### O vão circular da lista de campos

O agente só oferece a ferramenta `salvar_ficha` quando conhece os nomes dos
campos — e os nomes chegariam junto de uma ficha preenchida, que só existe
depois de ele gravar. Por isso o `PUT /agent-fields/list` **empurra a lista ao
agente na hora**, sem telefone nenhum (`EnviarListaAoAgenteService`), e a rota
do agente aceita corpo só com `lista`.

Enquanto o admin não abrir **Configurações › Ficha do cliente**, a lista chega
vazia ao agente e ele não grava nada — a ficha aparece na tela (o CRM cai nos
campos sugeridos) mas fica só para pessoas. É opt-in por empresa, de propósito.

### Detalhes que não são preferência

- **No CONTATO, não no ticket.** A memória do agente é por telefone. Presa ao
  atendimento, a ficha sumiria no atendimento seguinte do mesmo cliente.
- **Rota própria, não um campo no `ShowTicketService`.** O contato lá vem com
  `attributes` restrito a cinco colunas de propósito, e a lista de atendimentos
  é paginada — texto de ficha não viaja em toda listagem. Mesma régua que
  manteve o corpo do anúncio fora do payload do Kanban.
- **Não reusa `ContactCustomFields` (o `extraInfo`).** O `UpdateContactService`
  faz reconciliação destrutiva: o que não vier no array enviado pela tela é
  `destroy`. Qualquer pessoa salvando o cadastro do contato apagaria a ficha
  inteira, calada. Aquela tabela também não tem `companyId`, não tem dono por
  linha e o `value` é `varchar`.
- **Salvar fixa SÓ o que a pessoa mexeu.** Mandar a ficha inteira congelaria de
  uma vez tudo que o agente havia preenchido: quem corrigiu o endereço travaria
  o interesse e o aparelho sem saber, e o agente pararia de atualizar para
  sempre.
- **Esvaziar um campo DEVOLVE ele ao agente** (a linha é apagada), em vez de
  fixar um vazio. Fixar nada seria proibir o preenchimento para sempre, e
  ninguém lê um campo em branco como uma proibição.
- **O agente só grava campo que a empresa cadastrou**, e o `campo` da ferramenta
  é um **enum** da lista. Com texto livre o modelo inventa meia dúzia de nomes
  para a mesma coisa (endereço, endereco de entrega, onde mora) e a ficha vira
  lixo. O que não couber na lista ele guarda na memória livre.
- **O nome gravado é o da LISTA**, não o que o agente mandou: "endereco" vira
  "Endereço", senão o `pinned` que a equipe fixou não casaria com a linha nova.
  Maiúscula e espaço não contam, **acento conta** — a mesma régua do modelo de
  Kanban, e as duas pontas usam a mesma (`chaveDeCampo`, nos dois repositórios).
- **Campo travado nunca volta do agente ao CRM**, nem se o valor divergir: ele
  veio de lá, e devolvê-lo sobrescreveria o que a equipe acabou de fixar.
- **Tirar um campo da lista não apaga o que já foi preenchido** — ele aparece no
  fim da ficha. Apagar destruiria o que uma pessoa digitou por causa de uma
  edição na configuração, sem aviso nenhum.
- **O envio ao agente vai SEM `await` no fim do turno.** Naquele ponto a
  resposta ainda não saiu para o cliente, e uma ida ao CRM atrasaria o WhatsApp
  dele. Com `catch` próprio: rejeição não tratada derruba o processo no Node.
- **Falha no push aparece na TELA**, não só no log. Ficha que travou no CRM e
  não chegou ao agente faz a pessoa acreditar que ele já sabe o endereço, e ele
  continua perguntando.
- **Qualquer atendente edita.** Quem está na conversa é quem descobre o
  endereço; exigir admin faria a informação se perder. Fica gravado quem fixou e
  quando. Só a LISTA de campos é de admin.
- **O socket atualiza a gaveta aberta**, mas nunca por cima do que a pessoa está
  digitando — só o campo que ela não tocou.

41 testes: 29 no CRM (`services/ContactAgentFieldServices/__tests__/`) e 12 no
agente (`tests/ficha.test.ts`).

### Para subir

1. **CRM**: a migration `20260820120000-create-contact-agent-fields` roda
   sozinha no start do backend.
2. **Agente**: rodar `supabase/alter-ficha.sql` no Supabase **à mão** — aquele
   projeto não tem migration automática. Sem isso a leitura da ficha devolve
   lista vazia e avisa no log; nada quebra, a feature só não funciona.
3. Conferir se o `automationWebhookUrl` das empresas carrega o `?secret=`. Se
   não carregar, o push do CRM para o agente responde 401 e o motivo aparece na
   tela.

### Importar a Central de Cadastros da loja (2026-09-10)

```bash
# 1. o PDF vira JSON, fora do repositório (ver "o parser" abaixo)
docker cp cadastros.json <container>:/tmp/cadastros.json
docker exec <container> node dist/scripts/importarFichaDeCadastros.js \
  /tmp/cadastros.json 19 --simular --criar-contato
```

`--simular` · `--criar-contato` · `--sem-email` · `--limite=N`.

A loja emite uma "Listagem de Pessoas" no sistema de cadastros dela, e o CRM
não tinha como aproveitar. Medido na **FortMaxx (empresa 19)** antes: 2.948
contatos e **2 com ficha preenchida**. Depois: **195**, com 768 linhas — 180 dos
199 cadastros gravados, em 193 contatos, 71 deles criados na importação.

Regras em `helpers/cadastroDaCentral.ts` (27 testes); o script é
`scripts/importarFichaDeCadastros.ts`.

#### Grava pelo caminho do PAINEL, e o `userId` virou nulável

`SalvarFichaPeloPainelService` fixa o campo, emite o socket da gaveta e
**empurra a ficha ao agente de IA**. Um `INSERT` em `ContactAgentFields`
gravaria no banco e deixaria o agente sem saber: ele seguiria perguntando o
endereço que já está na tela, e a ficha só chegaria até ele quando ele mesmo
escrevesse algo (é a resposta do CRM que devolve a ficha inteira).

`userId` passou a aceitar **nulo** — ninguém clicou. Carimbar um admin faria a
gaveta creditar a uma pessoa um dado que ela nunca digitou, a mesma mentira que
o `actionOrigin: "system"` evita na linha do tempo.

#### O relatório CORTA valores na largura da coluna

Não é a extração: `pdftotext -layout` devolve o mesmo. **59 dos 172 CEPs** vêm
incompletos (`CEP: 65.066-8`) e 9 telefones também.

**Telefone truncado é descartado, e é a decisão mais importante daqui.** Um
número com um dígito faltando não "falha" — ele acha **outro contato**, e a
ficha de um cliente iria para outro. Quem separa os dois é o FORMATO, não a
contagem:

| escrito | dígitos |
|---|---|
| `(98) 9 8719-3786` | 11 |
| `(98) 3303-4760` | 10 |

`(98) 8 6041-696` tem 10 dígitos — tamanho de fixo válido — mas o espaço depois
do primeiro dígito diz que eram 11. Contar dígitos sozinho o aceitaria.

**E o espaçamento também não basta sozinho: ele é AMBÍGUO.** O relatório escreve
`(98) 8 2996-104` para um número que existe e está completo — conferido, é o
contato 57369 "Carmem Lúcia", `559882996104`, com o nome do cadastro ("Carmem
Lucia Lopes") confirmando. Então dez dígitos nesse espaçamento nem são
descartados nem confiados: servem para **procurar** contato — se casar, o próprio
CRM testemunha que o número existe — e **nunca para criar** um. Recupera 2
casamentos, os dois com o nome batendo.

**O CEP cortado FICA.** É a parte menos usada do endereço, a rua e o bairro
continuam certos, e completá-lo por proximidade inventaria uma localização.

#### Parte dos telefones vem SEM parênteses, colada no anterior

`"(98) 8528-325398982611000"` são **dois** números. Medido: 9 registros assim, 8
com número válido — e um deles (cod 1619) tinha só esse, então exigir os
parênteses o deixava de fora inteiro e outros dois não alcançavam contato que já
existia. A sobra vale como telefone com **exatamente** 10 ou 11 dígitos e DDD de
verdade: é o que a separa de uma cauda (3 ou 4 dígitos) e de um trecho sem DDD
(`33321001`).

#### O conflito é decidido DEPOIS de criar o contato, e a ordem custou uma execução

Dois cadastros que compartilham telefone e ainda não têm contato passavam os
dois: o primeiro **criava**, o segundo **encontrava** (o
`CreateOrUpdateContactService` procura pelas variantes do 9º dígito), e as duas
fichas caíam no mesmo contato com a última vencendo em silêncio — exatamente o
que a regra existe para impedir.

| | |
|---|---|
| um cadastro com VÁRIOS contatos | grava em todos (a mesma loja com fixo e celular) |
| um contato disputado por cadastros do **mesmo cliente** | grava UM deles — ver o desempate abaixo |
| um contato disputado por cadastros **diferentes** | **ninguém grava**, e os dois vão para o relatório |

**Os 5 casos da FortMaxx são todos o mesmo cliente cadastrado duas vezes na
loja**, e é por isso que barrar os cinco era desperdício. `mesmoCliente` =
documento igual **OU** nome igual, e um critério só não bastaria: 738/776 e
1588/1589 têm o mesmo documento com nome fantasia diferente ("MINI MIX" e
"CARLOS CONSTRUÇÕES"), enquanto 867/927 e 1277/1366 têm o mesmo nome com
documentos diferentes (dois CPFs, e um CNPJ com um CPF da mesma pessoa).

Não é frouxo: os dois lados já dividem o mesmo telefone, então a pergunta não é
"quem são estas duas empresas no mundo" e sim "estas duas linhas descrevem quem
atende neste número".

O desempate tem ordem, e ela não é indiferente:

1. **o que JÁ está gravado vence** — trocar a ficha de lugar mexeria numa linha
   correta só para deixar outro código nela;
2. senão a **data de cadastro mais recente**, que nos casos reais é a que traz o
   dado corrigido ("TRAVESSAA" virou "TRAVESSA", o número "1" virou "01");
3. empate de data (1588 e 1589 são do mesmo dia) cai no **maior código**, só
   para o resultado não depender da ordem do arquivo.

Sem os registros em mãos, `separarConflitos` continua barrando os dois: quem não
os passa não pode afirmar que é o mesmo cliente.

#### Campo vazio NÃO entra

O painel trata valor vazio como "devolva este campo ao agente" e **apaga a
linha**. Cadastro incompleto de um cliente não pode apagar o endereço que a
equipe descobriu na conversa. E cadastro sem endereço não vem em branco: o
relatório imprime o **gabarito** (`, -/ CEP:`), que sem reconhecer viraria um
endereço feito de pontuação.

#### O que ele NÃO faz

- **Não renomeia contato que já existe.** O nome tem uma casa só, e nome posto
  por atendente não é sobrescrito. Os 11 contatos cujo nome é o próprio número
  são CONTADOS no relatório para quem opera decidir.
- **Não abre atendimento.** Conferido depois: **zero** tickets para os 71
  contatos criados. Cadastro de balcão não está esperando resposta, e abrir
  ticket despejaria dezenas de cards na FixIA — mesma decisão da roleta premiada.
- **Não sobrescreve e-mail já preenchido**; o que divergir vai para o relatório.
  O e-mail vai para `Contacts.email` (coluna nativa que a cobrança e a campanha
  leem), não para a ficha. Note que `CreateOrUpdateContactService` só grava
  e-mail ao **criar** — no contato que já existe é preciso gravar à parte.

#### O parser do PDF mora FORA do repositório

Mesma divisão do catálogo importado de PDF da Tupã. Três coisas que ele precisa
saber, e cada uma custou uma rodada:

1. **Cada página tem larguras de coluna diferentes** — 14 páginas, 14
   cabeçalhos, "CONTATOS" começando na coluna 31, 34, 36, 38 ou 39. As posições
   saem do cabeçalho **daquela** página.
2. **`Inválido` / `Documento Inválido` é anotação do relatório, não nome.** Ela
   tem de ser descartada ANTES de decidir onde o registro acaba — foi por fechar
   nela que o endereço do vizinho vazava.
3. **As colunas de um registro não começam nem acabam na mesma linha.** O
   endereço acaba no `CEP: …` (o que vem depois é do próximo) e, no telefone, o
   fragmento que começa com `(` é um número novo — os outros são continuação, e
   um que caia na faixa seguinte deixa o dono com um número truncado. Sem as
   duas regras, **13 dos 199 endereços saíam com a cauda do vizinho**.

#### O que ficou de fora, e por quê

Dezenove cadastros não têm linha de ficha, e só **15 clientes** ficaram
descobertos — os outros 4 são o cadastro gêmeo de quem já ficou coberto:

| | |
|---|---|
| **11 sem telefone no cadastro da loja** | 638, 1081, 1321, 1450, 1506, 1522, 1611, 1627, 1656, 1700, 1734. Sem número não há contato, e inventar um criaria uma pessoa que pode colidir com o WhatsApp de outra |
| **4 com telefone que não dá para usar** | 1175 (9 dígitos), 1628 (ambíguo que não casou com contato nenhum), 1265 (o 0800 da Caixa), 1205 — neste o **CPF foi digitado no campo telefone**: `029.333.233-97` e `(02) 9 3332-3397` são os mesmos dígitos |
| 4 cadastros gêmeos | 738, 867, 1366, 1589 — perderam o desempate, e o cliente está com ficha pelo cadastro irmão |

O conserto dos 15 é do lado da loja: preencher o telefone no cadastro e
reexportar. O script é idempotente — rodar de novo só acrescenta.

Retrato do "antes" em `/root/backups/ficha-19-antes-*.csv`,
`agentFieldList-19-antes-*.csv` e `contatos-19-antes-*.csv`. Os contatos criados
são os de **id > 167896**.


---

---

## Resumo da conversa por IA, com histórico (2026-11-18)

Gaveta **Dados do contato** do atendimento › **Resumo da conversa (IA)**
(`components/ContactAiSummary`). Pedido de cliente: gerar, salvar e atualizar
resumos.

- Tabela `ContactSummaries`, **uma linha por resumo** (histórico), do CONTATO
  (todos os atendimentos dele na empresa). Migration `20261118120000`.
- **Gerar**: lê as 600 mensagens mais recentes (`MAX_MENSAGENS_POR_RESUMO`;
  a tela avisa quantas ficaram de fora). **Atualizar**: resumo anterior + só as
  mensagens depois do `messagesUntil` dele → linha nova. **Gerar do zero**:
  linha nova lendo tudo. **Regravar** (ícone em cada item, com confirmação):
  refaz o MESMO período e substitui o texto daquela linha. **Editar**: texto à
  mão (`kind: "editado"`). Apagar: quem gerou ou admin.
- Rotas: `GET|POST /contacts/:contactId/summaries`,
  `POST /contact-summaries/:id/regravar`, `PUT|DELETE /contact-summaries/:id`
  (isAuth, empresa do token).
- **Quem gera é o AGENTE de IA, com a chave OpenAI do cliente** (decisão do
  Fabio, 18/11): `ContactSummaryServices/agenteResumo.ts` manda instruções +
  conversa para `POST <agente>/api/crm/<cliente>/resumo` (repo do agente,
  `lib/resumo-crm.ts`, `gpt-4.1-mini`, `obterChaveOpenAI`: a chave própria do
  cliente, senão a geral). O endereço sai do webhook de eventos
  (`.../evento?secret=` → `.../resumo`), preferindo o da conexão do atendimento
  (a Ritech tem dois agentes). **Nenhuma chave de IA mora no CRM.** Empresa sem
  agente ligado: botões desabilitados com o aviso. Sem crédito → 402 com a frase.
- O prompt mora no CRM (`helpers/resumoDaConversa.ts`); a conversa vai entre
  `<conversa>` e o prompt manda tratá-la como dado. Áudio vai pela transcrição,
  mídia vira rótulo, autor no vocabulário do PDF (`autorDaMensagem`).
- Uma geração por contato por vez (trava em memória, 409).

14 testes no CRM (`helpers/__tests__/resumoDaConversa.spec.ts`,
`ContactSummaryServices/__tests__/agenteResumo.spec.ts`) e 3 no agente
(`tests/resumo-crm.test.ts`).

## Taxa de agendamento nos Relatórios (2026-08-20)

Cartão **Taxa de agendamento** no resumo, gráfico **Agendamentos por mês**,
coluna **Agendou** na tabela e filtro **Agendamento**. Regra em
`services/ReportService/agendamento.ts`.

### São dois sinais, e eles não medem a mesma coisa

Medido na base inteira em 2026-08-20, antes de escrever:

| | |
|---|---|
| Têm o campo "Data de agendamento" | **91** |
| Estão na coluna "Agendado" | 69 |
| Têm os dois | 60 |

O **campo** é escrito pelo agente de IA no instante em que ele agenda
(`enviarCamposCustomizadosCrm`) e fica: é um **evento**. A **etiqueta** é a
coluna em que o card está agora, e o `SetTicketKanbanColumnService` a remove
quando o card avança: é **estado**.

Contar só pela etiqueta perderia os **31** que agendaram e já foram para
"Serviço finalizado"/"Fechado" — justamente os que deram certo — e faria a taxa
**cair conforme a equipe conclui os serviços**, o oposto do que ela deve
mostrar. Contar só pelo campo perderia os **9** que uma pessoa moveu à mão.

Daí a **união**, e `EXISTS` em vez de `JOIN`: com JOIN, quem tem os dois sinais
contaria 2 e o total do cartão passaria do total de atendimentos.

### Regra por NOME, como a aba Suporte

`"agendado"` e `"data de agendamento"`, comparados em minúsculas e sem espaço
nas pontas. É a mesma decisão da aba "Suporte" da lista de atendimentos, que
também acha a etiqueta pelo nome — e as 14 empresas com quadro montado usam
exatamente estes dois nomes (o do campo é o padrão do agente,
`CAMPOS_CRM_PADRAO.dataAgendamento`).

O preço é real: renomear a coluna para "Consulta marcada" zera a métrica em
silêncio. É por isso que a **cobertura vai colada** ao gráfico.

### A cobertura, que impede o gráfico de mentir

Os dois sinais só existem desde **2026-07-21** (campo) e **2026-07-23**
(etiqueta); junho inteiro tem zero. Sem a data escrita no subtítulo,
julho→agosto se leria como uma explosão de agendamentos que é só o começo da
coleta — a mesma armadilha que a cobertura do gráfico de motivos de finalização
evita. `INICIO_DA_METRICA` vai do servidor para a tela: duas versões da mesma
data divergiriam no dia em que alguém corrigisse uma.

### O corte é pelo mês de ABERTURA, e isso foi medido

**90 dos 92 agendamentos acontecem no mês em que a conversa começou.** Por isso
o gráfico mensal agrupa por `Ticket.createdAt`, o mesmo corte do resto da tela
— o cartão continua batendo com a tabela embaixo dele, e o deslocamento é de
dois casos.

### A comparação é com o PERÍODO ANTERIOR de mesma duração

`helpers/periodoAnterior` — **extraído do `DreService`**, onde era privado. Duas
implementações da mesma janela divergiriam justamente na borda (um mês de 31
dias comparado com um de 30).

- **Reusa o `buildWhere` com as datas trocadas**, e não uma consulta própria: os
  outros filtros da tela precisam valer nos dois lados, senão a comparação seria
  entre recortes diferentes e a variação não significaria nada.
- **Sem período escolhido não há comparação** (`null`). Inventar "o mês passado"
  para quem não filtrou faria a tela comparar um recorte que ninguém pediu.
- **A variação é em PONTOS percentuais.** De 4% para 8% a variação relativa
  diria "+100%", que num número que já é percentual se lê como se a taxa tivesse
  virado 100%.
- Consulta própria porque precisa do mesmo `where` com outras datas; enfiá-la na
  consulta de agregados exigiria montar o filtro duas vezes no mesmo SQL.
- **A variação só sai quando o período anterior INTEIRO teve coleta.** Pego na
  verificação do próprio deploy: a Ótica Ipês em agosto compara com julho, e
  julho tem **10 dias** de coleta contra 31 de agosto — o cartão mostrava
  "-4,1 p.p.", que se lê como queda e é só o mês anterior pela metade. Sem
  cobertura completa a tela diz "período anterior sem coleta completa" em vez
  de um número que não dá para confiar.

### Detalhes que não são preferência

- **A taxa é calculada no SERVIDOR.** Ela aparece no cartão, na barra e na dica;
  três contas separadas divergiriam no arredondamento — "8,0%" no cartão e
  "7,9%" na barra, sem nada explicando.
- **Sem atendimento no período a taxa é `null`, nunca `0%`.** "Nenhum
  agendamento em zero conversas" e "nenhum em 500" são coisas diferentes, e o
  zero afirmaria um fracasso que não aconteceu. Mesma régua do `Number(null)`
  dos tempos de resposta.
- **A coluna da tabela sai de uma consulta à parte**, e não de um `literal` nos
  `attributes`: com `limit` mais o include de etiquetas o Sequelize pagina numa
  subconsulta, e foi exatamente isso que já quebrou esta consulta antes
  (_column Ticket.contactId does not exist_). São 30 ids por página.
- **O filtro usa a MESMA expressão do cartão** (`condicaoDeAgendamento` sobre
  `AGENDOU_SQL`). Valor fora de `yes`/`no` é ignorado, não escapado — a mesma
  régua dos status e das plataformas, porque tudo aqui é SQL cru.
- **As quatro contagens de coluna subiram juntas** (`TableHead`, a linha, o
  `TableRowSkeleton` e o `colSpan` do `EmptyState`): 11 → 12.

Custo medido em produção: **130 ms** na empresa 4 no mês de agosto.

Taxas reais de agosto, para calibrar expectativa: MacPhone 8,3% · Ótica Ipês
8,0% · Smart Case 4,9% · RaphaTech 4,7% · Jacell 3,2% · IBTECH 0,7%.

29 testes em `services/ReportService/__tests__/agendamento.spec.ts` e no
`TicketsReportService.sql.spec.ts`, incluindo os que olham a **string passada
ao driver** — as duas quebras de SQL cru que este projeto já levou não aparecem
no `tsc` nem em teste com model mockado.

---

---

## Agendamentos por produto e marca (2026-10-05)

Painel **Agendamentos por produto e marca** em `/reports`, ao lado do gráfico
"Agendamentos por mês"; produto · marca · modelo embaixo do selo "Agendou" na
lista; `scheduledByEquipment` em `/api/reports/summary`. Regra em
`services/ReportService/equipamentoDoAgendamento.ts`. Pedido do Fabio.

- **A fonte são os campos do CARD** (`TicketCustomFields`), que o agente grava
  no mesmo POST da "Data de agendamento": "Tipo de equipamento" (= produto),
  "Marca" e "Modelo". Os nomes aceitos são os de `NOMES_POR_CAMPO`
  (`camposDaOsPelaFicha`), os mesmos da O.S. automática. A ficha do contato
  fica de fora: é do contato, não do agendamento.
- **Medido no dia**, nos 1.696 agendados da base: 857 com tipo, 620 com marca,
  595 com modelo. Por isso a **cobertura vai no subtítulo** ("dos N, X têm
  produto e Y têm marca"); quem não tem nenhum dos dois fica fora da tabela.
- **"Agendou" é a régua de `agendamento.ts`**: a CTE `equip` depende da `agend`
  e só lê quem agendou. O `companyId` entra na leitura dos campos.
- **Agrupa sem maiúscula e sem acento** (`expressaoSemAcento`), rotulando com a
  grafia mais usada (`mode()`). **Sinônimo e erro de grafia NÃO são juntados**:
  o valor é texto livre do agente, e "geladeira"/"refrigerador",
  "Electrolux"/"Eletrolux" saem em linhas separadas — salvo o que estiver em
  `SINONIMOS_DE_PRODUTO` (refrigerador → geladeira, microondas → micro-ondas)
  e `SINONIMOS_DE_MARCA` (Eletrolux → Electrolux), somado em
  `resumirEquipamentos`. Lista explícita, nunca por semelhança; vale só para
  a soma, a linha do atendimento mostra o texto do card.
- "Só produto" / "Só marca" são a mesma lista somada de novo na tela.
- O modelo sai só por linha, nunca na soma.
- Custo medido na produção: ~50 ms (IBTECH e Maxtec, setembro em diante).
- **O regex do SQL é `'\\s+'` com duas barras**, e o Bash do Windows come uma
  barra em heredoc: o arquivo e o teste foram gravados quebrados juntos e o
  teste passou. Confira com Grep depois de escrever regex por heredoc.

7 testes em `ReportService/__tests__/equipamentoDoAgendamento.spec.ts`.

---

## Espera na coluna Suporte (2026-08-20)

Dois cartões — **Espera no Suporte** e **Parados no Suporte** —, a coluna
**Espera no Suporte** na tabela e o filtro **Fila de Suporte**. Regra em
`services/ReportService/esperaNoSuporte.ts`.

A coluna "Suporte" é a fila de handoff: é para lá que o agente de IA move o card
quando desiste e precisa de gente, e é a mesma etiqueta que decide a aba
Suporte da lista de atendimentos.

### Estar na coluna NÃO é estar esperando

Medido nos 970 cards que estavam na coluna em 2026-08-20:

| situação do atendimento | cards | com resposta humana |
|---|---|---|
| `closed` | **567** | 100 |
| `open` | 328 | 266 |
| `pending` | 75 | **2** |

A operação **não esvazia o Suporte depois de atender** — na Jacell, 46 dos 47
cards já tinham resposta; na Loja Conectados, 24 de 25. Um cartão de "tempo na
coluna" diria que a IBTECH tem 511 leads parados há 183 h, quando a maioria já
foi atendida e só ninguém moveu o card.

Daí **dois números, porque são duas perguntas**:

- **Espera no Suporte** — de quem entrou na coluna e FOI respondido: quanto
  demorou até uma pessoa responder.
- **Parados no Suporte** — quem ainda não teve resposta humana e não está
  fechado, com há quanto tempo espera e o pior caso.

O `status <> 'closed'` carrega sozinho a maior correção da métrica: são 567
cards fechados na coluna, e sem ele eles dominariam o número.

### O que conta como "resposta de atendente"

`Messages.origin IN ('user','phone')` — o painel e o eco da Coexistência —
**depois** do instante em que o card entrou na coluna.

#### A mensagem IMPORTADA conta aqui, ao contrário do resto do relatório

Corrigido em 2026-08-20, depois de o cartão da IBTECH dizer **18 parados** com
a operação vendo 6 (e 4 contra 1 no período do mês).

A métrica usava o `GUARDA_DE_ENVIO` de `canalDeResposta`, que descarta
`importedHistory`. Lá isso está certo: a âncora é a **abertura do ticket**, e
conversa antiga anexada a um atendimento real entraria como se fosse dele. Aqui
a âncora é muito mais apertada — a **entrada na coluna Suporte** —, e uma
mensagem datada DEPOIS do handoff é uma resposta depois do handoff, tenha ela
chegado por webhook ou por importação. O `>= entrada` já faz o trabalho que o
`importedHistory` fazia.

Os 12 excedentes tinham resposta de gente, com nome e tudo — *"Jonazio, seu
equipamento ainda está..."* assinado pela Jamili, o orçamento da Nathalye —,
invisíveis só porque a conversa do Igor veio do CRM antigo em 18/08. **Não era
histórico velho colado num ticket: eram as respostas reais daqueles dias**, que
só existem no CRM porque foram importadas.

**Só a IBTECH muda.** Conferido nas 10 empresas com carimbo na coluna: nas
outras nove o número é idêntico com e sem o filtro, porque não têm importação
grande. É o tipo de defeito que aparece numa empresa só e por isso passa por
"o relatório está esquisito" em vez de virar chamado.

`RESPONDEU_DEPOIS_DO_HANDOFF` é a guarda própria desta métrica, e o teste
afirma que a palavra `importedHistory` **não** aparece no SQL — para ninguém
"consertar" isso de volta achando que faltava.

- **A IA não tira ninguém da fila.** `origin = 'ai'` e `'system'` ficam de fora:
  a pergunta é quanto tempo o cliente esperou por uma PESSOA. O lead foi mandado
  ao Suporte justamente porque o robô desistiu.
- **Resposta anterior à entrada não conta.** O que veio antes é a conversa que
  levou ao handoff, não o atendimento dele.
- **`origin` nulo fica fora**: é resposta anterior a 07/08/2026 e não dá para
  afirmar que foi gente.

### Mediana, e a amostra colada

Na IBTECH a mediana é **127 min** e a média **3.749 min (62 h)** — um punhado de
casos de dias leva a média para o espaço. Mesma régua já documentada nos tempos
de resposta.

Medianas reais de agosto: Heisentech 2min · Tupã 3min · Jacell 9min · AlexCell
11min · Loja Conectados 18min · Ótica 47min · MacPhone 49min · Referência 83min
· RaphaTech 121min · IBTECH 127min.

E o que a métrica revelou: **135 leads sem resposta humana nenhuma**, o pior há
**702 h (29 dias)**. Ótica Ipês com 18 parados (mediana 425 h) e Referência Cell
com 30 (mediana 403 h).

### O carimbo de entrada some quando o card sai da coluna

`TicketTags.createdAt` é o instante em que o card entrou, e a linha é apagada
pelo `SetTicketKanbanColumnService` ao mover para outra coluna. **Não há
histórico de coluna neste banco**: quem já saiu do Suporte não entra em conta
nenhuma.

Na prática a perda é pequena, e isso foi medido: dos **1.160** cards em colunas
do Kanban, **970 estão em Suporte** — a operação quase não move cards para fora.
Mas a métrica só começa em **2026-07-22**, a primeira linha carimbada.

### Uma CTE, uma varredura — 5,0 s → 0,48 s

As expressões são correlacionadas. Usadas direto nos seis agregados do resumo, o
Postgres as avaliava seis vezes por ticket: **5,0 s** na IBTECH (1.287
atendimentos, 446 mil mensagens). Duas correções, na ordem em que importam:

1. **`esperaCte` calcula uma vez**, como o `enviosCte` ao lado já faz. → 1,65 s.
2. **A entrada sai de um JOIN**, não de subconsulta por ticket — e o INNER JOIN
   já descarta quem nunca passou pela coluna, levando o passo que toca em
   `Messages` de 1.287 tickets para **34**. → **0,48 s**.

O teste confere que `FROM "Messages" msup` **não** aparece fora da CTE: é a
diferença entre 0,5 s e 5 s, e nada no `tsc` acusaria a volta ao caminho lento.

### `helpers/etiquetaDeSuporte`, extraído

O nome da etiqueta morava em `RemoverEtiquetaDeSuporteService`, que importa os
models `Tag` e `TicketTag`. Quem só precisa do NOME carregava o Sequelize
inteiro — a mesma extração que o `numeroBrasileiro` sofreu ao sair de
`FindContactByNumber`, e aquele serviço reexporta a constante, então nada de
quem já a importava mudou.

Isso não é organização: sem a extração, o módulo de regras não compila fora do
contexto do app, e foi tentando gerar o SQL para validá-lo contra a produção que
o problema apareceu.

### Detalhes que não são preferência

- **Espera atendida em MINUTOS, fila parada em HORAS.** A primeira tem mediana
  de 2 a 127 min; a segunda chega a 702 h. A mesma grandeza nos dois deixaria um
  ilegível.
- **Acima de 48 h o cartão fala em DIAS** (`esperaLonga`, local em `Summary`).
  O `formatDuration` compartilhado não foi tocado — mexer nele trocaria de
  carona o que o Dashboard e os outros cartões mostram há meses.
- **Traço, e não zero, quando o card nunca passou pela coluna.** Zero de espera
  afirmaria uma fila que não existiu.
- **A linha em vermelho é quem ainda espera**, com o tempo contado até agora.
- **O filtro usa a MESMA expressão do cartão**; valor fora de `waiting` é
  ignorado, não escapado — tudo aqui é SQL cru.
- **As quatro contagens de coluna subiram juntas** (`TableHead`, a linha, o
  `TableRowSkeleton` e o `colSpan` do `EmptyState`): 12 → 13.

Custo medido em produção: **0,48 s** na IBTECH em agosto.

14 testes em `services/ReportService/__tests__/esperaNoSuporte.spec.ts` e 5 no
`TicketsReportService.sql.spec.ts`.

---

---

## Desempenho do relatório: 4,3 s → 1,4 s (2026-08-20)

Medido na IBTECH (empresa 9: 1.295 atendimentos em agosto, 441 mil mensagens),
chamando o serviço três vezes dentro do próprio container, com aquecimento.

| | |
|---|---|
| Antes | 4.331 ms |
| Depois | **1.399 ms** |

Nenhum número da tela mudou — as três correções são de forma da consulta.

### A armadilha, e ela apareceu TRÊS vezes

```sql
count(*) FILTER (WHERE <EXISTS correlacionado>)
```

No `WHERE` de um `count(*)` simples o Postgres transforma o `EXISTS` em
semi-join e o custo some. Dentro de `count(*) FILTER (...)` — com ou sem
`GROUP BY` — ele **não consegue**, e executa a subconsulta POR LINHA. Com 1.290
tickets e dois `EXISTS`, são 2.580 execuções por item do SELECT.

Onde estava, e quanto custava:

| Item | Custo |
|---|---|
| `monthlyScheduled` (gráfico mensal de agendamento) | **1.231 ms** |
| Consulta do período anterior | **969 ms** |
| `supw` da espera no Suporte (`(SELECT min(...))` por ticket) | **289 ms** |

Os três viraram `LEFT JOIN` + agregado, sobre listas já reduzidas a
`DISTINCT "ticketId"`. `agendamentoCte` resolve "agendou" uma vez por ticket e
serve o cartão, o gráfico e a comparação — o que de quebra garante que os três
contem do mesmo jeito.

`AGENDOU_SQL` **continua existindo** para o filtro e para a consulta por linha
da tabela: ali é uma expressão sobre 30 ids, e o custo não aparece.

### Como o culpado foi encontrado

Não por leitura do código — as três formas parecem inocentes. O caminho foi:

1. `ALTER SYSTEM SET log_min_duration_statement` por alguns minutos, para
   capturar a consulta REAL que o serviço monta (e `RESET` depois).
2. `EXPLAIN (ANALYZE, FORMAT JSON)` + um parser que ordena os nós pelo tempo
   PRÓPRIO (total menos o dos filhos). Foi ele que mostrou 1.220 ms fora de
   qualquer CTE.
3. Busca binária nos 36 itens do SELECT: montar a mesma consulta cortada no
   item 4, 8, 12, 16… O salto de 265 ms para 1.496 ms entre o 12 e o 16
   entregou o `monthlyScheduled`.

Duas hipóteses foram **descartadas por medição**, e vale registrar para não
serem investigadas de novo:

- **Não é o spill para disco.** Havia 27 MB indo para temp (`work_mem` = 4 MB),
  mas com `work_mem = 64MB` o spill zera e o tempo não muda (2.829 → 2.826 ms).
- **Não são as CTEs.** Trocando os 36 itens do SELECT por contagens triviais e
  mantendo todas as CTEs, a consulta cai para 714 ms — o custo estava nos itens.

### O que ainda dá para ganhar

`Messages` é varrida DUAS vezes para o mesmo recorte: uma no `msg`
(`messageTimes`) e outra no `envm` (`canalDeResposta`) — 384.875 e 429.408
linhas. Uma CTE base compartilhada economizaria ~180 ms, mas `messageTimesCtes`
é usado também pelo Dashboard, então mexer ali muda duas telas.

E o dado que enquadra tudo: **só 9,7% das mensagens da empresa 9 são de agosto**
(42.853 de 441.189). Empurrar o período para dentro das CTEs de `Messages` seria
o maior ganho possível — **mas muda números**: o `msg` não tem a guarda
`m."createdAt" >= t."createdAt"` que o `GUARDA_DE_ENVIO` tem, então hoje ele
enxerga as 34.958 mensagens do histórico da Coexistência penduradas em tickets
reais. Cortar por data corrigiria o "Tempo até a 1ª resposta" de carona — é uma
correção, não uma otimização, e precisa ser decidida como tal.

### Como medir de novo

O jeito honesto de comparar antes/depois sem derrubar nada: copiar o `dist` novo
para dentro do container que está no ar, num diretório à parte, e chamar o
serviço de lá.

```bash
TMPC=$(docker create crm-destaquese-backend:teste)
docker cp $TMPC:/app/dist /tmp/distnovo/dist && docker rm $TMPC
CT=$(docker ps -q -f name=crm-destaquese_backend)
docker cp /tmp/distnovo/dist $CT:/app/dist_teste
docker exec $CT node -e '...require("/app/dist_teste/services/ReportService/...")...'
```

Rodar container avulso não serve: a rede overlay do Swarm não é
`attachable`, e o container não enxerga o Postgres.

---

---

## O tempo de resposta media conversas de MESES antes do atendimento (2026-08-20)

Vale para os Relatórios **e para o Dashboard** — os dois usam a mesma
`messageTimesCtes`.

### O que estava acontecendo

O ticket **25094** da Tupã abriu em **12/08/2026**. O relatório media, como
tempo de resposta dele, duas mensagens de **19/05/2026** — 85 dias antes de o
atendimento existir — e contava **1 minuto**.

Não era caso isolado: **104 dos 117** pares contados na Tupã e **98 dos 268** na
Loja Conectados tinham as DUAS pontas anteriores à abertura do ticket.

Conversa velha e já resolvida tem pergunta e resposta coladas, então a mediana
era puxada para **baixo**. O número parecia ótimo justamente porque estava errado.

| Empresa | Antes (falso) | Depois (real) | Amostra |
|---|---|---|---|
| Tupa - Distribuidora | 1,0 min | **2,5 min** | 117 → **42** |
| Maycon - Loja Conectados | 2,4 min | **7,9 min** | 268 → 227 |
| Raphael - RaphaTech | 0,4 | 0,5 | 332 → 309 |
| Vini - MacPhone | 0,5 | 0,5 | 112 → 101 |
| Nasio - FortMaxx | 0,2 | 0,4 | 6 → 7 |

As outras **9 de 15 empresas não mudaram nada**.

A amostra cair diz a mesma verdade por outro ângulo: aqueles atendimentos nunca
tiveram uma resposta DENTRO deles para ser medida — o relatório fingia que
tiveram.

### A causa: são DUAS origens, e havia proteção para uma só

Conversa antiga é **anexada** ao atendimento real do contato (é o que faz o
painel mostrar a história contínua). Ela entra na CTE com data anterior à
criação do ticket e vence os dois `min()`.

| Origem | Marca `Messages.importedHistory`? |
|---|---|
| Importação de CSV de outro CRM | **sim** |
| Histórico de 180 dias da Coexistência | **não** — `GravarMensagemDoHistorico` grava com `origin: 'phone'` e a coluna fica `false` |

A CTE tinha `WHERE NOT m."importedHistory"`, que só cobre a primeira. **Só a
data separa a segunda.** Faltava `m."createdAt" >= f."createdAt"` — a mesma
guarda que o `GUARDA_DE_ENVIO` do canal de resposta já usava desde 2026-08-19,
e que o próprio comentário daquela CTE já descrevia como necessária.

É por isso que a IBTECH não mudou: o histórico dela veio por CSV e está marcado.
Quem mudou foi quem tem Coexistência.

### De carona, ~116 ms

A guarda reduz a varredura de `Messages` na CTE `msg`: 385 mil linhas → 35 mil
na IBTECH. As duas CTEs de mensagens caíram de 408 ms para 292 ms.

**O corte por data NÃO pode ser estendido ao `envm`.** Ele conta as respostas
que *não* passam na guarda (`msgImported`), e é isso que produz a classe **"Fora
do CRM"** — são 1.208 mensagens `fromMe` anteriores ao período só na IBTECH.
Cortá-las reclassificaria atendimentos de "Fora do CRM" para "sem resposta", que
é exatamente a mentira que aquela classe existe para evitar.

2 testes em `TicketsReportService.sql.spec.ts` conferem as DUAS proteções na CTE
e que o Dashboard continua compartilhando a conta.

---

## API dos relatórios, para fora do painel (2026-08-24)

```
GET /api/reports/summary
Authorization: Bearer <token da CONEXÃO>
```

Devolve o **resumo** dos Relatórios — os mesmos números dos cartões — para o
agente de IA, o n8n e qualquer BI. `routes/reportRoutes.ts` →
`ReportController.summaryViaApi` → `services/ReportService/ResumoParaApiService.ts`.

### Os números são os do painel POR CONSTRUÇÃO

`resumoDoRelatorio` foi **extraído** do `TicketsReportService`, e a tela e a API
chamam a mesma função. Uma consulta própria aqui divergiria, e a divergência
apareceria como *"o painel diz 1.295 e o robô diz 1.301"* — com o dono do
negócio sem saber em qual acreditar. É a mesma razão de o `buildWhere` ter uma
implementação só.

A extração é refactor puro: os 106 testes de `ReportService` passam sem
alteração, incluindo o `TicketsReportService.sql.spec.ts`, que confere a
**string que chega ao driver**.

### `tokenAuth`, e não há parâmetro de empresa

A empresa vem da **conexão**, como em `/api/products/search` e
`/api/kanban/lead`. Não existe `companyId` na query string de propósito:
aceitá-lo transformaria um token qualquer numa chave para o movimento de todos
os clientes do CRM. **Tem teste** que manda `companyId=9` e afirma que vale o da
conexão.

Lembre que `tokenAuth` **substitui o `req.params` inteiro** por
`{ whatsappId }` — por isso todo parâmetro vem de `req.query`, como nas outras
rotas externas.

Id de conexão de **outra** empresa em `whatsappIds` não vaza nada: ele entra num
`whatsappId IN (...)` que convive com o `companyId` da conexão, então a resposta
vem zerada.

### O período tem atalho, porque quem chama não sabe calcular data

`helpers/periodoDoRelatorio.ts`. `periodo=hoje | ontem | 7d | 14d | 30d | 90d |
mes | mes-anterior | tudo`, ou `dateFrom`/`dateTo` à mão (que **vencem** o
atalho). Uma ponta só é aceita — "de 01/08 até hoje" é pergunta legítima.

- **O dia civil é o do BRASIL, não o do servidor.** O `buildWhere` crava
  `-03:00` nas duas pontas e o `config/database.ts` também; o container roda em
  **UTC**. Calculando "hoje" pelo relógio dele, às 21h no Brasil o atalho viraria
  a data de amanhã e o relatório voltaria **zerado** — sem erro em lugar nenhum,
  e justamente nas horas mais movimentadas do dia. O teste usa
  `2026-08-24T02:30:00Z` de propósito: é a única hora em que o defeito aparece.
- **`7d` inclui HOJE** (hoje menos 6). É o que um painel quer dizer com "últimos
  7 dias"; 7 dias cheios antes de hoje deixaria de fora justamente o dia que
  quem pergunta está olhando.
- **`mes` é o mês corrente, do dia 1** — e não os últimos 30 dias. No dia 3 a
  diferença é de um mês inteiro.
- **O padrão é `30d`, NUNCA "tudo".** Sem período o `buildWhere` não filtra data
  e o resumo passa a descrever a base inteira — na IBTECH, 6.522 atendimentos
  desde fevereiro. O agente perguntado "como foi hoje?" responderia aquele
  número, e ninguém teria como notar: o valor é real, só não é do dia. Um
  recorte errado que parece certo é o pior resultado que esta API pode dar.
  `periodo=tudo` continua existindo, dito com todas as letras.
- **Atalho desconhecido e data mal formatada são ERRO (400), com a lista de
  opções dentro.** `periodo=semana` caindo num padrão calado faria o agente
  afirmar o número de um mês achando que é o da semana. E `2026/08/01` é o erro
  de digitação mais comum: o `buildWhere` o descarta em silêncio, então o
  chamador receberia 30 dias acreditando ter filtrado.
- A resposta **ecoa o período que valeu** (`periodo: {atalho, de, ate}`), e
  `de`/`ate` são `null` em `periodo=tudo` — preencher a data de hoje ali
  afirmaria um recorte que a consulta não fez.

### `conexao=atual`, por causa da Ritech

Quem chama não conhece `whatsappId` nenhum: o agente recebe um prompt e o n8n
guarda um token. `conexao=atual` é como ele pede "só o meu número".

Existe porque a **Ritech (empresa 21)** tem duas conexões — Varejo (33) e
Atacado (34) — com **dois agentes diferentes**. Sem isto o agente do Varejo
relataria os atendimentos das duas pontas como se fossem dele.

**O padrão continua sendo a empresa inteira**, para o número casar com o painel:
a tela de Relatórios não recorta por conexão, e uma API que recortasse sozinha
faria o dono comparar dois números diferentes sem nada explicando a diferença. O
`escopo.apenasEstaConexao` da resposta diz qual dos dois valeu.

`conexao=atual` **junto com** `whatsappIds` é recusado: é contradição, não algo a
resolver por precedência calada.

### Cache de 60s, porque a rota nasce para ser chamada em laço

Esta é a consulta mais cara do sistema — **1,4 s** na IBTECH (medido em
2026-08-20) — e o n8n roda de minuto em minuto enquanto o agente repete a mesma
pergunta dentro de uma conversa. Sem cache, dezesseis empresas pesquisando de
perto acordam o Postgres que atende o painel inteiro.

- **60s porque a resposta descreve o dia.** Não é o lugar de métrica ao vivo —
  para isso existe o painel, que consulta sem cache.
- **A chave inclui o `companyId`**, e tem teste: sem ele o cache viraria
  vazamento entre clientes do CRM, o pior defeito que aquele arquivo poderia ter.
- Em memória do processo, com **teto de 200 entradas** — a chave inclui os
  filtros, e sem teto um chamador variando parâmetros faria o `Map` crescer sem
  parar dentro do backend que também atende o painel.

### Só o resumo — e as séries são calculadas e descartadas

Saem os agregados: total, situação, contatos, IA × humano, tempos (mediana +
amostra), celular × CRM por atendimento e por mensagem, taxa de agendamento com
comparação, espera no Suporte, origem por plataforma, e a repartição por
**motivo de finalização**.

A **lista** de atendimentos fica fora: ela é paginada, custa três consultas a
mais por página, e ninguém que pergunta "quantos hoje?" vai ler 30 linhas.

**`byCloseReason` é a exceção que prova a régua.** Na organização interna ele
mora em `charts`, mas não é série: é uma linha por motivo, e o cadastro tem meia
dúzia deles. O `closedWithReason`, que já estava no resumo, é só a **cobertura**
— quantos finalizados têm motivo — e sozinho não responde "por que os
atendimentos foram fechados", que é a pergunta. O critério do que sai daqui é
**agregado sim, série temporal não**, e não a gaveta em que o código o guardou.

As **séries** de verdade (por dia, por mês, por atendente, por etiqueta) saem da
mesma consulta e são jogadas fora aqui. Isso não é desperdício a corrigir com um
segundo SQL enxuto — seria uma segunda conta, exatamente o que esta rota existe
para não ter. No dia em que precisarem sair, já estão calculadas: é acrescentar
o campo.

### Os filtros não são validados duas vezes

`status`, `tagIds`, `tagMode`, `queueIds`, `userIds`, `whatsappIds`,
`closeReasonIds`, `platforms`, `answeredVia`, `scheduled`, `supportWait` vão
**crus** para o `TicketsReportService`, e é lá que `toIds` derruba o que não é
inteiro positivo e status/plataforma/canal são comparados contra listas fechadas.
Uma segunda validação aqui é o caminho para as duas discordarem — e aquela
cláusula WHERE é **SQL cru**. Tem teste que manda `userIds=["abc","-1"]` e
afirma que passam intactos.

### O agente ainda não chama sozinho

O endereço existe e responde; **falta a ferramenta no lado do agente**
(`agente-atendimento-whatsapp`), como `salvar_ficha` e a busca de estoque já
têm. Enquanto ela não existir, quem consome é o n8n e o BI.

Não há equivalente externo de `/reports/margin` — custo de peça não é número
para sair por token de conexão sem alguém decidir isso.

### Provado em produção (2026-08-24), e o que a conferência pegou

| | |
|---|---|
| Rota sem token / token inválido | **401** |
| `/api/reports/naoexiste` | **404** — é o que faz o 401 acima significar algo |
| Ritech, `conexao=atual` na 33 / na 34 | **68** / **54**, iguais ao banco |
| Ritech, empresa inteira | **122** — a soma exata, o sinal de união e não interseção |
| **Token da Ritech pedindo `whatsappIds=19` (IBTECH)** | **`total: 0`, `companyId: 21`** |
| IBTECH, `periodo=mes` (446 mil mensagens) | 1.493 atendimentos em **1,05 s** |
| A mesma chamada de novo | **0,036 s**, byte-idêntica — 32× |
| Filtro diferente | 0,57 s, não usa o cache |

**A Ritech tem 122 atendimentos no relatório, não 3.086.** O 3.086 anotado na
seção do filtro de conexão é a contagem da **lista** de atendimentos, que inclui
histórico importado; o relatório exclui `importedHistory`, e dos 3.157 tickets da
Ritech **3.035 são importados**. Os dois números estão certos e respondem
perguntas diferentes — vale saber antes de achar que um deles está quebrado.

**O que só apareceu porque foi conferido depois do deploy:** `byCloseReason` não
estava saindo (ver acima). O `tsc` não acusaria, e nenhum teste sentiria falta de
um campo que ninguém tinha pedido — a única forma de notar era chamar a rota e
olhar a resposta. Mesma lição do nome do arquivo no áudio, em 2026-08-21.

**O fuso NÃO foi provado em produção**, e não dá para provar de dia: a
verificação rodou 11:54 no Brasil / 14:54 na VPS, e nesse horário as duas datas
coincidem. Quem cobre isso é o teste unitário, que usa `02:30Z` de propósito.

37 testes em `helpers/__tests__/periodoDoRelatorio.spec.ts` (18) e
`services/ReportService/__tests__/ResumoParaApiService.spec.ts` (19).

---

## Credenciais de acesso (admin padrão)

- Email: `admin@admin.com`
- Senha: **desconhecida** — o `123456` que constava aqui **não funciona mais**
  (a API devolve `ERR_INVALID_CREDENTIALS`, verificado em 2026-07-27). A senha
  foi trocada em algum momento. Peça a credencial ao usuário quando precisar de
  um teste autenticado; não tente adivinhar nem mexer no hash no banco.

---

## Stack Docker (referência)

Arquivo em `/opt/atendimento_destaque_se/**stack-crm-destaquese.yml**` (não `stack.yml`, que é antigo). Serviços:

- `crm-destaquese_postgres` — PostgreSQL 14, banco `atendimento_destaque_se`
- `crm-destaquese_redis` — Redis 7
- `crm-destaquese_backend` — API (porta 3000)
- `crm-destaquese_frontend` — React (porta 3001)
- `crm-destaquese_transcricao` — transcrição de áudio (porta 8000, **interna**:
  não passa pelo Traefik e não é acessível de fora)

Roteamento via Traefik: `/etc/easypanel/traefik/config/crm-destaquese.yaml`
- `atende.destaqueseagora.com.br` → `crm-destaquese_frontend:3001`
- `api2.destaqueseagora.com.br` → `crm-destaquese_backend:3000`

O stack file contém segredos em texto puro (senha do Postgres, `JWT_SECRET`, `FACEBOOK_APP_SECRET`). Ele **não** está no git — vive só na VPS. Mantenha assim.

---

## `/encerrar` devolve o atendimento para FixIA e o contato ao agente (2026-10-02)

Atendente digita **só** `/encerrar` na conversa do painel → `MessageController.store`
chama `ComandoEncerrarService` e **nada vai para o WhatsApp**. A tela mostra um toast.

- Ticket `open` (Equipe): `UpdateTicketService` com `status:"pending", userId:null`
  — é o botão "Devolver para a fila": aba FixIA, tira a etiqueta de Suporte,
  linha do tempo, `ticket.returned` (que retoma o agente). Não finaliza.
- Ticket já `pending`: não há transição (o `ticket.returned` não sairia) → tira a
  etiqueta de Suporte e manda `agent.resume` (`ControlarAgenteDeIaService`).
- **Por empresa, nasce desligado:** setting `comandoEncerrarDevolveAgente`
  ("enabled"), em Configurações → Opções → AUTOMAÇÃO (IA). Desligado, `/encerrar`
  sai para o cliente como texto comum.
- Assinatura `*Nome:*\n` do painel é ignorada; qualquer outro texto junto
  ("/encerrar amanhã") é mensagem normal. Com mídia, nunca é comando.
- Interceptado mesmo se a devolução falhar: o toast avisa o motivo, e o cliente
  não recebe "/encerrar".
- Por que no CRM: no agente existe a `msgDespausar`, mas ela só chega como
  `fromMe` — depois de o cliente já ter recebido. Pelo celular não há como
  esconder o comando.

---

## Auditoria de segurança e correções de 2026-10-03

Um dia inteiro de auditoria (Atendimento, Kanban, backend, Relatório) e correções, em
vários deploys. O que mudou de COMPORTAMENTO e precisa ser sabido por quem mexer depois:

### Segurança

- **Autocadastro FECHADO** (decisão do Fabio). `POST /companies/cadastro` não existe mais;
  a página `/signup` e o link "Registre-se" saíram do painel. Empresa nova nasce só pelo
  super, em `POST /companies`. `POST /auth/signup` exige `ENV_TOKEN` — e **sem a variável
  no ambiente a rota fica fechada** (antes era `undefined === undefined` e passava).
- **Funil só para admin** (decisão do Fabio): criar/apagar/reordenar COLUNA e
  criar/editar/apagar automação ou rodar o "retroativo" exigem `profile === "admin"`.
  Etiqueta comum continua livre. O painel esconde os botões do atendente.
- **Webhook da Meta confere `X-Hub-Signature-256`** (`helpers/VerifyMetaSignature`), com
  `FACEBOOK_APP_SECRET` ou `INSTAGRAM_APP_SECRET`. Está em **modo observação**: assinatura
  inválida só gera `WARN "assinatura NÃO confere"`. Para recusar, definir
  `META_WEBHOOK_SIGNATURE=enforce` no stack file — só depois de confirmar no log que os
  eventos reais passam. O corpo cru é guardado em `req.rawBody` só para `/webhooks`.
- **Webhooks uazapi e iaSolution continuam SEM autenticação** (só o id sequencial na URL).
  Pendente: exige re-registrar a URL em cada conexão.
- SQL com parâmetros no reset de senha e nas rotas `/dashboard/ticketsUsers|ticketsDay`
  (que agora exigem login e usam a empresa do token).
- Upload (`config/upload.ts`): `typeArch` só aceita `fileList`, `quickMessage` e
  `announcements`; `fileId` numérico; `.html/.htm/.xhtml/.shtml/.php` recusados. `/public`
  serve com `nosniff`, e svg/html/js baixam em vez de abrir.
- Escopo por empresa em `PUT /tickets/:id` (`ValidarDestinoDoTicketService`, no
  controller), `/tags/sync`, `GET /companies/:id`, `PUT /companies/:id/schedules` e
  faturas. `showAll` do Kanban é decidido pelo servidor.

### Mensagens e agente de IA

- **Fila por contato** (`helpers/filaPorChave`): os webhooks oficial e uazapi processam as
  mensagens de um mesmo contato uma de cada vez. Sem isso, duas mensagens seguidas de um
  lead novo criavam contato e ticket em paralelo e a segunda se perdia na constraint única.
  **É em memória: vale enquanto o backend rodar numa réplica só.** A mesma fila protege a
  troca de coluna do card (`SetTicketKanbanColumnService`).
- **Avisos ao agente com nova tentativa** (`helpers/postComNovaTentativa`): até 3 tentativas
  em falha de rede, 5xx e 429. O agente descarta mensagem repetida pelo id.
- **Não lidas**: oficial e uazapi passam `SOMAR_UMA_NAO_LIDA` ao
  `FindOrCreateTicketService` (era `1` fixo, gravado por cima). Resposta enviada zera.
- O evento `appMessage` leva as **etiquetas** do ticket (as abas da lista se separam por
  elas). No uazapi, eco de envio já gravado não passa pelo FindOrCreate (não reabre).

### Kanban

- **Coluna com cards não pode ser apagada** (409 com a contagem): mover os cards antes.
- `PUT /ticket-tags` com uma COLUNA delega à troca de coluna única; o
  `/kanban-automations/trigger` exige ticket da empresa e card na coluna.
- Automação "ao sair" adiada pelo expediente agora roda (não exige o card na coluna).

### Painel

- `SocketContext.onReconnect`: lista, conversa aberta e Kanban recarregam quando o socket
  volta. Todo deploy do backend dispara isso uma vez em cada aba aberta.
- Abrir conversa não tem mais os dois "debounces" de 500 ms; Kanban não recarrega com a
  aba escondida; `helpers/valorEmReais` é a ÚNICA conversão de valor digitado.

### Relatório

- Toda leitura de `Messages` filtra por `companyId` (o índice é `(companyId, ticketId)`).
- Filtro "parados no Suporte" ignora o período, como o cartão.
- `summary.activityFromBefore` vem do banco (o `withActivity` no SQL é um json).

### Ainda em aberto

Reset de senha com a senha na URL e token sem expiração; arquivos de respostas rápidas de
mesmo nome entre empresas; `UpdateTicketService` engolindo erros; aceite duplo; permissão
por fila/dono; UX (balão otimista, rascunho). (Kanban atualizar só o card do evento: FEITO em 2026-10-16, ver a seção de lentidão.)

---

## API externa de leitura do Kanban — o que veio do CRM antigo (2026-10-07)

Do CRM antigo (DKW, `api.destaqueseagora.com.br`) sobraram três leituras que
o agente de IA usava e que aqui existiam no banco mas não saíam pela API. As
três entraram em `routes/kanbanCustomFieldRoutes.ts`, com `tokenAuth`, **só
leitura e aditivas** — nenhum contrato existente mudou:

- `GET /api/kanban/lead?number=|ticketId=` — os quatro campos de sempre
  (`id`, `column`, `number`, `name`) mais `columnId`, `enteredColumnAt`
  (TicketTags.createdAt = quando entrou na coluna), `pipeline{id,name}`,
  `status`, `value`, `closeReason{name,outcome ganho|perda|neutro}` e
  `closedAt` (evento `closed`). É o que faz relatório de conversão e
  follow-up por tempo parado sem segunda chamada.
- `GET /api/kanban/columns[?pipelineId=]` — colunas do funil da conexão na
  ordem do quadro (`holdsAgent` = `manterAgentePausado`), a raia padrão
  nomeada e a lista de funis. Serve ao painel do agente "puxar colunas do
  CRM" em vez de digitar nome de coluna (erro nº 1 de configuração).
- `GET /api/kanban/messages?number=|ticketId=[&limit=50]` — últimas N
  mensagens (teto 200) em ordem cronológica com `ack` (0 pendente/falhou, 1
  servidor, 2 entregue, 3 lida), `read`, `failureReason`. Sem `dataJson`.
  Cravar numa auditoria se a mensagem saiu e não entregou (canal) ou nunca
  chegou ao CRM (agente).

A localização do card é uma só (`LocalizarCardViaApiService`): `ticketId`,
senão `number` com tolerância ao 9º dígito, atendimento aberto/pendente mais
recente, senão o mais recente; nunca cria contato. 9 testes em
`TicketServices/__tests__/ApiKanbanLeitura.spec.ts`.

---

## Relatório: taxa de agendamento por EVENTO e fechamento geral (2026-10-07)

Validação do Fábio contra os logs do agente (23/09→07/10) mostrou que o cartão "Taxa de agendamento" usava
**cohort** (tickets criados no período que em algum momento agendaram ÷ tickets criados): na INFOLAN dava 65, com 101
agendamentos no mesmo intervalo nos logs. Entrou a régua por **evento** (`services/ReportService/agendamentoNoPeriodo.ts`):

- `summary.scheduledInPeriod = { total, byAgent, byTeam, aiOnly }` — campo "Data de agendamento" **criado** no período
  (quem escreve é o agente → "FixIA") OU card que **entrou** na coluna "Agendado" no período (`TicketEvents`
  column_changed → "equipe"), sobre o recorte SEM datas (mesma convenção do `movimentoSelect`). Sem período = `null`.
- `summary.scheduledRateActive` = ÷ `withActivity` ("com conversa no período"); `scheduledRateActiveChange` em p.p.
  contra o período anterior, calculado na mesma régua dentro de `compararComPeriodoAnterior` (`previous.activeRate`).
- `summary.closeOutcome = { closed, withReason, won, lost, neutral, rate }` — finalizados no período (evento `closed`)
  por resultado do motivo; `rate` = ganho ÷ (ganho + perda). A taxa que existia (`originOutcomeTotal`) só cobria leads
  com origem de campanha.
- `scheduled`/`scheduledRate` (cohort) continuam, como referência no rodapé do cartão.
- Tela (`pages/Reports/Summary.js`): "Só a FixIA atendeu" absorveu "Com a FixIA" (que era `pending` × `open`, agora
  "Fila agora"); cartão "Taxa de fechamento"; os 4 cartões de venda só aparecem com valor lançado (`temVendas`).

Medido na INFOLAN (empresa 60): 108 agendaram no período (103 pela FixIA) em 41 ms. 5 testes em
`__tests__/agendamentoNoPeriodo.spec.ts`. Pendente (leva 2): tabela por origem com agendamento, comparativo em todos os
cartões, não compareceu, vácuo, automações, "como calculamos" por cartão.

---

## Lentidão do painel (queixa do Igor) — o que foi medido e feito (2026-10-16)

Medido no servidor com token de visita (`somenteLeitura`), sem rede no meio:

- **Kanban recarregava o quadro INTEIRO a cada evento** de socket da empresa —
  inclusive as confirmações de entrega/leitura (`appMessage` `update`), que são
  a maior parte do tráfego. 1,7 MB na IBTECH (1.010 cards), 3,8 MB na Maxtec
  (3.138), no máximo a cada 1,5 s.
  - Agora: `GET /ticket/kanban?ticketIds=[..]` (até 100) devolve só aqueles
    cards, com TODOS os filtros do quadro valendo (empilha em `Op.and`). A tela
    junta os ids dos eventos por 1,5 s e troca só esses; id pedido que não volta
    sai do quadro. `appMessage` `update` é ignorado. `delete` também passa pelo
    servidor — ele é emitido para tirar o atendimento de uma ABA (avaliação no
    fechamento), não quer dizer que o card sumiu. `reload`, evento sem id,
    socket que volta e aba que reaparece = quadro inteiro, como antes.
- **Postgres com a config de fábrica** (shared_buffers 128 MB numa VPS de
  31 GB): 1ª abertura da lista do Igor em 8 s. Ajustado por `ALTER SYSTEM`
  (4 GB / effective_cache_size 16 GB / work_mem 16 MB / maintenance 512 MB /
  random_page_cost 1.1) — fica em `postgresql.auto.conf` no volume.
  `/dev/shm` do container é 64 MB: não subir `work_mem` muito sem aumentar o
  `shm_size`.
- **`jit = off` no Postgres (2026-10-21)** — `ALTER SYSTEM`, também no
  `postgresql.auto.conf`; o valor anterior está em
  `/root/backups/pg-jit-antes-*.txt`. A consulta do relatório tem custo
  estimado acima do `jit_above_cost` (100000) e o Postgres gastava **9 s
  compilando** (Optimization 5 s + Emission 4 s) uma consulta que roda em
  **0,6 s**; a do período anterior, 3,9 s → 0,3 s. Relatório da IBTECH de 20
  dias: 13–20 s → ~1 s. Sintoma para reconhecer: tempo "próprio" enorme no nó
  `Result` do `EXPLAIN ANALYZE` e a linha `JIT: ... Timing: ...` no fim.
  Volume recriado ou imagem nova do Postgres = conferir `SHOW jit;`.
- **Esperas artificiais tiradas (2026-10-21)**: `useTickets` tinha 500 ms de
  debounce em TODA carga da lista (a busca já espera no campo); agora mostra a
  última página 1 do mesmo filtro na hora e substitui pela fresca
  (`REPLACE_TICKETS`). A conversa pede as mensagens junto com o atendimento
  (id do card clicado, `currentTicket`) e guarda a última página de cada
  conversa (`REPLACE_MESSAGES`). Resumo e período anterior do relatório saem em
  paralelo.
- **Kanban mais leve e guardado no navegador (2026-10-21)**: o quadro manda
  os textos no tamanho do card (campo até 120 caracteres, só os 2 que o card
  mostra + `customFieldsTotal`; prévia da última mensagem até 200, contato
  compartilhado já como frase). O detalhe do card busca os campos inteiros
  pela rota própria. E `helpers/quadroGuardado` guarda o último quadro em
  IndexedDB (mesma chave do cache em memória; 7 dias, até 6 quadros; apagado
  no logout e quando a sessão expira). Medido com Chrome na IBTECH: F5 no
  Kanban 1,2–1,7 s → 0,6–0,8 s até os cards aparecerem.
- **O que sobra é a distância**: a VPS fica em Boston, ~125 ms por ida e
  volta, ~0,5 s numa conexão nova (TCP + TLS). Servidor: conversa ~20 ms,
  listas ~100–150 ms, Kanban da IBTECH ~420 ms.
- **Índices por `ticketId`** em `TicketTraking`, `TicketCustomFields` e
  `Messages(ticketId, createdAt)` — migration `20261016200000`.
- **⚠️ Reiniciar serviço = `docker service update --force`, NUNCA
  `docker restart <container>`.** O restart direto tirou o `postgres` do DNS do
  swarm (backend com `ENOTFOUND postgres`, ~1,5 min sem gravar) e o container
  antigo ficou de pé ao lado do novo, os DOIS no mesmo volume.
- **Webhook da Meta responde 200 antes de processar**, então falha de banco
  perdia o evento (21 nesse dia). `helpers/retentarSeBancoCair` repete o
  `HandleOfficialWebhook` só em erro de CONEXÃO (5/15/30/60/120 s), dentro da
  fila do contato.
- **Mensagem demorando a aparecer (2026-10-22): o backend parava ~10 s no
  início de CADA minuto.** O `TransferTicketQueue` (cron `* * * * *` em
  `server.ts`) carregava os 18.726 pendentes sem fila e disparava um
  `findOne` por ticket em paralelo num pool de 20. Medido com tcpdump +
  `createdAt`: Meta→servidor ~2 s sempre; servidor→banco 0 s, salvo o que
  chegava entre :00 e :10 (até 12 s, 22 de 126). Hoje ele procura primeiro as
  conexões com `timeToTransfer` (nenhuma) e trata em série; depois: 1 de 158
  acima de 3 s, máximo 3,3 s. **Atraso que se agrupa na virada do minuto =
  job de cron, não fila de contato.**
- **A VPS fica em Boston** (118 ms de ida e volta daqui): cada chamada paga isso.
  Mudar para São Paulo é o próximo ganho estrutural.

---

## Encaminhar mensagem (2026-10-19)

Item **Encaminhar** no menu da mensagem → `components/ForwardMessageModal`
(até 5 contatos, busca com 3 letras) → `POST /messages/:messageId/forward
{ contactIds }` → `MessageServices/EncaminharMensagemService`. Regra pura em
`helpers/encaminharMensagem.ts` (8 testes).

- **É reenvio, não encaminhamento do WhatsApp**: a Cloud API não tem
  "encaminhar", então o cliente recebe mensagem nova, sem o selo
  "Encaminhada". No canal oficial vale a janela de 24h de cada destino.
- Vai pela conversa **mais recente** do contato (qualquer situação). Contato
  sem atendimento é recusado — encaminhar não abre conversa nem escolhe conexão.
- **A mídia é COPIADA antes de enviar** (`encaminhada-<ts>-<hex>.<ext>`): os
  senders convertem e apagam o arquivo que recebem, e mandar o original
  estragaria a conversa de origem. A cópia passa pela dedup por hash.
- Recusados: apagada, `media_placeholder`, contato compartilhado (JSON),
  vazia. Áudio .ogg/.oga vai como nota de voz; corpo que é só nome de arquivo
  não vira legenda; documento usa o nome que o cliente viu.
- Em série, resultado por destino; um que falha não impede os outros.
  Encaminhar conta como responder (`AssumirTicketAoResponderService`).

---

## Nota fiscal de serviço (NFS-e, padrão nacional) — Fase 1: configuração (2026-11-05)

Configurações › **Nota fiscal** (só admin). Pedido de um cliente cuja prefeitura
migrou para o Portal Nacional da NFS-e. **Nada é emitido ainda**: a Fase 1 é só
a configuração por empresa. Plano: Fase 2 = CPF/CNPJ e endereço do cliente em
campos próprios na O.S.; Fase 3 = emitir a DPS em homologação, direto na API
nacional (sem intermediador, por decisão: um layout só e sem custo por nota).

- Tabela `FiscalSettings` (uma por empresa), `models/FiscalSetting.ts`; regras
  puras em `helpers/configuracaoFiscal.ts`; serviço
  `FiscalServices/ConfiguracaoFiscalService.ts`; rotas
  `GET|PUT /fiscal-settings`, `POST|DELETE /fiscal-settings/certificate`.
- **Os campos guardam o CÓDIGO do layout da DPS**: `simplesNacional` = opSimpNac
  (1 não optante, 2 MEI, 3 ME/EPP), `regimeApuracaoSN` = regApTribSN (1, 2, 3 —
  só para ME/EPP; limpo sobre o valor FINAL quando não é 3), `regimeEspecial` =
  regEspTrib (0 Nenhum … 6 Sociedade de Profissionais). Guardar o rótulo
  obrigaria a traduzir na emissão.
- **Nasce em homologação**; série "1"; `proximoNumeroDps` é o PRÓXIMO a usar (o
  número da DPS substitui o do RPS). Só avança por `reservarNumeroDps`: um
  `UPDATE ... + 1 RETURNING` — ler-somar-gravar daria duas notas com o mesmo
  número.
- **Certificado A1** (.pfx + senha): aberto com `node-forge` (JS puro) ANTES de
  gravar — senha errada, arquivo que não é certificado e .pfx sem chave privada
  são recusados com a frase. Os dois vão **cifrados** (`segredoDeIntegracao`) e
  nunca saem por API; a tela recebe titular, CNPJ (do CN "NOME:CNPJ") e
  validade. Upload em **memória** (`multer.memoryStorage`, teto 100 KB), NUNCA
  pelo `uploadConfig`, que grava em `public/` (servido sem login).
- Avisos na tela: certificado vencido/vencendo em 30 dias, CNPJ do certificado
  diferente do informado, e a lista do que falta para emitir (`camposFaltando`).

25 testes em `helpers/__tests__/configuracaoFiscal.spec.ts` e
`FiscalServices/__tests__/` (o do certificado gera um .pfx de verdade).

### Fase 2: o tomador (cliente) em campos próprios (2026-11-05)

Medido antes: das 751 O.S. da base, 83 tinham CPF/CNPJ e 59 endereço, tudo em
texto livre. A nota exige o endereço separado e o código IBGE.

- Colunas novas em `ServiceOrders` (`customerEmail`, `addressZip`,
  `addressStreet`, `addressNumber`, `addressComplement`, `addressDistrict`,
  `addressCity`, `addressState`, `addressCityCode`) e as mesmas em `Contacts`
  (mais `document`). Migration `20261105170000`. Nenhum dado antigo mexido.
- **`address` (o texto) FICA**: é o que o PDF imprime. Quando os campos vêm,
  o servidor monta o texto deles (`montarTextoDoEndereco`); sem rua, o texto
  antigo vale. No modal, o campo de texto só aparece em O.S. antiga que não
  tem rua ("Endereço (texto antigo)").
- O CEP (ViaCEP, que já existia no modal) agora preenche os campos e o IBGE.
- **Documento inválido NÃO impede salvar** a O.S. (o balcão não trava): fica
  como digitado, o campo avisa em vermelho, e a conferência da nota acusa.
  Válido sai formatado.
- **Contato ↔ O.S.** (`ServiceOrderServices/tomadorDaOs.ts`): ao escolher o
  contato (ou abrir de uma conversa), o que ele tem preenche os campos VAZIOS
  da O.S.; ao salvar, a O.S. guarda no contato só o que ele NÃO tem — nunca
  sobrescreve. O endereço vai e vem INTEIRO, nunca campo a campo.
- `GET /service-orders/:id/nfse` (`PendenciasDaNfseService`): pendências e
  avisos da nota (`helpers/tomadorDaNota.pendenciasDaNfse`). Empresa sem
  configuração fiscal responde `{ativo:false}` e o modal não mostra nada.
  Sem CPF/CNPJ é AVISO (o tomador PF pode ser omitido, mas cada município
  decide); CNPJ exige endereço; endereço pela metade e serviço zerado são
  pendência. O modal mostra "Serviços · Peças": a NFS-e é só a mão de obra.

25 testes em `helpers/__tests__/tomadorDaNota.spec.ts` e
`ServiceOrderServices/__tests__/tomadorDaOs.spec.ts`, mais 3 no frontend
(`helpers/__tests__/documento.test.js`, a mesma régua do backend).

### Fase 3: emissão em homologação, direto na API nacional (2026-11-05)

Botão na O.S. (`components/NfseDaOs`, só admin por enquanto) →
`POST /service-orders/:id/nfse` → `FiscalServices/EmitirNfseService`.
`POST /nfse/:notaId/consultar`, `GET /nfse/:notaId/xml`. Tabela
`ServiceInvoices` (uma linha por TENTATIVA).

**ESCRITO SEM CERTIFICADO REAL.** A DPS (`helpers/dpsNacional.ts`), a
assinatura (`assinarDps.ts`, xml-crypto) e o cliente da API (`sefinNacional.ts`)
seguem o leiaute 1.00, mas nada falou com o portal ainda. Os pontos mais
prováveis de rejeição estão marcados com "CONFERIR" no código: o Id do
`infDPS` (45 caracteres), o algoritmo da assinatura (RSA-SHA1, família da NF-e
— trocar as duas constantes por SHA-256 se o portal recusar), `pAliq` e
`indTotTrib`. O motivo da rejeição vem em português na O.S.

- **A ordem do serviço é o desenho:** confere → reserva o número (UPDATE
  condicional) → monta e assina → GRAVA a nota "processando" → envia. A linha
  gravada antes do envio guarda a DPS exata e, pelo índice único parcial
  `(serviceOrderId, ambiente) WHERE status IN (processando, autorizada)`,
  impede uma segunda emissão da mesma O.S.
- **Rejeitada × incerto:** rejeitada é definitiva (a próxima tentativa usa
  outro número); rede, tempo esgotado, 5xx e "DPS já existe" são INCERTOS e a
  nota fica processando. "Consultar no portal" pergunta pela MESMA DPS
  (`GET /dps/{id}`) e, se ela não chegou, reenvia o mesmo XML assinado —
  nunca gera DPS nova às cegas.
- Corpo do envio: `{ dpsXmlGZipB64 }`, conexão com TLS mútuo pelo próprio
  certificado A1, verificação do servidor LIGADA. URLs em `URLS_SEFIN`,
  trocáveis por `NFSE_SEFIN_URL_HOMOLOGACAO` / `_PRODUCAO`.
- Valor = subtotal de serviço; o desconto da O.S. entra proporcional à fatia
  do serviço (`descontoDoServico`, CONFERIR com o contador). `dhEmi` 1 min no
  passado, no fuso de Brasília.
- O XML (DPS assinada e NFS-e autorizada) fica no banco, que entra no backup.
- Falta (Fase 4): cancelamento, PDF oficial (DANFSe), envio ao cliente pelo
  WhatsApp, relatório de notas.

32 testes: `helpers/__tests__/dpsNacional.spec.ts` e
`FiscalServices/__tests__/` (o da assinatura assina com um .pfx gerado e
confere que XML adulterado é recusado).

### Fase 4: cancelar, PDF, enviar ao cliente, tela de notas (2026-11-05)

- **Cancelamento** (`cancelarNfse`, `helpers/eventoNacional.ts`): evento
  e101101 assinado como a DPS (`assinarXml(xml, "infPedReg", …)` — a mesma
  assinatura, então um ajuste de algoritmo vale para os dois), enviado a
  `POST /nfse/{chave}/eventos` com `{ pedidoRegistroEventoXmlGZipB64 }`.
  Motivos 1 (erro na emissão), 2 (serviço não prestado), 9 (outros);
  justificativa de 15 a 255 caracteres. A nota SÓ vira `cancelada` quando o
  portal registra; recusa e falta de resposta lançam e ela continua
  autorizada. "Evento já registrado" conta como cancelado (é o reenvio que
  chegou). Cancelada sai do índice parcial e libera a O.S. para nota nova.
  **Também não testado no portal** — o Id ("PRE" + chave 50 + 101101 + 001)
  está marcado CONFERIR. Cancelar é SEMPRE admin.
- **PDF** (`PdfDaNfseService`, PDFKit): documento AUXILIAR gerado do que foi
  autorizado — NÃO é o DANFSe oficial, e diz isso no rodapé. Homologação e
  cancelada saem com faixa.
- **Enviar ao cliente** (`EnviarNfseAoClienteService`): só DENTRO da janela de
  24h, pelo atendimento da O.S. (`ResolverDestinoDaOsService`, sem criar
  contato). Fora dela devolve a frase e a pessoa baixa o PDF — template para
  a nota não foi feito. O PDF vai para a raiz de `public/`.
- **Tela Notas fiscais** (`/notas-fiscais`, grupo Loja, admin):
  `GET /nfse?de&ate&status&ambiente&pagina` com o resumo por situação sobre o
  mesmo filtro; `GET /nfse-xmls` devolve o zip (jszip) das autorizadas e
  canceladas, com o evento de cancelamento ao lado. O período é pela data de
  emissão, dia civil do Brasil. Clicar na linha abre a O.S. (`/service-orders?os=<id>`).
- **`FiscalSettings.permitirAtendentes`** (nasce false): libera emitir,
  consultar, PDF, XML e envio para não-admin. A régua mora no
  `ServiceInvoiceController`.

37 testes em `helpers/__tests__/eventoNacional.spec.ts` e
`FiscalServices/__tests__/Fase4.spec.ts` (o PDF é gerado de verdade; o zip é
aberto e conferido).

### Envio da nota fora da janela de 24h, por template (2026-11-05)

`EnviarNfseAoClienteService`: dentro da janela vai o PDF como mídia; fora
dela, com `FiscalSettings.templateNotaNome` configurado, vai o template com o
PDF no cabeçalho DOCUMENT (`uploadOfficialMedia` + `EnviarTemplatePeloCanal`,
a mesma mecânica do envio da O.S.). Sem template, devolve a frase e a pessoa
baixa o PDF. Cliente sem conversa ganha atendimento (`abrirAtendimentoParaOs`)
SÓ quando há template — senão seria um card na fila para nada.

- As variáveis são FIXAS (`helpers/templateDaNota.ts`): {{1}} nome do
  cliente, {{2}} número da NFS-e. Corpo padrão em `CORPO_DA_NOTA`.
- Configurações › Nota fiscal › "Enviar a nota fora da janela de 24h":
  `POST /fiscal-settings/template` cria o template na WABA (UTILITY, PDF de
  exemplo sem dado de cliente) e já grava o nome; `GET
  /fiscal-settings/template` mostra a situação na Meta
  (`StatusDoTemplateDaOsService`, reaproveitado). Nasce PENDING.
- Recusa no envio consulta a situação: em análise → "espere"; reprovado ou
  sem documento → "crie outro com nome diferente".

6 testes em `FiscalServices/__tests__/EnviarNfseAoClienteService.spec.ts`.

### Revisão do leiaute (NT 009) e DANFSe oficial (2026-11-09)

As fases 1 a 4 foram escritas contra o leiaute 1.00 **sem conferir o XSD**.
Validado em 09/11 contra os XSD oficiais (pacote de 09/02/2026 e o da NT 009
de 20/10/2026, os dois via `t3wv/nfse`): **a DPS seria recusada em
homologação, e o cancelamento em qualquer ambiente.** Hoje 6 variações de DPS
e 2 de cancelamento, todas assinadas, passam nos dois schemas (validação com
`lxml` fora do repositório; os testes do jest conferem ordem e campos por
string).

- **Dois leiautes, escolhidos sozinhos** (`leiauteDaDps`): homologação = NT 009
  (versao 1.01, produção restrita desde 20/10/2026); produção = NT 004 (1.00)
  até 30/11 e NT 009 a partir de **01/12/2026** (`NFSE_NT009_PRODUCAO_DESDE`
  troca a data). A nota guarda com qual saiu (`ServiceInvoices.leiaute`).
- **O que muda no 1.01**: `finNFSe` (0) depois de `tpEmit`; `cNBS` ANTES de
  `xDescServ` (no 1.00, depois); `tpRetISSQN` ANTES de `pAliq` (no 1.00, o
  contrário); o grupo `IBSCBS` só existe aqui. Ordem errada = DPS inteira
  recusada pelo schema.
- **Cancelamento**: o Id é `PRE` + chave (50) + `101101` = **59** caracteres, e
  NÃO há `nPedRegEvento`. A versão anterior tinha os dois errados.
- **A assinatura RSA-SHA1 + C14N está CERTA** (manual v1.01, tabela XS):
  não troque por SHA-256.
- **Declaração `<?xml ...?>` no início do envio** (`comDeclaracaoXml`): sem ela
  o portal responde E1229. Fica fora do `infDPS`, não mexe na assinatura.
- **CNPJ alfanumérico**: `limparCnpj` mantém as letras; `cnpjValido` calcula o
  DV com ASCII−48 (exemplo da Receita `12.ABC.345/01DE-35`).

**Opções que eram fixas no XML** (Configurações › Nota fiscal; migration
`20261109120000`): tributação do ISS (tributável/imunidade+tipo/não
incidência; exportação fica de fora), ISS retido pelo tomador EMPRESA (pessoa
física nunca retém), código NBS, % aproximado dos tributos do Simples
(`pTotTribSN`, Lei 12.741; vazio = `indTotTrib 0`, Decreto 8.264/2014) e o
grupo **IBS/CBS** (CST, `cClassTrib`, `cIndOp`). Sem CST e classificação o
grupo não vai: o CRM não inventa tributação. `indFinal` = 1 para pessoa
física/sem tomador, 0 para empresa (CONFERIR com o contador); `indDest` = 0.

**IBS/CBS, o que a lei pede**: o manual v1.01 (03/08/2026) torna o grupo
obrigatório para competência posterior a **01/10/2026** no Regime Normal; o
portal NÃO recusa a ausência em 2026, mas a nota sai em desconformidade.
Simples Nacional: 2027. A tela avisa (`avisosDaTributacao`), não bloqueia.

**DANFSe oficial** (`DanfseService`, `baixarDanfse`): `GET {adn}/danfse/{chave}`
com o certificado A1 (mTLS); ADN = `adn.producaorestrita.nfse.gov.br` /
`adn.nfse.gov.br`. Só conta como PDF o que começa com `%PDF`. É baixado sem
`await` logo depois da autorização e guardado em `ServiceInvoices.danfsePdf`
(o endpoint oscila); cancelar apaga o guardado. **Para o cliente vai só o
oficial**: sem ele o envio recusa com a frase. O download na O.S. cai no PDF
auxiliar (PDFKit) e marca `X-Danfse: auxiliar`, e a tela avisa. As listas
excluem `danfsePdf`.

**Ainda NÃO provado no portal**: nenhuma DPS real foi enviada. O que o schema
não cobre (regras de negócio do portal, o mTLS do ADN) só se vê no primeiro
envio em homologação com certificado real.

10 testes novos em `dpsNacional.spec.ts`, 5 em `configuracaoFiscal.spec.ts`,
4 em `DanfseService.spec.ts`.

### Data de nascimento na O.S. e aviso de aniversariantes do dia (2026-11-06)

- `ServiceOrders.customerBirthDate` (DATEONLY, migration `20261106120000`, índice
  parcial por empresa+mês+dia). Campo "Data de nascimento" no modal da O.S.
- Normalização em `helpers/aniversario.normalizarDataDeNascimento`: aceita
  `YYYY-MM-DD` e `dd/mm/aaaa`; data impossível, antes de 1900 ou no futuro vira
  NULO (não trava o salvar). Futuro é pelo dia civil do Brasil.
- Sincroniza com `Contacts.birthDate` pelo `tomadorDaOs` (par
  `customerBirthDate`↔`birthDate`): o contato preenche a O.S. vazia, e a O.S. só
  grava no contato que não tem data — nunca sobrescreve.
- `GET /contacts/birthdays-today` (`AniversariantesDoDiaService`, isAuth, empresa
  do token): contatos com aniversário hoje + O.S. SEM contato com a data
  (uma linha por telefone). A condição é `condicaoDeAniversarioSql`, a MESMA da
  felicitação automática (que passou a usá-la), com o 29/02 em ano comum.
  Não depende do interruptor da felicitação: só avisa a equipe.
- Tela: `components/BirthdaysPopover` na barra superior — ícone de bolo com o
  número, só quando há aniversariante; abre sozinho uma vez por dia por usuário
  (`localStorage.aniversariantesAvisados:<userId>`), relê de 30 em 30 min e ao
  voltar para a aba. "Conversa" abre o atendimento mais recente; "Ver O.S." a O.S.
- O aviso é por enquanto para todos os usuários da empresa.

11 testes em `helpers/__tests__/aniversarioNaOs.spec.ts`,
`ServiceOrderServices/__tests__/tomadorDaOs.nascimento.spec.ts` e
`ContactServices/__tests__/AniversariantesDoDiaService.spec.ts`.

---

## Três pedidos da assistência técnica na O.S. (2026-11-19)

Pedido do Fabio, três coisas no módulo de O.S.: follow-up pós-venda, etiqueta
para o aparelho, e marcar que precisa pedir peça.

### Follow-up pós-venda, N dias após finalizar

Job diário (`cobrancaMonitor`, processador `FollowupOs`, cron
`0 10 * * *` — 10h BR, o container roda em America/Sao_Paulo) manda uma
mensagem de relacionamento alguns dias (padrão **7**) depois de a O.S. virar
`concluido`. `EnviarFollowupDaOsService`.

- **Só por template, só no canal oficial.** 7 dias depois a janela de 24h está
  SEMPRE fechada, então a mensagem só sai por template aprovado
  (`EnviarTemplatePeloCanal`, texto puro — sem header de documento, ao
  contrário do template da O.S.). Sem template aprovado, loga e pula, como a
  cobrança. É a mesma regra da Cloud API da O.S./NFS-e.
- **Por empresa, NASCE DESLIGADO.** `Settings.osFollowupPosVenda` (JSON:
  `enabled`, `dias`, `name`, `languageCode`, `variables`), em
  `followupPosVenda.ts`. Ligado por padrão, o deploy cobraria conversa de
  dezenas de empresas apontando para um template inexistente.
- **A janela é UM dia civil** (`hoje - dias`, fuso BR por `diaCivil`/
  `inicioDoDia`/`fimDoDia`), com `ServiceOrders.followupEnviadoAt` nulo e teto
  de 50 por rodada. O corte de um dia só é o cuidado "só daqui pra frente": ao
  LIGAR a opção não estoura o histórico, pega no máximo um dia de O.S. já
  concluídas. O carimbo sobe **só no sucesso** — template pendente/recusado
  deixa a O.S. sem carimbo para a próxima rodada do dia.
- **Variável vazia PULA a O.S.** (`variaveisDoTemplate`, reusado da O.S.):
  parâmetro em branco faz a Meta recusar a mensagem inteira. Resolve o destino
  por `ResolverDestinoDaOsService({ criarContato: false })` — não cria contato.
- **Criar/ver o template**: `POST /service-orders/followup-template/create`
  (`CriarTemplateFollowupService`, texto UTILITY sem documento) e
  `GET/PUT /service-orders/followup-template`. O status na Meta vem de
  `StatusDoTemplateFollowupService`, que chama `situacaoDoTemplateNaMeta` com
  **`exigeDocumento = false`** (parâmetro novo, padrão `true`): template de
  texto aprovado é "aprovado", não "sem_documento". Tela: seção **Pós-venda**
  no modal de Avisos (`FollowupPosVendaSection`), com o corpo sugerido
  ancorado no serviço concluído (tende a passar como UTILITY, não MARKETING).
- O corpo do template é posicional (`{{1}}`, `{{2}}`…), como o da O.S.; os
  nomes (`cliente`, `equipamento`, `numero`) dizem o que cada posição vale.
- Best-effort: uma O.S. que falha não derruba as outras, e uma empresa não
  derruba as demais. 12 testes (`followupPosVenda.spec.ts`,
  `EnviarFollowupDaOsService.spec.ts`).

> **O cron `followup-os-posvenda` é KEY NOVA** — não cai na armadilha do Bull
> (que só vale ao TROCAR o cron de um repeatable existente). Nada a limpar.

### Etiqueta térmica da O.S. (frontend, sem backend)

`components/ServiceOrderLabelModal`: imprime uma etiqueta pequena para colar no
aparelho, por **janela HTML** isolada (padrão do `RouletteQrModal`) — sai só a
etiqueta, sem sidebar, e cabe em impressora térmica de balcão (`@page size:
58mm`). Conteúdo: nº da O.S. grande, data de entrada, cliente, telefone,
aparelho, defeito e um **QR do link público** `/os/<publicToken>`
(`react-qr-code`, que já estava no projeto — sem dependência nova).

- Botão **Imprimir etiqueta** no `ServiceOrderModal` (chama `persist()` antes,
  como o PDF, para a etiqueta sair com número e token do banco) e um ícone na
  linha da lista de O.S. (`pages/ServiceOrders`).
- Sem teste automatizado — é layout no navegador.

### "Aguardando peça" ao criar a O.S.

`ServiceOrders.needsPart` (BOOLEAN, default false) + `partDescription`
(STRING). Caixa **"Aguardando peça (precisa pedir)"** + campo "qual peça" no
`ServiceOrderModal`. Decisão do Fabio: **só sinal visual + filtro** — não
notifica ninguém nem vira etapa do quadro.

- **Badge laranja** no card do quadro (`ServiceOrderBoard`) e na linha da lista.
- **Filtro "Aguardando peça"** (Chip) na tela, valendo na lista E no quadro —
  pela mesma régua (`serviceOrderFilters.buildServiceOrderWhere`, campo
  `aguardandoPeca`, só o `"true"` literal liga). Os campos entram pelo
  `WRITABLE_FIELDS` (`helpers.ts`), então create e update os aceitam.
- Testes do filtro em `serviceOrderFilters.spec.ts`.

---

## Extensão do Chrome: o CRM ao lado do WhatsApp Web (2026-11-06)

Pasta `chrome-extension/` (Manifest V3, **Side Panel** do Chrome). O ícone abre
um painel lateral com o cliente da conversa aberta no WhatsApp Web: coluna do
funil e valor, etiquetas, ficha do cliente, notas, tarefas e a O.S. em
andamento. Pedido do Fabio, para quem atende pelo WhatsApp Web e não quer
trocar de aba. Testada pelo Fabio no Chrome dele em 2026-11-06.

| Arquivo | O que faz |
|---|---|
| `manifest.json` | permissões `sidePanel`, `storage`, `tabs`, `scripting`; hosts `web.whatsapp.com` e `api2` |
| `background.js` | liga o painel só na aba do WhatsApp; guarda por aba a conversa que o `conversa.js` avisa (`storage.session`) |
| `conversa.js` | content script: descobre QUAL conversa está aberta |
| `painel.html/.css/.js` | login, identificação do cliente e as seções |
| `LOJA.md` | textos da Chrome Web Store (não entra no ZIP) |

Backend: `GET /extensao/conversa?telefone=|contactId=` (`isAuth`, empresa do
token) → `ExtensaoWhatsappServices/ContatoDaConversaService`: contato, o
atendimento mais recente EM ANDAMENTO (senão o mais recente), coluna e
etiquetas, dono, ficha, 5 notas, 5 tarefas pendentes e a O.S. em andamento —
numa ida só, porque são ~125 ms por chamada até Boston. 5 testes.

### Só LEITURA no WhatsApp, e escrita só pelas rotas do painel

- **A extensão nunca clica, digita nem envia nada pelo WhatsApp.** Automatizar
  o WhatsApp Web é o que leva o número a ser bloqueado.
- **Grava pelas MESMAS rotas que o painel do CRM usa**:
  `PUT /kanban/tickets/:id/column`, `PUT /kanban/tickets/:id/value`
  (`moverParaFechamento`, e `novaVenda: true` quando o card já tem valor),
  `PUT|DELETE /ticket-tags/:ticketId/:tagId`,
  `PUT /contacts/:id/agent-fields` (só os campos que MUDARAM — salvar fixa o
  campo, e mandar todos travaria o que o agente preencheu), `POST /ticket-notes`,
  `POST /tasks` e `PUT /tasks/:id {status:"concluida"}`. Não há regra própria
  na extensão, então ela não diverge do CRM.
- **Login do próprio usuário** (`POST /auth/login`): o que ele grava sai no
  nome dele. Sessão em `chrome.storage.local`; renova pelo cookie `jrt`
  (`/auth/refresh_token`) e, se o Chrome bloquear o cookie, pede login de novo
  quando o token de 8 h vencer.
- **Só o `atende`** (decisão do Fabio, 2026-11-06): o login não pergunta
  endereço, `API = api2`, `PAINEL = atende`. A segunda VPS (`apicrm`) saiu do
  manifesto. Sessão guardada com outro endereço é descartada.
- O CORS do backend (`FRONTEND_URL`) não atrapalha: página de extensão com
  `host_permissions` não passa por CORS.

### Achar o cliente: o WhatsApp esconde o número

Na maior parte das conversas o id vem como `@lid` (código interno), não como
o telefone. `conversa.js` tenta, nesta ordem:

1. o jid das mensagens (`data-id` com `<numero>@c.us`);
2. o título do cabeçalho, quando ele É um número (contato não salvo);
3. o **IndexedDB do próprio WhatsApp Web** (`model-storage` › `contact`), só
   leitura: o contato do `@lid` com `phoneNumber`, ou um ÚNICO contato com o
   nome do título. O banco é conferido com `indexedDB.databases()` antes de
   abrir — `open` sem versão CRIARIA um banco vazio. Formato interno do
   WhatsApp, sem garantia: se mudar, este passo some calado.

Sem número, o painel procura no CRM pelo NOME da conversa (`GET /contacts`):
um único contato com exatamente aquele nome abre sozinho; senão aparece a
busca já preenchida, e a escolha fica lembrada por título
(`escolha:<api>:<empresa>:<título>` em `storage.local`).

- **Aba aberta antes da instalação não tem o content script**: o Chrome só o
  injeta em páginas carregadas depois. O painel injeta com
  `chrome.scripting.executeScript` (por isso a permissão `scripting`) e o
  script é idempotente (`window.__destaqueseConversa`). Foi o primeiro
  "não funciona, aparece Tentar de novo".
- A tela diz o motivo de não haver conversa: fora do WhatsApp, script que não
  responde (recarregue a aba) ou nenhuma conversa aberta.
- Grupo não é procurado (a Cloud API não fala com grupo).
- **O HTML do WhatsApp muda sem aviso**: o título tem uma lista de seletores
  (`data-testid` → `span[title]` → `span[dir=auto]`). Se parar de achar a
  conversa, é aí; a busca continua funcionando.

### Armadilhas que já custaram uma rodada

- **O montador de tela (`el`) achata com `flat(Infinity)`.** Com `flat()` de
  um nível, a ficha (lista de grupos rótulo+campo) aparecia como
  `[object HTMLLabelElement],[object HTMLInputElement]…`.
- **DOM só por `textContent`**, nunca `innerHTML` com dado: nome do contato e
  nota vêm de fora.
- **ZIP com barra normal.** O `Compress-Archive` do PowerShell 5 grava
  `icons\128.png`, que a loja pode recusar. Gerar com
  `System.IO.Compression.ZipFile` trocando `\` por `/` (o comando está no
  histórico de 2026-11-06), sem o `LOJA.md`.
- **Os ícones eram 192×192** com nome de 48 e 128; a loja exige o de 128 em
  128×128 exatos. Redimensionados com System.Drawing.

### Distribuição: Chrome Web Store, NÃO LISTADA

O Chrome no Windows bloqueia extensão instalada de fora da loja (`.crx` de
site próprio não funciona). O caminho é publicar como **Não listada**: só quem
tem o link instala, e as atualizações chegam sozinhas.

- Política de privacidade: https://atende.destaqueseagora.com.br/privacidade-extensao.html
  (`frontend/public/privacidade-extensao.html`).
- **O `serve.json` ganhou `"cleanUrls": false`** por causa dela: o `serve`
  redirecionava `/x.html` para `/x`, e o `-s` devolvia o painel nesse
  endereço. Regra de `rewrites` no `serve.json` NÃO resolve — o `-s`
  substitui as reescritas. Provado com `serve@14.2.6` local antes do deploy;
  rotas do painel e `static/` seguem iguais.
- Para atualizar: subir o `version` do `manifest.json`, gerar o ZIP e enviar
  em "Pacote" na loja. Não há deploy de servidor para mudança só na extensão.

**Estado em 2026-11-06:** v1.1.0 pronta, ZIP gerado na raiz do repositório
(fora do git). Falta, do lado do Fabio: conta de desenvolvedor (US$ 5),
captura 1280×800 com contato de teste, um login de demonstração para o revisor
do Google, e o envio. Para testar sem a loja: `chrome://extensions` → Modo do
desenvolvedor → Carregar sem compactação → a pasta `chrome-extension`.

## Funil pela API: empresa nova ganha o funil padrão, e automação espera o template (2026-11-20)

Caso de origem: Norte Cell (empresa 97, 19/11). O Rafael aplicou o modelo de pipeline do cliente novo pela API
(`POST /api/kanban/templates/apply`) e recebeu **404 "Funil não encontrado"**: a empresa não tinha funil nenhum, e
só o painel criava o "Principal" (`garantirPipelinePadrao`). O funil voltou a ser montado à mão.

- **`funilDaEmpresa(…, criarSeFaltar)`** (`ConfigurarFunilViaApiService.ts`): aplicar modelo e criar coluna pela
  API criam o funil padrão quando a empresa não tem nenhum. `pipelineId` explícito que não é da empresa continua
  404; criar automação e excluir coluna **não** inventam funil.
- **Automação do modelo nasce DESLIGADA quando o template não está aprovado** (`ApplyKanbanTemplateService.ts`),
  com `settings.aguardandoTemplate: true`. Antes nascia ligada e falhava em silêncio a cada card — para sempre,
  quando o template nem era enviado (loja sem link do Google não tem `avaliacao_google`). A resposta do apply traz
  `automacoesAguardandoTemplate`. Sem conexão oficial = nenhuma nasce ligada; conexão que não dá para ler
  (iaSolution, Meta fora do ar) = nasce ligada como antes.
- **Quem liga depois:** o Rafael (repo do agente, `scripts/rafael/revisar-projeto.mjs`), por
  `POST /api/kanban/automations/active`, quando o `GET /api/kanban/templates` mostra o template APPROVED — ou a
  loja, no painel. A marca separa "esperando template" de "a loja desligou de propósito": só a marcada é ligada.
- A WABA é lida **uma vez** por aplicação (serve à decisão da automação e ao "template já existe").
