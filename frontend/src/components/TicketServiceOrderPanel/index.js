import React, { useCallback, useContext, useEffect, useState } from "react";
import { format, parseISO } from "date-fns";

import Button from "@material-ui/core/Button";
import Typography from "@material-ui/core/Typography";
import { makeStyles } from "@material-ui/core/styles";
import DescriptionOutlinedIcon from "@material-ui/icons/DescriptionOutlined";
import OpenInNewOutlinedIcon from "@material-ui/icons/OpenInNewOutlined";
import SendOutlinedIcon from "@material-ui/icons/SendOutlined";
import { toast } from "react-toastify";

import { SocketContext } from "../../context/Socket/SocketContext";
import toastError from "../../errors/toastError";
import ServiceOrderModal from "../ServiceOrderModal";
import ServiceOrderSendResult from "../ServiceOrderSendResult";
import Tag from "../Tag";
import {
  statusColor,
  statusLabel,
  formatMoney,
  formatOrderNumber,
  enviarOrdemDeServico,
} from "../../helpers/serviceOrders";
import {
  buscarOsEmAndamento,
  descricaoDoEquipamento,
} from "../../helpers/osDoContato";

export const LARGURA_DO_PAINEL = 264;

const useStyles = makeStyles((theme) => ({
  painel: {
    width: LARGURA_DO_PAINEL,
    flexShrink: 0,
    display: "flex",
    flexDirection: "column",
    borderLeft: `1px solid ${theme.palette.borda}`,
    backgroundColor: theme.palette.superficie,
    overflowY: "auto",
    ...theme.scrollbarStyles,
    // Abaixo disto a conversa já é estreita demais para dividir; a gaveta do
    // contato continua trazendo o histórico de O.S. em qualquer largura.
    [theme.breakpoints.down("sm")]: {
      display: "none",
    },
  },

  // O mesmo vocabulário do subheader "Administração" da sidebar: caixa alta,
  // pequeno, espaçado. É título de seção, não de página.
  titulo: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    padding: "14px 14px 8px",
    fontSize: 10,
    fontWeight: 700,
    letterSpacing: 1.2,
    textTransform: "uppercase",
    color: theme.palette.tintaFraca,
  },

  cartao: {
    margin: "0 12px 12px",
    padding: 12,
    borderRadius: 10,
    border: `1px solid ${theme.palette.borda}`,
    backgroundColor: theme.palette.superficie2,
    display: "flex",
    flexDirection: "column",
    gap: 10,
  },

  cabecalho: {
    display: "flex",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: 8,
  },

  numero: {
    fontWeight: 700,
    fontSize: 15,
    color: theme.palette.tinta,
    fontVariantNumeric: "tabular-nums",
  },

  maisEmAndamento: {
    fontSize: 11,
    color: theme.palette.tintaSuave,
  },

  linhas: {
    display: "grid",
    gridTemplateColumns: "auto 1fr",
    columnGap: 10,
    rowGap: 5,
    fontSize: 12.5,
  },

  rotulo: {
    color: theme.palette.tintaSuave,
    whiteSpace: "nowrap",
  },

  valor: {
    color: theme.palette.tinta,
    minWidth: 0,
    overflowWrap: "anywhere",
  },

  orcamento: {
    fontWeight: 700,
    fontVariantNumeric: "tabular-nums",
  },

  // O problema relatado é texto livre e pode ser longo: duas linhas e
  // reticências. O texto inteiro está a um clique, no "Abrir O.S.".
  problema: {
    fontSize: 12.5,
    color: theme.palette.tintaSuave,
    display: "-webkit-box",
    "-webkit-line-clamp": 2,
    "-webkit-box-orient": "vertical",
    overflow: "hidden",
  },

  acoes: {
    display: "flex",
    gap: 8,
    "& > *": { flex: 1 },
  },

  historico: {
    alignSelf: "flex-start",
    margin: "0 12px",
    padding: 0,
    fontSize: 12,
    textTransform: "none",
    minWidth: 0,
  },
}));

const dataCurta = (valor) => {
  if (!valor) return null;
  try {
    return format(parseISO(String(valor)), "dd/MM/yyyy");
  } catch (e) {
    return null;
  }
};

/**
 * A O.S. em andamento do cliente, ao lado da conversa.
 *
 * ## Por que existe, se a gaveta do contato já lista as O.S.
 *
 * A gaveta é um clique a mais, e o atendente que abre uma conversa precisa
 * saber ANTES de responder que aquele cliente tem um aparelho na bancada — é a
 * pergunta "e aí, já ficou pronto?" que chega pelo WhatsApp. Pedido do Fabio
 * em 2026-09-18, a partir de outro CRM que mostra o "contexto do atendimento"
 * numa coluna à direita.
 *
 * Só aparece quando HÁ O.S. em andamento. Sem O.S., a conversa fica com a
 * largura inteira; um painel dizendo "nenhuma O.S." roubaria 264px de todo
 * atendimento para dizer nada.
 *
 * ## O que ele NÃO faz
 *
 * Não reescreve a régua de "em andamento": quem decide é o servidor
 * (`emAndamento=true` em `/service-orders`), a mesma régua do chip do card, do
 * filtro "Com O.S." e da automação que recusa uma segunda O.S. E não cria O.S.
 * — para isso existem o menu ⋮ da conversa e a gaveta do contato.
 *
 * "Abrir O.S." é o `ServiceOrderModal` de sempre; "Enviar PDF" é a mesma rota
 * e o mesmo diálogo de resultado da tela de O.S. — uma segunda implementação
 * do envio divergiria justamente na janela de 24h, que é o caso comum.
 */
const TicketServiceOrderPanel = ({ contact, ticket, onVerHistorico }) => {
  const classes = useStyles();
  const socketManager = useContext(SocketContext);

  const [os, setOs] = useState(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [resultadoDoEnvio, setResultadoDoEnvio] = useState(null);

  const contactId = contact?.id;

  const carregar = useCallback(async () => {
    if (!contactId) {
      setOs(null);
      return;
    }
    try {
      setOs(await buscarOsEmAndamento(contactId));
    } catch (err) {
      // O painel é contexto, não a ação: uma falha aqui não pode pôr um toast
      // por cima da conversa a cada atendimento aberto. Sem O.S. carregada o
      // painel simplesmente não aparece, como quando não há O.S.
      console.error("[TicketServiceOrderPanel] falha ao carregar a O.S.", err);
      setOs(null);
    }
  }, [contactId]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  // Fora do array de dependências: `os?.id` ali não é checável estaticamente.
  // Mesma armadilha do KanbanChatDrawer e da Agenda.
  const osAberta = os?.id;

  /*
   * A O.S. mudou (aqui, na tela de O.S. ou pelo link público do cliente):
   * recarrega. O `delete` vem só com o id, então a comparação é com a O.S.
   * que está na tela — se era ela, some.
   */
  useEffect(() => {
    if (!contactId) return undefined;
    const companyId = localStorage.getItem("companyId");
    const socket = socketManager.getSocket(companyId);

    socket.on(`company-${companyId}-serviceOrder`, (data) => {
      const record = data?.record;
      if (!record) return;
      if (record.contactId === contactId || record.id === osAberta) {
        carregar();
      }
    });

    return () => {
      socket.disconnect();
    };
  }, [socketManager, contactId, osAberta, carregar]);

  const handleEnviar = async () => {
    if (!os) return;
    setEnviando(true);
    try {
      const resultado = await enviarOrdemDeServico(os.id);
      if (resultado.ok) {
        toast.success(
          resultado.via === "template"
            ? "O.S. enviada por template — o cliente estava fora da janela de 24h."
            : "Ordem de serviço enviada ao cliente."
        );
        return;
      }
      setResultadoDoEnvio(resultado);
    } catch (err) {
      toastError(err);
    } finally {
      setEnviando(false);
    }
  };

  if (!os) return null;

  const equipamento = descricaoDoEquipamento(os);
  const entrada = dataCurta(os.createdAt);
  const previsao = dataCurta(os.deliveryForecast);
  const outras = (os.emAndamento || 1) - 1;

  return (
    <aside className={classes.painel} aria-label="Contexto do atendimento">
      <ServiceOrderModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        serviceOrderId={os.id}
        initialData={{
          ticketId: ticket?.id,
          contactId: contact?.id,
          customerName: contact?.name || "",
          customerPhone: contact?.number || "",
        }}
        onSaved={carregar}
      />
      <ServiceOrderSendResult
        resultado={resultadoDoEnvio}
        onClose={() => setResultadoDoEnvio(null)}
      />

      <div className={classes.titulo}>
        <DescriptionOutlinedIcon style={{ fontSize: 14 }} />
        Contexto do atendimento
      </div>

      <div className={classes.cartao}>
        <div className={classes.cabecalho}>
          <span className={classes.numero}>
            O.S. #{formatOrderNumber(os.number)}
          </span>
          <Tag color={statusColor(os.status)}>{statusLabel(os.status)}</Tag>
        </div>

        {outras > 0 && (
          <Typography className={classes.maisEmAndamento}>
            + {outras} em andamento — a mais recente está aqui
          </Typography>
        )}

        <div className={classes.linhas}>
          <span className={classes.rotulo}>Equipamento</span>
          <span className={classes.valor}>{equipamento || "—"}</span>

          <span className={classes.rotulo}>Entrada</span>
          <span className={classes.valor}>{entrada || "—"}</span>

          {previsao && (
            <>
              <span className={classes.rotulo}>Previsão</span>
              <span className={classes.valor}>{previsao}</span>
            </>
          )}

          <span className={classes.rotulo}>Orçamento</span>
          <span className={`${classes.valor} ${classes.orcamento}`}>
            {formatMoney(os.totalValue)}
          </span>
        </div>

        {os.reportedIssue && (
          <Typography className={classes.problema} title={os.reportedIssue}>
            {os.reportedIssue}
          </Typography>
        )}

        <div className={classes.acoes}>
          <Button
            size="small"
            variant="outlined"
            color="primary"
            startIcon={<OpenInNewOutlinedIcon />}
            onClick={() => setModalOpen(true)}
          >
            Abrir O.S.
          </Button>
          <Button
            size="small"
            variant="contained"
            color="primary"
            disableElevation
            startIcon={<SendOutlinedIcon />}
            disabled={enviando}
            onClick={handleEnviar}
          >
            Enviar PDF
          </Button>
        </div>
      </div>

      {typeof onVerHistorico === "function" && (
        <Button
          size="small"
          color="primary"
          className={classes.historico}
          onClick={onVerHistorico}
        >
          Ver todas as O.S. do cliente
        </Button>
      )}
    </aside>
  );
};

export default TicketServiceOrderPanel;
