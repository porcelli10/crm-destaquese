"""
Transcreve um áudio da pasta de mídia e devolve o texto.

O áudio NÃO trafega pela rede: o serviço enxerga a mesma pasta de mídia do
backend, montada como somente leitura, e recebe apenas o nome do arquivo. É a
mesma pasta do bind mount que já guarda toda a mídia do CRM.
"""
import os
import threading
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import JSONResponse
from faster_whisper import WhisperModel
from pydantic import BaseModel

PASTA_DE_MIDIA = Path(os.getenv("PASTA_DE_MIDIA", "/midia"))
NOME_DO_MODELO = os.getenv("MODELO", "medium")
THREADS = int(os.getenv("THREADS", "4"))

api = FastAPI(title="Transcrição de áudio do CRM")

# Carregado uma vez e reusado: são ~18 s para carregar o `medium`, e fazer isso
# a cada pedido transformaria uma transcrição de 2 s numa espera de 20.
_modelo = None
_trava_do_modelo = threading.Lock()

# Uma transcrição por vez. O modelo já usa várias threads, e deixar N pedidos
# em paralelo brigarem pela CPU deixaria TODOS lentos — inclusive o backend e o
# banco, que moram na mesma máquina. Em fila, cada um leva ~2 s e a espera some.
_trava_da_transcricao = threading.Lock()


def modelo() -> WhisperModel:
    global _modelo
    with _trava_do_modelo:
        if _modelo is None:
            _modelo = WhisperModel(
                NOME_DO_MODELO,
                device="cpu",
                compute_type="int8",
                cpu_threads=THREADS,
                download_root="/modelos",
            )
    return _modelo


class Pedido(BaseModel):
    arquivo: str


@api.get("/saude")
def saude():
    """Diz se o modelo já está carregado — o primeiro pedido é mais lento."""
    return {"ok": True, "modelo": NOME_DO_MODELO, "carregado": _modelo is not None}


@api.post("/transcrever")
def transcrever(pedido: Pedido):
    # Só o nome do arquivo, nunca um caminho: sem isto, um valor estranho no
    # banco ("../../etc/passwd") escaparia da pasta de mídia. Mesma defesa do
    # `basename` no PDF da conversa.
    nome = os.path.basename(pedido.arquivo or "")
    if not nome:
        raise HTTPException(status_code=400, detail="arquivo nao informado")

    caminho = PASTA_DE_MIDIA / nome
    if not caminho.is_file():
        # Acontece de verdade: 94,7% da mídia anterior ao bind mount de
        # 2026-08-14 se perdeu. Quem chama precisa saber a diferença entre
        # "falhou" e "o arquivo não existe mais".
        raise HTTPException(status_code=404, detail="arquivo nao encontrado")

    with _trava_da_transcricao:
        segmentos, info = modelo().transcribe(
            str(caminho),
            language="pt",
            beam_size=5,
            # Corta silêncio antes de transcrever. Sem isso o Whisper INVENTA
            # texto em trecho mudo — o modo mais caro de errar, porque a frase
            # inventada parece legítima.
            vad_filter=True,
            # Sem `initial_prompt`, de propósito: testado em 2026-08-21 com
            # áudios reais, o modelo devolveu o PRÓPRIO PROMPT como se fosse
            # fala do cliente ("Fala-se de conserto, tecnica de celulares em
            # Manaus"). Inventar uma frase que ninguém disse é pior do que
            # errar um nome.
            condition_on_previous_text=False,
        )
        texto = " ".join(s.text.strip() for s in segmentos).strip()

    return JSONResponse(
        {
            "texto": texto,
            "duracao": round(info.duration, 1),
            # Quem chama decide o que fazer com áudio sem fala reconhecida; aqui
            # não se inventa um texto para preencher.
            "vazio": texto == "",
        }
    )
