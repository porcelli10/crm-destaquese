#!/bin/bash
#
# Backup SEMANAL da mídia do CRM.
#
# A mídia (28 GB) mora num bind mount em /opt/crm-destaquese-media e NÃO está
# no git nem no pg_dump: um dump do banco sem ela restaura conversas com todas
# as imagens quebradas.
#
# Por que semanal, e não a cada deploy: cada rodada re-empacota a pasta
# inteira, leva ~15 min e ocupa ~27 GB. Em 2026-08-25 havia 14 tarballs
# somando 160 GB e o disco estava em 69% — nenhum dos cinco deploys daquele
# dia tinha tocado em mídia.
#
# Instalado em /root/backup-midia.sh, chamado pelo cron aos domingos 06:00 (UTC) = 03:00 no Brasil.

set -u  # NUNCA `set -e`: o tar sai com 1 legitimamente (ver abaixo).

ORIGEM=/opt/crm-destaquese-media
DESTINO=/root/backups
MANTER=3
LOG=/var/log/backup-midia.log

exec >> "$LOG" 2>&1
echo "===== $(date '+%F %T') iniciando ====="

[ -d "$ORIGEM" ] || { echo "ABORTADO: $ORIGEM não existe"; exit 1; }
mkdir -p "$DESTINO"

# Guarda de espaço. O tarball sai com tamanho parecido com o da origem (foto e
# vídeo já são comprimidos), então exigimos isso mais 10 GB de folga — encher o
# disco derruba o Postgres, não só o backup.
PRECISA_KB=$(( $(du -sk "$ORIGEM" | cut -f1) + 10485760 ))
LIVRE_KB=$(df -Pk "$DESTINO" | awk 'NR==2 {print $4}')

if [ "$LIVRE_KB" -lt "$PRECISA_KB" ]; then
  echo "ABORTADO: livre $((LIVRE_KB/1048576))G, precisa $((PRECISA_KB/1048576))G"
  exit 1
fi

ALVO="$DESTINO/public-$(date +%Y%m%d-%H%M%S).tar.gz"
echo "gerando $(basename "$ALVO")"

# O sistema está VIVO e recebe foto durante o backup, então o tar avisa
# "file changed as we read it" e sai com 1. Isso NÃO é falha — o tarball fica
# completo. Só código > 1 é erro de verdade.
tar czf "$ALVO" -C "$(dirname "$ORIGEM")" "$(basename "$ORIGEM")"
CODIGO=$?

if [ "$CODIGO" -gt 1 ]; then
  echo "FALHOU: tar saiu com $CODIGO — removendo o arquivo parcial"
  rm -f "$ALVO"
  exit 1
fi

TAM_KB=$(du -sk "$ALVO" | cut -f1)
ORIG_KB=$(du -sk "$ORIGEM" | cut -f1)

# Conferência barata contra truncamento: um tarball com menos de metade da
# origem não é backup, é arquivo pela metade. Ler os 27 GB inteiros com
# `tar tzf` provaria mais, mas dobraria a E/S na mesma máquina que roda o
# banco — e isto aqui roda às 6h UTC de domingo, não numa janela de manutenção.
if [ "$TAM_KB" -lt $((ORIG_KB / 2)) ]; then
  echo "FALHOU: tarball com $((TAM_KB/1048576))G para origem de $((ORIG_KB/1048576))G — suspeito, removendo"
  rm -f "$ALVO"
  exit 1
fi

echo "ok: $((TAM_KB/1048576))G (código do tar: $CODIGO)"

# Rotação DEPOIS do sucesso: apagando antes, uma falha do novo deixaria a
# janela sem backup nenhum.
#
# `antes-*` são marcos deliberados (o retrato tirado antes de uma importação,
# por exemplo) e NUNCA entram na rotação — apagar um checkpoint que alguém
# nomeou de propósito é diferente de girar um backup automático.
ls -t "$DESTINO"/public-*.tar.gz 2>/dev/null | grep -v 'antes-' | tail -n +$((MANTER + 1)) |
  while read -r velho; do
    echo "rotacionando: $(basename "$velho")"
    rm -f "$velho"
  done

echo "backups agora: $(ls "$DESTINO"/public-*.tar.gz 2>/dev/null | wc -l) arquivo(s), $(du -sh "$DESTINO" | cut -f1) na pasta"
df -h / | tail -1
echo "===== $(date '+%F %T') fim ====="
