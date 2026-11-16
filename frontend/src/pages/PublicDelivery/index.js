import React, { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { makeStyles } from "@material-ui/core/styles";
import CircularProgress from "@material-ui/core/CircularProgress";

import api from "../../services/api";
import MapaAoVivo from "../../components/MapaAoVivo";
import { distanciaTexto, haQuanto } from "../../helpers/mapa";

const useStyles = makeStyles((theme) => ({
  root: {
    minHeight: "100vh",
    backgroundColor: theme.palette.canvas,
    padding: theme.spacing(2),
    display: "flex",
    justifyContent: "center",
  },
  card: {
    width: "100%",
    maxWidth: 560,
    backgroundColor: theme.palette.superficie,
    border: `1px solid ${theme.palette.borda}`,
    borderRadius: 14,
    padding: theme.spacing(2),
    alignSelf: "flex-start",
  },
  topo: { display: "flex", alignItems: "center", gap: 12, marginBottom: theme.spacing(1.5) },
  logo: { maxHeight: 40, maxWidth: 140, objectFit: "contain" },
  loja: { fontWeight: 700, fontSize: 18 },
  situacao: { fontSize: 20, fontWeight: 800, margin: theme.spacing(0.5, 0) },
  sub: { fontSize: 14, opacity: 0.8 },
  info: { display: "flex", gap: 16, flexWrap: "wrap", margin: theme.spacing(1, 0) },
  rodape: { fontSize: 12, opacity: 0.6, marginTop: theme.spacing(1.5), textAlign: "center" },
}));

const TEXTO = {
  entrega: {
    aguardando: "Sua entrega está sendo preparada",
    a_caminho: "Seu pedido está a caminho",
    chegando: "O motoboy está chegando",
    concluida: "Entrega concluída",
    cancelada: "Entrega cancelada",
  },
  busca: {
    aguardando: "A busca do seu aparelho está agendada",
    a_caminho: "O motoboy está indo buscar seu aparelho",
    chegando: "O motoboy está chegando",
    concluida: "Aparelho retirado",
    cancelada: "Busca cancelada",
  },
};

/**
 * Página pública do cliente: /entrega/<token>. Sem login. Atualiza a cada
 * 5 s enquanto a entrega está em andamento; encerrada, para de perguntar e
 * não mostra mais onde o motoboy está.
 */
const PublicDelivery = () => {
  const classes = useStyles();
  const { token } = useParams();
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState(null);
  const [, setTique] = useState(0);
  const ativo = useRef(true);

  useEffect(() => {
    ativo.current = true;
    let timer = null;
    const buscar = async () => {
      try {
        const { data } = await api.get(`/public/deliveries/${token}`);
        if (!ativo.current) return;
        setDados(data);
        setErro(null);
        if (!["concluida", "cancelada"].includes(data.status)) timer = setTimeout(buscar, 5000);
      } catch (err) {
        if (!ativo.current) return;
        if (err?.response?.status === 404) setErro("Acompanhamento não encontrado. Confira o link.");
        else timer = setTimeout(buscar, 10000);
      }
    };
    buscar();
    const relogio = setInterval(() => setTique((t) => t + 1), 1000);
    return () => {
      ativo.current = false;
      clearTimeout(timer);
      clearInterval(relogio);
    };
  }, [token]);

  if (erro) {
    return (
      <div className={classes.root}>
        <div className={classes.card}>{erro}</div>
      </div>
    );
  }

  if (!dados) {
    return (
      <div className={classes.root}>
        <CircularProgress />
      </div>
    );
  }

  const textos = TEXTO[dados.tipo] || TEXTO.entrega;
  const cor = dados.loja?.cor || "#682EE3";
  const pos = dados.posicao;
  const emRota = ["a_caminho", "chegando"].includes(dados.status);

  return (
    <div className={classes.root}>
      <div className={classes.card} style={{ borderTop: `4px solid ${cor}` }}>
        <div className={classes.topo}>
          {dados.loja?.logo && <img src={dados.loja.logo} alt="" className={classes.logo} />}
          <span className={classes.loja}>{dados.loja?.nome}</span>
        </div>

        <div className={classes.situacao} style={{ color: cor }}>{textos[dados.status] || textos.aguardando}</div>
        <div className={classes.sub}>
          {dados.tipo === "busca" ? "Busca" : "Entrega"} nº {dados.numero}
          {dados.motoboy ? ` · motoboy ${dados.motoboy}` : ""}
        </div>

        {emRota && (
          <>
            <div className={classes.info}>
              {dados.distanciaM !== null && dados.distanciaM !== undefined && (
                <span>
                  <b>{distanciaTexto(dados.distanciaM)}</b> até você (em linha reta)
                </span>
              )}
              <span style={{ color: pos?.semSinal ? "#B45309" : undefined }}>
                {pos ? `Atualizado ${haQuanto(pos.em)}` : "Aguardando a primeira posição do motoboy"}
                {pos?.semSinal ? " — sinal do celular fraco" : ""}
              </span>
            </div>
            {pos && (
              <MapaAoVivo
                altura={380}
                enquadrarSempre
                motoboys={[{ id: 1, lat: pos.lat, lng: pos.lng, rotulo: "M", titulo: dados.motoboy || "Motoboy" }]}
                destino={dados.destino}
                trajeto={dados.trajeto}
              />
            )}
          </>
        )}

        {dados.status === "aguardando" && (
          <div className={classes.sub} style={{ marginTop: 12 }}>
            Quando o motoboy sair, você verá aqui a posição dele em tempo real.
          </div>
        )}
        {dados.status === "concluida" && dados.encerradaEm && (
          <div className={classes.sub} style={{ marginTop: 12 }}>
            Concluída em {new Date(dados.encerradaEm).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}.
          </div>
        )}

        <div className={classes.rodape}>Esta página se atualiza sozinha.</div>
      </div>
    </div>
  );
};

export default PublicDelivery;
