import React, { useEffect, useState } from "react";
import Link from "@material-ui/core/Link";

import api from "../../services/api";

/**
 * "· 3min12 · Ouvir gravação" ao lado do marcador de fim de ligação.
 *
 * O link da gravação só vem por `GET /calls/:id`, que confere a empresa: ele
 * abre o áudio de uma conversa com o cliente para qualquer um que o tenha, e
 * por isso não viaja no payload do evento nem no socket. O áudio fica no
 * provedor pelo prazo dele — depois disso o link para de funcionar, e é o
 * esperado (decisão de 2026-09-29: só o link, nada copiado para o disco).
 */
const DetalheDaLigacao = ({ callId }) => {
  const [ligacao, setLigacao] = useState(null);

  useEffect(() => {
    let vivo = true;
    api
      .get(`/calls/${callId}`)
      .then(({ data }) => vivo && setLigacao(data))
      .catch(() => {});
    return () => {
      vivo = false;
    };
  }, [callId]);

  if (!ligacao) return null;

  return (
    <>
      {ligacao.duracao && <> · {ligacao.duracao}</>}
      {ligacao.recordingUrl && (
        <>
          {" · "}
          <Link
            href={ligacao.recordingUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            Ouvir gravação
          </Link>
        </>
      )}
    </>
  );
};

export default DetalheDaLigacao;
