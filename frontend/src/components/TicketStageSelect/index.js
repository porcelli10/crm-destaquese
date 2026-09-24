import React, { useCallback, useEffect, useState } from "react";

import { makeStyles } from "@material-ui/core/styles";
import Button from "@material-ui/core/Button";
import Menu from "@material-ui/core/Menu";
import MenuItem from "@material-ui/core/MenuItem";
import Divider from "@material-ui/core/Divider";
import Tooltip from "@material-ui/core/Tooltip";
import CircularProgress from "@material-ui/core/CircularProgress";
import ArrowDropDownIcon from "@material-ui/icons/ArrowDropDown";
import CheckIcon from "@material-ui/icons/Check";
import { toast } from "react-toastify";

import api from "../../services/api";
import SaleChannelDialog from "../SaleChannelDialog";
import toastError from "../../errors/toastError";

const useStyles = makeStyles(theme => ({
  botao: {
    textTransform: "none",
    fontWeight: 600,
    maxWidth: 210,
    whiteSpace: "nowrap",
  },
  rotulo: {
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
  marcador: {
    width: 8,
    height: 8,
    borderRadius: "50%",
    marginRight: theme.spacing(1),
    flex: "none",
  },
  itemMarcador: {
    width: 10,
    height: 10,
    borderRadius: "50%",
    marginRight: theme.spacing(1.5),
    flex: "none",
  },
  check: {
    marginLeft: theme.spacing(2),
    fontSize: 18,
  },
  itemTexto: {
    flex: 1,
  },
}));

/**
 * Etapa do funil do atendimento, direto no cabeçalho do ticket.
 *
 * Mostra em que etapa o lead está e permite trocar sem sair para o Kanban.
 * Ver e mudar no mesmo controle é o ponto: antes disso, a etapa não aparecia
 * em lugar nenhum da tela do ticket, e o atendente precisava abrir o Kanban e
 * procurar o card só para saber onde o lead estava.
 *
 * A troca vai para `PUT /kanban/tickets/:id/column`, que valida a empresa,
 * passa pela implementação única de trocar de coluna e dispara as automações
 * de entrada e saída — igual a arrastar o card.
 *
 * O MESMO componente serve o cabeçalho do atendimento e os detalhes do card
 * no Kanban. Uma segunda implementação divergiria justamente no silêncio: uma
 * chamaria a rota que dispara automação e a outra escreveria a tag na mão,
 * como a ação `move_column` já fez — e o card acabaria em duas colunas.
 *
 * `onChanged` avisa quem monta a tela para reler o que mudou. Ele é opcional
 * porque no cabeçalho do ticket não há nada a recarregar; no Kanban, sem ele
 * o quadro atrás do modal continuaria mostrando o card na coluna antiga.
 */
const TicketStageSelect = ({ ticket, onChanged }) => {
  const [perguntaDeVenda, setPerguntaDeVenda] = useState(false);
  const classes = useStyles();
  const [etapas, setEtapas] = useState([]);
  const [atual, setAtual] = useState(null);
  const [anchorEl, setAnchorEl] = useState(null);
  const [salvando, setSalvando] = useState(false);

  const ticketId = ticket?.id;

  useEffect(() => {
    let ativo = true;

    (async () => {
      try {
        const { data } = await api.get("/tags/kanban");
        if (ativo) setEtapas(data?.lista || []);
      } catch (err) {
        // Sem as etapas o controle simplesmente não aparece. Um toast de erro
        // aqui apareceria em toda abertura de ticket de quem não usa Kanban.
        if (ativo) setEtapas([]);
      }
    })();

    return () => {
      ativo = false;
    };
  }, []);

  // A etapa atual sai do cruzamento entre as tags do ticket e a lista de
  // colunas: `GET /tickets/:id` devolve as tags sem o campo `kanban`, então
  // não dá para saber pelo ticket sozinho qual delas é a coluna.
  const sincronizarComTicket = useCallback(() => {
    if (!etapas.length) {
      setAtual(null);
      return;
    }
    const daColuna = (ticket?.tags || []).find(t =>
      etapas.some(e => e.id === t.id)
    );
    setAtual(daColuna || null);
  }, [etapas, ticket]);

  useEffect(() => {
    sincronizarComTicket();
  }, [sincronizarComTicket]);

  const handleAbrir = e => setAnchorEl(e.currentTarget);
  const handleFechar = () => setAnchorEl(null);

  const handleEscolher = async tag => {
    handleFechar();

    const destinoId = tag ? tag.id : null;
    if ((atual?.id || null) === destinoId) return;

    const anterior = atual;
    // Otimista: o cabeçalho responde na hora. Se a API recusar, volta ao que
    // era — o contrário (esperar a resposta) deixa o clique sem retorno por
    // meio segundo e o atendente clica de novo.
    setAtual(tag || null);
    setSalvando(true);

    try {
      const { data } = await api.put(`/kanban/tickets/${ticketId}/column`, {
        tagId: destinoId,
      });
      toast.success(
        tag ? `Movido para "${tag.name}"` : "Removido do funil"
      );
      if (data?.pedirCanalDaVenda) setPerguntaDeVenda(true);
      if (onChanged) onChanged();
    } catch (err) {
      setAtual(anterior);
      toastError(err);
    } finally {
      setSalvando(false);
    }
  };

  // Empresa que não usa Kanban não ganha um botão morto no cabeçalho.
  if (!etapas.length) return null;

  return (
    <>
      <Tooltip title="Etapa do funil">
        <span>
          <Button
            size="small"
            variant="outlined"
            className={classes.botao}
            onClick={handleAbrir}
            disabled={salvando}
            aria-label="Mudar a etapa do funil"
            endIcon={
              salvando ? (
                <CircularProgress size={14} />
              ) : (
                <ArrowDropDownIcon />
              )
            }
          >
            {atual && (
              <span
                className={classes.marcador}
                style={{ backgroundColor: atual.color }}
              />
            )}
            <span className={classes.rotulo}>
              {atual ? atual.name : "Sem etapa"}
            </span>
          </Button>
        </span>
      </Tooltip>

      <Menu
        anchorEl={anchorEl}
        open={Boolean(anchorEl)}
        onClose={handleFechar}
        getContentAnchorEl={null}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
      >
        {etapas.map(etapa => (
          <MenuItem key={etapa.id} onClick={() => handleEscolher(etapa)}>
            <span
              className={classes.itemMarcador}
              style={{ backgroundColor: etapa.color }}
            />
            <span className={classes.itemTexto}>{etapa.name}</span>
            {atual?.id === etapa.id && (
              <CheckIcon className={classes.check} color="primary" />
            )}
          </MenuItem>
        ))}

        {atual && <Divider />}
        {atual && (
          <MenuItem onClick={() => handleEscolher(null)}>
            Remover da etapa
          </MenuItem>
        )}
      </Menu>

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

export default TicketStageSelect;
