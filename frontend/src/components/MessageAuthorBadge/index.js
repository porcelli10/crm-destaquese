import React from "react";

import { makeStyles } from "@material-ui/core/styles";
import Tooltip from "@material-ui/core/Tooltip";
import PersonOutlineIcon from "@material-ui/icons/PersonOutline";
import PhoneIphoneIcon from "@material-ui/icons/PhoneIphone";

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
 * Diz que aquela resposta saiu de uma PESSOA, e por onde.
 *
 * Nesta operação quem atende é quase sempre o agente de IA — 92% dos
 * atendimentos não têm atendente humano, medido em produção. A resposta humana
 * é a exceção, e a exceção é o que precisa se destacar: por isso o selo aparece
 * só nela, e mensagem da IA não ganha marca nenhuma. Marcar as duas encheria a
 * conversa de ícone e não distinguiria nada.
 *
 * Mensagem sem `origin` (tudo o que é anterior a 2026-08-07) também não ganha
 * selo. Não é esquecimento: é não afirmar o que não se sabe.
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

  // "ai", "system" e null não recebem selo — ver o comentário acima.
  return null;
};

export default MessageAuthorBadge;
