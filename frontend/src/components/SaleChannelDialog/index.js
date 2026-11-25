import React, { useEffect, useState } from "react";

import Button from "@material-ui/core/Button";
import Dialog from "@material-ui/core/Dialog";
import DialogActions from "@material-ui/core/DialogActions";
import DialogContent from "@material-ui/core/DialogContent";
import DialogTitle from "@material-ui/core/DialogTitle";
import Typography from "@material-ui/core/Typography";
import TextField from "@material-ui/core/TextField";
import InputAdornment from "@material-ui/core/InputAdornment";
import PhoneOutlined from "@material-ui/icons/PhoneOutlined";
import ChatOutlined from "@material-ui/icons/ChatOutlined";
import StorefrontOutlined from "@material-ui/icons/StorefrontOutlined";
import MoreHorizOutlined from "@material-ui/icons/MoreHorizOutlined";
import EventOutlined from "@material-ui/icons/EventOutlined";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import { valorEmReais } from "../../helpers/valorEmReais";

/*
 * "Como a venda foi feita?" — perguntado quando o card entra na coluna de
 * fechamento (2026-09-24). É desta resposta que o relatório de vendedores
 * conta as vendas de ligação. Quem decide QUANDO perguntar é o servidor
 * (`pedirCanalDaVenda` na resposta de mover o card e de lançar o valor).
 *
 * "Agora não" fecha sem gravar: a venda fica "sem origem informada", e dá
 * para responder depois em Detalhes do card.
 */
export const CANAIS_DA_VENDA = [
  { value: "ligacao", label: "Ligação", Icone: PhoneOutlined },
  { value: "whatsapp", label: "WhatsApp", Icone: ChatOutlined },
  // Reunião marcada (call/visita agendada) não é "ligação" nem "outro": o
  // relatório de vendedores conta as duas separadas.
  { value: "reuniao", label: "Reunião", Icone: EventOutlined },
  { value: "presencial", label: "Loja / presencial", Icone: StorefrontOutlined },
  { value: "outro", label: "Outro", Icone: MoreHorizOutlined },
];

export const rotuloDoCanal = (valor) =>
  CANAIS_DA_VENDA.find((c) => c.value === valor)?.label || null;

export const salvarCanalDaVenda = (ticketId, canal) =>
  api.put(`/kanban/tickets/${ticketId}/sale-channel`, { canal });

const SaleChannelDialog = ({ open, ticketId, nome, onClose, onSaved }) => {
  const [salvando, setSalvando] = useState(false);

  /*
   * O valor da venda (2026-11-25). Arrastar o card para a coluna de
   * fechamento sem valor deixava o negócio FORA das vendas (venda = valor > 0
   * na coluna de fechamento), e esta era a única pergunta que aparecia. O
   * campo só aparece quando o card ainda não tem valor — quem lançou o valor
   * antes (+ Valor, detalhes) já respondeu isso. Lido do servidor ao abrir:
   * o diálogo é chamado de quatro telas, e nem todas têm o valor em mãos.
   */
  const [pedirValor, setPedirValor] = useState(false);
  const [valor, setValor] = useState("");

  useEffect(() => {
    setValor("");
    setPedirValor(false);
    if (!open || !ticketId) return;
    let vivo = true;
    api
      .get(`/tickets/${ticketId}`)
      .then(({ data }) => {
        if (vivo) setPedirValor(!(Number(data?.value) > 0));
      })
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [open, ticketId]);

  // O card já está na coluna de fechamento: o valor só é gravado, sem mover.
  const salvarValor = async () => {
    const numero = valorEmReais(valor);
    if (!pedirValor || !numero) return;
    await api.put(`/kanban/tickets/${ticketId}/value`, {
      value: numero,
      moverParaFechamento: false,
    });
  };

  const escolher = async (canal) => {
    setSalvando(true);
    try {
      await salvarValor();
      await salvarCanalDaVenda(ticketId, canal);
      if (onSaved) onSaved(canal);
      onClose();
    } catch (err) {
      toastError(err);
    } finally {
      setSalvando(false);
    }
  };

  // "Agora não" sem perder o valor digitado.
  const fechar = async () => {
    if (pedirValor && valorEmReais(valor)) {
      setSalvando(true);
      try {
        await salvarValor();
        if (onSaved) onSaved(null);
      } catch (err) {
        toastError(err);
        setSalvando(false);
        return;
      }
      setSalvando(false);
    }
    onClose();
  };

  return (
    <Dialog open={open} onClose={fechar} maxWidth="xs" fullWidth>
      <DialogTitle>Como a venda foi feita?</DialogTitle>
      <DialogContent>
        {nome && (
          <Typography variant="body2" color="textSecondary" style={{ marginBottom: 12 }}>
            {nome}
          </Typography>
        )}
        {pedirValor && (
          <TextField
            label="Valor da venda"
            variant="outlined"
            size="small"
            fullWidth
            autoFocus
            value={valor}
            onChange={(e) => setValor(e.target.value)}
            placeholder="0,00"
            helperText="Sem valor, o negócio não conta como venda nos relatórios e nas metas."
            InputProps={{
              startAdornment: <InputAdornment position="start">R$</InputAdornment>,
            }}
            style={{ marginBottom: 16 }}
          />
        )}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          {CANAIS_DA_VENDA.map(({ value, label, Icone }) => (
            <Button
              key={value}
              variant="outlined"
              color="primary"
              disabled={salvando}
              startIcon={<Icone />}
              onClick={() => escolher(value)}
              style={{ justifyContent: "flex-start", padding: "10px 12px" }}
            >
              {label}
            </Button>
          ))}
        </div>
      </DialogContent>
      <DialogActions>
        <Button onClick={fechar} disabled={salvando}>
          Agora não
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default SaleChannelDialog;
