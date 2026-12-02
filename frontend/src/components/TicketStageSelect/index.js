import React, { useCallback, useEffect, useState } from "react";

import { makeStyles } from "@material-ui/core/styles";
import Button from "@material-ui/core/Button";
import Menu from "@material-ui/core/Menu";
import MenuItem from "@material-ui/core/MenuItem";
import ListSubheader from "@material-ui/core/ListSubheader";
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
    // No celular a linha de botões do cabeçalho tem 390px: com uma etapa de
    // nome longo ("Cancelado (até 90 dias)") o seletor levava 209 e empurrava
    // Finalizar e o ⋮ para fora da tela. Aqui ele encolhe e corta o nome.
    [theme.breakpoints.down("xs")]: {
      maxWidth: "100%",
      width: "100%",
      justifyContent: "flex-start",
      "& .MuiButton-label": { minWidth: 0, overflow: "hidden" },
    },
  },
  // O item da linha de botões é o <span> do Tooltip, não o botão: é ele que
  // precisa poder encolher.
  envoltorio: {
    // Fica com o espaço que sobra na linha: só encolhendo, ele cedia tudo aos
    // vizinhos e a etapa aparecia como "5..", sem dar para saber qual era.
    [theme.breakpoints.down("xs")]: {
      flex: "1 1 auto",
      minWidth: 0,
      display: "inline-flex",
    },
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
  // Colunas dos OUTROS funis da empresa: [{ funil, colunas }]. Escolher uma
  // delas muda o lead de funil (o servidor carimba o `pipelineId` da coluna).
  const [outrosFunis, setOutrosFunis] = useState([]);
  const [atual, setAtual] = useState(null);
  const [anchorEl, setAnchorEl] = useState(null);
  const [salvando, setSalvando] = useState(false);

  const ticketId = ticket?.id;
  const pipelineId = ticket?.pipelineId || null;

  /*
   * As colunas do FUNIL DO TICKET vêm primeiro e são a lista principal. Sem o
   * parâmetro a rota devolve o funil padrão da empresa, e um lead do funil
   * "Roleta" veria as colunas do "Principal".
   *
   * Os OUTROS funis entram em seções separadas (2026-10-17, pedido do Fabio:
   * "transferir lead da Aquisição para Clientes ativos"). Escolher uma coluna
   * de outro funil muda o lead de quadro de propósito — o nome do funil está
   * no cabeçalho da seção e no toast, para ninguém fazer isso sem querer.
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
        const funisDaEmpresa = Array.isArray(listaDeFunis) ? listaDeFunis : [];
        setEtapas(colunas?.lista || []);
        setFunis(funisDaEmpresa);

        const meuFunil =
          pipelineId ||
          funisDaEmpresa.find(f => f.isDefault)?.id ||
          funisDaEmpresa[0]?.id ||
          null;
        const outros = funisDaEmpresa.filter(f => f.id !== meuFunil);
        if (!outros.length) {
          setOutrosFunis([]);
          return;
        }
        const carregados = await Promise.all(
          outros.map(async funil => {
            try {
              const { data } = await api.get("/tags/kanban", {
                params: { pipelineId: funil.id },
              });
              return { funil, colunas: data?.lista || [] };
            } catch (err) {
              return { funil, colunas: [] };
            }
          })
        );
        if (ativo) setOutrosFunis(carregados.filter(o => o.colunas.length));
      } catch (err) {
        // Sem as etapas o controle simplesmente não aparece. Um toast de erro
        // aqui apareceria em toda abertura de ticket de quem não usa Kanban.
        if (ativo) {
          setEtapas([]);
          setOutrosFunis([]);
        }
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

  const handleEscolher = async (tag, funilDestino = null) => {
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
        funilDestino
          ? `Movido para "${tag.name}" no funil "${funilDestino.name}"`
          : `Movido para "${tag ? tag.name : raia.nome}"`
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
        <span className={classes.envoltorio}>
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

        {/* Outros funis: escolher uma coluna daqui MUDA o lead de funil. */}
        {outrosFunis.map(({ funil: outro, colunas }) => [
          <ListSubheader key={`funil-${outro.id}`} disableSticky>
            Mover para o funil "{outro.name}"
          </ListSubheader>,
          ...colunas.map(etapa => (
            <MenuItem
              key={`${outro.id}-${etapa.id}`}
              onClick={() => handleEscolher(etapa, outro)}
            >
              <span
                className={classes.itemMarcador}
                style={{ backgroundColor: etapa.color }}
              />
              <span className={classes.itemTexto}>{etapa.name}</span>
            </MenuItem>
          )),
        ])}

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
