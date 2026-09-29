import React, { useEffect, useState } from "react";
import Link from "@material-ui/core/Link";

import api from "../../services/api";

/**
 * "· 3min12 · Ouvir gravação" ao lado do marcador de fim de ligação.
 *
 * A gravação vem por `GET /calls/:id/recording`, que confere a empresa e busca
 * o áudio no provedor com a chave da loja — na Digital Vox não existe link
 * público. O áudio é baixado SÓ quando alguém clica em "Ouvir": o marcador
 * aparece em toda conversa com ligação, e baixar sozinho seria tráfego para
 * ninguém ouvir. Nada é guardado no disco (decisão de 2026-09-29).
 */
const DetalheDaLigacao = ({ callId }) => {
  const [ligacao, setLigacao] = useState(null);
  const [audio, setAudio] = useState(null);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState(null);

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

  // O endereço do blob é liberado ao desmontar, senão cada conversa aberta
  // deixaria um áudio preso na memória da aba.
  useEffect(() => () => audio && URL.revokeObjectURL(audio), [audio]);

  const ouvir = async (e) => {
    e.preventDefault();
    if (carregando) return;
    setCarregando(true);
    setErro(null);
    try {
      const resposta = await api.get(`/calls/${callId}/recording`, {
        responseType: "blob",
      });
      const tipo = resposta.headers?.["content-type"] || "";
      if (tipo.includes("json")) {
        // Provedor com link público: o servidor devolve o endereço.
        const { url } = JSON.parse(await resposta.data.text());
        if (url) window.open(url, "_blank", "noopener");
      } else {
        setAudio(URL.createObjectURL(resposta.data));
      }
    } catch {
      setErro("Não foi possível buscar a gravação.");
    } finally {
      setCarregando(false);
    }
  };

  if (!ligacao) return null;

  return (
    <>
      {ligacao.duracao && <> · {ligacao.duracao}</>}
      {ligacao.temGravacao && !audio && (
        <>
          {" · "}
          <Link href="#" onClick={ouvir}>
            {carregando ? "Buscando gravação…" : "Ouvir gravação"}
          </Link>
        </>
      )}
      {erro && <> · {erro}</>}
      {audio && (
        <audio
          src={audio}
          controls
          autoPlay
          style={{ display: "block", marginTop: 6, maxWidth: 280 }}
        />
      )}
    </>
  );
};

export default DetalheDaLigacao;
