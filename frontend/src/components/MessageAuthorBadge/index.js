import React from "react";

import { makeStyles } from "@material-ui/core/styles";
import Tooltip from "@material-ui/core/Tooltip";
import PersonOutlineIcon from "@material-ui/icons/PersonOutline";
import PhoneIphoneIcon from "@material-ui/icons/PhoneIphone";
import AndroidOutlinedIcon from "@material-ui/icons/AndroidOutlined";
import SettingsOutlinedIcon from "@material-ui/icons/SettingsOutlined";

const useStyles = makeStyles(theme => ({
  selo: {
    display: "inline-flex",
    alignItems: "center",
    verticalAlign: "middle",
    marginRight: 4,
    // A cor vem do texto ao redor, com opacidade: o balão da mensagem muda de
    // fundo conforme o tema, e um cinza fixo sumiria em um dos dois.
    opacity: 0.55,
  },
  icone: {
    fontSize: 14,
  },
}));

/**
 * Diz quem escreveu aquela resposta.
 *
 * | origin   | selo                | leitura                          |
 * |----------|---------------------|----------------------------------|
 * | `user`   | pessoa              | atendente, pelo CRM              |
 * | `phone`  | celular             | atendente, pelo app do WhatsApp  |
 * | `ai`     | robô                | o agente de IA                   |
 * | `system` | engrenagem          | campanha, O.S., agendamento      |
 * | nulo     | **nenhum**          | anterior a 2026-08-07            |
 *
 * Mensagem sem `origin` continua sem selo, e isso não é esquecimento: é não
 * afirmar o que não se sabe. As 10.704 mensagens já no banco não têm como ser
 * classificadas depois do fato.
 *
 * Todos os selos usam a mesma opacidade e o mesmo tamanho de propósito. Eles
 * informam, não hierarquizam — dar destaque a um deles faria a conversa
 * parecer cheia de avisos.
 */
const MessageAuthorBadge = ({ message }) => {
  const classes = useStyles();

  if (!message?.fromMe) return null;

  const { origin } = message;

  if (origin === "user") {
    const nome = message.user?.name;
    return (
      <Tooltip
        title={
          nome
            ? `Respondida por ${nome}, pelo CRM`
            : "Respondida por uma pessoa, pelo CRM"
        }
      >
        <span className={classes.selo}>
          <PersonOutlineIcon className={classes.icone} />
        </span>
      </Tooltip>
    );
  }

  if (origin === "phone") {
    return (
      <Tooltip title="Respondida por uma pessoa, pelo celular">
        <span className={classes.selo}>
          <PhoneIphoneIcon className={classes.icone} />
        </span>
      </Tooltip>
    );
  }

  if (origin === "ai") {
    return (
      <Tooltip title="Respondida pelo agente de IA">
        <span className={classes.selo}>
          <AndroidOutlinedIcon className={classes.icone} />
        </span>
      </Tooltip>
    );
  }

  if (origin === "system") {
    return (
      <Tooltip title="Envio automático do sistema (campanha, aviso ou agendamento)">
        <span className={classes.selo}>
          <SettingsOutlinedIcon className={classes.icone} />
        </span>
      </Tooltip>
    );
  }

  // Origem nula: mensagem anterior a 2026-08-07. Sem selo — ver acima.
  return null;
};

export default MessageAuthorBadge;
