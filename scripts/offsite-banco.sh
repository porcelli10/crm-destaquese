#!/bin/bash
#
# Backup DIÁRIO do banco, comprimido e enviado PARA FORA da VPS.
#
# ## Por que existe
#
# Até 2026-08-25 banco, mídia e todas as cópias moravam no mesmo /dev/sda1.
# Isso cobria erro nosso — apagar algo, um deploy ruim — e **não cobria perder
# a VPS**: incêndio, conta suspensa, disco morto levariam o CRM e os backups
# no mesmo instante. Em jogo: 1.071.530 mensagens, 39.712 atendimentos e
# 86.546 contatos.
#
# E a cobertura seguia o ritmo de DEPLOY, não o calendário: medido no dia,
# 14 dos últimos 34 dias não tinham dump nenhum, com buracos de 4 dias caindo
# em fim de semana. Por isso diário, por cron, e não "antes de subir".
#
# ## Destino
#
# A segunda VPS (2.25.169.60), por enquanto. Ela cobre perder a MÁQUINA, não
# perder a conta no provedor — as duas são Hostinger. Um Backblaze/Storage Box
# fecharia os dois; a decisão foi começar pelo que estava à mão.
#
# A chave é dedicada e presa: `restrict,command="rrsync -wo /root/offsite-crm1"`
# no authorized_keys de lá. Provado no dia: ela escreve na pasta, e **não** roda
# comando, **não** lê de volta e **não** escapa do diretório. Mesmo com esta VPS
# comprometida, o atacante não alcança a outra.

set -u
# `pipefail` é o que salva este script de mentir. Sem ele, `pg_dump | gzip` com
# o pg_dump falhando ainda produz um .gz VÁLIDO e minúsculo — um backup que
# existe, abre, e não tem nada dentro. É a pior falha possível aqui.
set -o pipefail

REMOTO="root@2.25.169.60"
CHAVE=/root/.ssh/offsite_vps2
DESTINO=/root/backups
MANTER_DIAS=90
# O dump comprimido dá ~69 MB. Menos de 10 MB é sinal de que saiu pela metade.
MINIMO_BYTES=$((10 * 1024 * 1024))
LOG=/var/log/offsite-banco.log
ESTADO=/root/.offsite-banco-estado

exec >> "$LOG" 2>&1
echo "===== $(date '+%F %T') iniciando ====="

falhar() {
  echo "FALHOU: $1"
  echo "$(date '+%F %T') FALHOU $1" > "$ESTADO"
  exit 1
}

CT=$(docker ps -q -f name=crm-destaquese_postgres)
[ -n "$CT" ] || falhar "container do postgres nao encontrado"

# Guarda de espaço: o comprimido é pequeno, mas disco cheio derruba o Postgres.
LIVRE_KB=$(df -Pk "$DESTINO" | awk 'NR==2 {print $4}')
[ "$LIVRE_KB" -gt 2097152 ] || falhar "menos de 2 GB livres em $DESTINO"

ALVO="$DESTINO/atende-$(date +%Y%m%d-%H%M%S).sql.gz"
echo "gerando $(basename "$ALVO")"

# Comprime no caminho: nunca chega a existir o .sql de 298 MB em disco.
docker exec "$CT" pg_dump -U postgres -d atendimento_destaque_se | gzip -6 > "$ALVO" \
  || { rm -f "$ALVO"; falhar "pg_dump/gzip retornou erro"; }

TAM=$(stat -c%s "$ALVO")
[ "$TAM" -ge "$MINIMO_BYTES" ] || { rm -f "$ALVO"; falhar "dump com apenas $TAM bytes"; }

# `gzip -t` lê o arquivo inteiro e confere o CRC. Aqui vale a pena (são 69 MB,
# segundos) — diferente do tarball de 27 GB da mídia, onde a conferência forte
# dobraria a E/S na mesma máquina que roda o banco.
gzip -t "$ALVO" || { rm -f "$ALVO"; falhar "o .gz nao passa no teste de integridade" ; }

echo "ok local: $((TAM / 1048576)) MB"

# --- para FORA ---
rsync -a --timeout=300 \
  -e "ssh -o BatchMode=yes -o IdentitiesOnly=yes -o ConnectTimeout=20 -i $CHAVE" \
  "$ALVO" "$REMOTO":banco/ \
  || falhar "rsync para a segunda VPS"

echo "enviado para $REMOTO:/root/offsite-crm1/banco/"

# --- retenção LOCAL ---
#
# A remota roda LÁ, por cron próprio: a chave é write-only de propósito, então
# esta VPS não tem como apagar nada do outro lado — e é exatamente essa a
# proteção que se quer.
APAGADOS=$(find "$DESTINO" -maxdepth 1 -name 'atende-*.sql.gz' -mtime +$MANTER_DIAS -print -delete | wc -l)
[ "$APAGADOS" -gt 0 ] && echo "rotacionados: $APAGADOS local(is)"

echo "$(date '+%F %T') OK $((TAM / 1048576))MB" > "$ESTADO"
echo "===== $(date '+%F %T') fim ====="
