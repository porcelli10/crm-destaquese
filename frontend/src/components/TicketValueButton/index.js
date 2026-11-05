import React, { useEffect, useState } from "react";

import Button from "@material-ui/core/Button";
import Checkbox from "@material-ui/core/Checkbox";
import Dialog from "@material-ui/core/Dialog";
import DialogActions from "@material-ui/core/DialogActions";
import DialogContent from "@material-ui/core/DialogContent";
import DialogTitle from "@material-ui/core/DialogTitle";
import FormControlLabel from "@material-ui/core/FormControlLabel";
import TextField from "@material-ui/core/TextField";
import Tooltip from "@material-ui/core/Tooltip";
import Typography from "@material-ui/core/Typography";
import MonetizationOnOutlinedIcon from "@material-ui/icons/MonetizationOnOutlined";
import { toast } from "react-toastify";

import api from "../../services/api";
import SaleChannelDialog from "../SaleChannelDialog";
import toastError from "../../errors/toastError";
import { valorEmReais } from "../../helpers/valorEmReais";
import TipoDoValorSelect from "../TipoDoValorSelect";
import ModoDoValor, { MODO_NOVA, MODO_CORRIGIR } from "../ModoDoValor";
import useTipoDoValor from "../../hooks/useTipoDoValor";

const reais = (valor) =>
  Number(valor).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/**
 * O valor do negócio, direto no cabeçalho da conversa.
 *
 * Mostra o valor já lançado (ou "+ Valor") e abre o mesmo lançamento do card
 * do Kanban — mesma rota (`PUT /kanban/tickets/:id/value`), mesma pergunta de
 * "venda fechada" e o mesmo "como a venda foi feita?" depois. Quem está na
 * conversa é quem combina o preço; mandá-lo ao Kanban só para digitar o número
 * fazia o valor ser anotado depois, ou nunca.
 *
 * Uma implementação só do lançamento: a regra de quando o card muda de coluna e
 * quando a venda conta mora no servidor, e esta tela só pede.
 */
const TicketValueButton = ({ ticket, onChanged }) => {
  const ticketId = ticket?.id;

  const [valor, setValor] = useState(Number(ticket?.value) || 0);
  const [aberto, setAberto] = useState(false);
  const [entrada, setEntrada] = useState("");
  const [moverParaFechamento, setMoverParaFechamento] = useState(false);
  const hoje = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
  const [dataDaVenda, setDataDaVenda] = useState(hoje());
  const [salvando, setSalvando] = useState(false);
  const [perguntaDeVenda, setPerguntaDeVenda] = useState(false);
  // Mensalidade × pagamento único — só onde a empresa ligou (Opções).
  const tipoLigado = useTipoDoValor();
  const [tipo, setTipo] = useState("");
  const [modo, setModo] = useState(MODO_NOVA);

  // O ticket muda por socket (e ao trocar de conversa): o botão acompanha.
  const valorDoTicket = Number(ticket?.value) || 0;
  useEffect(() => {
    setValor(valorDoTicket);
  }, [ticketId, valorDoTicket]);

  if (!ticketId || ticket?.isGroup) return null;

  const jaTinhaValor = valor > 0;

  const abrir = () => {
    // Com valor no card, nasce em "nova venda" e com o campo VAZIO: o cliente
    // que volta cai no mesmo card, e o campo preenchido fazia a segunda venda
    // apagar a primeira.
    setModo(MODO_NOVA);
    setEntrada("");
    // Nasce desmarcada: anotar o valor orçado não é fechar a venda.
    setMoverParaFechamento(false);
    setTipo(ticket?.valueKind || "");
    setDataDaVenda(hoje());
    setAberto(true);
  };

  const salvar = async () => {
    const novoValor = valorEmReais(entrada);
    setSalvando(true);
    try {
      const { data } = await api.put(`/kanban/tickets/${ticketId}/value`, {
        value: novoValor,
        moverParaFechamento,
        valueDate: dataDaVenda,
        novaVenda: jaTinhaValor && modo === MODO_NOVA,
        // Só manda o tipo onde a pergunta existe: sem ele o servidor não mexe
        // no que já estava gravado.
        ...(tipoLigado ? { valueKind: tipo || null } : {}),
      });
      setValor(Number(data?.value ?? novoValor) || 0);
      setAberto(false);

      toast.success(
        data?.movedToColumn?.name
          ? `Valor salvo. Negócio movido para "${data.movedToColumn.name}".`
          : jaTinhaValor && modo === MODO_NOVA
          ? "Nova venda lançada."
          : "Valor salvo."
      );
      if (data?.pedirCanalDaVenda) setPerguntaDeVenda(true);
      if (onChanged) onChanged(data);
    } catch (err) {
      toastError(err);
    } finally {
      setSalvando(false);
    }
  };

  return (
    <>
      <Tooltip title="Valor do negócio">
        <span>
          <Button
            size="small"
            variant="outlined"
            onClick={abrir}
            aria-label="Lançar o valor do negócio"
            startIcon={<MonetizationOnOutlinedIcon />}
            style={{ textTransform: "none", fontWeight: 600, whiteSpace: "nowrap" }}
          >
            {jaTinhaValor ? reais(valor) : "Valor"}
          </Button>
        </span>
      </Tooltip>

      <Dialog open={aberto} onClose={() => setAberto(false)} maxWidth="xs" fullWidth>
        <DialogTitle>
          Valor do negócio
          {ticket?.contact?.name ? ` · ${ticket.contact.name}` : ""}
        </DialogTitle>
        <DialogContent>
          {jaTinhaValor && (
            <ModoDoValor
              modo={modo}
              total={valor}
              onChange={(m) => {
                setModo(m);
                setEntrada(m === MODO_CORRIGIR ? String(valor) : "");
                setDataDaVenda(
                  m === MODO_CORRIGIR && ticket?.valueAt
                    ? new Date(new Date(ticket.valueAt).getTime() - 3 * 3600 * 1000).toISOString().slice(0, 10)
                    : hoje()
                );
              }}
            />
          )}
          <TextField
            label={jaTinhaValor && modo === MODO_NOVA ? "Valor desta venda (R$)" : "Valor (R$)"}
            type="number"
            value={entrada}
            onChange={(e) => setEntrada(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !salvando) salvar();
            }}
            variant="outlined"
            margin="dense"
            fullWidth
            autoFocus
            placeholder="0,00"
          />
          <TextField
            label="Data da venda"
            type="date"
            value={dataDaVenda}
            onChange={(e) => setDataDaVenda(e.target.value)}
            inputProps={{ max: hoje() }}
            InputLabelProps={{ shrink: true }}
            variant="outlined"
            margin="dense"
            fullWidth
          />
          {tipoLigado && <TipoDoValorSelect value={tipo} onChange={setTipo} />}
          {/* Em todo lançamento: o card com valor (orçamento) também fecha quando
              a venda acontece. Desmarcada, nunca move. */}
          {(
            <FormControlLabel
              control={
                <Checkbox
                  color="primary"
                  checked={moverParaFechamento}
                  onChange={(e) => setMoverParaFechamento(e.target.checked)}
                />
              }
              label="Venda fechada: mover o card para a coluna de fechamento"
            />
          )}
          <Typography variant="caption" color="textSecondary" component="div">
            Só conta como venda (relatórios, metas e comissão) quando o card
            está na coluna de fechamento.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setAberto(false)} color="secondary" disabled={salvando}>
            Cancelar
          </Button>
          <Button
            onClick={salvar}
            color="primary"
            variant="contained"
            disabled={salvando}
          >
            Salvar
          </Button>
        </DialogActions>
      </Dialog>

      <SaleChannelDialog
        open={perguntaDeVenda}
        ticketId={ticketId}
        nome={ticket?.contact?.name}
        onClose={() => setPerguntaDeVenda(false)}
        onSaved={() => onChanged && onChanged()}
      />
    </>
  );
};

export default TicketValueButton;
