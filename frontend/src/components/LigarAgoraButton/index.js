import React, { useState } from "react";

import Button from "@material-ui/core/Button";
import MenuItem from "@material-ui/core/MenuItem";
import Tooltip from "@material-ui/core/Tooltip";
import PhoneForwardedOutlinedIcon from "@material-ui/icons/PhoneForwardedOutlined";

import useTelefonia, { ligarPeloCrm } from "../../hooks/useTelefonia";

/**
 * "Ligar agora" pelo provedor de telefonia da loja — o botão ao lado do "Enviar número para o
 * celular" (ntfy), nos três lugares onde aquele existe.
 *
 * Não aparece quando a empresa não conectou a conta de telefonia: um botão
 * que sempre responde "conecte a conta" para o atendente, que não pode
 * conectar, só ocupa espaço. Aparece para quem não tem celular cadastrado —
 * aí o clique explica o que falta, que é como a pessoa descobre.
 *
 * É um componente (e não JSX solto) porque o card do Kanban é montado uma vez
 * só: com o hook dentro, o botão surge quando a situação chega, sem
 * reconstruir o quadro.
 */
const LigarAgoraButton = ({ ticketId, variante = "botao", className, onDone }) => {
  const { ativo, modo } = useTelefonia();
  const [ligando, setLigando] = useState(false);

  if (!ativo || !ticketId) return null;

  const ligar = async (e) => {
    // O card inteiro é clicável: sem isto, ligar abriria os detalhes junto.
    if (e?.stopPropagation) e.stopPropagation();
    if (ligando) return;
    setLigando(true);
    const ok = await ligarPeloCrm(ticketId);
    setLigando(false);
    if (onDone) onDone(ok);
  };

  if (variante === "icone") {
    return (
      <Tooltip
        title={
          modo === "api"
            ? "Ligar agora (toca primeiro o seu ramal ou celular)"
            : "Ligar agora (disca pelo MicroSIP do computador)"
        }
      >
        <button
          type="button"
          className={className}
          aria-label="Ligar agora"
          onClick={ligar}
          disabled={ligando}
        >
          <PhoneForwardedOutlinedIcon fontSize="small" />
        </button>
      </Tooltip>
    );
  }

  if (variante === "menu") {
    return (
      <MenuItem onClick={ligar} disabled={ligando}>
        Ligar agora
      </MenuItem>
    );
  }

  return (
    <Button
      onClick={ligar}
      color="primary"
      variant="outlined"
      disabled={ligando}
      startIcon={<PhoneForwardedOutlinedIcon fontSize="small" />}
    >
      Ligar agora
    </Button>
  );
};

export default LigarAgoraButton;
