import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { makeStyles } from "@material-ui/core/styles";
import IconButton from "@material-ui/core/IconButton";
import Menu from "@material-ui/core/Menu";
import MenuItem from "@material-ui/core/MenuItem";
import Tooltip from "@material-ui/core/Tooltip";
import CircularProgress from "@material-ui/core/CircularProgress";
import SwapHorizOutlinedIcon from "@material-ui/icons/SwapHorizOutlined";
import NotificationsActiveOutlinedIcon from "@material-ui/icons/NotificationsActiveOutlined";
import EventOutlinedIcon from "@material-ui/icons/EventOutlined";

import { toast } from "react-toastify";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import {
  statusColor,
  statusLabel,
  formatMoney,
  formatOrderNumber,
  fetchNotifiedStatuses,
} from "../../helpers/serviceOrders";

const useStyles = makeStyles((theme) => ({
  quadro: {
    display: "flex",
    gap: theme.spacing(1.5),
    alignItems: "flex-start",
    overflowX: "auto",
    // O quadro rola sozinho; a página não acompanha.
    paddingBottom: theme.spacing(1),
    // Sem isto, passar do fim do quadro no trackpad dispara o "voltar" do
    // navegador e o usuário perde a tela. Mesma armadilha do Kanban.
    overscrollBehaviorX: "contain",
    ...theme.scrollbarStyles,
  },
  coluna: {
    flex: "0 0 260px",
    maxWidth: 260,
    display: "flex",
    flexDirection: "column",
    backgroundColor: theme.palette.superficie2,
    border: `1px solid ${theme.palette.borda}`,
    borderRadius: 12,
    maxHeight: "100%",
  },
  colunaAlvo: {
    // Estado de "solte aqui". Sem retorno visual, arrastar vira adivinhação.
    borderColor: theme.palette.primary.main,
    backgroundColor: theme.palette.marcaSuave,
  },
  cabecalho: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: theme.spacing(1.25, 1.5),
    borderBottom: `1px solid ${theme.palette.borda}`,
  },
  bolinha: {
    width: 8,
    height: 8,
    borderRadius: "50%",
    flexShrink: 0,
  },
  titulo: {
    fontSize: "0.8125rem",
    fontWeight: 700,
    color: theme.palette.text.primary,
    flex: 1,
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  contagem: {
    fontSize: "0.6875rem",
    fontWeight: 600,
    color: theme.palette.tintaSuave,
    fontVariantNumeric: "tabular-nums",
  },
  lista: {
    padding: theme.spacing(1),
    display: "flex",
    flexDirection: "column",
    gap: theme.spacing(1),
    overflowY: "auto",
    minHeight: 90,
    ...theme.scrollbarStylesSoft,
  },
  cartao: {
    backgroundColor: theme.palette.superficie,
    border: `1px solid ${theme.palette.borda}`,
    borderRadius: 10,
    padding: theme.spacing(1, 1.25),
    cursor: "grab",
    transition: "border-color 0.15s ease, box-shadow 0.15s ease",
    "&:hover": {
      borderColor: theme.palette.primary.main,
    },
    "&:focus-visible": {
      outline: `2px solid ${theme.palette.primary.main}`,
      outlineOffset: 2,
    },
  },
  arrastando: {
    opacity: 0.45,
  },
  linhaTopo: {
    display: "flex",
    alignItems: "center",
    gap: 6,
  },
  numero: {
    fontSize: "0.6875rem",
    fontWeight: 700,
    color: theme.palette.tintaSuave,
    fontVariantNumeric: "tabular-nums",
  },
  cliente: {
    fontSize: "0.8125rem",
    fontWeight: 600,
    color: theme.palette.text.primary,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    marginTop: 2,
  },
  equipamento: {
    fontSize: "0.6875rem",
    color: theme.palette.text.secondary,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  rodape: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    marginTop: 6,
  },
  valor: {
    fontSize: "0.75rem",
    fontWeight: 700,
    color: theme.palette.text.primary,
    fontVariantNumeric: "tabular-nums",
    flex: 1,
  },
  previsao: {
    display: "inline-flex",
    alignItems: "center",
    gap: 3,
    fontSize: "0.6875rem",
    color: theme.palette.tintaSuave,
  },
  mover: {
    padding: 3,
  },
  vazio: {
    padding: theme.spacing(2, 1),
    textAlign: "center",
    fontSize: "0.6875rem",
    color: theme.palette.tintaFraca,
  },
  carregando: {
    display: "flex",
    justifyContent: "center",
    padding: theme.spacing(4),
  },
  avisoNoMenu: {
    display: "inline-flex",
    alignItems: "center",
    marginLeft: 6,
    color: theme.palette.tintaSuave,
  },
}));

const formatarData = (valor) => {
  if (!valor) return "";
  const d = new Date(valor);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
};

/**
 * Quadro das O.S. por status.
 *
 * As colunas NÃO são configuráveis: são os status do fluxo, que o backend
 * valida na gravação. Não há o que criar ou renomear aqui — diferente do
 * Kanban de atendimentos, onde a coluna é uma etiqueta do usuário.
 *
 * Mover um cartão chama o mesmo `PUT /service-orders/:id` da tela de edição.
 * É ele que carimba o histórico, marca as datas do fluxo e dispara o aviso ao
 * cliente; uma segunda implementação da troca de status faria as duas telas se
 * comportarem diferente, e em silêncio.
 */
const ServiceOrderBoard = ({ searchParam, onOpenOrder, recarregarRef }) => {
  const classes = useStyles();

  const [colunas, setColunas] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [arrastando, setArrastando] = useState(null);
  const [alvo, setAlvo] = useState(null);
  const [menu, setMenu] = useState({ anchor: null, order: null });
  const [avisamCliente, setAvisamCliente] = useState([]);

  // Sem isto, a atualização em tempo real (socket) recarregaria o quadro a cada
  // mensagem: o efeito de busca depende de `searchParam`, e o pai não deve
  // precisar saber disso.
  const buscarRef = useRef(searchParam);
  buscarRef.current = searchParam;

  const carregar = useCallback(async () => {
    try {
      const { data } = await api.get("/service-orders/board", {
        params: { searchParam: buscarRef.current || undefined },
      });
      setColunas(data.columns || []);
    } catch (err) {
      toastError(err);
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    setCarregando(true);
    const t = setTimeout(carregar, 400);
    return () => clearTimeout(t);
  }, [searchParam, carregar]);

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

  const porStatus = useMemo(() => {
    const mapa = {};
    colunas.forEach((coluna) => {
      mapa[coluna.status] = coluna;
    });
    return mapa;
  }, [colunas]);

  const mover = async (order, novoStatus) => {
    if (!order || order.status === novoStatus) return;

    const anterior = order.status;

    // Move na tela primeiro: esperar a rede para o cartão sair do lugar faz o
    // arrastar parecer travado.
    setColunas((atuais) =>
      atuais.map((coluna) => {
        if (coluna.status === anterior) {
          return {
            ...coluna,
            total: Math.max(0, coluna.total - 1),
            orders: coluna.orders.filter((o) => o.id !== order.id),
          };
        }
        if (coluna.status === novoStatus) {
          return {
            ...coluna,
            total: coluna.total + 1,
            orders: [{ ...order, status: novoStatus }, ...coluna.orders],
          };
        }
        return coluna;
      })
    );

    try {
      await api.put(`/service-orders/${order.id}`, { status: novoStatus });

      if (avisamCliente.includes(novoStatus)) {
        toast.info(
          `O.S. ${formatOrderNumber(order.number)} em "${statusLabel(
            novoStatus
          )}". O cliente foi avisado no WhatsApp.`
        );
      } else {
        toast.success(
          `O.S. ${formatOrderNumber(order.number)} movida para "${statusLabel(
            novoStatus
          )}".`
        );
      }
    } catch (err) {
      toastError(err);
      // Falhou: devolve o cartão para onde estava, em vez de deixar a tela
      // mostrando um estado que o banco não tem.
      await carregar();
    }
  };

  const aoSoltar = (evento, status) => {
    evento.preventDefault();
    setAlvo(null);
    const arrastado = arrastando;
    setArrastando(null);
    if (arrastado) mover(arrastado, status);
  };

  const abrirMenu = (evento, order) => {
    evento.stopPropagation();
    setMenu({ anchor: evento.currentTarget, order });
  };

  const fecharMenu = () => setMenu({ anchor: null, order: null });

  if (carregando) {
    return (
      <div className={classes.carregando}>
        <CircularProgress size={26} />
      </div>
    );
  }

  return (
    <>
      <div className={classes.quadro}>
        {colunas.map((coluna) => (
          <section
            key={coluna.status}
            className={[
              classes.coluna,
              alvo === coluna.status ? classes.colunaAlvo : "",
            ]
              .filter(Boolean)
              .join(" ")}
            onDragOver={(e) => {
              e.preventDefault();
              setAlvo(coluna.status);
            }}
            onDragLeave={() => setAlvo((a) => (a === coluna.status ? null : a))}
            onDrop={(e) => aoSoltar(e, coluna.status)}
            aria-label={`${coluna.label}: ${coluna.total} ordens`}
          >
            <header className={classes.cabecalho}>
              <span
                className={classes.bolinha}
                style={{ backgroundColor: statusColor(coluna.status) }}
                aria-hidden="true"
              />
              <span className={classes.titulo}>{coluna.label}</span>
              {avisamCliente.includes(coluna.status) && (
                <Tooltip title="Mover para esta etapa avisa o cliente no WhatsApp">
                  <NotificationsActiveOutlinedIcon
                    style={{ fontSize: 14 }}
                    className={classes.avisoNoMenu}
                  />
                </Tooltip>
              )}
              <span className={classes.contagem}>
                {/* O total é o real; a coluna carrega no máximo 50. Dizer "50"
                    quando há 312 esconderia o tamanho da fila. */}
                {coluna.orders.length < coluna.total
                  ? `${coluna.orders.length} de ${coluna.total}`
                  : coluna.total}
              </span>
            </header>

            <div className={classes.lista}>
              {!coluna.orders.length && (
                <div className={classes.vazio}>Nenhuma O.S. aqui.</div>
              )}

              {coluna.orders.map((order) => (
                <article
                  key={order.id}
                  className={[
                    classes.cartao,
                    arrastando?.id === order.id ? classes.arrastando : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  draggable
                  tabIndex={0}
                  role="button"
                  onDragStart={() => setArrastando(order)}
                  onDragEnd={() => {
                    setArrastando(null);
                    setAlvo(null);
                  }}
                  onClick={() => onOpenOrder && onOpenOrder(order.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      if (onOpenOrder) onOpenOrder(order.id);
                    }
                  }}
                >
                  <div className={classes.linhaTopo}>
                    <span className={classes.numero}>
                      Nº {formatOrderNumber(order.number)}
                    </span>
                    <div style={{ flex: 1 }} />
                    {/* Arrastar não alcança quem usa teclado ou leitor de tela.
                        Este menu é o mesmo comando por outro caminho. */}
                    <Tooltip title="Mover para outra etapa">
                      <IconButton
                        size="small"
                        className={classes.mover}
                        aria-label={`Mover O.S. ${formatOrderNumber(
                          order.number
                        )} para outra etapa`}
                        onClick={(e) => abrirMenu(e, order)}
                      >
                        <SwapHorizOutlinedIcon style={{ fontSize: 16 }} />
                      </IconButton>
                    </Tooltip>
                  </div>

                  <div className={classes.cliente}>
                    {order.customerName || order.contact?.name || "Sem nome"}
                  </div>

                  {(order.brand || order.model || order.equipmentType) && (
                    <div className={classes.equipamento}>
                      {[order.equipmentType, order.brand, order.model]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                  )}

                  <div className={classes.rodape}>
                    <span className={classes.valor}>
                      {formatMoney(order.totalValue)}
                    </span>
                    {order.deliveryForecast && (
                      <Tooltip title="Previsão de entrega">
                        <span className={classes.previsao}>
                          <EventOutlinedIcon style={{ fontSize: 13 }} />
                          {formatarData(order.deliveryForecast)}
                        </span>
                      </Tooltip>
                    )}
                  </div>
                </article>
              ))}
            </div>
          </section>
        ))}
      </div>

      <Menu
        anchorEl={menu.anchor}
        open={Boolean(menu.anchor)}
        onClose={fecharMenu}
      >
        {Object.keys(porStatus).map((status) => (
          <MenuItem
            key={status}
            disabled={menu.order?.status === status}
            onClick={() => {
              const order = menu.order;
              fecharMenu();
              mover(order, status);
            }}
          >
            {statusLabel(status)}
            {avisamCliente.includes(status) && (
              <Tooltip title="Avisa o cliente no WhatsApp">
                <NotificationsActiveOutlinedIcon
                  style={{ fontSize: 14 }}
                  className={classes.avisoNoMenu}
                />
              </Tooltip>
            )}
          </MenuItem>
        ))}
      </Menu>
    </>
  );
};

export default ServiceOrderBoard;
