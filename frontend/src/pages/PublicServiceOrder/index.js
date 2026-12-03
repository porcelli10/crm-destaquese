import React, { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";

import { makeStyles } from "@material-ui/core/styles";
import Button from "@material-ui/core/Button";
import CircularProgress from "@material-ui/core/CircularProgress";
import Typography from "@material-ui/core/Typography";

import api from "../../services/api";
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
  /*
   * A logo DA LOJA, a mesma cadastrada para o PDF.
   *
   * Altura travada: a arte vem do lojista e pode ter qualquer proporção — sem
   * teto, uma logo alta empurra o número da O.S. e o selo de situação para fora
   * da primeira dobra no celular. `objectFit: contain` para não distorcer, e
   * `width: auto` para a largura acompanhar.
   */
  logo: {
    height: 40,
    width: "auto",
    maxWidth: 200,
    objectFit: "contain",
    display: "block",
    marginBottom: theme.spacing(0.5),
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
    // O termo é editável na tela de O.S., e as quebras de linha são do autor.
    whiteSpace: "pre-line",
  },
  fotos: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(96px, 1fr))",
    gap: theme.spacing(1),
    marginTop: theme.spacing(0.5),
  },
  foto: {
    display: "block",
    aspectRatio: "4 / 3",
    borderRadius: 6,
    overflow: "hidden",
    border: `1px solid ${theme.palette.borda}`,
    "& img": { width: "100%", height: "100%", objectFit: "cover", display: "block" },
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

  const equipamento = [os.equipmentType, os.brand, os.model, os.color]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={classes.fundo}>
      <div className={classes.cartao}>
        <div className={classes.topo}>
          <div>
            {/*
              A logo da LOJA, a mesma cadastrada para o PDF.

              Sem ela (ou sem `BACKEND_URL` no backend) fica só o nome em texto,
              que era o comportamento de antes. O nome CONTINUA aparecendo mesmo
              com logo: arte de terceiro muitas vezes é só um símbolo, e quem
              recebeu o link precisa reconhecer de qual loja é.
            */}
            {os.company?.logoUrl && (
              <img
                src={os.company.logoUrl}
                alt={os.company?.name || "Logo da loja"}
                className={classes.logo}
                /*
                 * Arquivo que sumiu da pasta de mídia não deixa o ícone de
                 * imagem quebrada no lugar da marca da loja — o mesmo sintoma
                 * que o `ModalImageCors` já produziu em 2026-08-14.
                 */
                onError={(e) => {
                  e.currentTarget.style.display = "none";
                }}
              />
            )}
            <div className={classes.loja}>{os.company?.name || "Assistência"}</div>
            <div className={classes.numero}>
              Ordem de serviço nº {formatOrderNumber(os.number)}
            </div>
          </div>
          <span
            className={classes.selo}
            style={{ backgroundColor: os.statusColor || statusColor(os.status) }}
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
              {/* A previsão é um dia gravado à meia-noite UTC: lido pelas
                  partes da data, senão o fuso do Brasil mostra o dia anterior. */}
              {String(os.deliveryForecast).slice(0, 10).split("-").reverse().join("/")}
            </div>
          </div>
        )}

        {Array.isArray(os.entryPhotos) && os.entryPhotos.length > 0 && (
          <div className={classes.bloco}>
            <div className={classes.rotulo}>Fotos do aparelho na entrada</div>
            <div className={classes.fotos}>
              {os.entryPhotos.map((url, i) => (
                <a
                  key={url}
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={classes.foto}
                  aria-label={`Abrir a foto ${i + 1} em tamanho grande`}
                >
                  <img src={url} alt={`Foto ${i + 1} do aparelho na entrada`} loading="lazy" />
                </a>
              ))}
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

        {/* Apresentação da loja: a mesma do PDF, escrita pela loja. */}
        {os.storeIntro && (
          <div className={classes.bloco}>
            {os.storeIntro.facadeUrl && (
              <img
                src={os.storeIntro.facadeUrl}
                alt={`Fachada de ${os.company?.name || "a loja"}`}
                loading="lazy"
                style={{ width: "100%", maxHeight: 260, objectFit: "cover", borderRadius: 10, display: "block", marginBottom: 12 }}
              />
            )}
            {os.storeIntro.title && (
              <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 6 }}>{os.storeIntro.title}</div>
            )}
            {os.storeIntro.text && (
              <div className={classes.texto} style={{ whiteSpace: "pre-line" }}>{os.storeIntro.text}</div>
            )}
            {(os.storeIntro.ownerUrl || os.storeIntro.ownerName) && (
              <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 12 }}>
                {os.storeIntro.ownerUrl && (
                  <img
                    src={os.storeIntro.ownerUrl}
                    alt={os.storeIntro.ownerName || "Responsável pela loja"}
                    loading="lazy"
                    style={{ width: 56, height: 56, borderRadius: "50%", objectFit: "cover" }}
                  />
                )}
                <div>
                  {os.storeIntro.ownerName && <div style={{ fontWeight: 700 }}>{os.storeIntro.ownerName}</div>}
                  {os.storeIntro.ownerRole && (
                    <div style={{ fontSize: 13, opacity: 0.7 }}>{os.storeIntro.ownerRole}</div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {os.warrantyTerms && (
          <div className={classes.termo}>{os.warrantyTerms}</div>
        )}

        {/*
          A marca DESTAQUE-SE saiu daqui (2026-09-10).

          Quem abre esta página é o cliente da LOJA, e a única logo que ele via
          era de uma empresa da qual nunca ouviu falar — enquanto a logo que o
          lojista cadastrou não aparecia em lugar nenhum. O PDF, que é o mesmo
          documento, sempre usou a logo da loja e não tem marca nossa: a página
          agora espelha ele.

          É a mesma correção de white-label que tirou o `assets/logo.png` do
          atendechat da tela de login.
        */}
        <div className={classes.rodape}>
          {os.company?.name
            ? `Ordem de serviço emitida por ${os.company.name}.`
            : null}
        </div>
      </div>
    </div>
  );
};

export default PublicServiceOrder;
