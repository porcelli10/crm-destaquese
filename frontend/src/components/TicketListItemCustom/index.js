import React, { useState, useEffect, useRef, useContext } from "react";

import { useHistory, useParams } from "react-router-dom";
import { parseISO, format, isSameDay } from "date-fns";
import clsx from "clsx";

import { makeStyles } from "@material-ui/core/styles";
import { green, grey, blue, red } from "@material-ui/core/colors";
import ListItem from "@material-ui/core/ListItem";
import Typography from "@material-ui/core/Typography";
import Avatar from "@material-ui/core/Avatar";
import Divider from "@material-ui/core/Divider";
import Badge from "@material-ui/core/Badge";

import { i18n } from "../../translate/i18n";

import api from "../../services/api";
import ButtonWithSpinner from "../ButtonWithSpinner";
import MarkdownWrapper from "../MarkdownWrapper";
import {
  lerContatosCompartilhados,
  resumoDeContatos,
} from "../../helpers/contatoCompartilhado";
import { previaDaLocalizacao } from "../../helpers/localizacaoDaMensagem";
import { Tooltip } from "@material-ui/core";
import { AuthContext } from "../../context/Auth/AuthContext";
import { TicketsContext } from "../../context/Tickets/TicketsContext";
import toastError from "../../errors/toastError";
import { v4 as uuidv4 } from "uuid";

import AndroidIcon from "@material-ui/icons/Android";
import VisibilityIcon from "@material-ui/icons/Visibility";
import DoneAllIcon from "@material-ui/icons/DoneAll";
import DescriptionOutlinedIcon from "@material-ui/icons/DescriptionOutlined";
import {
  corDaOs,
  rotuloDaOs,
  formatOrderNumber,
} from "../../helpers/serviceOrders";
import { descricaoDoEquipamento } from "../../helpers/osDoContato";
import TicketMessagesDialog from "../TicketMessagesDialog";
import TicketCloseModal from "../TicketCloseModal";
import ContactTag from "../ContactTag";
import Tag from "../Tag";
import GroupAddOutlinedIcon from "@material-ui/icons/GroupAddOutlined";
import corDaConexao from "../../helpers/corDaConexao";
import UserAvatar from "../UserAvatar";
import JanelaDaConversaDot from "../JanelaDaConversaDot";
import IconeDoCanal from "../IconeDoCanal";
import useEscolhaDeAtendente from "../../hooks/useEscolhaDeAtendente";

const useStyles = makeStyles((theme) => ({
  // A linha era montada com ListItemText + DOIS ListItemSecondaryAction (um
  // deles aninhado dentro do `primary`, uso que o MUI não prevê), avatar com
  // margem negativa e blocos deslocados por `top` negativo. Cada peça
  // corrigia o desalinhamento da anterior.
  //
  // Agora é uma coluna flex simples: cabeçalho, mensagem, tags e ações
  // empilhados. Sem posição absoluta e sem deslocamento — o que permite ligar
  // `content-visibility`, que RECORTA o que sai da caixa do elemento.
  ticket: {
    position: "relative",
    display: "flex",
    alignItems: "flex-start",
    gap: 10,
    // O recuo continua 16 para o marcador do item selecionado não encostar
    // no avatar. Antes ele também abria espaço para a faixa colorida da fila,
    // que saiu em 2026-08-19.
    paddingLeft: 16,
    paddingRight: 12,
    paddingTop: 10,
    paddingBottom: 10,
    transition: "background-color 0.15s ease",
    // Preto a 3,5% não existe sobre fundo escuro: a lista de atendimentos
    // ficava sem nenhuma resposta ao mouse. O mesmo valia para o tingido do
    // item selecionado, que era o roxo do modo claro.
    "&:hover": {
      backgroundColor: theme.palette.type === "light"
        ? "rgba(0,0,0,0.035)"
        : "rgba(255,255,255,0.05)",
    },
    /*
     * O atendimento ABERTO na direita precisa se distinguir de relance, e o
     * tingido sozinho não dava conta: 7% de roxo sobre o creme quase não
     * aparece numa lista longa.
     *
     * O marcador esquerdo é o mesmo vocabulário do item ativo da sidebar
     * (3px na cor da marca + fundo tingido) — quem já sabe ler o menu lê a
     * lista sem aprender nada novo. Desde que a faixa da fila saiu, ele é a
     * única coisa na borda esquerda: o `zIndex` existia para passar por cima
     * dela e ficou por não custar nada.
     */
    "&.Mui-selected": {
      backgroundColor: theme.palette.marcaSuaveForte,
      "&::before": {
        content: '""',
        position: "absolute",
        left: 0,
        top: 0,
        bottom: 0,
        width: 4,
        backgroundColor: theme.palette.primary.main,
        zIndex: 2,
      },
    },
    "&.Mui-selected:hover": {
      backgroundColor: theme.palette.marcaSuaveForte,
    },
    // Agora que nada escapa da caixa, o navegador pode pular estilo, layout e
    // pintura do que está fora da tela. A lista traz 40 tickets por página e
    // ACUMULA ao rolar — sem isto o custo cresce com o tamanho da lista.
    //
    // O `auto` em contain-intrinsic-size guarda a altura real após a primeira
    // aparição; sem ele a barra de rolagem pularia, já que a altura varia com
    // as tags e os botões.
    contentVisibility: "auto",
    containIntrinsicSize: "auto 104px",
  },

  pendingTicket: {
    cursor: "unset",
  },

  avatar: {
    width: 48,
    height: 48,
    borderRadius: 10,
    flexShrink: 0,
    [theme.breakpoints.down("xs")]: {
      width: 40,
      height: 40,
    },
  },

  // O `badge` do MUI nasce como uma pílula de notificação (altura fixa,
  // fundo colorido, padding). Sem zerar isso, o avatar entra espremido dentro
  // de um pastilha vermelha — é preciso desmontar o estilo padrão para que o
  // conteúdo seja só o avatar.
  seloWrapper: {
    "& .MuiBadge-badge": {
      height: "auto",
      minWidth: 0,
      padding: 0,
      backgroundColor: "transparent",
      borderRadius: "50%",
    },
  },

  // O anel na cor da superfície separa o selo da foto do contato: sem ele, uma
  // foto escura atrás de iniciais escuras vira uma mancha só. Ele acompanha o
  // tema — cravar branco deixaria um pingo claro no modo escuro.
  seloDoAtendente: {
    border: `2px solid ${theme.palette.superficie}`,
    boxSizing: "content-box",
  },

  // Coluna do conteúdo. `minWidth: 0` é obrigatório: sem ele o filho flex se
  // recusa a encolher e o truncamento com reticências nunca acontece.
  corpo: {
    flex: 1,
    minWidth: 0,
    display: "flex",
    flexDirection: "column",
    gap: 3,
  },

  linhaTopo: {
    display: "flex",
    alignItems: "center",
    gap: 8,
  },

  nome: {
    flex: 1,
    minWidth: 0,
    fontWeight: 600,
    display: "flex",
    alignItems: "center",
    gap: 6,
  },

  // Hora e contador ficam à direita do nome, no fluxo — antes eram um
  // ListItemSecondaryAction puxado 21px para cima.
  ladoDireito: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    flexShrink: 0,
  },

  hora: {
    fontSize: 11,
    color: theme.palette.type === "light" ? "#8A8A93" : "#9A9AA8",
    whiteSpace: "nowrap",
    fontVariantNumeric: "tabular-nums",
  },

  naoLidas: {
    "& .MuiBadge-badge": {
      position: "static",
      transform: "none",
      borderRadius: 10,
      height: 18,
      minWidth: 18,
      padding: "0 5px",
      color: "#FFF",
      backgroundColor: green[600],
    },
  },

  ultimaMensagem: {
    fontSize: "0.8125rem",
    color: theme.palette.type === "light" ? "#6B6B6B" : theme.palette.tintaSuave,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    "& p": { margin: 0 },
  },

  // Tags e ações: linha que quebra sozinha.
  faixa: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 4,
  },

  /*
   * No celular as etiquetas quebravam em duas ou três linhas e o Finalizar
   * ocupava mais uma: um card chegava a 140px, e cabiam quatro por tela.
   * Lá as duas faixas viram UMA linha que rola de lado, com os botões na
   * frente (são eles que se procuram). No computador `display: contents` não
   * cria caixa, e as duas faixas continuam como eram.
   */
  linhasDeBaixo: {
    display: "contents",
    [theme.breakpoints.down("xs")]: {
      display: "flex",
      alignItems: "center",
      gap: 4,
      overflowX: "auto",
      scrollbarWidth: "none",
      "&::-webkit-scrollbar": { display: "none" },
      "& $faixa": {
        flexWrap: "nowrap",
        flex: "none",
      },
      "& $faixaDeAcoes": {
        order: -1,
      },
    },
  },
  faixaDeAcoes: {},

  actionButton: {
    padding: "1px 8px",
    minHeight: 22,
    fontSize: "0.68rem",
    borderRadius: 6,
    color: "#FFF",
  },

  // Verde e vermelho aqui carregam significado, não decoração: o atendente
  // localiza a ação pela cor antes de ler o texto. São os tons calibrados do
  // MUI, não as palavras 'green'/'red' do CSS, que são berrantes e não têm
  // variação para o modo escuro.
  acceptButton: {
    backgroundColor: green[600],
    "&:hover": { backgroundColor: green[700] },
  },
  closeButton: {
    backgroundColor: red[600],
    "&:hover": { backgroundColor: red[700] },
  },

}));
  {/*PLW DESIGN INSERIDO O dentro do const handleChangeTab*/}
/**
 * As palavras da busca em negrito dentro do trecho achado. Sem acento e sem
 * maiúscula na comparação ("boleto" destaca "Boleto"); o texto mostrado é o
 * original.
 */
const semAcentos = (s) =>
  String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const destacarPalavras = (texto, termo) => {
  const original = String(texto || "");
  const palavras = semAcentos(termo)
    .split(/\s+/)
    .filter((p) => p.length >= 2);
  if (!palavras.length) return original;

  // `normalize` pode mudar o comprimento; só destaca quando não muda, para os
  // índices valerem no texto original.
  const comparavel = semAcentos(original);
  if (comparavel.length !== original.length) return original;

  const marcado = new Array(original.length).fill(false);
  palavras.forEach((p) => {
    let i = comparavel.indexOf(p);
    while (i !== -1) {
      for (let k = i; k < i + p.length; k++) marcado[k] = true;
      i = comparavel.indexOf(p, i + p.length);
    }
  });

  const partes = [];
  let inicio = 0;
  for (let i = 1; i <= original.length; i++) {
    if (i === original.length || marcado[i] !== marcado[inicio]) {
      const pedaco = original.slice(inicio, i);
      partes.push(
        marcado[inicio] ? <strong key={inicio}>{pedaco}</strong> : pedaco
      );
      inicio = i;
    }
  }
  return partes;
};

  const TicketListItemCustom = ({ ticket, termoDaBusca }) => {
  const classes = useStyles();
  const history = useHistory();
  const [loading, setLoading] = useState(false);
  const [ticketUser, setTicketUser] = useState(null);
  const [tag, setTag] = useState([]);
  const [whatsAppName, setWhatsAppName] = useState(null);

  const [openTicketMessageDialog, setOpenTicketMessageDialog] = useState(false);
  const [closeModalOpen, setCloseModalOpen] = useState(false);
  const { ticketId } = useParams();
  const isMounted = useRef(true);
  const { setCurrentTicket } = useContext(TicketsContext);
  const { user } = useContext(AuthContext);
  // Loja de um computador só: o Aceitar pergunta quem vai atender (ligável
  // por empresa). Desligado, devolve o logado sem abrir nada.
  const { pedirAtendente, seletor: seletorDeAtendente } = useEscolhaDeAtendente();
  const { profile } = user;

  useEffect(() => {
    if (ticket.userId && ticket.user) {
      setTicketUser(ticket.user?.name?.toUpperCase());
    }
    if (ticket.whatsappId && ticket.whatsapp) {
      setWhatsAppName(ticket.whatsapp.name?.toUpperCase());
    }

    setTag(ticket?.tags);

    return () => {
      isMounted.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // As etiquetas eram copiadas para o estado só na montagem: o reducer da
  // lista recebia as novas pelo socket e o card seguia mostrando as antigas.
  useEffect(() => {
    setTag(ticket?.tags);
  }, [ticket?.tags]);

  {/*CÓDIGO NOVO SAUDAÇÃO*/}
  // O motivo vem do modal, e a navegação só acontece quando o backend aceita:
  // saindo para `/tickets` mesmo na falha, o atendente veria a tela mudar e
  // acreditaria que finalizou um atendimento que continua aberto.
  const handleCloseTicket = async (id, motivo) => {
    setTag(ticket?.tags);
    setLoading(true);
    try {
      await api.put(`/tickets/${id}`, {
        status: "closed",
        userId: user?.id,
        queueId: ticket?.queue?.id,
        useIntegration: false,
        promptId: null,
        integrationId: null,
        ...(motivo || {})
      });
    } catch (err) {
      if (isMounted.current) setLoading(false);
      toastError(err);
      return false;
    }
    if (isMounted.current) {
      setLoading(false);
    }
    // Só sai da conversa se a finalizada for a que está ABERTA: finalizar o
    // card de B pela lista tirava da tela o cliente A, que seguia em atendimento.
    if (
      !ticketId ||
      ticketId === ticket.uuid ||
      Number(ticketId) === ticket.id
    ) {
      history.push(`/tickets/`);
    }
    return true;
  };

  const handleConfirmClose = async (motivo) => {
    const deuCerto = await handleCloseTicket(ticket.id, motivo);
    if (deuCerto) setCloseModalOpen(false);
  };

  const handleReopenTicket = async (id) => {
    setLoading(true);
    try {
      await api.put(`/tickets/${id}`, {
        status: "open",
        userId: user?.id,
        queueId: ticket?.queue?.id
      });
    } catch (err) {
      setLoading(false);
      toastError(err);
      // Sem o return a conversa abria como se a reabertura tivesse dado certo.
      return;
    }
    if (isMounted.current) {
      setLoading(false);
    }
    history.push(`/tickets/${ticket.uuid}`);
  };

    const handleAcepptTicket = async (id) => {
        const atendenteId = await pedirAtendente();
        if (!atendenteId) return;

        setLoading(true);
        try {
            await api.put(`/tickets/${id}`, {
                status: "open",
                userId: atendenteId,
                // A saudação configurada pela empresa ("meu nome é X e vou
                // prosseguir com seu atendimento"). Quem decide se ela sai, e
                // com que texto, é o SERVIDOR — aqui só se diz que isto é uma
                // pessoa clicando em Aceitar, que é o que o aceite pelo
                // celular e o rateio automático não são.
                //
                // Até 2026-09-25 esta função montava a frase à mão, em
                // português cravado no bundle, e lia `GET /settings` inteiro a
                // cada clique para descobrir se podia mandar. Os outros dois
                // botões Aceitar não faziam nada disso, e a chave estava
                // `disabled` nas 57 empresas — ou seja, o recurso existia e
                // não alcançava ninguém.
                enviarSaudacao: true,
            });
        } catch (err) {
            setLoading(false);
            
            toastError(err);
            // Sem o return a aba pulava para Atendendo e a conversa abria como
            // se o aceite tivesse dado certo.
            return;
        }
        if (isMounted.current) {
            setLoading(false);
        }

        // Aceitar ABRE a conversa, e por aqui: o mesmo caminho do botão do
        // cabeçalho. O "#open" é o que distingue "acabei de aceitar" de uma
        // seleção comum (que manda um uuid) — e o TicketsManagerTabs lê isso
        // para pular para a aba Atendendo, onde o ticket foi parar.
        //
        // Um history.push cru abriria a URL sem avisar ninguém: com o ticket
        // já aberto em prévia, a URL não muda, nada remonta e o painel ficava
        // preso no modo leitura — aceito, mas sem deixar digitar.
        setCurrentTicket({ ...ticket, status: "open", code: "#open" });
    };
	


  const handleSelectTicket = (ticket) => {
    const code = uuidv4();
    const { id, uuid } = ticket;
    // Achado pela busca numa mensagem: a conversa abre com a lupa no mesmo
    // termo e vai até aquela mensagem, como no WhatsApp.
    const busca =
      ticket.mensagemAchada && termoDaBusca?.trim()
        ? { termo: termoDaBusca.trim(), messageId: ticket.mensagemAchada.id }
        : null;
    setCurrentTicket({ id, uuid, code, busca });
  };


  const renderTicketInfo = () => {
    if (ticketUser) {

      return (
        <>
          {ticket.chatbot && (
            <Tooltip title={i18n.t("ticketsListItem.tooltip.chatbot")}>
              <AndroidIcon
                fontSize="small"
                style={{ color: grey[700], marginRight: 5 }}
              />
            </Tooltip>
          )}

          {/* </span> */}
        </>
      );
    } else {
      return (
        <>
          {ticket.chatbot && (
            <Tooltip title={i18n.t("ticketsListItem.tooltip.chatbot")}>
              <AndroidIcon
                fontSize="small"
                style={{ color: grey[700], marginRight: 5 }}
              />
            </Tooltip>
          )}
        </>
      );
    }
  };

  return (
    <React.Fragment key={ticket.id}>
      <TicketMessagesDialog
        open={openTicketMessageDialog}

        handleClose={() => setOpenTicketMessageDialog(false)}
        ticketId={ticket.id}
      ></TicketMessagesDialog>
      {seletorDeAtendente}
      <TicketCloseModal
        open={closeModalOpen}
        loading={loading}
        onClose={() => setCloseModalOpen(false)}
        onConfirm={handleConfirmClose}
        ticketId={ticket.id}
      />
      <ListItem
        dense
        button
        onClick={() => {
          // Abre a conversa no painel da direita, inclusive para tickets
          // pendentes: o ticket entra em modo somente leitura (campo de
          // digitação desabilitado) com o botão "Aceitar" no cabeçalho.
          handleSelectTicket(ticket);
        }}
        /*
         * O que vem na URL é o **uuid** (`history.push(/tickets/${uuid})`), e
         * a comparação era `+ticketId === ticket.id`. `+"d3536031-138e-..."`
         * é NaN, e NaN nunca é igual a coisa nenhuma: o destaque do ticket
         * aberto simplesmente NUNCA aparecia — a lista ficava sem dizer qual
         * conversa está na direita.
         *
         * O id numérico continua aceito porque links antigos (e o mobile)
         * ainda podem chegar por ele.
         */
        selected={
          !!ticketId &&
          (ticketId === ticket.uuid || Number(ticketId) === ticket.id)
        }
        className={clsx(classes.ticket, {
          [classes.pendingTicket]: ticket.status === "pending",
        })}
      >
        {/*
          * O selo do atendente vai SOBRE o avatar do contato, e não numa
          * coluna própria: a fila é uma lista densa e uma coluna a mais
          * roubaria largura do nome e da última mensagem, que é o que se lê.
          * Sobreposto, dá para varrer a coluna e ver de quem é cada
          * atendimento sem ler nome nenhum.
          *
          * Lê `ticket.user` direto, e não o estado `ticketUser`: aquele é
          * preenchido num efeito com dependências `[]` e não acompanha o
          * ticket que muda por socket.
          */}
        <Badge
          className={classes.seloWrapper}
          overlap="circle"
          anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
          badgeContent={
            ticket.user ? (
              <UserAvatar
                user={ticket.user}
                size={20}
                tooltip={`${i18n.t("messagesList.header.assignedTo")} ${ticket.user.name}`}
                className={classes.seloDoAtendente}
              />
            ) : null
          }
        >
          <Avatar
            className={classes.avatar}
            src={ticket?.contact?.profilePicUrl}
            alt=""
          />
        </Badge>

        <div className={classes.corpo}>
          <div className={classes.linhaTopo}>
            <Typography noWrap component="span" variant="body2" className={classes.nome}>
              {/*
                O estado da janela de 24h, ANTES do nome.

                Ele vem primeiro porque é o que decide se dá para responder:
                varrendo a lista de cima a baixo, é a informação que faz alguém
                abrir uma conversa em vez de outra. Sem ele era preciso entrar
                no atendimento para descobrir.
              */}
              <JanelaDaConversaDot ticket={ticket} semSocket />
              {/* Por onde o cliente escreveu. Desde que o Instagram convive com
                  o WhatsApp na mesma lista, o nome sozinho não diz — e a
                  etiqueta com o nome da conexão fica na faixa, longe do nome. */}
              <IconeDoCanal canal={ticket.whatsapp?.channel} />
              <span
                style={{
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {/* Encadeamento opcional de propósito: um ticket chegando por
                    socket sem a associação `contact` derrubava a lista inteira
                    com "Cannot read property 'name' of undefined" — a tela
                    ficava preta. A origem foi corrigida no backend, mas uma
                    linha de lista não deve quebrar a tela por dado faltando. */}
                {ticket.contact?.name || "Contato sem nome"}
              </span>
              {profile === "admin" && (
                <Tooltip title={i18n.t("ticketsListItem.tooltip.peek")}>
                  <VisibilityIcon
                    onClick={(e) => {
                      e.stopPropagation();
                      setOpenTicketMessageDialog(true);
                    }}
                    fontSize="small"
                    style={{ color: blue[700], cursor: "pointer", flexShrink: 0 }}
                  />
                </Tooltip>
              )}
              {renderTicketInfo()}
            </Typography>

            <span className={classes.ladoDireito}>
              {ticket.lastMessage && (
                <span className={classes.hora}>
                  {(() => {
                    // Com a mensagem achada pela busca, a hora é a DELA.
                    const quando = parseISO(
                      (termoDaBusca?.trim() &&
                        ticket.mensagemAchada?.createdAt) ||
                        ticket.updatedAt
                    );
                    return isSameDay(quando, new Date())
                      ? format(quando, "HH:mm")
                      : format(quando, "dd/MM/yyyy");
                  })()}
                </span>
              )}
              {ticket.unreadMessages > 0 && (
                <Tooltip title="Marcar como lida">
                  <DoneAllIcon
                    aria-label="Marcar como lida"
                    onClick={async (e) => {
                      // O card inteiro abre a conversa: sem isto, marcar
                      // como lida abriria junto (e abrir já zera, salvo com
                      // "só o vendedor marca como lida" ligado).
                      e.stopPropagation();
                      try {
                        await api.post(`/tickets/${ticket.id}/read`);
                      } catch (err) {
                        toastError(err);
                      }
                    }}
                    fontSize="small"
                    style={{ color: grey[500], cursor: "pointer", marginLeft: 4 }}
                  />
                </Tooltip>
              )}
              {ticket.unreadMessages > 0 && (
                <Badge
                  className={classes.naoLidas}
                  badgeContent={ticket.unreadMessages}
                />
              )}
            </span>
          </div>

          <div className={classes.ultimaMensagem}>
            {/*
              Contato compartilhado vira uma frase ("Contato: Fulano"). O
              `lastMessage` guarda o payload da Cloud API inteiro, e sem isto o
              card mostrava o JSON cru como prévia da conversa — medido em
              2026-08-28: 17 cards em 5 empresas.
            */}
            {/*
              Achado pela busca numa mensagem: mostra O TRECHO dela, com as
              palavras em destaque — é por ele que se reconhece o resultado,
              como na busca do WhatsApp.
            */}
            {ticket.mensagemAchada && termoDaBusca?.trim() ? (
              <span title={ticket.mensagemAchada.trecho}>
                {ticket.mensagemAchada.fromMe ? "Você: " : ""}
                {destacarPalavras(ticket.mensagemAchada.trecho, termoDaBusca)}
              </span>
            ) : ticket.lastMessage?.includes("data:image/png;base64") ? (
              <MarkdownWrapper>Localização</MarkdownWrapper>
            ) : (
              <MarkdownWrapper>
                {resumoDeContatos(
                  lerContatosCompartilhados(ticket.lastMessage)
                ) ||
                  previaDaLocalizacao(ticket.lastMessage) ||
                  ticket.lastMessage}
              </MarkdownWrapper>
            )}
          </div>

          <div className={classes.linhasDeBaixo}>
          <div className={classes.faixa}>
            {/*
              * "Participando" (2026-12-04): o atendimento é de outra pessoa e
              * este usuário foi chamado para ele (o técnico). É o que separa,
              * na Equipe, a conversa para a qual ele foi chamado das dele.
              */}
            {ticket.participando && (
              <Tooltip title={`Você participa deste atendimento${ticket.user?.name ? ` · quem atende: ${ticket.user.name}` : ""}`}>
                <span>
                  <Tag color="#0E7490" style={{ gap: 4 }}>
                    <GroupAddOutlinedIcon style={{ fontSize: 12 }} />
                    Participando
                  </Tag>
                </span>
              </Tooltip>
            )}
            {/*
              * A O.S. em andamento do cliente, ANTES das outras etiquetas: é o
              * que faz um lead "com O.S." ser reconhecível varrendo a lista,
              * sem abrir a gaveta do contato. O número e a situação vêm do
              * servidor (`ListTicketsService`), na cor que a tela de O.S. já
              * usa para aquele status — mesma cor, mesma coisa. Equipamento e
              * "+N em andamento" ficam na dica: o card tem uma linha.
              */}
            {ticket.serviceOrder && (
              <Tooltip
                title={
                  [
                    descricaoDoEquipamento(ticket.serviceOrder),
                    ticket.serviceOrder.emAndamento > 1
                      ? `+${ticket.serviceOrder.emAndamento - 1} em andamento`
                      : "",
                  ]
                    .filter(Boolean)
                    .join(" · ") || "Ordem de serviço em andamento"
                }
              >
                <span>
                  <Tag
                    color={corDaOs(ticket.serviceOrder)}
                    style={{ gap: 4 }}
                  >
                    <DescriptionOutlinedIcon style={{ fontSize: 12 }} />
                    O.S. {formatOrderNumber(ticket.serviceOrder.number)} ·{" "}
                    {rotuloDaOs(ticket.serviceOrder)}
                  </Tag>
                </span>
              </Tooltip>
            )}
            {ticket?.whatsapp?.name && (
              // Cor por conexão (helpers/corDaConexao): dois números da mesma
              // empresa não podem ter a mesma etiqueta.
              <Tag color={corDaConexao(ticket.whatsapp.id ?? ticket.whatsappId)}>{ticket.whatsapp.name}</Tag>
            )}
            {/*
              * Saíram daqui a etiqueta com o NOME do atendente e a da FILA
              * (2026-08-19, decisão do Fabio).
              *
              * O nome era repetição: o selo sobre o avatar do contato já diz
              * de quem é o atendimento, com a foto ou as iniciais, e sem
              * gastar uma linha da faixa.
              *
              * A da fila não dizia nada. Medido na produção no mesmo dia:
              * dos 2.209 atendimentos em aberto ou aguardando, **2.209 estão
              * sem fila** — a etiqueta escrevia "Sem fila" em 100% dos cards.
              * A faixa colorida da borda esquerda saiu pelo mesmo motivo, e
              * de quebra o marcador roxo do item selecionado deixou de
              * disputar aqueles 5px com um cinza fixo.
              *
              * A fila continua no cabeçalho da conversa e no filtro da lista,
              * que é onde ela é procurada de propósito.
              */}
            {tag?.map((t) => (
              <ContactTag tag={t} key={`ticket-contact-tag-${ticket.id}-${t.id}`} />
            ))}
          </div>

          {!ticket.isGroup && (
            <div className={clsx(classes.faixa, classes.faixaDeAcoes)}>
              {ticket.status === "pending" && (
                <ButtonWithSpinner
                  // Verde: o atendente acha "aceitar" pela cor antes de ler.
                  variant="contained"
                  className={clsx(classes.actionButton, classes.acceptButton)}
                  size="small"
                  loading={loading}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleAcepptTicket(ticket.id);
                  }}
                >
                  {i18n.t("ticketsList.buttons.accept")}
                </ButtonWithSpinner>
              )}
              {ticket.status !== "closed" && (
                <ButtonWithSpinner
                  // Vermelho: finalizar encerra o atendimento.
                  variant="contained"
                  className={clsx(classes.actionButton, classes.closeButton)}
                  size="small"
                  loading={loading}
                  onClick={(e) => {
                    e.stopPropagation();
                    setCloseModalOpen(true);
                  }}
                >
                  {i18n.t("ticketsList.buttons.closed")}
                </ButtonWithSpinner>
              )}
              {ticket.status === "closed" && (
                <ButtonWithSpinner
                  // Verde como "aceitar": reabrir devolve o ticket ao
                  // atendimento. Era vermelho, mas só por cópia do botão de
                  // fechar — reabrir não encerra nada.
                  variant="contained"
                  className={clsx(classes.actionButton, classes.acceptButton)}
                  size="small"
                  loading={loading}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleReopenTicket(ticket.id);
                  }}
                >
                  {i18n.t("ticketsList.buttons.reopen")}
                </ButtonWithSpinner>
              )}
            </div>
          )}
          </div>
        </div>
      </ListItem>

      <Divider variant="inset" component="li" />
    </React.Fragment>
  );
};

export default TicketListItemCustom;