import React from "react";
import { Box, MenuItem, TextField } from "@material-ui/core";
import { i18n } from "../../translate/i18n";

/**
 * Filtro por janela de conversação (24h) da lista de atendimentos.
 *
 * Os três estados são os do indicador do card — aberta (verde), acabando
 * (âmbar, menos de 6h) e fechada (vermelha) — e são excludentes: uma conversa
 * com 3h de sobra é "acabando", não "aberta". Quem decide é o servidor
 * (`janela=` na listagem); a tela só escolhe. Só atendimentos do canal oficial
 * entram, porque só neles existe janela.
 *
 * Select simples e não Autocomplete: são quatro valores fixos e um só pode
 * estar ativo.
 */
export const JANELAS = ["aberta", "acabando", "fechada"];

const ROTULOS = {
  aberta: "windowOpen",
  acabando: "windowClosing",
  fechada: "windowClosed",
};

export function JanelaFilter({ value, onChange }) {
  return (
    <Box style={{ padding: "0px 10px 10px" }}>
      <TextField
        select
        fullWidth
        size="small"
        variant="outlined"
        value={value || ""}
        onChange={(e) => onChange(e.target.value || undefined)}
        SelectProps={{ displayEmpty: true }}
        inputProps={{ "aria-label": i18n.t("tickets.filters.window") }}
      >
        <MenuItem value="">{i18n.t("tickets.filters.windowAll")}</MenuItem>
        {JANELAS.map((j) => (
          <MenuItem key={j} value={j}>
            {i18n.t(`tickets.filters.${ROTULOS[j]}`)}
          </MenuItem>
        ))}
      </TextField>
    </Box>
  );
}

export default JanelaFilter;
