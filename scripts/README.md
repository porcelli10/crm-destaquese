# Scripts de operação da VPS

Estes arquivos **rodam na VPS**, não no build. Estão versionados aqui porque
até 2026-08-25 viviam só em `/root/` — e script de backup que existe num lugar
só é a mesma aposta que o backup num disco só.

**A cópia que vale é a da VPS.** Editar aqui não muda nada em produção; depois
de mexer, reinstale:

```bash
scp scripts/<arquivo>.sh root@2.24.81.12:/root/
ssh root@2.24.81.12 'chmod +x /root/<arquivo>.sh && bash -n /root/<arquivo>.sh'
```

| Arquivo | Quando roda | O que faz |
|---|---|---|
| `offsite-banco.sh` | **diário**, 02:30 UTC (23:30 BR) | dump comprimido do banco e envio para a **segunda VPS** |
| `backup-midia.sh` | **semanal**, domingo 06:00 UTC (03:00 BR) | tarball da pasta de mídia, retenção de 3 |

## O off-site é o que cobre perder a VPS

Antes dele, banco, mídia e todas as cópias moravam no mesmo `/dev/sda1`: dava
para se recuperar de erro nosso, e não de perder a máquina. Em jogo, medido no
dia: **1.071.530 mensagens, 39.712 atendimentos, 86.546 contatos**.

O destino é a segunda VPS (`2.25.169.60`) **por enquanto**. Ela cobre perder a
máquina, **não** perder a conta no provedor — as duas são Hostinger. Um
Backblaze B2 ou Storage Box fecharia os dois.

### A chave é presa, e isso foi provado

No `authorized_keys` da VPS2:

```
restrict,command="/usr/bin/rrsync -wo /root/offsite-crm1" ssh-ed25519 ... offsite-crm1-para-vps2
```

Conferido em 2026-08-25, da própria VPS1: ela **escreve** na pasta, e **não**
roda comando, **não** lê de volta (`-wo` é write-only) e **não** escapa do
diretório. Mesmo com a VPS1 comprometida, o atacante não alcança a outra.

**A retenção remota roda na VPS2**, por cron dela — justamente porque a chave
não pode apagar nada de lá.

## Duas armadilhas que já custaram

**`set -o pipefail` no `offsite-banco.sh` não é enfeite.** Sem ele,
`pg_dump | gzip` com o pg_dump falhando produz um `.gz` **válido e minúsculo**:
um backup que existe, abre, e não tem nada dentro. É a pior falha possível
aqui.

**`set -e` no `backup-midia.sh` seria errado.** O `tar` sai com **1**
legitimamente — o sistema está vivo e recebe foto durante o backup. Só código
**maior que 1** é falha. Foi esse detalhe que já matou o `docker tag` de
rollback num deploy.

## Como saber se falhou

Hoje: `/root/.offsite-banco-estado` (última linha de resultado) e os logs em
`/var/log/offsite-banco.log` e `/var/log/backup-midia.log`.

**Ninguém lê esses arquivos sozinho** — a falha é silenciosa até alguém
procurar um backup que não existe. Um aviso ativo está em aberto; ver o
CLAUDE.md.
