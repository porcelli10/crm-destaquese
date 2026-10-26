import React, { useEffect, useState } from "react";

import Autocomplete from "@material-ui/lab/Autocomplete";
import TextField from "@material-ui/core/TextField";
import Typography from "@material-ui/core/Typography";
import InputAdornment from "@material-ui/core/InputAdornment";
import { makeStyles } from "@material-ui/core/styles";
import EstoqueIcon from "@material-ui/icons/AllInboxOutlined";

import api from "../../services/api";
import { formatMoney, formatQuantity, stockLevel } from "../../helpers/products";

const useStyles = makeStyles((theme) => ({
  opcao: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    width: "100%",
  },
  nome: {
    flex: 1,
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    fontSize: "0.8125rem",
  },
  sku: {
    fontSize: "0.6875rem",
    color: theme.palette.text.secondary,
  },
  detalhe: {
    fontSize: "0.6875rem",
    color: theme.palette.text.secondary,
    whiteSpace: "nowrap",
  },
}));

const CORES = {
  negativo: "#DC2626",
  zerado: "#DC2626",
  baixo: "#F97316",
  ok: "#16A34A",
};

/**
 * "Puxar peça do estoque" da O.S.
 *
 * O `ProductPicker` de cada linha já buscava o catálogo, mas morava dentro do
 * campo "Descrição" de um item que só existe depois de "Adicionar item" e
 * misturava serviço com peça. Aqui a busca pede só peças (`onlyParts`,
 * decidido no servidor) — INCLUSIVE as zeradas: a oficina orça a peça que vai
 * encomendar, e a baixa pela O.S. aceita saldo negativo. O saldo vai em
 * vermelho na lista para ninguém prometer prazo sem ver.
 *
 * Escolher ACRESCENTA a linha já como peça, com o vínculo que dá baixa. O
 * campo esvazia depois de cada escolha: puxa-se uma peça atrás da outra.
 */
const StockPartPicker = ({ onPick, disabled }) => {
  const classes = useStyles();

  const [opcoes, setOpcoes] = useState([]);
  const [busca, setBusca] = useState("");
  const [aberto, setAberto] = useState(false);
  const [carregando, setCarregando] = useState(false);

  useEffect(() => {
    if (!aberto) return undefined;

    let ativo = true;
    setCarregando(true);
    const t = setTimeout(async () => {
      try {
        const { data } = await api.get("/products", {
          params: {
            searchParam: busca || undefined,
            onlyActive: "true",
            onlyParts: "true",
          },
        });
        if (ativo) setOpcoes(data.products || []);
      } catch {
        if (ativo) setOpcoes([]);
      } finally {
        if (ativo) setCarregando(false);
      }
    }, 300);

    return () => {
      ativo = false;
      clearTimeout(t);
    };
  }, [busca, aberto]);

  return (
    <Autocomplete
      disabled={disabled}
      open={aberto}
      onOpen={() => setAberto(true)}
      onClose={() => setAberto(false)}
      options={opcoes}
      loading={carregando}
      loadingText="Procurando no estoque..."
      noOptionsText={
        busca ? "Nenhuma peça para essa busca" : "Nenhuma peça cadastrada"
      }
      filterOptions={(x) => x}
      getOptionLabel={(opcao) => opcao.name || ""}
      value={null}
      inputValue={busca}
      onInputChange={(evento, valor, motivo) => {
        if (motivo === "input") setBusca(valor);
      }}
      onChange={(evento, escolha) => {
        if (!escolha) return;
        onPick(escolha);
        setBusca("");
      }}
      renderOption={(produto) => (
        <div className={classes.opcao}>
          <span className={classes.nome}>
            {produto.name}
            {produto.sku && (
              <span className={classes.sku}> · {produto.sku}</span>
            )}
          </span>
          <Typography
            className={classes.detalhe}
            style={{ color: CORES[stockLevel(produto)] || CORES.ok }}
          >
            {formatQuantity(produto.stock)} {produto.unit}
          </Typography>
          <Typography className={classes.detalhe}>
            {formatMoney(produto.salePrice)}
          </Typography>
        </div>
      )}
      renderInput={(params) => (
        <TextField
          {...params}
          label="Puxar peça do estoque"
          placeholder="Nome, código ou código de barras"
          variant="outlined"
          margin="dense"
          helperText="Peças do estoque, inclusive zeradas (saldo em vermelho). A peça entra no orçamento e dá baixa quando a O.S. chega na etapa configurada."
          InputProps={{
            ...params.InputProps,
            startAdornment: (
              <InputAdornment position="start">
                <EstoqueIcon fontSize="small" color="disabled" />
              </InputAdornment>
            ),
          }}
        />
      )}
    />
  );
};

export default StockPartPicker;
