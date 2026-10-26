import React from "react";

import MenuItem from "@material-ui/core/MenuItem";
import TextField from "@material-ui/core/TextField";

import { TIPOS_DO_VALOR } from "../../hooks/useTipoDoValor";

/*
 * O seletor "Mensalidade × Pagamento único" do valor do negócio (2026-10-26).
 *
 * Um componente só para as três telas que lançam valor desenharem a mesma
 * pergunta com as mesmas opções. Quem decide SE ele aparece é a empresa
 * (`useTipoDoValor`); quem chama só renderiza quando a configuração está
 * ligada.
 *
 * "Não informado" fica como opção: o valor pode ser lançado antes de saber a
 * forma de pagamento, e o relatório de fechamentos mostra esses à parte para
 * alguém completar — melhor do que forçar um chute.
 */
const TipoDoValorSelect = ({ value, onChange, size = "small", margin = "dense", disabled, style, helper }) => (
  <TextField
    select
    fullWidth
    size={size}
    margin={margin}
    variant="outlined"
    label="Tipo do valor"
    value={value || ""}
    disabled={disabled}
    onChange={(e) => onChange(e.target.value || "")}
    SelectProps={{ displayEmpty: true }}
    InputLabelProps={{ shrink: true }}
    helperText={helper}
    style={style}
  >
    <MenuItem value="">Não informado</MenuItem>
    {TIPOS_DO_VALOR.map((t) => (
      <MenuItem key={t.value} value={t.value}>
        {t.label}
      </MenuItem>
    ))}
  </TextField>
);

export default TipoDoValorSelect;
