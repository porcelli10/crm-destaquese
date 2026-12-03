import React, { useEffect, useState } from "react";

import Button from "@material-ui/core/Button";
import Typography from "@material-ui/core/Typography";
import { toast } from "react-toastify";

import api from "../../services/api";
import toastError from "../../errors/toastError";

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

const HistoricoDeValor = ({ ticketId, versao = 0, onDesfeito }) => {
  const [linhas, setLinhas] = useState(null);
  const [confirmando, setConfirmando] = useState(null);
  const [desfazendo, setDesfazendo] = useState(false);

  // "Nova venda" lançada por engano (2026-12-03): sai do total, dos relatórios
  // e do Caixa. Dois cliques (Desfazer → Confirmar), sem janela do navegador.
  const desfazer = async (linha) => {
    setDesfazendo(true);
    try {
      const { data } = await api.delete(
        `/kanban/tickets/${ticketId}/value-history/${linha.id}`
      );
      toast.success("Venda desfeita.");
      setConfirmando(null);
      onDesfeito && onDesfeito(data);
    } catch (err) {
      toastError(err);
    } finally {
      setDesfazendo(false);
    }
  };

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
          {l.isAdditionalSale && (
            <div>
              {confirmando === l.id ? (
                <>
                  <Typography variant="caption" color="error" component="span">
                    Tirar esta venda do card, dos relatórios e do Caixa?{" "}
                  </Typography>
                  <Button
                    size="small"
                    color="secondary"
                    disabled={desfazendo}
                    onClick={() => desfazer(l)}
                  >
                    Confirmar
                  </Button>
                  <Button size="small" disabled={desfazendo} onClick={() => setConfirmando(null)}>
                    Cancelar
                  </Button>
                </>
              ) : (
                <Button
                  size="small"
                  style={{ padding: 0, minWidth: 0, textTransform: "none" }}
                  onClick={() => setConfirmando(l.id)}
                >
                  Desfazer esta venda
                </Button>
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  );
};

export default HistoricoDeValor;
