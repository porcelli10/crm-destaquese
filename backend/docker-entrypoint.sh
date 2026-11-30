#!/bin/sh

# Entrypoint script para o backend
# Autor: Atendechat
# Versão: 2.0

set -e

# Cores para output
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m' # No Color

echo -e "${YELLOW}🚀 Iniciando backend...${NC}"

# Função para aguardar serviço
wait_for_service() {
    local service=$1
    local host=$2
    local port=$3
    local max_attempts=60
    local attempt=1
    
    echo -e "${YELLOW}⏳ Aguardando $service em $host:$port...${NC}"
    
    while [ $attempt -le $max_attempts ]; do
        if nc -z "$host" "$port" 2>/dev/null; then
            echo -e "${GREEN}✅ $service está pronto!${NC}"
            return 0
        fi
        
        echo -e "${YELLOW}   Tentativa $attempt/$max_attempts...${NC}"
        sleep 1
        attempt=$((attempt + 1))
    done
    
    echo -e "${RED}❌ Timeout aguardando $service${NC}"
    return 1
}

# Aguarda PostgreSQL
if ! wait_for_service "PostgreSQL" "postgres" 5432; then
    echo -e "${RED}❌ Falha ao conectar com PostgreSQL${NC}"
    exit 1
fi

# Aguarda Redis
if ! wait_for_service "Redis" "redis" 6379; then
    echo -e "${RED}❌ Falha ao conectar com Redis${NC}"
    exit 1
fi

# Executa migrações (não para a aplicação em caso de erro)
echo -e "${YELLOW}🔄 Executando migrações do banco de dados...${NC}"
if npx sequelize db:migrate; then
    echo -e "${GREEN}✅ Migrações executadas com sucesso${NC}"
else
    echo -e "${YELLOW}⚠️  Aviso: Erro ao executar migrações${NC}"
    echo -e "${YELLOW}💡 A aplicação continuará funcionando com a estrutura atual do banco${NC}"
    # Não sai com erro, apenas registra o aviso
fi

# Seeds NAO rodam no boot (2026-11-30). Nao ha registro de seed executado:
# a cada inicializacao o primeiro seed tentava recriar "Plano 1"/"Empresa 1",
# falhava pelo nome unico e era desfeito. Se esses nomes (e o e-mail do admin)
# mudassem, um deploy criaria um super-admin novo com a senha 123456.
# Instalacao nova: rode UMA vez, a mao: npx sequelize db:seed:all

# Inicia a aplicação
echo -e "${YELLOW}🚀 Iniciando aplicação...${NC}"
exec node dist/server.js