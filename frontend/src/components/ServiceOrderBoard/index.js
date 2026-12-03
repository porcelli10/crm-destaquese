import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";

import Board from "react-trello";
import { makeStyles, useTheme } from "@material-ui/core/styles";
import Menu from "@material-ui/core/Menu";
import MenuItem from "@material-ui/core/MenuItem";
import Tooltip from "@material-ui/core/Tooltip";
import SwapHorizOutlinedIcon from "@material-ui/icons/SwapHorizOutlined";
import NotificationsActiveOutlinedIcon from "@material-ui/icons/NotificationsActiveOutlined";
import EventOutlinedIcon from "@material-ui/icons/EventOutlined";
import PhoneIphoneOutlinedIcon from "@material-ui/icons/PhoneIphoneOutlined";

import { toast } from "react-toastify";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import ContentLoading from "../ContentLoading";
import KanbanChatDrawer from "../KanbanChatDrawer";
import {
  useEstiloDoQuadro,
  tomDoQuadro,
  useAlturaDaColuna,
  botoesDoCard,
} from "../QuadroKanban/estilo";
import {
  statusColor,
  formatMoney,
  formatOrderNumber,
  fetchNotifiedStatuses,
  quemAbriuAOs,
} from "../../helpers/serviceOrders";

const useStyles = makeStyles((theme) => ({
  // Mesmo embrulho do Kanban de atendimentos: ocupa o que sobra e não deixa a
  // altura da coluna vazar (sem `minHeight: 0` o filho flex não encolhe).
  boardWrap: {
    flex: 1,
    minHeight: 0,
    overflow: "hidden",
    padding: theme.spacing(1),
    display: "flex",
    flexDirection: "column",
  },
  ...botoesDoCard(theme),
}));


/**
 * Quadro das O.S. por status — com o MESMO componente (react-trello) e o
 * mesmo visual do Kanban de atendimentos (`components/QuadroKanban/estilo`).
 *
 * As colunas são as etapas fixas do fluxo mais as SITUAÇÕES que a empresa
 * criou (2026-12-03), cada uma logo depois da etapa a que equivale. Quem
 * monta a lista é o servidor (`/service-orders/board`).
 *
 * Mover um cartão chama o mesmo `PUT /service-orders/:id` da tela de edição.
 * É ele que carimba o histórico, marca as datas do fluxo e dispara o aviso ao
 * cliente; uma segunda implementação da troca de status faria as duas telas se
 * comportarem diferente, e em silêncio.
 */
const ServiceOrderBoard = ({
  searchParam,
  aguardandoPeca,
  tipo,
  tecnicoId,
  prazo,
  onOpenOrder,
  recarregarRef,
}) => {
  const classes = useStyles();
  useEstiloDoQuadro();
  const theme = useTheme();
  const tom = tomDoQuadro(theme);
  const escuro = theme.palette.type === "dark";
  const [boardWrapRef, alturaColuna] = useAlturaDaColuna();

  const [colunas, setColunas] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [menu, setMenu] = useState({ anchor: null, order: null });
  const [avisamCliente, setAvisamCliente] = useState([]);
  const [chatTicketId, setChatTicketId] = useState(null);

  // Sem isto, a atualização em tempo real (socket) recarregaria o quadro a cada
  // mensagem: o efeito de busca depende de `searchParam`, e o pai não deve
  // precisar saber disso.
  const buscarRef = useRef(searchParam);
  buscarRef.current = searchParam;
  const pecaRef = useRef(aguardandoPeca);
  pecaRef.current = aguardandoPeca;
  const tipoRef = useRef(tipo);
  tipoRef.current = tipo;
  const tecnicoRef = useRef(tecnicoId);
  tecnicoRef.current = tecnicoId;
  const prazoRef = useRef(prazo);
  prazoRef.current = prazo;

  const carregar = useCallback(async () => {
    try {
      const { data } = await api.get("/service-orders/board", {
        params: {
          searchParam: buscarRef.current || undefined,
          ...(pecaRef.current ? { aguardandoPeca: true } : {}),
          ...(tipoRef.current ? { tipo: tipoRef.current } : {}),
          ...(tecnicoRef.current ? { tecnicoId: tecnicoRef.current } : {}),
          ...(prazoRef.current ? { prazo: prazoRef.current } : {}),
        },
      });
      setColunas(data.columns || []);
    } catch (err) {
      toastError(err);
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(carregar, 400);
    return () => clearTimeout(t);
  }, [searchParam, aguardandoPeca, tipo, tecnicoId, prazo, carregar]);

  // O pai (a página) recarrega o quadro quando o socket avisa ou quando uma
  // O.S. é salva no modal.
  useEffect(() => {
    if (recarregarRef) recarregarRef.current = carregar;
  }, [recarregarRef, carregar]);

  /*
   * Quais status avisam o cliente é configurável por empresa. O quadro precisa
   * saber porque ARRASTAR é muito mais fácil de fazer sem querer do que abrir
   * o modal e trocar um seletor — e a consequência é uma mensagem no WhatsApp
   * do cliente, que não dá para desfazer.
   */
  useEffect(() => {
    fetchNotifiedStatuses()
      .then(setAvisamCliente)
      .catch(() => setAvisamCliente([]));
  }, []);

  // O cabeçalho e o card são componentes criados uma vez (o react-trello
  // remontaria as colunas se a referência mudasse a cada render); leem o que
  // muda por estes refs.
  const colunasRef = useRef(colunas);
  colunasRef.current = colunas;
  const avisamRef = useRef(avisamCliente);
  avisamRef.current = avisamCliente;

  /*
   * Cada coluna é uma etapa fixa (chave "aprovado") ou uma situação da
   * empresa (chave "s:12", 2026-12-03). A situação grava o `situationId` e o
   * servidor põe a O.S. na etapa a que ela equivale; a etapa fixa grava o
   * `status` e tira a situação.
   */
  const chaveDaOrder = (order) =>
    order.situationId ? `s:${order.situationId}` : order.status;

  const mover = async (order, chaveDestino) => {
    if (!order) return;
    const anterior = chaveDaOrder(order);
    const destino = colunasRef.current.find((c) => c.key === chaveDestino);
    if (!destino || anterior === chaveDestino) return;

    const valor = Number(order.totalValue) || 0;
    const movida = {
      ...order,
      status: destino.status,
      situationId: destino.situationId || null,
      situation: destino.situationId
        ? { id: destino.situationId, name: destino.label, color: destino.color }
        : null,
    };
    // Só a troca de ETAPA avisa o cliente: situação da mesma etapa não muda
    // nada para o sistema.
    const avisa =
      destino.status !== order.status && avisamRef.current.includes(destino.status);

    // Move na tela primeiro: esperar a rede para o cartão sair do lugar faz o
    // arrastar parecer travado.
    setColunas((atuais) =>
      atuais.map((coluna) => {
        if (coluna.key === anterior) {
          return {
            ...coluna,
            total: Math.max(0, coluna.total - 1),
            valorTotal: Math.max(0, (coluna.valorTotal || 0) - valor),
            orders: coluna.orders.filter((o) => o.id !== order.id),
          };
        }
        if (coluna.key === chaveDestino) {
          return {
            ...coluna,
            total: coluna.total + 1,
            valorTotal: (coluna.valorTotal || 0) + valor,
            orders: [movida, ...coluna.orders],
          };
        }
        return coluna;
      })
    );

    try {
      await api.put(
        `/service-orders/${order.id}`,
        destino.situationId
          ? { situationId: destino.situationId }
          : { status: destino.status, situationId: null }
      );

      if (avisa) {
        toast.info(
          `O.S. ${formatOrderNumber(order.number)} em "${destino.label}". O cliente foi avisado no WhatsApp.`
        );
      } else {
        toast.success(
          `O.S. ${formatOrderNumber(order.number)} movida para "${destino.label}".`
        );
      }
    } catch (err) {
      toastError(err);
      // Falhou: devolve o cartão para onde estava, em vez de deixar a tela
      // mostrando um estado que o banco não tem.
      await carregar();
    }
  };
  const moverRef = useRef(mover);
  moverRef.current = mover;

  const acharOrder = (id) => {
    for (const coluna of colunasRef.current) {
      const o = coluna.orders.find((x) => String(x.id) === String(id));
      if (o) return o;
    }
    return null;
  };

  // react-trello: (deColuna, paraColuna, idDoCard). O card já se moveu na
  // tela; `mover` grava e acerta contagem e valor.
  const aoMoverEntreColunas = (deColuna, paraColuna, cardId) => {
    const order = acharOrder(cardId);
    if (order) mover(order, paraColuna);
  };

  // Soltar na mesma coluna não muda nada (a ordem é pela última atualização).
  const soltarNoMesmoLugar = (cardId, deColuna, paraColuna) =>
    String(deColuna) !== String(paraColuna);

  const abrirMenuRef = useRef(null);
  abrirMenuRef.current = (evento, order) => {
    evento.stopPropagation();
    setMenu({ anchor: evento.currentTarget, order });
  };
  const fecharMenu = () => setMenu({ anchor: null, order: null });

  const abrirOrderRef = useRef(onOpenOrder);
  abrirOrderRef.current = onOpenOrder;

  const CabecalhoDaColuna = useMemo(
    () => (props) => {
      const coluna =
        colunasRef.current.find((c) => c.key === props.id) || {};
      const carregadas = (coluna.orders || []).length;
      const total = coluna.total || 0;
      return (
        <div style={{ padding: "4px 2px 8px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span style={{ fontWeight: 700 }}>{props.title}</span>
            {avisamRef.current.includes(coluna.status) && (
              <Tooltip title="Mover para esta etapa avisa o cliente no WhatsApp">
                <NotificationsActiveOutlinedIcon
                  style={{ fontSize: 15, opacity: 0.7, marginLeft: "auto" }}
                />
              </Tooltip>
            )}
          </div>
          <div style={{ fontSize: "0.78rem", opacity: 0.75 }}>
            Total: {formatMoney(coluna.valorTotal || 0)}
          </div>
          <div style={{ fontSize: "0.72rem", opacity: 0.6 }}>
            {/* O total é o real; a coluna carrega no máximo 50. Dizer "50"
                quando há 312 esconderia o tamanho da fila. */}
            {carregadas < total
              ? `${carregadas} de ${total} ordens`
              : `${total} ${total === 1 ? "ordem" : "ordens"}`}
          </div>
        </div>
      );
    },
    []
  );

  const montarCard = (order) => {
    const equipamento = [order.equipmentType, order.brand, order.model]
      .filter(Boolean)
      .join(" · ");
    const abrir = () => abrirOrderRef.current && abrirOrderRef.current(order.id);

    return {
      id: String(order.id),
      title: order.customerName || order.contact?.name || "Sem nome",
      label: `O.S. nº ${formatOrderNumber(order.number)}`,
      draggable: true,
      description: (
        <div
          style={{ fontSize: "0.8rem", lineHeight: 1.5, cursor: "pointer" }}
          onClick={abrir}
        >
          {(order.customerPhone || order.contact?.number) && (
            <div
              style={{
                color: tom.medio,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {order.customerPhone || order.contact?.number}
            </div>
          )}

          {quemAbriuAOs(order) && (
            <div
              style={{
                color: tom.medio,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              Aberta por {quemAbriuAOs(order)}
            </div>
          )}

          <div style={{ marginTop: 2 }}>
            <span
              style={{
                color: Number(order.totalValue) > 0 ? tom.valor : tom.fraco,
                fontWeight: 700,
              }}
            >
              {formatMoney(order.totalValue)}
            </span>
          </div>

          {equipamento && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 4,
                marginTop: 4,
                color: tom.medio,
              }}
            >
              <PhoneIphoneOutlinedIcon style={{ fontSize: 15, flexShrink: 0 }} />
              <span
                style={{
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {equipamento}
              </span>
            </div>
          )}

          {(order.kind === "pelicula" || order.filmApplied) && (
            <div style={{ marginTop: 4 }}>
              <span
                style={{
                  display: "inline-block",
                  background: "#D6E8FF",
                  color: "#0B3D91",
                  fontWeight: 700,
                  fontSize: "0.7rem",
                  padding: "1px 6px",
                  borderRadius: 4,
                }}
              >
                {order.kind === "pelicula"
                  ? `Película${order.filmType ? `: ${order.filmType}` : ""}`
                  : "Película aplicada"}
              </span>
            </div>
          )}

          {order.urgent && (
            <div style={{ marginTop: 4 }}>
              <span
                style={{
                  display: "inline-block",
                  background: "#FFD6D6",
                  color: "#9A0A0A",
                  fontWeight: 700,
                  fontSize: "0.7rem",
                  padding: "1px 6px",
                  borderRadius: 4,
                }}
              >
                Urgente
              </span>
            </div>
          )}

          {order.needsPart && (
            <div style={{ marginTop: 4 }}>
              <span
                title={
                  order.partDescription
                    ? `Peça: ${order.partDescription}`
                    : "Aguardando peça"
                }
                style={{
                  display: "inline-block",
                  background: "#FFE9C7",
                  color: "#8A4B00",
                  fontWeight: 700,
                  fontSize: "0.7rem",
                  borderRadius: 4,
                  padding: "1px 6px",
                }}
              >
                Aguardando peça
                {order.partDescription ? `: ${order.partDescription}` : ""}
              </span>
            </div>
          )}

          {order.reportedIssue && (
            <div style={{ marginTop: 4, color: tom.fraco }}>
              {order.reportedIssue.length > 60
                ? `${order.reportedIssue.slice(0, 60)}…`
                : order.reportedIssue}
            </div>
          )}

          {order.deliveryForecast && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 4,
                marginTop: 4,
                color: tom.fraco,
              }}
              title="Previsão de entrega"
            >
              <EventOutlinedIcon style={{ fontSize: 15 }} />
              Previsão {String(order.deliveryForecast).slice(8, 10)}/{String(order.deliveryForecast).slice(5, 7)}
            </div>
          )}

          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              gap: 6,
              marginTop: 8,
            }}
          >
            {/* Sem atendimento (O.S. do balcão sem conversa) não há o que
                abrir: o botão some em vez de abrir uma gaveta vazia. */}
            {order.ticketId && (
              <button
                className={classes.button}
                onClick={(e) => {
                  e.stopPropagation();
                  setChatTicketId(order.ticketId);
                }}
              >
                Conversa
              </button>
            )}
            <button
              className={order.ticketId ? classes.buttonSecundario : classes.button}
              onClick={(e) => {
                e.stopPropagation();
                abrir();
              }}
            >
              Detalhes
            </button>
            {/* Arrastar não alcança quem usa teclado ou leitor de tela.
                Este menu é o mesmo comando por outro caminho. */}
            <Tooltip title="Mover para outra etapa">
              <button
                className={classes.buttonIcone}
                aria-label={`Mover O.S. ${formatOrderNumber(
                  order.number
                )} para outra etapa`}
                onClick={(e) => abrirMenuRef.current(e, order)}
              >
                <SwapHorizOutlinedIcon fontSize="small" />
              </button>
            </Tooltip>
          </div>
        </div>
      ),
    };
  };

  const dados = useMemo(
    () => ({
      lanes: colunas.map((coluna) => ({
        id: coluna.key,
        title: coluna.label,
        label: String(coluna.total),
        cards: coluna.orders.map(montarCard),
        style: {
          backgroundColor: tom.coluna,
          borderTop: `3px solid ${coluna.color || statusColor(coluna.status)}`,
          color: tom.texto,
          // Altura em pixels, medida — ver useAlturaDaColuna.
          ...(alturaColuna
            ? { height: alturaColuna, maxHeight: alturaColuna }
            : {}),
        },
      })),
    }),
    // `escuro`: as cores vão inline no `dados`, então trocar o modo precisa
    // reconstruir. `avisamCliente` entra pelo cabeçalho.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [colunas, alturaColuna, escuro, avisamCliente]
  );

  return (
    <>
      {/* O embrulho fica montado mesmo carregando: é dele que sai a medida da
          altura da coluna, e ela é tirada uma vez, na montagem. */}
      <div className={classes.boardWrap} ref={boardWrapRef}>
        {carregando ? (
          <ContentLoading />
        ) : (
          <Board
            data={dados}
            draggable
            laneDraggable={false}
            cardDraggable
            onCardMoveAcrossLanes={aoMoverEntreColunas}
            handleDragEnd={soltarNoMesmoLugar}
            components={{ LaneHeader: CabecalhoDaColuna }}
            style={{ backgroundColor: "transparent", height: "100%" }}
          />
        )}
      </div>

      <Menu
        anchorEl={menu.anchor}
        open={Boolean(menu.anchor)}
        onClose={fecharMenu}
      >
        {colunas.map(({ key, status, label, situationId }) => (
          <MenuItem
            key={key}
            disabled={menu.order ? chaveDaOrder(menu.order) === key : false}
            onClick={() => {
              const order = menu.order;
              fecharMenu();
              moverRef.current(order, key);
            }}
            style={situationId ? { paddingLeft: 32 } : undefined}
          >
            {label}
            {avisamCliente.includes(status) && menu.order?.status !== status && (
              <Tooltip title="Avisa o cliente no WhatsApp">
                <NotificationsActiveOutlinedIcon
                  style={{ fontSize: 14, marginLeft: 6, opacity: 0.7 }}
                />
              </Tooltip>
            )}
          </MenuItem>
        ))}
      </Menu>

      <KanbanChatDrawer
        open={Boolean(chatTicketId)}
        ticketId={chatTicketId}
        onClose={() => setChatTicketId(null)}
        onTicketChanged={carregar}
      />
    </>
  );
};

export default ServiceOrderBoard;
