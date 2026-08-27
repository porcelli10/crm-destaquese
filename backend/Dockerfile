FROM node:20-alpine

WORKDIR /app

# Install git, ssh and other dependencies
RUN apk add --no-cache git openssh-client netcat-openbsd tzdata

# Chromium do SISTEMA para a integração do Nex (o CRM loga e puxa o estoque).
# O Chromium que o Playwright baixa não roda em Alpine/musl — por isso o do apk,
# com as fontes mínimas para a página renderizar. `playwright-core` o aciona por
# NEX_CHROMIUM_PATH. Só a integração do Nex carrega o Playwright (require tardio),
# então quem não a usa não paga nada em runtime — mas a imagem cresce ~150 MB.
RUN apk add --no-cache chromium nss freetype harfbuzz ttf-freefont
ENV NEX_CHROMIUM_PATH=/usr/bin/chromium-browser

# Set timezone
ENV TZ=America/Sao_Paulo
RUN ln -snf /usr/share/zoneinfo/$TZ /etc/localtime && echo $TZ > /etc/timezone

# Remove package-lock.json to avoid conflicts with yarn
RUN rm -f package-lock.json

COPY backend/package*.json ./

# Instala as dependencias ANTES de copiar o codigo-fonte, para cachear o layer
# entre builds (so re-roda quando package.json muda). Economiza ~1 min/build.
RUN yarn install --network-timeout 600000

# Configure git to use HTTPS instead of SSH
RUN git config --global url."https://".insteadOf ssh://

RUN yarn add fluent-ffmpeg @ffmpeg-installer/ffmpeg

# Dependências do canal oficial do WhatsApp (Meta Cloud API): cliente HTTP e
# upload multipart. Instaladas aqui para garantir presença mesmo que não estejam
# no node_modules copiado.
RUN yarn add axios form-data

# Codigo-fonte por ultimo: so este layer invalida quando o codigo muda.
COPY backend/ .

COPY certificates ./certs-temp

COPY backend/copy_cert_assets.sh ./
RUN chmod +x copy_cert_assets.sh

ARG STACK_NAME
ENV STACK_NAME=$STACK_NAME

RUN ./copy_cert_assets.sh

RUN rm -rf ./certs-temp

RUN yarn build || true

EXPOSE 3000

ENV HOST=0.0.0.0
ENV PORT=3000

# Make the entrypoint script executable
COPY backend/docker-entrypoint.sh /app/docker-entrypoint.sh
RUN chmod +x /app/docker-entrypoint.sh

CMD ["/app/docker-entrypoint.sh"] 