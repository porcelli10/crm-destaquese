import React from "react";
import { toast } from "react-toastify";
import Button from "@material-ui/core/Button";

/**
 * O aviso de "tarefa concluída" com o botão de criar a próxima atividade.
 *
 * Toast, e não diálogo: concluir é um clique que se repete o dia inteiro, e
 * um diálogo a cada conclusão obrigaria a fechar algo que quase sempre não se
 * quer. O botão fica 10 s à vista e some sozinho.
 */
const Conteudo = ({ mensagem, onCriar, closeToast }) => (
  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
    <span style={{ flex: 1, minWidth: 120 }}>{mensagem}</span>
    <Button
      size="small"
      variant="outlined"
      style={{ color: "inherit", borderColor: "currentColor", whiteSpace: "nowrap" }}
      onClick={() => {
        if (closeToast) closeToast();
        onCriar();
      }}
    >
      Criar próxima
    </Button>
  </div>
);

export const oferecerProximaTarefa = (mensagem, onCriar) =>
  toast.success(<Conteudo mensagem={mensagem} onCriar={onCriar} />, {
    autoClose: 10000,
    closeOnClick: false,
  });

export default oferecerProximaTarefa;
