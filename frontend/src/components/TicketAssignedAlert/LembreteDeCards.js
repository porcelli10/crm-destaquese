import React, { useState } from "react";
import { toast } from "react-toastify";

import Button from "@material-ui/core/Button";
import CircularProgress from "@material-ui/core/CircularProgress";
import Dialog from "@material-ui/core/Dialog";
import DialogActions from "@material-ui/core/DialogActions";
import DialogContent from "@material-ui/core/DialogContent";
import IconButton from "@material-ui/core/IconButton";
import Menu from "@material-ui/core/Menu";
import MenuItem from "@material-ui/core/MenuItem";
import Tooltip from "@material-ui/core/Tooltip";
import Typography from "@material-ui/core/Typography";
import { makeStyles } from "@material-ui/core/styles";

import CheckCircleOutlineIcon from "@material-ui/icons/CheckCircleOutline";
import OpenInNewOutlinedIcon from "@material-ui/icons/OpenInNewOutlined";
import ViewColumnOutlinedIcon from "@material-ui/icons/ViewColumnOutlined";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import SaleChannelDialog from "../SaleChannelDialog";

/**
 * O lembrete do Kanban EM CARDS (2026-11-20).
 *
 * O aviso por coluna ("39 cards em Em aberto") avisava e mandava a pessoa ir
 * arrastar card no quadro; medido, o efeito dele caiu na segunda semana. Aqui
 * cada pessoa vê os cards DELA (o servidor manda no máximo cinco) e resolve
 * sem sair do aviso.
 *
 * ## Mover é o caminho do quadro
 *
 * O botão chama `PUT /kanban/tickets/:id/column` — a MESMA rota do arrastar.
 * Conversão para Meta/Google, O.S., comissão e automações da coluna valem
 * igual, e por isso:
 *
 * - **"Fechou" pede confirmação.** Um clique é mais fácil de errar do que um
 *   arraste, e desfazer o movimento não desfaz a conversão enviada.
 * - **O botão diz para onde vai.** Com uma coluna só no papel, o nome dela
 *   aparece na dica; com mais de uma ("Vendido" e "Serviço finalizado"), o
 *   botão abre a lista e a pessoa escolhe.
 * - **Sem coluna com o papel no funil do card, o botão não existe.** Adivinhar
 *   a coluna seria pior do que mandar a pessoa ao quadro.
 *
 * "Ainda negociando" não mexe no quadro: tira o card do aviso por alguns dias.
 * "Não fazer nada" também não mexe: o card não volta ao aviso enquanto estiver
 * na coluna em que está.
 *
 * `simulado` (rota de simulação do super-admin) não registra nada.
 */
export const registrarNoLembrete = (type, extra = {}) =>
  api.post("/kanban-reminder/events", { type, ...extra }).catch(() => {
    /* o registro é para medir; falhar não pode atrapalhar quem está usando */
  });

const ROTULOS = {
  scheduled: "Agendou",
  closed: "Fechou",
  lost: "Não fechou",
};

const useStyles = makeStyles((theme) => ({
  dialogo: {
    borderTop: `4px solid ${theme.palette.primary.main}`,
    width: "100%",
    maxWidth: 600,
  },
  conteudo: {
    display: "flex",
    gap: theme.spacing(2),
    alignItems: "flex-start",
    paddingTop: theme.spacing(3),
    paddingBottom: theme.spacing(1),
  },
  icone: {
    color: theme.palette.primary.main,
    marginTop: 2,
  },
  corpo: {
    flex: 1,
    minWidth: 0,
  },
  titulo: {
    fontWeight: 700,
    fontSize: "1rem",
    lineHeight: 1.3,
  },
  apoio: {
    fontSize: "0.8125rem",
    lineHeight: 1.4,
    color: theme.palette.tintaSuave,
    marginTop: 2,
  },
  lista: {
    listStyle: "none",
    margin: theme.spacing(2, 0, 1),
    padding: 0,
  },
  card: {
    padding: theme.spacing(1.25, 0),
    borderTop: `1px solid ${theme.palette.bordaForte}`,
    "&:first-child": {
      borderTop: "none",
      paddingTop: 0,
    },
  },
  cabecalho: {
    display: "flex",
    alignItems: "center",
    gap: theme.spacing(0.5),
  },
  nome: {
    fontWeight: 600,
    fontSize: "0.875rem",
    lineHeight: 1.3,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  onde: {
    fontSize: "0.75rem",
    lineHeight: 1.4,
    color: theme.palette.tintaSuave,
  },
  botoes: {
    display: "flex",
    flexWrap: "wrap",
    gap: theme.spacing(0.75),
    marginTop: theme.spacing(0.75),
    alignItems: "center",
  },
  confirmacao: {
    fontSize: "0.8125rem",
    lineHeight: 1.4,
    marginRight: theme.spacing(0.5),
  },
  pronto: {
    display: "flex",
    alignItems: "center",
    gap: theme.spacing(1),
    margin: theme.spacing(2, 0, 1),
    fontSize: "0.875rem",
  },
  equipe: {
    margin: theme.spacing(1.5, 0, 0),
    paddingLeft: theme.spacing(2.5),
  },
}));

const LembreteDeCards = ({ aviso, onDepois, onFechar, onIrParaOKanban }) => {
  const classes = useStyles();

  const [cards, setCards] = useState(aviso.cards || []);
  const [ocupado, setOcupado] = useState(null);
  const [confirmar, setConfirmar] = useState(null);
  const [menu, setMenu] = useState(null);
  const [venda, setVenda] = useState(null);

  const tinhaCards = (aviso.cards || []).length > 0;
  const equipe = Array.isArray(aviso.equipe) ? aviso.equipe : [];
  const outros = Number(aviso.outros) || 0;

  const tirar = (ticketId) =>
    setCards((antes) => antes.filter((c) => c.ticketId !== ticketId));

  const mover = async (card, papel, destino) => {
    setConfirmar(null);
    setOcupado(card.ticketId);
    try {
      const { data } = await api.put(
        `/kanban/tickets/${card.ticketId}/column`,
        { tagId: destino.tagId }
      );
      if (!aviso.simulado) {
        registrarNoLembrete("moved", {
          modo: "cards",
          ticketId: card.ticketId,
          tagId: destino.tagId,
          papel,
        });
      }
      toast.success(`${card.nome} foi para "${destino.nome}"`);
      tirar(card.ticketId);
      // A mesma pergunta que o quadro faz ao soltar o card no fechamento.
      if (data?.pedirCanalDaVenda) {
        setVenda({ ticketId: card.ticketId, nome: card.nome });
      }
    } catch (err) {
      toastError(err);
    } finally {
      setOcupado(null);
    }
  };

  const escolher = (card, papel, destino) => {
    setMenu(null);
    if (papel === "closed") {
      setConfirmar({ ticketId: card.ticketId, destino });
      return;
    }
    mover(card, papel, destino);
  };

  const clicar = (card, papel, evento) => {
    const opcoes = card.destinos?.[papel] || [];
    if (opcoes.length > 1) {
      setMenu({ anchorEl: evento.currentTarget, card, papel, opcoes });
      return;
    }
    escolher(card, papel, opcoes[0]);
  };

  const adiar = async (card) => {
    setOcupado(card.ticketId);
    try {
      await api.post("/kanban-reminder/snooze", { ticketId: card.ticketId });
      const dias = Number(aviso.diasDoAdiamento) || 3;
      toast.info(
        `${card.nome} fica fora do aviso por ${dias} ${dias === 1 ? "dia" : "dias"}`
      );
      tirar(card.ticketId);
    } catch (err) {
      toastError(err);
    } finally {
      setOcupado(null);
    }
  };

  const naoFazerNada = async (card) => {
    setOcupado(card.ticketId);
    try {
      await api.post("/kanban-reminder/ignore", { ticketId: card.ticketId });
      toast.info(`${card.nome} não aparece mais no aviso`);
      tirar(card.ticketId);
    } catch (err) {
      toastError(err);
    } finally {
      setOcupado(null);
    }
  };

  const resolveuTudo = tinhaCards && cards.length === 0;

  return (
    <>
      <Dialog
        open
        disableBackdropClick
        disableEscapeKeyDown
        classes={{ paper: classes.dialogo }}
        aria-labelledby="titulo-do-lembrete"
      >
        <DialogContent className={classes.conteudo}>
          <ViewColumnOutlinedIcon className={classes.icone} fontSize="small" />
          <div className={classes.corpo}>
            <Typography id="titulo-do-lembrete" className={classes.titulo}>
              {aviso.titulo || "Kanban pra atualizar"}
            </Typography>
            {tinhaCards && !resolveuTudo && (
              <Typography className={classes.apoio}>
                Diga o que aconteceu com cada um. O card vai para a etapa certa
                sem você sair daqui.
              </Typography>
            )}

            {resolveuTudo && (
              <div className={classes.pronto}>
                <CheckCircleOutlineIcon color="primary" fontSize="small" />
                <span>
                  {outros > 0
                    ? "Esses estão resolvidos."
                    : "Tudo atualizado por aqui."}
                </span>
              </div>
            )}

            {cards.length > 0 && (
              <ul className={classes.lista}>
                {cards.map((card) => {
                  const emAndamento = ocupado === card.ticketId;
                  const confirmando =
                    confirmar && confirmar.ticketId === card.ticketId;
                  return (
                    <li key={card.ticketId} className={classes.card}>
                      <div className={classes.cabecalho}>
                        <Typography className={classes.nome}>
                          {card.nome}
                        </Typography>
                        {card.uuid && (
                          <Tooltip title="Abrir a conversa em outra aba">
                            <IconButton
                              size="small"
                              aria-label="Abrir a conversa em outra aba"
                              onClick={() =>
                                window.open(`/tickets/${card.uuid}`, "_blank")
                              }
                            >
                              <OpenInNewOutlinedIcon style={{ fontSize: 16 }} />
                            </IconButton>
                          </Tooltip>
                        )}
                      </div>
                      <Typography className={classes.onde}>
                        {`Em "${card.coluna}" há ${card.dias} ${
                          card.dias === 1 ? "dia" : "dias"
                        }${card.semDono ? " · sem atendente" : ""}`}
                      </Typography>

                      {confirmando ? (
                        <div className={classes.botoes}>
                          <Typography className={classes.confirmacao}>
                            {`Confirma a venda? O card vai para "${confirmar.destino.nome}".`}
                          </Typography>
                          <Button
                            size="small"
                            color="primary"
                            variant="contained"
                            disableElevation
                            onClick={() =>
                              mover(card, "closed", confirmar.destino)
                            }
                          >
                            Sim, fechou
                          </Button>
                          <Button size="small" onClick={() => setConfirmar(null)}>
                            Cancelar
                          </Button>
                        </div>
                      ) : (
                        <div className={classes.botoes}>
                          {emAndamento && <CircularProgress size={16} />}
                          {["scheduled", "closed", "lost"].map((papel) => {
                            const opcoes = card.destinos?.[papel] || [];
                            if (!opcoes.length) return null;
                            const dica =
                              opcoes.length === 1
                                ? `Mover para "${opcoes[0].nome}"`
                                : "Escolher a etapa";
                            return (
                              <Tooltip key={papel} title={dica}>
                                <span>
                                  <Button
                                    size="small"
                                    variant="outlined"
                                    color={papel === "lost" ? "default" : "primary"}
                                    disabled={Boolean(ocupado)}
                                    onClick={(e) => clicar(card, papel, e)}
                                  >
                                    {ROTULOS[papel]}
                                  </Button>
                                </span>
                              </Tooltip>
                            );
                          })}
                          <Tooltip
                            title={`Não muda o Kanban; só tira do aviso por ${
                              Number(aviso.diasDoAdiamento) || 3
                            } dias`}
                          >
                            <span>
                              <Button
                                size="small"
                                disabled={Boolean(ocupado)}
                                onClick={() => adiar(card)}
                              >
                                Ainda negociando
                              </Button>
                            </span>
                          </Tooltip>
                          <Tooltip title="Não muda o Kanban; este card não volta ao aviso enquanto estiver nesta coluna">
                            <span>
                              <Button
                                size="small"
                                disabled={Boolean(ocupado)}
                                onClick={() => naoFazerNada(card)}
                              >
                                Não fazer nada
                              </Button>
                            </span>
                          </Tooltip>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}

            {outros > 0 && (
              <Typography className={classes.apoio}>
                {`E mais ${outros} ${
                  outros === 1 ? "card parado" : "cards parados"
                } no Kanban.`}
              </Typography>
            )}

            {equipe.length > 0 && (
              <>
                <Typography className={classes.apoio} style={{ marginTop: 12 }}>
                  Cards parados por atendente:
                </Typography>
                <ul className={classes.equipe}>
                  {equipe.map((e) => (
                    <li key={e.nome}>
                      <Typography className={classes.onde}>
                        {`${e.nome}: ${e.total}`}
                      </Typography>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </DialogContent>
        <DialogActions>
          {cards.length > 0 ? (
            <Button onClick={onDepois} color="default">
              Lembrar em 30 min
            </Button>
          ) : (
            <Button onClick={onFechar} color="default">
              Fechar
            </Button>
          )}
          <Button
            onClick={onIrParaOKanban}
            color="primary"
            variant={cards.length > 0 ? "text" : "contained"}
          >
            Ver todos no Kanban
          </Button>
        </DialogActions>
      </Dialog>

      <Menu
        anchorEl={menu?.anchorEl || null}
        open={Boolean(menu)}
        onClose={() => setMenu(null)}
      >
        {(menu?.opcoes || []).map((opcao) => (
          <MenuItem
            key={opcao.tagId}
            onClick={() => escolher(menu.card, menu.papel, opcao)}
          >
            {opcao.nome}
          </MenuItem>
        ))}
      </Menu>

      <SaleChannelDialog
        open={Boolean(venda)}
        ticketId={venda?.ticketId}
        nome={venda?.nome}
        onClose={() => setVenda(null)}
        onSaved={() => setVenda(null)}
      />
    </>
  );
};

export default LembreteDeCards;
