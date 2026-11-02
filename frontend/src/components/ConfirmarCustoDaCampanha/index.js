import React from "react";
import Button from "@material-ui/core/Button";
import Dialog from "@material-ui/core/Dialog";
import DialogActions from "@material-ui/core/DialogActions";
import DialogContent from "@material-ui/core/DialogContent";
import DialogTitle from "@material-ui/core/DialogTitle";
import Typography from "@material-ui/core/Typography";
import CircularProgress from "@material-ui/core/CircularProgress";
import Box from "@material-ui/core/Box";

/*
 * Confirmação antes de agendar um disparo, com o custo estimado na Meta.
 *
 * Disparo em massa não tem desfazer e a Meta cobra por mensagem. A pessoa
 * precisa ver o tamanho da conta ANTES de apertar — do mesmo jeito que já vê o
 * tamanho do público. O número é honesto: é uma ESTIMATIVA MÁXIMA (contato
 * pulado ou repetido não é cobrado), e a tela diz isso.
 *
 * `dados` vem de POST /campaigns/cost-estimate: { contatos, custo, tarifa,
 * fonte, categoriaRotulo, tarifaConfigurada, tarifaReal, divergiu, moeda }.
 */

const reais = (n, moeda = "BRL") =>
  Number(n).toLocaleString("pt-BR", { style: "currency", currency: moeda });

// A tarifa por mensagem é um valor pequeno (centavos de centavo): 2 casas
// esconderiam a diferença entre marketing e utilidade. 4 casas mostram.
const porMensagem = (n, moeda = "BRL") =>
  `${moeda === "BRL" ? "R$" : moeda} ${Number(n).toLocaleString("pt-BR", {
    minimumFractionDigits: 4,
    maximumFractionDigits: 4
  })}`;

const ConfirmarCustoDaCampanha = ({
  open,
  carregando,
  dados,
  onCancel,
  onConfirm
}) => {
  const moeda = dados?.moeda || "BRL";

  const explicacaoDaTarifa = () => {
    if (!dados) return null;
    if (dados.fonte === "meta") {
      return (
        <>
          <Typography variant="caption" color="textSecondary" component="p">
            tarifa que a Meta cobrou desta conta nos últimos 90 dias
          </Typography>
          {dados.divergiu && dados.tarifaConfigurada != null && (
            <Typography variant="caption" style={{ color: "#B54708" }} component="p">
              (você configurou {porMensagem(dados.tarifaConfigurada, moeda)}/msg
              em Opções; o popup usa o valor real da Meta)
            </Typography>
          )}
        </>
      );
    }
    if (dados.fonte === "configurada") {
      return (
        <Typography variant="caption" color="textSecondary">
          tarifa configurada em Configurações › Opções
        </Typography>
      );
    }
    // referencia
    return (
      <Typography variant="caption" color="textSecondary">
        tarifa de referência do Brasil — o valor real da Meta aparece após o
        primeiro disparo
      </Typography>
    );
  };

  const corpo = () => {
    if (carregando || !dados) {
      return (
        <Box display="flex" alignItems="center" style={{ gap: 12, padding: "8px 0" }}>
          <CircularProgress size={22} />
          <Typography>Calculando o custo na Meta…</Typography>
        </Box>
      );
    }

    const contatos = Number(dados.contatos || 0).toLocaleString("pt-BR");

    return (
      <>
        <Typography>
          Esta campanha vai enviar para <strong>{contatos}</strong>{" "}
          {Number(dados.contatos) === 1 ? "contato" : "contatos"}.
        </Typography>

        {dados.custo != null ? (
          <Box style={{ marginTop: 12 }}>
            <Typography variant="h6">
              Custo estimado na Meta: <strong>{reais(dados.custo, moeda)}</strong>
            </Typography>
            <Typography variant="body2" color="textSecondary">
              {porMensagem(dados.tarifa, moeda)}/msg
              {dados.categoriaRotulo ? ` · ${dados.categoriaRotulo}` : ""}
            </Typography>
            {explicacaoDaTarifa()}
          </Box>
        ) : (
          <Typography variant="body2" style={{ marginTop: 12 }}>
            {dados.categoriaRotulo
              ? `Defina a tarifa de ${dados.categoriaRotulo} em Configurações › Opções para ver o custo. As mensagens são cobradas pela Meta.`
              : "Não foi possível identificar a categoria do template para calcular o custo. As mensagens são cobradas pela Meta."}
          </Typography>
        )}

        <Typography variant="caption" color="textSecondary" component="p" style={{ marginTop: 16 }}>
          Estimativa — contato pulado (dado faltando) ou repetido não é cobrado;
          a Meta só cobra o que entrega, e a fatura real vem dela.
        </Typography>
      </>
    );
  };

  return (
    <Dialog open={open} onClose={onCancel} aria-labelledby="confirmar-custo">
      <DialogTitle id="confirmar-custo">Confirmar disparo</DialogTitle>
      <DialogContent dividers>{corpo()}</DialogContent>
      <DialogActions>
        <Button onClick={onCancel} color="secondary" variant="outlined">
          Cancelar
        </Button>
        <Button
          onClick={onConfirm}
          color="primary"
          variant="contained"
          disabled={carregando}
        >
          Confirmar disparo
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default ConfirmarCustoDaCampanha;
