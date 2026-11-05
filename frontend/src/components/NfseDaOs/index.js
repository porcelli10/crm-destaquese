import React, { useCallback, useContext, useEffect, useState } from "react";
import { toast } from "react-toastify";

import Button from "@material-ui/core/Button";
import Chip from "@material-ui/core/Chip";
import CircularProgress from "@material-ui/core/CircularProgress";
import Typography from "@material-ui/core/Typography";

import ConfirmationModal from "../ConfirmationModal";
import { AuthContext } from "../../context/Auth/AuthContext";
import toastError from "../../errors/toastError";
import api from "../../services/api";

/*
 * A NFS-e de uma O.S. (Fase 3): o que falta, as notas já emitidas e o botão
 * de emitir. Só aparece onde a empresa tem a configuração fiscal (`ativo`).
 *
 * A nota sai do que está SALVO no banco, não do formulário aberto — por isso
 * a frase pede para salvar antes, e emitir recarrega a conferência.
 */

const formatMoney = (v) =>
  Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const SITUACAO = {
  autorizada: { rotulo: "Autorizada", cor: "#2E7D32" },
  rejeitada: { rotulo: "Rejeitada", cor: "#C62828" },
  processando: { rotulo: "Sem resposta do portal", cor: "#B26A00" },
};

const baixarXml = async (nota) => {
  try {
    const resposta = await api.get(`/nfse/${nota.id}/xml`, { responseType: "blob" });
    const disposicao = resposta.headers["content-disposition"] || "";
    const nome = (disposicao.match(/filename="([^"]+)"/) || [])[1] || `nota-${nota.id}.xml`;
    const url = URL.createObjectURL(resposta.data);
    const a = document.createElement("a");
    a.href = url;
    a.download = nome;
    a.click();
    URL.revokeObjectURL(url);
  } catch (err) {
    toastError(err);
  }
};

const NfseDaOs = ({ serviceOrderId }) => {
  const { user } = useContext(AuthContext);
  const ehAdmin = user?.profile === "admin";

  const [dados, setDados] = useState(null);
  const [emitindo, setEmitindo] = useState(false);
  const [consultando, setConsultando] = useState(null);
  const [confirmar, setConfirmar] = useState(false);

  const carregar = useCallback(async () => {
    if (!serviceOrderId) return;
    try {
      const { data } = await api.get(`/service-orders/${serviceOrderId}/nfse`);
      setDados(data && data.ativo ? data : null);
    } catch {
      setDados(null);
    }
  }, [serviceOrderId]);

  useEffect(() => {
    setDados(null);
    carregar();
  }, [carregar]);

  if (!dados) return null;

  const notas = dados.notas || [];
  const autorizada = notas.find((n) => n.status === "autorizada");
  const pendente = notas.find((n) => n.status === "processando");
  const producao = dados.ambiente === "producao";
  const podeEmitir = ehAdmin && !dados.pendencias.length && !autorizada && !pendente;

  const emitir = async () => {
    setEmitindo(true);
    try {
      const { data } = await api.post(`/service-orders/${serviceOrderId}/nfse`);
      if (data.status === "autorizada") {
        toast.success(`NFS-e nº ${data.numeroNfse || ""} autorizada.`);
      } else if (data.status === "rejeitada") {
        toast.error("O portal recusou a nota. O motivo está na O.S.");
      } else {
        toast.warn("O portal não respondeu. Use “Consultar no portal”.");
      }
    } catch (err) {
      toastError(err);
    } finally {
      setEmitindo(false);
      carregar();
    }
  };

  const consultar = async (nota) => {
    setConsultando(nota.id);
    try {
      const { data } = await api.post(`/nfse/${nota.id}/consultar`);
      if (data.status === "autorizada") toast.success("NFS-e autorizada.");
      else if (data.status === "rejeitada") toast.error("O portal recusou a nota.");
      else toast.warn("Ainda sem resposta do portal.");
    } catch (err) {
      toastError(err);
    } finally {
      setConsultando(null);
      carregar();
    }
  };

  const verde = !dados.pendencias.length;

  return (
    <div
      style={{
        marginTop: 12,
        padding: 12,
        borderRadius: 6,
        border: "1px solid",
        borderColor: verde ? "#9BD3AE" : "#F5C07A",
        background: verde ? "#EAF7EE" : "#FFF4E5",
        color: "#1A1A1A",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <Typography variant="body2" style={{ fontWeight: 700 }}>
          Nota fiscal de serviço (NFS-e)
        </Typography>
        <Chip
          size="small"
          label={producao ? "Produção — nota com valor fiscal" : "Homologação — teste, sem valor fiscal"}
          style={{
            background: producao ? "#C62828" : "#455A64",
            color: "#FFF",
            fontWeight: 600,
          }}
        />
      </div>

      {dados.subtotais && (
        <Typography variant="caption" component="div" style={{ marginTop: 4 }}>
          A nota sai sobre a mão de obra: {formatMoney(dados.subtotais.servicos)}
          {dados.subtotais.pecas > 0 ? ` (peças de ${formatMoney(dados.subtotais.pecas)} ficam de fora)` : ""}.
          Ela usa o que está SALVO — salve a O.S. antes se mudou algo.
        </Typography>
      )}

      {[...dados.pendencias].map((texto) => (
        <Typography key={texto} variant="body2" style={{ marginTop: 4 }}>
          • {texto}
        </Typography>
      ))}
      {[...dados.avisos].map((texto) => (
        <Typography key={texto} variant="body2" style={{ marginTop: 4, opacity: 0.85 }}>
          • {texto}
        </Typography>
      ))}

      {notas.map((n) => {
        const s = SITUACAO[n.status] || { rotulo: n.status, cor: "#555" };
        return (
          <div
            key={n.id}
            style={{
              marginTop: 10,
              paddingTop: 8,
              borderTop: "1px solid rgba(0,0,0,0.1)",
            }}
          >
            <Typography variant="body2">
              <strong style={{ color: s.cor }}>{s.rotulo}</strong>
              {n.numeroNfse ? ` · NFS-e nº ${n.numeroNfse}` : ""} · DPS {n.serie}/{n.numeroDps} ·{" "}
              {formatMoney(n.valorServico)} · {n.ambiente === "producao" ? "produção" : "homologação"} ·{" "}
              {new Date(n.createdAt).toLocaleString("pt-BR")}
            </Typography>
            {n.chaveAcesso && (
              <Typography variant="caption" component="div" style={{ wordBreak: "break-all" }}>
                Chave de acesso: {n.chaveAcesso}
              </Typography>
            )}
            {n.motivo && (
              <Typography variant="body2" style={{ marginTop: 2 }}>
                {n.motivo}
              </Typography>
            )}
            <div style={{ display: "flex", gap: 8, marginTop: 6, flexWrap: "wrap" }}>
              {n.status === "processando" && ehAdmin && (
                <Button
                  size="small"
                  variant="outlined"
                  color="primary"
                  onClick={() => consultar(n)}
                  disabled={consultando === n.id}
                >
                  {consultando === n.id ? "Consultando..." : "Consultar no portal"}
                </Button>
              )}
              <Button size="small" variant="outlined" onClick={() => baixarXml(n)}>
                {n.temXml ? "Baixar XML da nota" : "Baixar XML enviado"}
              </Button>
            </div>
          </div>
        );
      })}

      {ehAdmin && !autorizada && !pendente && (
        <div style={{ marginTop: 10 }}>
          <Button
            variant="contained"
            color="primary"
            size="small"
            disabled={!podeEmitir || emitindo}
            onClick={() => setConfirmar(true)}
            startIcon={emitindo ? <CircularProgress size={14} color="inherit" /> : null}
          >
            {emitindo ? "Emitindo..." : producao ? "Emitir NFS-e" : "Emitir NFS-e de teste"}
          </Button>
          {!podeEmitir && dados.pendencias.length > 0 && (
            <Typography variant="caption" component="div" style={{ marginTop: 4 }}>
              Resolva o que está listado acima para liberar a emissão.
            </Typography>
          )}
        </div>
      )}
      {!ehAdmin && !autorizada && (
        <Typography variant="caption" component="div" style={{ marginTop: 6 }}>
          Por enquanto só administradores emitem a nota.
        </Typography>
      )}

      <ConfirmationModal
        title={producao ? "Emitir a NFS-e de verdade?" : "Emitir a NFS-e de teste?"}
        open={confirmar}
        onClose={() => setConfirmar(false)}
        onConfirm={emitir}
      >
        {producao
          ? "Esta nota tem VALOR FISCAL e vai para a prefeitura. Para desfazer, só cancelando."
          : "Ambiente de homologação: a nota é de teste e não tem valor fiscal."}{" "}
        Valor do serviço: {formatMoney(dados.subtotais?.servicos)}.
      </ConfirmationModal>
    </div>
  );
};

export default NfseDaOs;
