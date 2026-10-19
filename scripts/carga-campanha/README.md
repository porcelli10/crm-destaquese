# Teste de carga do disparo de campanha (sem enviar nada)

Sobe o backend compilado de verdade (API, socket e filas Bull) contra um
Postgres e um Redis de teste, e troca **só** a chamada à Meta
(`enviarWhatsappDaCampanha`) por uma espera de 150 ms que responde "ok".
Nada sai da máquina. Criado depois do incidente do Clube do Bronze (16/10/2026,
ver CLAUDE.md, "O disparo de 10 mil contatos que derrubou o CRM").

- `harness.js` — o backend. Imprime a cada 10 s memória, atraso do event loop
  (`loop_p99`/`loop_max`) e envios simulados.
- `sonda.js` — imita o healthcheck do Swarm (a cada 5 s, timeout 3 s, 3 falhas
  seguidas = "mataria"), mantém 3 abas de socket conectadas, lê o progresso no
  banco e pode cancelar pela API num minuto escolhido.
- `seed.sql` — empresa, usuário, conexão oficial, lista com 10.780 contatos
  fictícios e a campanha de template.

## Rodar

Caminhos curtos no Windows (`C:\crmt`): a worktree do repositório estoura o
limite de 260 caracteres dentro da pasta do OneDrive.

```bash
docker run -d --name crmtest-pg -e POSTGRES_PASSWORD=teste -p 55432:5432 postgres:14
docker run -d --name crmtest-redis -p 56379:6379 redis:7
docker exec crmtest-pg psql -U postgres -c "create database crm_teste"

cd backend && npx tsc   # o dist que será testado
DB_DIALECT=postgres DB_HOST=localhost DB_PORT=55432 DB_NAME=crm_teste \
  DB_USER=postgres DB_PASS=teste npx sequelize db:migrate

docker cp ../scripts/carga-campanha/seed.sql crmtest-pg:/seed.sql
MSYS_NO_PATHCONV=1 docker exec crmtest-pg psql -U postgres -d crm_teste -f /seed.sql
# pior ritmo (piso de 250 ms entre envios):
docker exec crmtest-pg psql -U postgres -d crm_teste -c "insert into \"CampaignSettings\"(key,value,\"companyId\",\"createdAt\",\"updatedAt\") values ('messageInterval','0',1,now(),now()),('longerIntervalAfter','0',1,now(),now()),('greaterInterval','0',1,now(),now())"

cd ../scripts/carga-campanha
node harness.js "$(pwd)/../../backend/dist" crm_teste 4102 2 > backend.log 2>&1 &
node sonda.js 4102 crm_teste 12 9      # 12 min, cancela aos 9
```

A campanha começa 40 s depois de o harness subir. Para repetir, `redis-cli
flushall`, `delete from "CampaignShipping"` e a campanha de volta a
`PROGRAMADA`.

## O que esperar (medido em 19/10/2026)

| | código de 16/10 | código corrigido |
|---|---|---|
| atraso do event loop (p99 a cada 10 s) | 1.000–1.900 ms o tempo todo | 35–50 ms |
| `/health` | até 1,6 s | 3–8 ms (pior 37 ms) |
| memória | 840 MB | ~600 MB no pico de preparo, 226 MB depois |
| envios criados | 0 (NOT NULL em `message`) | 10.780 em 2,5 min, 0 duplicados |
| cancelar aos 9 min | — | parou na hora (1.982 → 1.982) |
| campanha de 300 | — | FINALIZADA em ~2 min |

O que ele NÃO prova: o envio real pela Meta, a criação de contato e
atendimento de cada envio (estão dentro da função simulada) e a enxurrada de
respostas dos clientes.
