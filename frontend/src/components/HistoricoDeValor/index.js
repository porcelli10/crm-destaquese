import React, { useEffect, useState } from "react";

import Typography from "@material-ui/core/Typography";

import api from "../../services/api";

const reais = (v) =>
  Number(v || 0)
    .toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
    .replace(/\u00a0/g, " ");

// A data da venda é gravada ao meio-dia do Brasil; formata no fuso do Brasil.
const dia = (iso) =>
  new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
const hora = (iso) =>
  new Date(iso).toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    dateStyle: "short",
    timeStyle: "short",
  });

const HistoricoDeValor = ({ ticketId, versao = 0 }) => {
  const [linhas, setLinhas] = useState(null);

  useEffect(() => {
    let vivo = true;
    setLinhas(null);
    api
      .get(`/kanban/tickets/${ticketId}/value-history`)
      .then(({ data }) => vivo && setLinhas(data))
      .catch(() => vivo && setLinhas([]));
    return () => {
      vivo = false;
    };
  }, [ticketId, versao]);

  if (linhas === null) return null;
  if (!linhas.length) {
    return (
      <Typography variant="body2" color="textSecondary">
        Nenhum valor lançado neste card desde que o histórico foi ativado.
      </Typography>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      {linhas.map((l) => (
        <div key={l.id}>
          {/* Venda nova (o cliente voltou): o que conta é o valor DELA; o
              total do card vai na linha de baixo. */}
          <Typography variant="body2" style={{ fontWeight: 600 }}>
            {l.isAdditionalSale
              ? `Nova venda: ${reais(Number(l.value) - Number(l.previousValue || 0))}`
              : reais(l.value)}{" "}
            · venda em {dia(l.valueDate)}
          </Typography>
          <Typography variant="caption" color="textSecondary">
            {l.isAdditionalSale
              ? `Total do card: ${reais(l.value)} · `
              : Number(l.previousValue) > 0
              ? `Antes: ${reais(l.previousValue)} · `
              : ""}
            registrado em {hora(l.createdAt)}
            {l.user ? ` por ${l.user.name}` : ""}
          </Typography>
        </div>
      ))}
    </div>
  );
};

export default HistoricoDeValor;
