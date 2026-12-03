import React from "react";
import PhoneOutlined from "@material-ui/icons/PhoneOutlined";
import { makeStyles } from "@material-ui/core/styles";
import { Tooltip } from "@material-ui/core";
import { format, parseISO } from "date-fns";

import CheckCircleOutlineOutlined from "@material-ui/icons/CheckCircleOutlineOutlined";
import ReplayOutlined from "@material-ui/icons/ReplayOutlined";
import SwapHorizOutlined from "@material-ui/icons/SwapHorizOutlined";
import DoneAllOutlined from "@material-ui/icons/DoneAllOutlined";
import ViewColumnOutlined from "@material-ui/icons/ViewColumnOutlined";
import SmartphoneOutlined from "@material-ui/icons/SmartphoneOutlined";
import AndroidOutlined from "@material-ui/icons/AndroidOutlined";
import PhoneForwardedOutlined from "@material-ui/icons/PhoneForwardedOutlined";
import CallEndOutlined from "@material-ui/icons/CallEndOutlined";
import ReceiptOutlined from "@material-ui/icons/ReceiptOutlined";
import HowToRegOutlined from "@material-ui/icons/HowToRegOutlined";
import EventBusyOutlined from "@material-ui/icons/EventBusyOutlined";
import PersonAddOutlined from "@material-ui/icons/PersonAddOutlined";
import PersonAddDisabledOutlined from "@material-ui/icons/PersonAddDisabledOutlined";
import DetalheDaLigacao from "./DetalheDaLigacao";
import { AUTORIA, autoriaDoEvento } from "../../helpers/autoriaDoEvento";

const useStyles = makeStyles((theme) => ({
  // Centralizado e discreto: é o que separa "o que aconteceu com o
  // atendimento" de "o que alguém disse". Um marcador com peso de balão
  // competiria com a conversa, que é o conteúdo.
  marcador: {
    alignSelf: "center",
    display: "flex",
    alignItems: "center",
    gap: 6,
    maxWidth: "80%",
    margin: "6px 10px",
    padding: "4px 12px",
    borderRadius: 16,
    backgroundColor: theme.palette.superficie2,
    border: `1px solid ${theme.palette.bordaSuave}`,
    color: theme.palette.tintaSuave,
    fontSize: 12,
    lineHeight: 1.4,
    textAlign: "center",
  },

  icone: {
    fontSize: 15,
    flexShrink: 0,
  },

  hora: {
    color: theme.palette.tintaFraca,
    fontSize: 11,
    flexShrink: 0,
  },

  nome: {
    fontWeight: 600,
    color: theme.palette.tinta,
  },

  // Quem fez: atendente, automação, API... Discreto, ao lado da hora — o
  // ícone da esquerda continua dizendo O QUE aconteceu.
  autoria: {
    fontSize: 14,
    flexShrink: 0,
    color: theme.palette.tintaFraca,
  },
  autoriaAutomacao: {
    color: theme.palette.primary.main,
  },
}));

/*
 * De onde veio a ação, quando não foi uma pessoa no painel. O vocabulário é o
 * mesmo do selo de autoria da mensagem (`MessageAuthorBadge`) — duas escalas
 * para a mesma coisa se contradiriam, e o atendente veria a conversa dizer
 * "pelo celular" num balão e outra coisa no marcador logo acima.
 */
const ICONE_DA_ORIGEM = {
  phone: SmartphoneOutlined,
  ai: AndroidOutlined,
};

const ICONES = {
  accepted: CheckCircleOutlineOutlined,
  returned: ReplayOutlined,
  transferred: SwapHorizOutlined,
  closed: DoneAllOutlined,
  column_changed: ViewColumnOutlined,
  call_requested: PhoneOutlined,
  call_placed: PhoneForwardedOutlined,
  call_ended: CallEndOutlined,
  quote_decision: ReceiptOutlined,
  attendance_confirmed: HowToRegOutlined,
  attendance_missed: EventBusyOutlined,
  participant_added: PersonAddOutlined,
  participant_removed: PersonAddDisabledOutlined,
};

/**
 * Quem fez. O autor está em duas fontes de propósito: `user.name` é o nome de
 * AGORA (corrige quem trocou o sobrenome no cadastro) e o payload guarda a
 * fotografia do dia. A fotografia é o fallback — ela sobrevive ao usuário
 * apagado, quando a FK vira nulo.
 */
const autor = (evento, campoNoPayload) =>
  evento.user?.name || evento.payload?.[campoNoPayload] || null;

/** Um pedaço da frase: `t` é texto comum, `n` é nome próprio (vai em destaque). */
const t = (texto) => ({ t: texto });
const n = (nome) => ({ n: nome });

/**
 * A frase de cada acontecimento, como pedaços.
 *
 * Pedaço com TIPO, e não destaque por posição: o nome tanto abre a frase
 * ("Ana aceitou") quanto aparece no meio ("Transferido de Ana para Bruno"), e
 * uma regra posicional destacaria a palavra errada em metade dos casos.
 *
 * Devolve `null` para tipo desconhecido — um CRM mais novo que o painel pode
 * gravar um evento que esta tela ainda não sabe escrever, e um chip vazio no
 * meio da conversa se lê como defeito.
 */
export const frase = (evento) => {
  const p = evento.payload || {};

  switch (evento.type) {
    case "accepted": {
      const nome = autor(evento, "userName");

      /*
       * A ORIGEM vem antes do nome quando não houve pessoa nenhuma.
       *
       * A automação do Kanban ("Vincular Responsável") abre o atendimento
       * em nome de quem recebeu — e aí `ticket.user` é essa pessoa. Sem
       * esta condição, a conversa escreveria "Karine aceitou o
       * atendimento" num aceite em que a Karine não fez nada: ela foi
       * escalada. Quem clicou tem `via` nulo e continua sendo creditado.
       */
      // "Devolver ao agente" pelo gatilho "Cliente sem resposta da equipe"
      // (2026-10-30): o cliente esperou e o agente assumiu.
      if (p.motivo === "cliente_sem_resposta") {
        return nome
          ? [
              t("Cliente sem resposta da equipe — o agente assumiu (estava com "),
              n(nome),
              t(")"),
            ]
          : [t("Cliente sem resposta da equipe — o agente assumiu")];
      }

      if (p.via === "system") {
        return nome
          ? [t("Atendimento atribuído automaticamente a "), n(nome)]
          : [t("Atendimento aceito automaticamente")];
      }

      if (nome) return [n(nome), t(" aceitou o atendimento")];

      /*
       * Sem nome e SEM origem seria um aceite anônimo que ninguém explica
       * depois. Quem responde pelo celular abre o atendimento sem passar pelo
       * painel, e o eco da Coexistência não traz identidade — o que se sabe é
       * o meio, e é o que a linha escreve.
       */
      if (p.via === "phone") return [t("Atendimento aceito pelo celular")];
      return [t("Atendimento aceito")];
    }

    case "returned": {
      const nome = autor(evento, "previousUserName");

      /*
       * A ORIGEM vem antes do nome, pelo mesmo motivo do aceite acima.
       *
       * O job que despausa o agente devolve o atendimento sem ninguém clicar
       * em nada, e o payload guarda quem ESTAVA com ele. Sem esta condição a
       * conversa diria "Fulano devolveu o atendimento para a fila" num momento
       * em que o Fulano não fez nada — creditaria a ação a quem a sofreu.
       */
      if (p.via === "system") {
        return nome
          ? [
              t("Devolvido para a fila por inatividade — estava com "),
              n(nome),
            ]
          : [t("Devolvido para a fila por inatividade")];
      }

      return nome
        ? [n(nome), t(" devolveu o atendimento para a fila")]
        : [t("Atendimento devolvido para a fila")];
    }

    case "transferred": {
      // Sem origem não houve transferência e sim atribuição: o atendimento não
      // era de ninguém. Escrever "transferido de  para Ana" deixaria um buraco
      // no meio da frase.
      if (!p.fromUserName) {
        return p.toUserName
          ? [t("Atendimento atribuído a "), n(p.toUserName)]
          : [t("Atendimento atribuído")];
      }
      return [
        t("Transferido de "),
        n(p.fromUserName),
        t(" para "),
        p.toUserName ? n(p.toUserName) : t("outro atendente"),
      ];
    }

    case "closed": {
      const nome = autor(evento, "userName");
      let base;
      if (nome) {
        base = [n(nome), t(" finalizou o atendimento")];
      } else if (p.via === "ai") {
        base = [t("O agente de IA finalizou o atendimento")];
      } else if (p.via === "system") {
        base = [t("Atendimento encerrado automaticamente")];
      } else {
        base = [t("Atendimento finalizado")];
      }
      return p.closeReason ? [...base, t(" — "), n(p.closeReason)] : base;
    }

    case "column_changed": {
      if (!p.toTagName) {
        return p.fromTagName
          ? [t("Retirado da etapa "), n(p.fromTagName)]
          : [t("Retirado do funil")];
      }
      if (!p.fromTagName) {
        return [t("Movido para a etapa "), n(p.toTagName)];
      }
      return [
        t("Movido de "),
        n(p.fromTagName),
        t(" para "),
        n(p.toTagName),
      ];
    }

    case "call_requested": {
      const nome = autor(evento, "userName");
      return nome
        ? [n(nome), t(" pediu para ligar (número enviado ao celular)")]
        : [t("Número enviado ao celular para ligar")];
    }

    case "call_placed": {
      const nome = autor(evento, "userName");
      return nome
        ? [n(nome), t(" ligou para o cliente pelo CRM")]
        : [t("Ligação feita pelo CRM")];
    }

    case "call_ended":
      return evento.payload?.atendida
        ? [t("Ligação encerrada")]
        : [t("Ligação não atendida")];

    case "quote_decision": {
      const nome = autor(evento, "userName");
      const d = evento.payload?.decisao;
      const acao =
        d === "aprovado"
          ? "marcou o orçamento como aprovado"
          : d === "recusado"
          ? "marcou o orçamento como recusado"
          : "desfez a marcação do orçamento";
      return nome ? [n(nome), t(` ${acao}`)] : [t(acao.charAt(0).toUpperCase() + acao.slice(1))];
    }

    case "attendance_confirmed": {
      const nome = autor(evento, "userName");
      const extra = `${p.resultado ? ` — ${p.resultado}` : ""}${
        p.paraColuna ? ` (card movido para ${p.paraColuna})` : ""
      }`;
      return nome
        ? [n(nome), t(` registrou a presença do cliente${extra}`)]
        : [t(`Presença do cliente registrada${extra}`)];
    }

    case "attendance_missed":
      return [
        t(
          `Sem presença registrada até ${p.limite || "o horário"} — card movido para ${
            p.paraColuna || "Não compareceu"
          }`
        )
      ];

    case "participant_added": {
      const nome = autor(evento, "userName");
      const quem = p.participantName || "um participante";
      return nome
        ? [n(nome), t(" adicionou "), n(quem), t(" ao atendimento")]
        : [n(quem), t(" foi adicionado ao atendimento")];
    }

    case "participant_removed": {
      const nome = autor(evento, "userName");
      const quem = p.participantName || "um participante";
      if (nome && Number(evento.userId) === Number(p.participantId)) {
        return [n(nome), t(" saiu do atendimento")];
      }
      return nome
        ? [n(nome), t(" tirou "), n(quem), t(" do atendimento")]
        : [n(quem), t(" saiu do atendimento")];
    }

    default:
      return null;
  }
};

/**
 * Um acontecimento do atendimento, entre os balões da conversa.
 *
 * O que ele mostra vem do `payload` gravado no instante do fato, não de um
 * join: renomear uma coluna do Kanban ou desativar um motivo de finalização
 * não pode reescrever o que a conversa já contou.
 */
const TicketEventMarker = ({ event }) => {
  const classes = useStyles();

  const partes = frase(event);
  if (!partes) return null;

  // Sem pessoa por trás, o ícone conta o meio — é a informação que sobrou.
  const via = event.payload?.via;
  const Icone =
    (!event.user && via && ICONE_DA_ORIGEM[via]) ||
    ICONES[event.type] ||
    ViewColumnOutlined;

  const quando = event.createdAt ? parseISO(event.createdAt) : null;

  const tipoDeAutor = autoriaDoEvento(event);
  const { Icone: IconeDoAutor, rotulo: rotuloDoAutor } = AUTORIA[tipoDeAutor];
  const nomeDoAutor = autor(event, "userName");
  const dicaDoAutor =
    tipoDeAutor === "atendente" && nomeDoAutor ? `Atendente: ${nomeDoAutor}` : rotuloDoAutor;
  // A troca de coluna é a única frase que não nomeia quem fez.
  const porQuem =
    event.type === "column_changed" && tipoDeAutor === "atendente" && nomeDoAutor;

  return (
    <div className={classes.marcador}>
      <Icone className={classes.icone} />
      <span>
        {partes.map((parte, i) =>
          // Nome próprio (pessoa, etapa, motivo) vai em destaque — é por ele
          // que se lê a linha correndo os olhos.
          parte.n !== undefined ? (
            <span key={i} className={classes.nome}>
              {parte.n}
            </span>
          ) : (
            <React.Fragment key={i}>{parte.t}</React.Fragment>
          )
        )}
        {/* Duração e gravação chegam DEPOIS do fim (o provedor demora a
            ter o áudio): o marcador pergunta pela ligação, em vez de congelar no
            payload um "sem gravação" que deixa de ser verdade um minuto depois. */}
        {porQuem && (
          <>
            {" por "}
            <span className={classes.nome}>{nomeDoAutor}</span>
          </>
        )}
        {event.type === "call_ended" && event.payload?.callId && (
          <DetalheDaLigacao callId={event.payload.callId} />
        )}
      </span>
      <Tooltip title={dicaDoAutor}>
        <IconeDoAutor
          aria-label={dicaDoAutor}
          className={`${classes.autoria} ${tipoDeAutor === "automacao" ? classes.autoriaAutomacao : ""}`}
        />
      </Tooltip>
      {quando && (
        <Tooltip title={format(quando, "dd/MM/yyyy HH:mm")}>
          <span className={classes.hora}>{format(quando, "HH:mm")}</span>
        </Tooltip>
      )}
    </div>
  );
};

export default TicketEventMarker;
