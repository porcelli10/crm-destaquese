import React, { useCallback, useEffect, useState } from "react";

import { makeStyles } from "@material-ui/core/styles";
import Button from "@material-ui/core/Button";
import Menu from "@material-ui/core/Menu";
import MenuItem from "@material-ui/core/MenuItem";
import Tooltip from "@material-ui/core/Tooltip";
import CircularProgress from "@material-ui/core/CircularProgress";
import ArrowDropDownIcon from "@material-ui/icons/ArrowDropDown";
import CheckIcon from "@material-ui/icons/Check";
import { toast } from "react-toastify";

import api from "../../services/api";
import SaleChannelDialog from "../SaleChannelDialog";
import toastError from "../../errors/toastError";
import { i18n } from "../../translate/i18n";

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
  const [funis, setFunis] = useState([]);
  const [atual, setAtual] = useState(null);
  const [anchorEl, setAnchorEl] = useState(null);
  const [salvando, setSalvando] = useState(false);

  const ticketId = ticket?.id;
  const pipelineId = ticket?.pipelineId || null;

  /*
   * As colunas são as do FUNIL DO TICKET. Sem o parâmetro a rota devolve o
   * funil padrão da empresa, e um lead do funil "Roleta" veria as colunas do
   * "Principal" — escolher uma delas o mudaria de quadro sem ninguém pedir.
   */
  useEffect(() => {
    let ativo = true;

    (async () => {
      try {
        const [{ data: colunas }, { data: listaDeFunis }] = await Promise.all([
          api.get("/tags/kanban", { params: pipelineId ? { pipelineId } : {} }),
          api.get("/pipelines").catch(() => ({ data: [] })),
        ]);
        if (!ativo) return;
        setEtapas(colunas?.lista || []);
        setFunis(Array.isArray(listaDeFunis) ? listaDeFunis : []);
      } catch (err) {
        // Sem as etapas o controle simplesmente não aparece. Um toast de erro
        // aqui apareceria em toda abertura de ticket de quem não usa Kanban.
        if (ativo) setEtapas([]);
      }
    })();

    return () => {
      ativo = false;
    };
  }, [pipelineId]);

  /*
   * A raia "Em aberto" é a primeira etapa do quadro, mas não é etiqueta: é
   * onde fica o card sem coluna (`tagId` nulo). Por isso ela não vem em
   * `/tags/kanban` e precisa entrar aqui à mão — sem ela, o seletor mostrava
   * "Sem etapa" para um card que está visivelmente na primeira coluna, e não
   * havia como devolver um card a ela. Nome e cor são os do funil, os mesmos
   * que o quadro desenha.
   */
  const funil =
    funis.find(f => f.id === pipelineId) || funis.find(f => f.isDefault);
  const raia = {
    nome: funil?.defaultLaneName || i18n.t("kanban.open"),
    cor: funil?.defaultLaneColor || "#9E9E9E",
  };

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
      toast.success(`Movido para "${tag ? tag.name : raia.nome}"`);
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
            <span
              className={classes.marcador}
              style={{ backgroundColor: atual ? atual.color : raia.cor }}
            />
            <span className={classes.rotulo}>
              {atual ? atual.name : raia.nome}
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
        <MenuItem onClick={() => handleEscolher(null)}>
          <span
            className={classes.itemMarcador}
            style={{ backgroundColor: raia.cor }}
          />
          <span className={classes.itemTexto}>{raia.nome}</span>
          {!atual && <CheckIcon className={classes.check} color="primary" />}
        </MenuItem>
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
