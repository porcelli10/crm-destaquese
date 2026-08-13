import React, { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";

import { makeStyles } from "@material-ui/core/styles";
import Button from "@material-ui/core/Button";
import CircularProgress from "@material-ui/core/CircularProgress";
import Typography from "@material-ui/core/Typography";

import api from "../../services/api";
import Wordmark from "../../components/Wordmark";
import { statusLabel, statusColor, formatMoney, formatOrderNumber } from "../../helpers/serviceOrders";

const useStyles = makeStyles((theme) => ({
  fundo: {
    minHeight: "100vh",
    backgroundColor: theme.palette.canvas,
    padding: theme.spacing(3, 2),
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
  },
  cartao: {
    width: "100%",
    maxWidth: 560,
    backgroundColor: theme.palette.superficie,
    border: `1px solid ${theme.palette.borda}`,
    borderTop: `4px solid ${theme.palette.primary.main}`,
    borderRadius: 12,
    padding: theme.spacing(3),
  },
  topo: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: theme.spacing(2),
    marginBottom: theme.spacing(2),
  },
  loja: {
    fontSize: "0.8125rem",
    fontWeight: 700,
    color: theme.palette.text.primary,
  },
  numero: {
    fontSize: "0.6875rem",
    color: theme.palette.tintaSuave,
    fontVariantNumeric: "tabular-nums",
  },
  selo: {
    display: "inline-block",
    padding: "4px 12px",
    borderRadius: 20,
    fontSize: "0.8125rem",
    fontWeight: 700,
    color: "#FFFFFF",
  },
  bloco: { marginTop: theme.spacing(2.5) },
  rotulo: {
    fontSize: 10,
    fontWeight: 700,
    letterSpacing: 1.2,
    textTransform: "uppercase",
    color: theme.palette.tintaSuave,
    marginBottom: 4,
  },
  texto: { fontSize: "0.875rem", color: theme.palette.text.primary },
  linhaItem: {
    display: "flex",
    justifyContent: "space-between",
    gap: theme.spacing(1),
    fontSize: "0.8125rem",
    padding: "6px 0",
    borderBottom: `1px solid ${theme.palette.bordaSuave}`,
  },
  total: {
    display: "flex",
    justifyContent: "space-between",
    fontSize: "1rem",
    fontWeight: 700,
    marginTop: theme.spacing(1),
    color: theme.palette.text.primary,
  },
  acoes: {
    display: "flex",
    gap: theme.spacing(1),
    marginTop: theme.spacing(2.5),
  },
  termo: {
    marginTop: theme.spacing(3),
    fontSize: "0.6875rem",
    lineHeight: 1.6,
    color: theme.palette.tintaSuave,
    textAlign: "justify",
  },
  rodape: {
    marginTop: theme.spacing(3),
    fontSize: "0.6875rem",
    color: theme.palette.tintaFraca,
  },
  centro: { textAlign: "center", padding: theme.spacing(6, 2) },
}));

/**
 * Página pública de acompanhamento da O.S.
 *
 * Sem login: quem chega tem o link que a loja mandou no WhatsApp. Fica FORA do
 * layout do sistema de propósito — o cliente não é usuário do CRM, e mostrar
 * sidebar e barra de atendimento a ele seria confuso e vazaria a cara interna
 * do produto.
 *
 * O que aparece aqui é montado pelo backend campo a campo. Senha do aparelho,
 * observações internas e histórico de quem mexeu não passam por esta tela.
 */
const PublicServiceOrder = () => {
  const classes = useStyles();
  const { token } = useParams();

  const [os, setOs] = useState(null);
  const [erro, setErro] = useState(false);
  const [carregando, setCarregando] = useState(true);
  const [decidindo, setDecidindo] = useState(false);

  const carregar = useCallback(async () => {
    try {
      const { data } = await api.get(`/public/service-orders/${token}`);
      setOs(data);
    } catch {
      // Token errado e O.S. inexistente dão a mesma tela: dizer qual dos dois
      // foi contaria a quem está tentando adivinhar se chegou perto.
      setErro(true);
    } finally {
      setCarregando(false);
    }
  }, [token]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const decidir = async (decision) => {
    setDecidindo(true);
    try {
      const { data } = await api.post(
        `/public/service-orders/${token}/decision`,
        { decision }
      );
      setOs(data);
    } catch {
      setErro(true);
    } finally {
      setDecidindo(false);
    }
  };

  if (carregando) {
    return (
      <div className={classes.fundo}>
        <div className={classes.centro}>
          <CircularProgress size={26} />
        </div>
      </div>
    );
  }

  if (erro || !os) {
    return (
      <div className={classes.fundo}>
        <div className={classes.cartao}>
          <Typography className={classes.texto}>
            Não encontramos esta ordem de serviço. Confira o link que você
            recebeu ou fale com a loja.
          </Typography>
        </div>
      </div>
    );
  }

  const equipamento = [os.equipmentType, os.brand, os.model]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={classes.fundo}>
      <div className={classes.cartao}>
        <div className={classes.topo}>
          <div>
            <div className={classes.loja}>{os.company?.name || "Assistência"}</div>
            <div className={classes.numero}>
              Ordem de serviço nº {formatOrderNumber(os.number)}
            </div>
          </div>
          <span
            className={classes.selo}
            style={{ backgroundColor: statusColor(os.status) }}
          >
            {os.statusLabel || statusLabel(os.status)}
          </span>
        </div>

        {equipamento && (
          <div className={classes.bloco}>
            <div className={classes.rotulo}>Equipamento</div>
            <div className={classes.texto}>{equipamento}</div>
          </div>
        )}

        {os.reportedIssue && (
          <div className={classes.bloco}>
            <div className={classes.rotulo}>Problema relatado</div>
            <div className={classes.texto}>{os.reportedIssue}</div>
          </div>
        )}

        {os.diagnosis && (
          <div className={classes.bloco}>
            <div className={classes.rotulo}>Diagnóstico</div>
            <div className={classes.texto}>{os.diagnosis}</div>
          </div>
        )}

        {os.solution && (
          <div className={classes.bloco}>
            <div className={classes.rotulo}>Serviço executado</div>
            <div className={classes.texto}>{os.solution}</div>
          </div>
        )}

        {!!os.items?.length && (
          <div className={classes.bloco}>
            <div className={classes.rotulo}>Orçamento</div>
            {os.items.map((item, i) => (
              // eslint-disable-next-line react/no-array-index-key
              <div className={classes.linhaItem} key={i}>
                <span>
                  {item.description}
                  {item.quantity > 1 ? ` (${item.quantity}x)` : ""}
                </span>
                <span>{formatMoney(item.total)}</span>
              </div>
            ))}
            {os.discount > 0 && (
              <div className={classes.linhaItem}>
                <span>Desconto</span>
                <span>− {formatMoney(os.discount)}</span>
              </div>
            )}
            <div className={classes.total}>
              <span>Total</span>
              <span>{formatMoney(os.totalValue)}</span>
            </div>
          </div>
        )}

        {os.deliveryForecast && (
          <div className={classes.bloco}>
            <div className={classes.rotulo}>Previsão de entrega</div>
            <div className={classes.texto}>
              {new Date(os.deliveryForecast).toLocaleDateString("pt-BR")}
            </div>
          </div>
        )}

        {os.warrantyDays > 0 && (
          <div className={classes.bloco}>
            <div className={classes.rotulo}>Garantia</div>
            <div className={classes.texto}>
              {os.warrantyDays} dias a partir da entrega
            </div>
          </div>
        )}

        {/*
          O botão só existe enquanto o orçamento está na mesa. Depois de
          decidido, ele viraria uma forma de o cliente mudar de ideia sozinho
          no meio do conserto.
        */}
        {os.canApprove && (
          <div className={classes.acoes}>
            <Button
              variant="contained"
              color="primary"
              disabled={decidindo}
              onClick={() => decidir("aprovado")}
            >
              Aprovar orçamento
            </Button>
            <Button
              variant="outlined"
              color="primary"
              disabled={decidindo}
              onClick={() => decidir("reprovado")}
            >
              Não autorizar
            </Button>
          </div>
        )}

        {os.warrantyTerms && (
          <div className={classes.termo}>{os.warrantyTerms}</div>
        )}

        <div className={classes.rodape}>
          <Wordmark size={18} />
        </div>
      </div>
    </div>
  );
};

export default PublicServiceOrder;
