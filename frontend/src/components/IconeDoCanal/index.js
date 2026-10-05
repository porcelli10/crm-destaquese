import React from "react";

import { makeStyles } from "@material-ui/core/styles";
import { green } from "@material-ui/core/colors";
import ForumOutlinedIcon from "@material-ui/icons/ForumOutlined";
import InstagramIcon from "@material-ui/icons/Instagram";
import FacebookIcon from "@material-ui/icons/Facebook";
import TelegramIcon from "@material-ui/icons/Telegram";
import WhatsAppIcon from "@material-ui/icons/WhatsApp";

const useStyles = makeStyles((theme) => ({
  icone: {
    flexShrink: 0,
    verticalAlign: "middle",
  },
  whatsapp: { color: green[600] },
  // A cor da marca do Instagram, e não a primária: o glifo existe para ser
  // reconhecido de relance, e um Instagram roxo se confunde com ação do sistema.
  instagram: { color: "#C13584" },
  // Azul da marca do Telegram, pelo mesmo motivo do Instagram.
  telegram: { color: "#229ED9" },
  messenger: { color: "#0084FF" },
  outro: { color: theme.palette.tintaFraca },
}));

/** Canais que são WhatsApp, seja qual for o intermediário. */
export const CANAIS_DE_WHATSAPP = ["whatsapp", "official", "uazapi", "iasolution"];

/**
 * O canal do atendimento, num glifo antes do nome do contato.
 *
 * Uma implementação para o card da lista de atendimentos, o cabeçalho da
 * conversa e o Painel Ao vivo. Nasceu dentro do `PainelTicketCard`; virou
 * componente em 2026-09-14, quando o Instagram passou a conviver com o
 * WhatsApp na mesma lista e não dava mais para saber, olhando o card, por
 * onde o cliente escreveu.
 *
 * O `hub` cai no glifo NEUTRO: ele é o intermediário NotificaMe e pode ser
 * Telegram, Facebook ou Instagram — o canal real está em `hubChannel`, que as
 * listas não carregam. Desenhar o WhatsApp ali inventaria a origem.
 *
 * Sem canal (ticket órfão, `whatsappId` nulo) não desenha nada: afirmar um
 * canal que não se conhece é pior do que deixar o nome sozinho.
 */
const IconeDoCanal = ({ canal, tamanho = 14, className = "" }) => {
  const classes = useStyles();
  const style = { fontSize: tamanho };

  if (!canal) return null;

  if (canal === "instagram") {
    return (
      <InstagramIcon
        className={`${classes.icone} ${classes.instagram} ${className}`}
        style={style}
        titleAccess="Instagram"
      />
    );
  }

  if (canal === "messenger") {
    return (
      <FacebookIcon
        className={`${classes.icone} ${classes.messenger} ${className}`}
        style={style}
        titleAccess="Messenger"
      />
    );
  }

  if (canal === "telegram") {
    return (
      <TelegramIcon
        className={`${classes.icone} ${classes.telegram} ${className}`}
        style={style}
        titleAccess="Telegram"
      />
    );
  }

  if (CANAIS_DE_WHATSAPP.includes(canal)) {
    return (
      <WhatsAppIcon
        className={`${classes.icone} ${classes.whatsapp} ${className}`}
        style={style}
        titleAccess="WhatsApp"
      />
    );
  }

  return (
    <ForumOutlinedIcon
      className={`${classes.icone} ${classes.outro} ${className}`}
      style={style}
      titleAccess="Outro canal"
    />
  );
};

export default IconeDoCanal;
