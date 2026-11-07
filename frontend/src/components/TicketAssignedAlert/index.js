import React, { useContext, useEffect, useRef, useState } from "react";
import { useHistory } from "react-router-dom";
import useSound from "use-sound";

import Button from "@material-ui/core/Button";
import IconButton from "@material-ui/core/IconButton";
import Snackbar from "@material-ui/core/Snackbar";
import SnackbarContent from "@material-ui/core/SnackbarContent";
import Dialog from "@material-ui/core/Dialog";
import DialogActions from "@material-ui/core/DialogActions";
import DialogContent from "@material-ui/core/DialogContent";
import Typography from "@material-ui/core/Typography";
import { makeStyles } from "@material-ui/core/styles";

import CloseOutlinedIcon from "@material-ui/icons/CloseOutlined";
import PersonAddOutlinedIcon from "@material-ui/icons/PersonAddOutlined";
import HeadsetMicOutlinedIcon from "@material-ui/icons/HeadsetMicOutlined";
import ViewColumnOutlinedIcon from "@material-ui/icons/ViewColumnOutlined";
import AssignmentTurnedInOutlinedIcon from "@material-ui/icons/AssignmentTurnedInOutlined";
import LinkOffOutlinedIcon from "@material-ui/icons/LinkOffOutlined";

import { prazoCurto } from "../../helpers/tarefas";

import alertSound from "../../assets/sound.mp3";
import { AuthContext } from "../../context/Auth/AuthContext";
import { SocketContext } from "../../context/Socket/SocketContext";

/**
 * A faixa de aviso — hoje são QUATRO, numa fila só.
 *
 * | evento | tipo | quem recebe |
 * |---|---|---|
 * | `ticketAssigned` | `atribuicao` | quem RECEBEU o atendimento |
 * | `ticketSupport` | `suporte` | a empresa inteira |
 * | `ticketNotice` | `coluna` | quem a automação do Kanban escolheu |
 * | `taskDue` | `tarefa` | o responsável pela tarefa, na hora marcada |
 *
 * Os dois primeiros o backend emite para salas restritas (`user-<id>` e o
 * canal da empresa); o terceiro vai só para a sala de cada destinatário
 * escolhido — filtrar na tela entregaria o nome do contato ao navegador de
 * quem não é destinatário.
 *
 * ## Faixa por padrão, diálogo quando a automação pede
 *
 * Quem recebe um atendimento quase sempre está no meio de outra conversa. Um
 * modal no centro obriga a fechar antes de terminar a frase que estava
 * digitando, e dois seguidos empilhariam um sobre o outro. A faixa avisa,
 * oferece o atalho e sai sozinha — e quem estiver com a aba em segundo plano
 * recebe a notificação do sistema, que é onde a pessoa de fato está olhando.
 *
 * Desde 2026-09-25 a ação "Avisar no painel" do Kanban pode pedir o contrário
 * (`central: true`): o aviso vira um diálogo no meio da tela que **exige ser
 * fechado**. Decisão do Fabio, para o card que estoura o prazo numa coluna —
 * um SLA vencido não pode depender de a pessoa estar olhando o canto da tela
 * naqueles 12 segundos. O padrão continua sendo a faixa, e quem escolhe é
 * quem configura a ação.
 *
 * A FILA é a mesma nos dois formatos: dois diálogos empilhados são o defeito
 * que ela existe para evitar, e ele fica pior no centro da tela.
 */
const TEMPO_NA_TELA = 12000;

/**
 * O título do aviso, numa implementação só.
 *
 * Ele é escrito em DOIS lugares — a faixa e a notificação do sistema — e com
 * três tipos os dois ternários encadeados divergiriam no primeiro tipo novo:
 * a faixa diria uma coisa e a notificação do sistema outra, para o mesmo
 * acontecimento.
 */
const tituloDoAviso = (aviso) => {
  if (aviso?.tipo === "conexao") {
    return `Conexão desconectada: ${aviso.connectionName || "Instagram"}`;
  }

  // O lembrete diário: título fixo, e o texto configurado pela empresa entra
  // como linha de apoio (ver `linhaDoContato`).
  if (aviso?.tipo === "lembreteKanban") return "Atualize o Kanban";

  if (aviso?.tipo === "suporte") return "Atendimento aguardando no Suporte";

  // A tarefa: o título é o que a pessoa escreveu ("Ligar para a Maria"), e
  // a linha de baixo diz para quando era.
  if (aviso?.tipo === "tarefa") return aviso.title || "Tarefa";

  if (aviso?.tipo === "coluna") {
    // O texto da automação vence o padrão: quem o escreveu quis instruir
    // ("Cliente de varejo, responder em 5 min"), não repetir o nome da coluna.
    if (aviso.mensagem) return aviso.mensagem;

    /*
     * Veio do gatilho de TEMPO: o que importa é o prazo estourado, não que o
     * card entrou — ele entrou há horas. O `prazo` só existe nesse caminho,
     * e é o servidor quem o escreve por extenso ("2 horas"), porque é ele que
     * sabe qual prazo venceu.
     */
    if (aviso.prazo) {
      return aviso.coluna
        ? `Card há ${aviso.prazo} em ${aviso.coluna}`
        : `Card parado há ${aviso.prazo}`;
    }

    return aviso.coluna
      ? `Card entrou em ${aviso.coluna}`
      : "Aviso de atendimento";
  }

  return "Atendimento atribuído a você";
};

/** Chave estável de um aviso: cada tipo se identifica por coisa diferente. */
const chaveDoAviso = (aviso) => {
  if (aviso.tipo === "conexao") return `conexao-${aviso.whatsappId}`;
  if (aviso.tipo === "tarefa") return `tarefa-${aviso.taskId}`;
  // O lembrete é um por empresa por dia; chave fixa faz dois emits do mesmo
  // disparo colapsarem num aviso só.
  if (aviso.tipo === "lembreteKanban") return "lembreteKanban";
  return `${aviso.tipo}-${aviso.ticketId}`;
};

const IconeDoAviso = ({ tipo, className }) => {
  if (tipo === "conexao") {
    return <LinkOffOutlinedIcon className={className} fontSize="small" />;
  }
  if (tipo === "tarefa") {
    return (
      <AssignmentTurnedInOutlinedIcon className={className} fontSize="small" />
    );
  }
  if (tipo === "suporte") {
    return <HeadsetMicOutlinedIcon className={className} fontSize="small" />;
  }
  if (tipo === "coluna" || tipo === "lembreteKanban") {
    return <ViewColumnOutlinedIcon className={className} fontSize="small" />;
  }
  return <PersonAddOutlinedIcon className={className} fontSize="small" />;
};

const useStyles = makeStyles((theme) => ({
  /*
   * Canto superior direito, logo ABAIXO da barra.
   *
   * O `z-index` do Snackbar (1400) é maior que o da AppBar, então no topo puro
   * ele cobriria os ícones do canto — notificações, chat e o menu do perfil —
   * por 12 segundos. A barra usa `Toolbar variant="dense"` (48px), e os 8px de
   * folga são a margem que o próprio MUI já usa nas bordas.
   */
  posicao: {
    top: 56,
  },
  conteudo: {
    backgroundColor: theme.palette.superficie,
    color: theme.palette.tinta,
    border: `1px solid ${theme.palette.bordaForte}`,
    borderLeft: `3px solid ${theme.palette.primary.main}`,
    boxShadow: "0 6px 24px rgba(0,0,0,0.18)",
    alignItems: "flex-start",
  },
  mensagem: {
    display: "flex",
    gap: theme.spacing(1.5),
    alignItems: "flex-start",
    padding: 0,
  },
  icone: {
    color: theme.palette.primary.main,
    marginTop: 2,
  },
  titulo: {
    fontWeight: 700,
    fontSize: "0.875rem",
    lineHeight: 1.3,
  },
  contato: {
    fontSize: "0.875rem",
    lineHeight: 1.4,
    marginTop: 2,
  },
  origem: {
    fontSize: "0.75rem",
    lineHeight: 1.4,
    color: theme.palette.tintaSuave,
    marginTop: 2,
  },
  acoes: {
    paddingLeft: theme.spacing(1),
  },
  /*
   * O diálogo central. A borda de cima no acento faz o mesmo papel da borda
   * esquerda da faixa: dizer de longe que aquilo é um aviso, e não um
   * formulário — a mesma linguagem do card de Login e do resto do sistema.
   */
  dialogo: {
    borderTop: `4px solid ${theme.palette.primary.main}`,
    minWidth: 320,
    maxWidth: 420,
  },
  dialogoConteudo: {
    display: "flex",
    gap: theme.spacing(2),
    alignItems: "flex-start",
    paddingTop: theme.spacing(3),
    paddingBottom: theme.spacing(1),
  },
  dialogoIcone: {
    color: theme.palette.primary.main,
    marginTop: 2,
  },
  dialogoTitulo: {
    fontWeight: 700,
    fontSize: "1rem",
    lineHeight: 1.3,
  },
}));

const TicketAssignedAlert = ({ volume }) => {
  const classes = useStyles();
  const history = useHistory();
  const { user } = useContext(AuthContext);
  const socketManager = useContext(SocketContext);

  // Fila, e não um aviso só: dois atendimentos podem cair na mesma pessoa em
  // segundos, e sobrescrever faria o primeiro sumir sem ninguém ter visto.
  const [fila, setFila] = useState([]);
  const atual = fila[0];

  const [play] = useSound(alertSound, { volume: Number(volume) || 1 });
  const somRef = useRef();
  somRef.current = play;

  // O id sai para uma variável ANTES do array de dependências: `user?.id` ali
  // não é checável estaticamente e o lint avisa. Mesma armadilha já anotada no
  // KanbanChatDrawer, na Agenda e no botão Aceitar.
  const usuarioAtual = user?.id;

  useEffect(() => {
    if ("Notification" in window && Notification.permission === "default") {
      Notification.requestPermission();
    }
  }, []);

  useEffect(() => {
    const companyId = localStorage.getItem("companyId");
    const socket = socketManager.getSocket(companyId);
    if (!socket) return undefined;

    /*
     * Um enfileirador para os DOIS avisos.
     *
     * Dois componentes, cada um com a propria faixa, empilhariam duas caixas
     * na mesma tela — e a segunda taparia a primeira. Com uma fila so, o
     * segundo aviso espera o primeiro ser fechado, que e o comportamento que
     * a fila ja existia para dar.
     */
    const enfileirar = (tipo) => (data) => {
      // A tarefa pode ser solta (sem atendimento); os outros três avisos são
      // sempre de um ticket.
      if (tipo === "conexao") {
        if (!data?.whatsappId) return;
      } else if (
        tipo !== "tarefa" &&
        tipo !== "lembreteKanban" &&
        !data?.ticketId
      )
        return;
      if (tipo === "tarefa" && !data?.taskId) return;

      /*
       * Ninguem e avisado do clique que acabou de dar.
       *
       * A regra vale para QUALQUER aviso que diga quem moveu o card, e nao
       * so para o de Suporte: o de coluna vai para uma lista escolhida, e
       * quem arrastou pode estar nessa lista. Onde o backend nao sabe quem
       * moveu — a API externa que o agente de IA chama, as automacoes por
       * tempo — `movedBy` chega nulo e nao ha o que filtrar.
       */
      if (data.movedBy && Number(data.movedBy) === Number(usuarioAtual)) {
        return;
      }

      const aviso = { ...data, tipo };
      const mesmoAviso = (a) =>
        a.tipo === tipo &&
        chaveDoAviso(a) === chaveDoAviso(aviso);
      setFila((anterior) =>
        anterior.some(mesmoAviso) ? anterior : [...anterior, aviso]
      );

      try {
        somRef.current();
      } catch (e) {
        /* som é cortesia: navegador que bloqueia autoplay não pode derrubar o aviso */
      }

      /*
       * A notificação do sistema só sai com a aba em segundo plano. Com a aba
       * visível a faixa já está na frente da pessoa, e disparar as duas
       * transformaria uma atribuição em dois avisos para a mesma coisa.
       */
      if (
        document.visibilityState !== "visible" &&
        "Notification" in window &&
        Notification.permission === "granted"
      ) {
        // `notificacao`, e nao `aviso`: o nome de fora e o objeto do aviso,
        // e sombrea-lo aqui escondia justamente o que o titulo precisa ler.
        const notificacao = new Notification(tituloDoAviso(aviso), {
          body:
            tipo === "conexao"
              ? data.motivo || "Reconecte em Conexões."
              : tipo === "tarefa"
              ? [prazoCurto(data.dueAt), data.contactName]
                  .filter(Boolean)
                  .join(" · ") || "Tarefa"
              : tipo === "lembreteKanban"
              ? data.mensagem || "O Kanban precisa ser atualizado."
              : data.contactName || "Novo atendimento",
          tag:
            tipo === "conexao"
              ? `conexao-${data.whatsappId}`
              : tipo === "tarefa"
              ? `task-${data.taskId}`
              : tipo === "lembreteKanban"
              ? "lembrete-kanban"
              : `ticket-${tipo}-${data.ticketId}`,
          renotify: true,
        });
        notificacao.onclick = () => {
          window.focus();
          if (data.uuid) history.push(`/tickets/${data.uuid}`);
          else if (tipo === "conexao") history.push("/connections");
          else if (tipo === "tarefa") history.push("/todolist");
          else if (tipo === "lembreteKanban") history.push("/kanban");
          notificacao.close();
        };
      }
    };

    const aoAtribuir = enfileirar("atribuicao");
    const aoSuporte = enfileirar("suporte");
    const aoAvisar = enfileirar("coluna");
    const aoVencerTarefa = enfileirar("tarefa");
    const aoCairConexao = enfileirar("conexao");
    const aoLembrarKanban = enfileirar("lembreteKanban");

    socket.on(`company-${companyId}-ticketAssigned`, aoAtribuir);
    socket.on(`company-${companyId}-ticketSupport`, aoSuporte);
    socket.on(`company-${companyId}-ticketNotice`, aoAvisar);
    socket.on(`company-${companyId}-taskDue`, aoVencerTarefa);
    socket.on(`company-${companyId}-connectionDown`, aoCairConexao);
    socket.on(`company-${companyId}-kanbanReminder`, aoLembrarKanban);

    return () => {
      socket.off(`company-${companyId}-ticketAssigned`, aoAtribuir);
      socket.off(`company-${companyId}-ticketSupport`, aoSuporte);
      socket.off(`company-${companyId}-ticketNotice`, aoAvisar);
      socket.off(`company-${companyId}-taskDue`, aoVencerTarefa);
      socket.off(`company-${companyId}-connectionDown`, aoCairConexao);
      socket.off(`company-${companyId}-kanbanReminder`, aoLembrarKanban);
    };
    // `history` é estável no react-router v5; entra na lista só para o lint.
  }, [socketManager, usuarioAtual, history]);

  const fechar = () => setFila((anterior) => anterior.slice(1));

  const abrir = () => {
    if (atual?.uuid) history.push(`/tickets/${atual.uuid}`);
    else if (atual?.tipo === "conexao") history.push("/connections");
    else if (atual?.tipo === "tarefa") history.push("/todolist");
    else if (atual?.tipo === "lembreteKanban") history.push("/kanban");
    fechar();
  };

  if (!atual) return null;

  const linhaDoContato =
    atual.tipo === "conexao"
      ? atual.motivo || "Reconecte em Conexões."
      : atual.tipo === "tarefa"
      ? [
          atual.dueAt ? `Para ${prazoCurto(atual.dueAt)}` : null,
          atual.contactName,
        ]
          .filter(Boolean)
          .join(" · ")
      : atual.tipo === "lembreteKanban"
      ? atual.mensagem || ""
      : [atual.contactName, atual.connectionName].filter(Boolean).join(" · ");

  /*
   * O diálogo do meio da tela.
   *
   * `disableBackdropClick` e `disableEscapeKeyDown` são o "exige fechar" que
   * foi pedido: sem eles, o Esc e o clique fora — os dois reflexos de quem
   * está digitando — fariam o alerta sumir sem ser lido, que é justamente o
   * que a faixa já fazia sozinha em 12 segundos.
   *
   * Não há `autoHideDuration`: ele fica até alguém decidir.
   */
  if (atual.central) {
    return (
      <Dialog
        open
        onClose={fechar}
        disableBackdropClick
        disableEscapeKeyDown
        classes={{ paper: classes.dialogo }}
        aria-labelledby="titulo-do-alerta"
        key={`${atual.tipo}-${atual.ticketId}`}
      >
        <DialogContent className={classes.dialogoConteudo}>
          <IconeDoAviso tipo={atual.tipo} className={classes.dialogoIcone} />
          <div>
            <Typography id="titulo-do-alerta" className={classes.dialogoTitulo}>
              {tituloDoAviso(atual)}
            </Typography>
            {linhaDoContato && (
              <Typography className={classes.contato}>
                {linhaDoContato}
              </Typography>
            )}
            {/*
              Com o texto próprio da automação o título vira a instrução, e
              a coluna e o prazo se perderiam — aqui eles voltam como linha
              de apoio. É a resposta para "parado onde, e há quanto tempo?".
            */}
            {atual.mensagem && (atual.coluna || atual.prazo) && (
              <Typography className={classes.origem}>
                {[atual.coluna, atual.prazo && `há ${atual.prazo}`]
                  .filter(Boolean)
                  .join(" · ")}
              </Typography>
            )}
            {atual.automacao && (
              <Typography className={classes.origem}>
                {`pela automação "${atual.automacao}"`}
              </Typography>
            )}
          </div>
        </DialogContent>
        <DialogActions>
          <Button onClick={fechar} color="default">
            Depois
          </Button>
          <Button onClick={abrir} color="primary" variant="contained">
            {atual.tipo === "lembreteKanban"
              ? "Ir para o Kanban"
              : "Abrir conversa"}
          </Button>
        </DialogActions>
      </Dialog>
    );
  }

  return (
    <Snackbar
      open
      anchorOrigin={{ vertical: "top", horizontal: "right" }}
      className={classes.posicao}
      autoHideDuration={TEMPO_NA_TELA}
      onClose={(evento, motivo) => {
        // Clique fora não fecha: a pessoa perderia o aviso ao voltar a digitar.
        if (motivo === "clickaway") return;
        fechar();
      }}
      key={chaveDoAviso(atual)}
    >
      <SnackbarContent
        className={classes.conteudo}
        message={
          <div className={classes.mensagem}>
            <IconeDoAviso tipo={atual.tipo} className={classes.icone} />
            <div>
              <Typography className={classes.titulo}>
                {tituloDoAviso(atual)}
              </Typography>
              {linhaDoContato && (
                <Typography className={classes.contato}>
                  {linhaDoContato}
                </Typography>
              )}
              {atual.automacao && (
                <Typography className={classes.origem}>
                  {`pela automação "${atual.automacao}"`}
                </Typography>
              )}
              {atual.tipo === "tarefa" && atual.description && (
                <Typography className={classes.origem}>
                  {atual.description.length > 120
                    ? `${atual.description.slice(0, 120)}…`
                    : atual.description}
                </Typography>
              )}
            </div>
          </div>
        }
        action={
          <div className={classes.acoes}>
            <Button color="primary" size="small" onClick={abrir}>
              {atual.tipo === "conexao"
                ? "Abrir Conexões"
                : atual.tipo === "tarefa" && !atual.uuid
                ? "Ver tarefas"
                : "Abrir conversa"}
            </Button>
            <IconButton
              size="small"
              onClick={fechar}
              aria-label="Fechar aviso"
              color="inherit"
            >
              <CloseOutlinedIcon fontSize="small" />
            </IconButton>
          </div>
        }
      />
    </Snackbar>
  );
};

export default TicketAssignedAlert;
