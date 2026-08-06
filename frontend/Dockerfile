FROM node:20-alpine

WORKDIR /app

RUN apk add --no-cache bash

# Install serve globally
RUN npm install -g serve

COPY frontend/package*.json ./
COPY frontend/yarn.lock ./

# Instala as dependencias ANTES de copiar o codigo-fonte. Assim o layer do
# yarn install fica em cache entre builds e so re-roda quando package.json /
# yarn.lock mudam (economiza ~1 min por build).
RUN yarn install --network-timeout 600000

COPY frontend/ .

RUN rm -f .env 

ARG REACT_APP_BACKEND_URL
ENV REACT_APP_BACKEND_URL=$REACT_APP_BACKEND_URL

ARG REACT_APP_HOURS_CLOSE_TICKETS_AUTO
ENV REACT_APP_HOURS_CLOSE_TICKETS_AUTO=$REACT_APP_HOURS_CLOSE_TICKETS_AUTO

ARG STACK_NAME
ENV STACK_NAME=$STACK_NAME

ARG REACT_APP_COLOR
ENV REACT_APP_COLOR=$REACT_APP_COLOR

ARG REACT_APP_TAB_NAME
ENV REACT_APP_TAB_NAME=$REACT_APP_TAB_NAME

# Embedded Signup da Meta (Facebook Login for Business)
ARG REACT_APP_FACEBOOK_APP_ID
ENV REACT_APP_FACEBOOK_APP_ID=$REACT_APP_FACEBOOK_APP_ID

ARG REACT_APP_FACEBOOK_CONFIG_ID
ENV REACT_APP_FACEBOOK_CONFIG_ID=$REACT_APP_FACEBOOK_CONFIG_ID

# Configuração de login SEPARADA, para contas de anúncios. Não é a mesma do
# WhatsApp: ativos e permissões são outros. Sem estas duas linhas o
# --build-arg é ignorado em silêncio e o botão "Autorizar com o Facebook"
# nasce sem id.
ARG REACT_APP_FACEBOOK_ADS_CONFIG_ID
ENV REACT_APP_FACEBOOK_ADS_CONFIG_ID=$REACT_APP_FACEBOOK_ADS_CONFIG_ID

# O Instagram Direct NÃO tem build arg. Desde a migração para a Instagram API
# com Instagram Login (2026-08-06) o consentimento é um redirecionamento comum,
# sem SDK do Facebook e sem "configuração de login" — nada precisa ser inlinado
# no bundle. As credenciais (INSTAGRAM_APP_ID/SECRET/REDIRECT_URI) ficam só no
# backend. Não reintroduza REACT_APP_FACEBOOK_INSTAGRAM_CONFIG_ID: ele pertencia
# ao fluxo antigo, que passava por Página do Facebook.

ARG REACT_APP_FACEBOOK_GRAPH_VERSION
ENV REACT_APP_FACEBOOK_GRAPH_VERSION=$REACT_APP_FACEBOOK_GRAPH_VERSION

RUN mkdir -p ./brands
COPY brands ./brands

COPY frontend/copy_brand_assets.sh ./
RUN chmod +x copy_brand_assets.sh
RUN ./copy_brand_assets.sh

RUN rm -rf ./brands

# Copia e executa o script de atualização do nome da página
COPY frontend/update_tab_name.sh ./
RUN chmod +x update_tab_name.sh
RUN ./update_tab_name.sh

# Copia e executa o script de atualização da cor da aplicação
COPY frontend/update_app_color.sh ./
RUN chmod +x update_app_color.sh
RUN ./update_app_color.sh

# Build the application
# CI=false impede que warnings de ESLint quebrem o build do CRA (EasyPanel seta CI=true)
ENV CI=false
RUN yarn build

EXPOSE 3001

ENV HOST=0.0.0.0
ENV PORT=3001

# Serve the built application
CMD ["serve", "-s", "build", "-l", "3001"] 