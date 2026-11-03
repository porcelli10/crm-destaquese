import React from "react";

import FormControlLabel from "@material-ui/core/FormControlLabel";
import Radio from "@material-ui/core/Radio";
import RadioGroup from "@material-ui/core/RadioGroup";
import Typography from "@material-ui/core/Typography";

const reais = (v) =>
  Number(v || 0)
    .toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
    .replace(/ /g, " ");

/**
 * O que o valor digitado quer dizer, num card que já tem valor (2026-11-03).
 *
 * O atendimento é um por contato e só reabre: o cliente que volta cai no MESMO
 * card, e o campo vinha preenchido com a venda anterior — lançar a segunda
 * apagava a primeira. "Nova venda" soma ao total e vira uma venda própria, com
 * a data dela, nos relatórios; "Corrigir" troca o total, como sempre foi.
 *
 * Só aparece quando há valor: num card vazio as duas coisas são a mesma.
 */
export const MODO_NOVA = "nova";
export const MODO_CORRIGIR = "corrigir";

const ModoDoValor = ({ modo, onChange, total }) => (
  <div style={{ marginBottom: 4 }}>
    <RadioGroup
      value={modo}
      onChange={(e) => onChange(e.target.value)}
      aria-label="O que este valor é"
    >
      <FormControlLabel
        value={MODO_NOVA}
        control={<Radio color="primary" size="small" />}
        label="Nova venda (o cliente comprou de novo)"
      />
      <FormControlLabel
        value={MODO_CORRIGIR}
        control={<Radio color="primary" size="small" />}
        label="Corrigir o valor já lançado"
      />
    </RadioGroup>
    <Typography variant="caption" color="textSecondary" component="div">
      {modo === MODO_NOVA
        ? `Digite só o valor desta venda. Ele soma aos ${reais(total)} já lançados e conta como outra venda, com a data dela.`
        : `O total do card passa a ser o valor digitado (hoje: ${reais(total)}).`}
    </Typography>
  </div>
);

export default ModoDoValor;
