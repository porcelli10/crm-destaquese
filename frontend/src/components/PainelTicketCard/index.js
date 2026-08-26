import React, { useContext } from "react";
import { format, isSameDay, parseISO } from "date-fns";

import Avatar from "@material-ui/core/Avatar";
import Typography from "@material-ui/core/Typography";
import { makeStyles } from "@material-ui/core/styles";
import { green } from "@material-ui/core/colors";
import ForumOutlinedIcon from "@material-ui/icons/ForumOutlined";
import InstagramIcon from "@material-ui/icons/Instagram";
import WhatsAppIcon from "@material-ui/icons/WhatsApp";

import MarkdownWrapper from "../MarkdownWrapper";
import Tag from "../Tag";
import { TiqueDoPainelContext } from "../../context/Painel/TiqueDoPainel";
// `formatarSobra` NÃO vem do helper: o daqui mostra segundos ("3h 12m 40s"),
// porque é a contagem que anda de segundo em segundo no painel. O do helper é
// o de tooltip, sem segundos.
import {
  ALERTA_MS,
  JANELA_MS,
  estadoDaJanela
} from "../../helpers/janelaDeConversa";

/*
 * Os limiares saíram daqui para `helpers/janelaDeConversa`, que agora é a
 * régua única — o selo da conversa e a bolinha do cabeçalho leem dela também.
 * Enquanto cada tela tinha a sua, este card ficava âmbar e o selo da conversa
 * aberta ao lado continuava verde.
 */

const useStyles = makeStyles(theme => ({
  card: {
    display: "block",
    width: "100%",
    textAlign: "left",
    border: "none",
    font: "inherit",
    cursor: "pointer",
    background: theme.palette.superficie,
    borderRadius: 8,
    // O fio de estado vai na borda ESQUERDA e o resto é fio neutro: o estado
    // da janela é o que se lê varrendo a coluna de cima a baixo.
    borderLeft: "4px solid transparent",
    boxShadow: `0 0 0 1px ${theme.palette.borda}`,
    padding: theme.spacing(1, 1.25),
    marginBottom: theme.spacing(1),
    transition: "box-shadow 120ms ease",
    "&:hover": {
      boxShadow: `0 0 0 1px ${theme.palette.bordaForte}, 0 2px 6px rgba(0,0,0,0.10)`
    },
    "&:focus-visible": {
      outline: `2px solid ${theme.palette.primary.main}`,
      outlineOffset: 2
    }
  },
  janelaAberta: { borderLeftColor: green[600] },
  janelaAcabando: { borderLeftColor: theme.palette.warning.main },
  janelaFechada: { borderLeftColor: theme.palette.error.main },
  // Sem janela para mostrar (canal sem janela, ou cliente que nunca escreveu):
  // fio neutro. Pintar de verde afirmaria uma janela aberta que ninguém mediu.
  semJanela: { borderLeftColor: theme.palette.bordaForte },

  topo: {
    display: "flex",
    alignItems: "flex-start",
    gap: theme.spacing(1)
  },
  // O avatar é o berço do contador de não lidas, que fica POR CIMA dele. Numa
  // coluna estreita, o contador no rodapé disputava a linha com a contagem da
  // janela e obrigava o card a crescer.
  molduraDoAvatar: {
    position: "relative",
    flexShrink: 0
  },
  avatar: {
    width: 34,
    height: 34
  },
  /*
   * Um `<span>`, e não o `Badge` do MUI: aquele nasce como pílula de
   * notificação (altura fixa, padding, transform de ancoragem) e teria de ser
   * zerado item a item para caber aqui — a mesma armadilha já anotada no selo
   * do atendente no card da lista de atendimentos.
   */
  naoLidas: {
    position: "absolute",
    top: -5,
    left: -5,
    minWidth: 18,
    height: 18,
    padding: "0 4px",
    borderRadius: 9,
    boxSizing: "border-box",
    background: theme.palette.error.main,
    color: "#FFF",
    fontSize: "0.625rem",
    fontWeight: 700,
    lineHeight: "18px",
    textAlign: "center",
    // O anel sai da superfície do card: cravar branco deixaria um pingo claro
    // no modo escuro.
    boxShadow: `0 0 0 2px ${theme.palette.superficie}`
  },
  corpo: {
    minWidth: 0,
    flex: 1
  },
  linhaNome: {
    display: "flex",
    alignItems: "center",
    gap: theme.spacing(0.5)
  },
  iconeDoCanal: {
    fontSize: 14,
    flexShrink: 0
  },
  canalWhatsapp: { color: green[600] },
  canalInstagram: { color: "#C13584" },
  canalOutro: { color: theme.palette.tintaFraca },
  nome: {
    flex: 1,
    minWidth: 0,
    fontWeight: 600,
    fontSize: "0.8125rem",
    color: theme.palette.tinta,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap"
  },
  blocoDireita: {
    flexShrink: 0,
    display: "flex",
    flexDirection: "column",
    alignItems: "flex-end",
    lineHeight: 1.25
  },
  hora: {
    fontSize: "0.6875rem",
    color: theme.palette.tintaFraca
  },
  numeroDoTicket: {
    fontSize: "0.625rem",
    color: theme.palette.tintaFraca
  },
  ultimaMensagem: {
    marginTop: 2,
    fontSize: "0.75rem",
    lineHeight: 1.35,
    color: theme.palette.tintaSuave,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    // O corpo pode ser legitimamente vazio (mídia sem legenda). A altura fixa
    // impede que o card encolha e a coluna fique irregular.
    minHeight: 16
  },
  faixa: {
    display: "flex",
    flexWrap: "wrap",
    gap: 4,
    marginTop: theme.spacing(0.75)
  },
  rodape: {
    display: "flex",
    alignItems: "center",
    gap: theme.spacing(1),
    marginTop: theme.spacing(0.75),
    fontSize: "0.6875rem",
    fontWeight: 600,
    // Altura fixa: sem ela, o card de canal sem janela fica mais baixo que os
    // vizinhos e a coluna vira uma escada.
    minHeight: 15
  },
  contagem: { color: green[700] },
  contagemAcabando: { color: theme.palette.warning.dark },
  contagemFechada: { color: theme.palette.error.main }
}));

/**
 * Sobra da janela em `Xh Ym Zs`. Segundos de propósito: é o que faz o painel
 * parecer vivo, e é barato — só este trecho do card re-renderiza a cada tique.
 */
const formatarSobra = ms => {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${h}h ${m}m ${s}s`;
};

/**
 * A contagem regressiva, num componente à parte de propósito.
 *
 * O tique de 1s vem de UM relógio só, no topo da página (`TiqueDoPainel`). Um
 * `setInterval` por card seriam centenas de temporizadores; e um estado `now`
 * lido pelo card inteiro re-renderizaria nome, mensagem e etiquetas a cada
 * segundo. Assim só este `<span>` muda.
 */
const ContagemDaJanela = ({ lastInboundAt, classes }) => {
  const agora = useContext(TiqueDoPainelContext);

  if (!lastInboundAt) return <span />;

  const sobra = new Date(lastInboundAt).getTime() + JANELA_MS - agora;

  if (sobra <= 0) {
    return (
      <span className={classes.contagemFechada}>Fora da janela de 24h</span>
    );
  }

  return (
    <span
      className={sobra <= ALERTA_MS ? classes.contagemAcabando : classes.contagem}
    >
      {formatarSobra(sobra)}
    </span>
  );
};

/** Canais que são WhatsApp, seja qual for o intermediário. */
const CANAIS_DE_WHATSAPP = ["whatsapp", "official", "uazapi", "iasolution"];

/**
 * O canal do atendimento, num glifo antes do nome.
 *
 * Ele diz de onde a conversa veio sem gastar uma linha da faixa de etiquetas —
 * numa coluna de ~270px, a largura é o recurso mais escasso do card.
 *
 * O `hub` cai no glifo NEUTRO: ele é o intermediário NotificaMe e pode ser
 * Telegram, Facebook ou Instagram — o canal real está em `hubChannel`, que o
 * painel não carrega. Desenhar o WhatsApp ali inventaria a origem.
 */
const IconeDoCanal = ({ canal, classes }) => {
  if (canal === "instagram") {
    return (
      <InstagramIcon
        className={`${classes.iconeDoCanal} ${classes.canalInstagram}`}
        titleAccess="Instagram"
      />
    );
  }

  if (CANAIS_DE_WHATSAPP.includes(canal)) {
    return (
      <WhatsAppIcon
        className={`${classes.iconeDoCanal} ${classes.canalWhatsapp}`}
        titleAccess="WhatsApp"
      />
    );
  }

  return (
    <ForumOutlinedIcon
      className={`${classes.iconeDoCanal} ${classes.canalOutro}`}
      titleAccess="Outro canal"
    />
  );
};

/**
 * O card de um atendimento no painel "Ao vivo".
 *
 * É um `<button>`, e não uma `<div>` com `onClick`: o painel inteiro é
 * navegável por teclado, e um `<div>` clicável não é alcançável por Tab nem
 * anunciado como acionável pelo leitor de tela. Mesma régua dos ícones de ação
 * das telas de listagem, que sempre levam `Tooltip` + `aria-label`.
 */
const PainelTicketCard = ({ ticket, agora, onAbrir }) => {
  const classes = useStyles();

  const nome = ticket.contact?.name || "Contato sem nome";

  /*
   * O estado da janela é calculado com o `agora` da PÁGINA, que anda de minuto
   * em minuto — e não com o tique de 1s. A cor do fio muda no máximo duas
   * vezes na vida de um card; recalculá-la a cada segundo obrigaria o card
   * inteiro a re-renderizar junto, que é exatamente o que a contagem separada
   * existe para evitar.
   */
  const estadoJanela = estadoDaJanela(ticket.lastInboundAt, agora);
  const classeDaJanela = {
    aberta: classes.janelaAberta,
    acabando: classes.janelaAcabando,
    fechada: classes.janelaFechada,
    sem: classes.semJanela
  }[estadoJanela];

  const quando = ticket.updatedAt ? parseISO(ticket.updatedAt) : null;
  const naoLidas = ticket.unreadMessages || 0;

  return (
    <button
      type="button"
      className={`${classes.card} ${classeDaJanela}`}
      onClick={() => onAbrir(ticket)}
      aria-label={`Abrir a conversa de ${nome}`}
    >
      <div className={classes.topo}>
        <div className={classes.molduraDoAvatar}>
          <Avatar
            className={classes.avatar}
            src={ticket.contact?.profilePicUrl || undefined}
            alt=""
          />
          {naoLidas > 0 && (
            <span
              className={classes.naoLidas}
              aria-label={`${naoLidas} não lida${naoLidas === 1 ? "" : "s"}`}
            >
              {naoLidas > 99 ? "99+" : naoLidas}
            </span>
          )}
        </div>

        <div className={classes.corpo}>
          <div className={classes.linhaNome}>
            <IconeDoCanal canal={ticket.whatsapp?.channel} classes={classes} />

            <span className={classes.nome}>{nome}</span>

            <span className={classes.blocoDireita}>
              {quando && (
                <span className={classes.hora}>
                  {isSameDay(quando, new Date())
                    ? format(quando, "HH:mm")
                    : format(quando, "dd/MM/yyyy")}
                </span>
              )}
              {/* O número do atendimento é o que a equipe troca no telefone e
                  no grupo interno; sem ele, achar de qual conversa alguém está
                  falando obriga a abrir card por card. */}
              <span className={classes.numeroDoTicket}>#{ticket.id}</span>
            </span>
          </div>

          {/* Vazio é caso NORMAL — mídia sem legenda. Inventar um rótulo aqui
              faria a mesma coisa aparecer de dois jeitos entre este painel e a
              lista de atendimentos, que também deixa em branco. */}
          <Typography component="div" className={classes.ultimaMensagem}>
            {ticket.lastMessage?.includes("data:image/png;base64") ? (
              "Localização"
            ) : (
              <MarkdownWrapper>{ticket.lastMessage}</MarkdownWrapper>
            )}
          </Typography>
        </div>
      </div>

      <div className={classes.faixa}>
        {/* green[800] e não [700]: no tom mais claro o cálculo de contraste
            escolhe texto preto, que fica sujo no verde. Mesma escolha do card
            da lista de atendimentos. */}
        {ticket.whatsapp?.name && (
          <Tag color={green[800]}>{ticket.whatsapp.name}</Tag>
        )}
        {(ticket.tags || []).map(tag => (
          <Tag key={tag.id} color={tag.color}>
            {tag.name}
          </Tag>
        ))}
      </div>

      <div className={classes.rodape}>
        <ContagemDaJanela
          lastInboundAt={ticket.lastInboundAt}
          classes={classes}
        />
      </div>
    </button>
  );
};

export default PainelTicketCard;
