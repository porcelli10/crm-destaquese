import React, { useCallback, useEffect, useState } from "react";
import { toast } from "react-toastify";

import Dialog from "@material-ui/core/Dialog";
import DialogTitle from "@material-ui/core/DialogTitle";
import DialogContent from "@material-ui/core/DialogContent";
import DialogActions from "@material-ui/core/DialogActions";
import Button from "@material-ui/core/Button";
import TextField from "@material-ui/core/TextField";
import Typography from "@material-ui/core/Typography";
import CircularProgress from "@material-ui/core/CircularProgress";

import FileCopyOutlinedIcon from "@material-ui/icons/FileCopyOutlined";
import OpenInNewIcon from "@material-ui/icons/OpenInNew";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import copiarTexto from "../../helpers/copiarTexto";

/*
 * O link do Modo TV. Ele abre, SEM LOGIN, a lista das O.S. em andamento da
 * empresa — por isso só admin gera e revoga, e a tela diz isso. O endereço é
 * montado com `window.location.origin`: é o mesmo painel de onde o admin está,
 * então está certo por construção (a mesma régua do QR da roleta).
 */
const ServiceOrderTvModal = ({ open, onClose }) => {
  const [token, setToken] = useState(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const carregar = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get("/service-orders/tv-link");
      setToken(data.token || null);
    } catch (err) {
      toastError(err);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    if (open) carregar();
  }, [open, carregar]);

  const link = token ? `${window.location.origin}/os-tv/${token}` : "";
  // Painel da semana (2026-11-30): o MESMO link, com `?modo=semana`. Mesmo
  // token, então gerar outro ou revogar vale para os dois.
  const linkSemana = link ? `${link}?modo=semana` : "";

  const gerar = async () => {
    if (
      token &&
      !window.confirm(
        "Gerar um link novo faz o atual parar de funcionar. A TV que estiver com ele aberto precisa receber o link novo. Continuar?"
      )
    ) {
      return;
    }
    setSaving(true);
    try {
      const { data } = await api.post("/service-orders/tv-link");
      setToken(data.token);
      toast.success("Link do Modo TV pronto.");
    } catch (err) {
      toastError(err);
    }
    setSaving(false);
  };

  const revogar = async () => {
    if (!window.confirm("Revogar o link? A TV que estiver com ele aberto para de atualizar.")) {
      return;
    }
    setSaving(true);
    try {
      await api.delete("/service-orders/tv-link");
      setToken(null);
      toast.success("Link revogado.");
    } catch (err) {
      toastError(err);
    }
    setSaving(false);
  };

  const copiar = async (texto = link) => {
    if (await copiarTexto(texto)) toast.success("Link copiado.");
    else toast.error("Não consegui copiar. Selecione o link e copie à mão.");
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>Modo TV das ordens de serviço</DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="textSecondary" paragraph>
          Abra o link no navegador da TV da bancada e deixe em tela cheia (F11). Ele
          mostra as O.S. em andamento com nº, equipamento, situação e prazo, e se
          atualiza sozinho a cada 20 segundos.
        </Typography>
        <Typography variant="body2" color="textSecondary" paragraph>
          Cores: <b style={{ color: "#C62828" }}>vermelho</b> prazo vencido,{" "}
          <b style={{ color: "#AD1457" }}>rosa</b> urgente,{" "}
          <b style={{ color: "#E65100" }}>laranja</b> vence hoje ou amanhã,{" "}
          <b style={{ color: "#6A1B9A" }}>roxo</b> aguardando peça. Marque "Urgente"
          e "Aguardando peça" dentro da O.S.
        </Typography>
        <Typography variant="body2" paragraph>
          O link funciona <b>sem login</b>. Ele não mostra nome, telefone nem valor do
          cliente, mas qualquer pessoa com o endereço vê a lista. Se ele vazar, gere
          outro: o antigo para de funcionar.
        </Typography>

        {loading ? (
          <CircularProgress size={24} />
        ) : token ? (
          <>
            <TextField
              value={link}
              variant="outlined"
              size="small"
              fullWidth
              InputProps={{ readOnly: true }}
              onFocus={(e) => e.target.select()}
            />
            <Typography variant="subtitle2" style={{ marginTop: 20 }}>
              Painel da semana
            </Typography>
            <Typography variant="body2" color="textSecondary" paragraph>
              Os próximos 5 dias úteis em colunas, com as O.S. pelo prazo de
              entrega, as atrasadas à parte e, ao lado, os alertas: orçamento
              atrasado, aguardando aprovação, entregas de hoje e amanhã, prontas
              sem retirada e perto dos 90 dias. Usa o mesmo link, com outro modo.
            </Typography>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <TextField
                value={linkSemana}
                variant="outlined"
                size="small"
                fullWidth
                InputProps={{ readOnly: true }}
                onFocus={(e) => e.target.select()}
              />
              <Button
                size="small"
                onClick={() => copiar(linkSemana)}
                startIcon={<FileCopyOutlinedIcon />}
                disabled={saving}
              >
                Copiar
              </Button>
              <Button
                size="small"
                startIcon={<OpenInNewIcon />}
                onClick={() => window.open(linkSemana, "_blank", "noopener")}
                disabled={saving}
              >
                Abrir
              </Button>
            </div>
          </>
        ) : (
          <Typography variant="body2" color="textSecondary">
            Nenhum link gerado ainda.
          </Typography>
        )}
      </DialogContent>
      <DialogActions>
        {token && (
          <Button onClick={revogar} disabled={saving} color="secondary">
            Revogar
          </Button>
        )}
        {token && (
          <Button onClick={() => copiar(link)} startIcon={<FileCopyOutlinedIcon />} disabled={saving}>
            Copiar
          </Button>
        )}
        {token && (
          <Button
            startIcon={<OpenInNewIcon />}
            onClick={() => window.open(link, "_blank", "noopener")}
            disabled={saving}
          >
            Abrir
          </Button>
        )}
        <Button onClick={gerar} color="primary" variant="contained" disabled={saving || loading}>
          {token ? "Gerar link novo" : "Gerar link"}
        </Button>
        <Button onClick={onClose}>Fechar</Button>
      </DialogActions>
    </Dialog>
  );
};

export default ServiceOrderTvModal;
