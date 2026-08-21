# Transcrição de áudio, rodando NA PRÓPRIA VPS.
#
# Por que um container próprio, e não dentro do backend: a imagem do backend é
# `node:20-alpine` — não tem Python, e o faster-whisper é Python. É a mesma
# razão pela qual o PDF usa PDFKit e não puppeteer, só que aqui a saída foi
# separar em vez de trocar de biblioteca.
#
# Por que LOCAL e não a API da OpenAI/Groq: medido em 2026-08-21 com áudios
# reais dos clientes, o `large-v3` local — que é o MESMO modelo que aquelas
# APIs vendem — não transcreveu melhor que o `medium`. Pagar não compraria
# qualidade, e mandaria o áudio do cliente para um terceiro.
FROM python:3.11-slim

# ffmpeg é como o faster-whisper lê o .oga do WhatsApp.
RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg \
  && rm -rf /var/lib/apt/lists/*

# `requests` explicito: o faster-whisper 1.0.3 o IMPORTA em utils.py mas nao o
# declara como dependencia, e o build morre com ModuleNotFoundError na hora de
# baixar o modelo.
RUN pip install --no-cache-dir \
      faster-whisper==1.0.3 \
      requests==2.32.3 \
      fastapi==0.115.0 \
      "uvicorn[standard]==0.30.6"

# O modelo entra NA IMAGEM, não é baixado no primeiro pedido: são ~1,5 GB, e
# quem clicasse em "Transcrever" primeiro esperaria o download inteiro sem
# entender por quê. Também evita depender do Hugging Face estar no ar para o
# serviço subir.
ENV MODELO=medium
RUN python -c "from faster_whisper import WhisperModel; \
  WhisperModel('medium', device='cpu', compute_type='int8', download_root='/modelos')"

COPY app.py /app/app.py
WORKDIR /app

EXPOSE 8000
CMD ["uvicorn", "app:api", "--host", "0.0.0.0", "--port", "8000", "--workers", "1"]
