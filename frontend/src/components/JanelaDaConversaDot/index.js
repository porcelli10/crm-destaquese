import React from "react";

import Tooltip from "@material-ui/core/Tooltip";
import { makeStyles } from "@material-ui/core/styles";
import { green } from "@material-ui/core/colors";

import useBaseDaJanela from "../../hooks/useBaseDaJanela";
import useTiqueDeMinuto from "../../hooks/useTiqueDeMinuto";
import {
  canalTemJanela,
  estadoDaJanela,
  formatarSobra,
  sobraDaJanela,
} from "../../helpers/janelaDeConversa";

const useStyles = makeStyles((theme) => ({
  bolinha: {
    display: "inline-block",
    width: 10,
    height: 10,
    borderRadius: "50%",
    flexShrink: 0,
    // O anel usa a superfície do tema, não branco fixo: no modo escuro um
    // pingo claro apareceria em volta da bolinha.
    boxShadow: `0 0 0 2px ${theme.palette.superficie}`,
  },
  aberta: { backgroundColor: green[600] },
  acabando: { backgroundColor: theme.palette.warning.main },
  fechada: { backgroundColor: theme.palette.error.main },
}));

/**
 * O estado da janela de 24h, em uma bolinha — a mesma leitura do fio lateral
 * dos cards do Painel Ao Vivo, trazida para o card da lista de atendimentos.
 *
 * Ela esteve também no cabeçalho da conversa, ao lado do nome do contato, e
 * SAIU por decisão do Fabio em 2026-08-27: dentro do atendimento já existe o
 * selo de contagem regressiva (`ConversationWindow`), que diz a mesma coisa com
 * o número à vista. Na lista ela não tem substituto — é o que faz alguém abrir
 * uma conversa em vez de outra sem entrar em nenhuma.
 *
 * As cores e os limiares saem de `helpers/janelaDeConversa`, que é a régua
 * única: o painel e o selo de contagem leem dela também. Duas réguas fariam a
 * bolinha ficar âmbar com o selo logo abaixo ainda verde.
 *
 * **Não aparece fora do canal oficial**, e nem quando o cliente nunca escreveu:
 * ali não há janela para medir, e uma bolinha verde afirmaria uma janela aberta
 * que ninguém contou.
 */
const JanelaDaConversaDot = ({ ticket, semSocket = false }) => {
  const classes = useStyles();

  /*
   * Relógio de MINUTO, e compartilhado por toda a tela.
   *
   * A cor muda no máximo duas vezes na vida de uma conversa (ao cruzar as 6h
   * restantes e ao fechar), então um tique de 1 segundo repintaria isto 3.600
   * vezes por hora para nada. E na lista de atendimentos são até 40 bolinhas
   * de uma vez: um temporizador por card seriam 40 relógios em 40 instantes
   * diferentes. Quem precisa de segundos é o selo de contagem regressiva, que
   * tem o relógio dele.
   */
  const agora = useTiqueDeMinuto();

  /*
   * A base é a última mensagem do CLIENTE, e ela precisa acompanhar o socket:
   * a prop do ticket só muda quando o componente refaz o fetch, então o
   * cliente escreveria, a janela reabriria por 24h, e a tela continuaria
   * vermelha — afirmando um bloqueio que já não existe.
   *
   * Na LISTA quem escuta é o reducer de `TicketsListCustom`, uma vez para os
   * 40 cards, e o valor chega pronto na prop. Daí o `semSocket`, que hoje é o
   * único caminho usado: 40 bolinhas assinando o mesmo evento fariam cada
   * mensagem acordar as 40 para que uma respondesse. A assinatura própria fica
   * para quem montar UMA bolinha numa conversa aberta, como o cabeçalho fazia.
   */
  const baseAt = useBaseDaJanela(ticket, { acompanharSocket: !semSocket });

  if (!canalTemJanela(ticket?.whatsapp?.channel)) return null;

  const estado = estadoDaJanela(baseAt, agora);
  if (estado === "sem") return null;

  const sobra = sobraDaJanela(baseAt, agora);

  const legenda =
    estado === "fechada"
      ? "Fora da janela de 24h — só é possível enviar template"
      : `Janela de 24h aberta — faltam ${formatarSobra(sobra)}`;

  return (
    <Tooltip title={legenda}>
      {/*
        `aria-label` além do tooltip: a bolinha é cor pura, e cor sozinha não
        chega a quem usa leitor de tela nem a quem não distingue verde de
        vermelho. Mesma régua dos ícones de ação das telas de listagem.
      */}
      <span
        className={`${classes.bolinha} ${classes[estado]}`}
        role="img"
        aria-label={legenda}
      />
    </Tooltip>
  );
};

export default JanelaDaConversaDot;
