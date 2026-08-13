import React, { useEffect, useState } from "react";

import Autocomplete from "@material-ui/lab/Autocomplete";
import TextField from "@material-ui/core/TextField";
import Typography from "@material-ui/core/Typography";
import { makeStyles } from "@material-ui/core/styles";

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
  servico: "#6B7280",
};

/**
 * Escolhe um produto do catálogo — ou aceita texto livre.
 *
 * `freeSolo` não é conveniência: a oficina orça coisa que não está no catálogo
 * o tempo todo ("cola", "parafuso avulso", "taxa de urgência"). Obrigar
 * cadastro para orçar travaria o atendimento no balcão, e é por isso que o
 * `productId` do item é opcional no banco.
 *
 * Quem escolhe do catálogo ganha o vínculo — e é só o item COM vínculo que dá
 * baixa no estoque quando a O.S. chega no status configurado.
 *
 * O saldo aparece na lista de propósito: escolher a peça é o momento em que
 * importa saber que ela acabou, não depois de prometer prazo ao cliente.
 */
const ProductPicker = ({ value, description, onPick, onType, disabled }) => {
  const classes = useStyles();

  const [opcoes, setOpcoes] = useState([]);
  const [busca, setBusca] = useState("");
  const [aberto, setAberto] = useState(false);

  useEffect(() => {
    if (!aberto) return undefined;

    let ativo = true;
    const t = setTimeout(async () => {
      try {
        const { data } = await api.get("/products", {
          params: { searchParam: busca || undefined, onlyActive: "true" },
        });
        if (ativo) setOpcoes(data.products || []);
      } catch {
        // Falha na busca não pode travar o orçamento: o campo continua
        // aceitando texto livre.
        if (ativo) setOpcoes([]);
      }
    }, 300);

    return () => {
      ativo = false;
      clearTimeout(t);
    };
  }, [busca, aberto]);

  return (
    <Autocomplete
      freeSolo
      disabled={disabled}
      open={aberto}
      onOpen={() => setAberto(true)}
      onClose={() => setAberto(false)}
      options={opcoes}
      filterOptions={(x) => x}
      getOptionLabel={(opcao) =>
        typeof opcao === "string" ? opcao : opcao.name || ""
      }
      inputValue={description || ""}
      onInputChange={(evento, valor, motivo) => {
        // "reset" é o Autocomplete ecoando a escolha; quem grava nesse caso é
        // o onChange, senão o preço e o vínculo se perdem.
        if (motivo === "input") {
          setBusca(valor);
          onType(valor);
        }
      }}
      onChange={(evento, escolha) => {
        if (!escolha || typeof escolha === "string") return;
        onPick(escolha);
      }}
      renderOption={(produto) => {
        const nivel = stockLevel(produto);
        return (
          <div className={classes.opcao}>
            <span className={classes.nome}>{produto.name}</span>
            {produto.type !== "servico" && (
              <Typography
                className={classes.detalhe}
                style={{ color: CORES[nivel] }}
              >
                {formatQuantity(produto.stock)} {produto.unit}
              </Typography>
            )}
            <Typography className={classes.detalhe}>
              {formatMoney(produto.salePrice)}
            </Typography>
          </div>
        );
      }}
      renderInput={(params) => (
        <TextField
          {...params}
          label="Descrição"
          variant="outlined"
          margin="dense"
          helperText={value ? "Vinculado ao estoque" : undefined}
        />
      )}
    />
  );
};

export default ProductPicker;
