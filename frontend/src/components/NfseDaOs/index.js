import React, { useCallback, useContext, useEffect, useState } from "react";
import { toast } from "react-toastify";

import Button from "@material-ui/core/Button";
import Chip from "@material-ui/core/Chip";
import CircularProgress from "@material-ui/core/CircularProgress";
import Dialog from "@material-ui/core/Dialog";
import DialogActions from "@material-ui/core/DialogActions";
import DialogContent from "@material-ui/core/DialogContent";
import DialogTitle from "@material-ui/core/DialogTitle";
import MenuItem from "@material-ui/core/MenuItem";
import TextField from "@material-ui/core/TextField";
import Typography from "@material-ui/core/Typography";

import ConfirmationModal from "../ConfirmationModal";
import { AuthContext } from "../../context/Auth/AuthContext";
import toastError from "../../errors/toastError";
import api from "../../services/api";

/*
 * A NFS-e de uma O.S.: o que falta, as notas emitidas e as ações (emitir,
 * consultar, PDF, enviar ao cliente, cancelar). Só aparece onde a empresa tem
 * a configuração fiscal (`ativo`).
 *
 * Quem faz o quê espelha o backend (`ServiceInvoiceController`): emitir,
 * consultar, PDF e envio são do admin ou de todos, se a empresa liberou;
 * cancelar é sempre do admin. A tela só esconde — quem recusa é o servidor.
 *
 * A nota sai do que está SALVO no banco, não do formulário aberto.
 */

const formatMoney = (v) =>
  Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const SITUACAO = {
  autorizada: { rotulo: "Autorizada", cor: "#2E7D32" },
  cancelada: { rotulo: "Cancelada", cor: "#616161" },
  rejeitada: { rotulo: "Rejeitada", cor: "#C62828" },
  processando: { rotulo: "Sem resposta do portal", cor: "#B26A00" },
};

const MINIMO_DA_JUSTIFICATIVA = 15;

/** Baixa um arquivo da API. Erro em resposta blob vira JSON para o toast. */
const baixar = async (url, nomePadrao) => {
  try {
    const resposta = await api.get(url, { responseType: "blob" });
    const disposicao = resposta.headers["content-disposition"] || "";
    const nome = (disposicao.match(/filename="([^"]+)"/) || [])[1] || nomePadrao;
    // O backend entrega o DANFSe oficial do portal; quando o portal não
    // responde, cai no PDF auxiliar e marca o cabeçalho. Quem baixou precisa
    // saber que aquele não é o documento oficial antes de mandá-lo adiante.
    if (resposta.headers["x-danfse"] === "auxiliar") {
      toast.warn(
        "O portal não entregou o DANFSe oficial agora. Baixamos o PDF auxiliar, que não substitui a nota — tente de novo em alguns minutos."
      );
    }
    const link = URL.createObjectURL(resposta.data);
    const a = document.createElement("a");
    a.href = link;
    a.download = nome;
    a.click();
    URL.revokeObjectURL(link);
  } catch (err) {
    if (err?.response?.data instanceof Blob) {
      try {
        err.response.data = JSON.parse(await err.response.data.text());
      } catch {
        // segue com o erro como veio
      }
    }
    toastError(err);
  }
};

const NfseDaOs = ({ serviceOrderId }) => {
  const { user } = useContext(AuthContext);
  const ehAdmin = user?.profile === "admin";

  const [dados, setDados] = useState(null);
  const [emitindo, setEmitindo] = useState(false);
  const [ocupado, setOcupado] = useState(null); // id da nota em ação
  const [confirmar, setConfirmar] = useState(false);
  const [cancelando, setCancelando] = useState(null); // nota a cancelar
  const [motivos, setMotivos] = useState([]);
  const [motivo, setMotivo] = useState("");
  const [justificativa, setJustificativa] = useState("");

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

  const podeOperar = ehAdmin || Boolean(dados.permitirAtendentes);
  const notas = dados.notas || [];
  const autorizada = notas.find((n) => n.status === "autorizada");
  const pendente = notas.find((n) => n.status === "processando");
  const producao = dados.ambiente === "producao";
  const podeEmitir = podeOperar && !dados.pendencias.length && !autorizada && !pendente;

  const emitir = async () => {
    setEmitindo(true);
    try {
      const { data } = await api.post(`/service-orders/${serviceOrderId}/nfse`);
      if (data.status === "autorizada") toast.success(`NFS-e nº ${data.numeroNfse || ""} autorizada.`);
      else if (data.status === "rejeitada") toast.error("O portal recusou a nota. O motivo está na O.S.");
      else toast.warn("O portal não respondeu. Use “Consultar no portal”.");
    } catch (err) {
      toastError(err);
    } finally {
      setEmitindo(false);
      carregar();
    }
  };

  const acao = async (nota, fn) => {
    setOcupado(nota.id);
    try {
      await fn();
    } catch (err) {
      toastError(err);
    } finally {
      setOcupado(null);
      carregar();
    }
  };

  const consultar = (nota) =>
    acao(nota, async () => {
      const { data } = await api.post(`/nfse/${nota.id}/consultar`);
      if (data.status === "autorizada") toast.success("NFS-e autorizada.");
      else if (data.status === "rejeitada") toast.error("O portal recusou a nota.");
      else toast.warn("Ainda sem resposta do portal.");
    });

  const enviar = (nota) =>
    acao(nota, async () => {
      const { data } = await api.post(`/nfse/${nota.id}/enviar`);
      if (data.ok) {
        toast.success(
          data.via === "template"
            ? "Nota enviada por template — o cliente estava fora da janela de 24h."
            : "Nota enviada ao cliente pelo WhatsApp."
        );
      }
      else toast.warn(data.mensagem || "Não deu para enviar pelo WhatsApp.");
    });

  const abrirCancelamento = async (nota) => {
    setMotivo("");
    setJustificativa("");
    setCancelando(nota);
    if (!motivos.length) {
      try {
        const { data } = await api.get("/nfse/motivos-de-cancelamento");
        setMotivos(data || []);
      } catch (err) {
        toastError(err);
      }
    }
  };

  const confirmarCancelamento = () => {
    const nota = cancelando;
    acao(nota, async () => {
      await api.post(`/nfse/${nota.id}/cancelar`, { codigoMotivo: motivo, justificativa });
      toast.success("NFS-e cancelada.");
      setCancelando(null);
    });
  };

  const justificativaOk = justificativa.trim().length >= MINIMO_DA_JUSTIFICATIVA;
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
          style={{ background: producao ? "#C62828" : "#455A64", color: "#FFF", fontWeight: 600 }}
        />
      </div>

      {dados.subtotais && (
        <Typography variant="caption" component="div" style={{ marginTop: 4 }}>
          A nota sai sobre a mão de obra: {formatMoney(dados.subtotais.servicos)}
          {dados.subtotais.pecas > 0
            ? ` (peças de ${formatMoney(dados.subtotais.pecas)} ficam de fora)`
            : ""}
          . Ela usa o que está SALVO — salve a O.S. antes se mudou algo.
        </Typography>
      )}

      {dados.pendencias.map((texto) => (
        <Typography key={texto} variant="body2" style={{ marginTop: 4 }}>
          • {texto}
        </Typography>
      ))}
      {dados.avisos.map((texto) => (
        <Typography key={texto} variant="body2" style={{ marginTop: 4, opacity: 0.85 }}>
          • {texto}
        </Typography>
      ))}

      {notas.map((n) => {
        const s = SITUACAO[n.status] || { rotulo: n.status, cor: "#555" };
        const temDocumento = ["autorizada", "cancelada"].includes(n.status);
        return (
          <div key={n.id} style={{ marginTop: 10, paddingTop: 8, borderTop: "1px solid rgba(0,0,0,0.1)" }}>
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
            {n.motivo && n.status !== "cancelada" && (
              <Typography variant="body2" style={{ marginTop: 2 }}>
                {n.motivo}
              </Typography>
            )}
            {n.status === "cancelada" && n.motivoCancelamento && (
              <Typography variant="body2" style={{ marginTop: 2 }}>
                Cancelada: {n.motivoCancelamento}
              </Typography>
            )}
            {podeOperar && (
              <div style={{ display: "flex", gap: 8, marginTop: 6, flexWrap: "wrap" }}>
                {n.status === "processando" && (
                  <Button size="small" variant="outlined" color="primary" disabled={ocupado === n.id} onClick={() => consultar(n)}>
                    {ocupado === n.id ? "Consultando..." : "Consultar no portal"}
                  </Button>
                )}
                {temDocumento && (
                  <Button size="small" variant="outlined" onClick={() => baixar(`/nfse/${n.id}/pdf`, `NFSe-${n.id}.pdf`)}>
                    Baixar PDF
                  </Button>
                )}
                {n.status === "autorizada" && (
                  <Button size="small" variant="outlined" disabled={ocupado === n.id} onClick={() => enviar(n)}>
                    Enviar ao cliente
                  </Button>
                )}
                <Button size="small" variant="outlined" onClick={() => baixar(`/nfse/${n.id}/xml`, `nota-${n.id}.xml`)}>
                  {n.temXml ? "Baixar XML" : "Baixar XML enviado"}
                </Button>
                {n.status === "autorizada" && ehAdmin && (
                  <Button size="small" variant="outlined" style={{ color: "#C62828", borderColor: "#C62828" }} disabled={ocupado === n.id} onClick={() => abrirCancelamento(n)}>
                    Cancelar nota
                  </Button>
                )}
              </div>
            )}
          </div>
        );
      })}

      {podeOperar && !autorizada && !pendente && (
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
      {!podeOperar && (
        <Typography variant="caption" component="div" style={{ marginTop: 6 }}>
          Só administradores emitem a nota. Um admin pode liberar em Configurações › Nota fiscal.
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

      <Dialog open={Boolean(cancelando)} onClose={() => setCancelando(null)} maxWidth="sm" fullWidth>
        <DialogTitle>Cancelar a NFS-e nº {cancelando?.numeroNfse}</DialogTitle>
        <DialogContent dividers>
          <Typography variant="body2" style={{ marginBottom: 12 }}>
            O cancelamento vai para o portal e não tem volta. Cada prefeitura tem um prazo para
            cancelar; se ele já passou, o portal recusa e a nota continua valendo.
          </Typography>
          <TextField
            select
            fullWidth
            label="Motivo"
            variant="outlined"
            size="small"
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            style={{ marginBottom: 12 }}
          >
            {motivos.map((m) => (
              <MenuItem key={m.codigo} value={m.codigo}>
                {m.rotulo}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            fullWidth
            multiline
            minRows={2}
            label="Justificativa"
            variant="outlined"
            size="small"
            value={justificativa}
            onChange={(e) => setJustificativa(e.target.value)}
            inputProps={{ maxLength: 255 }}
            helperText={`Pelo menos ${MINIMO_DA_JUSTIFICATIVA} caracteres (${justificativa.trim().length}).`}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setCancelando(null)}>Voltar</Button>
          <Button
            variant="contained"
            style={{ background: "#C62828", color: "#FFF" }}
            disabled={!motivo || !justificativaOk || ocupado === cancelando?.id}
            onClick={confirmarCancelamento}
          >
            {ocupado === cancelando?.id ? "Cancelando..." : "Cancelar a nota"}
          </Button>
        </DialogActions>
      </Dialog>
    </div>
  );
};

export default NfseDaOs;
