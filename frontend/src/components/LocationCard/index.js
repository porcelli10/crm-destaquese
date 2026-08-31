import React from "react";
import { makeStyles } from "@material-ui/core/styles";
import { Button, Tooltip } from "@material-ui/core";
import RoomOutlinedIcon from "@material-ui/icons/RoomOutlined";
import OpenInNewIcon from "@material-ui/icons/OpenInNew";

/**
 * A localização que alguém mandou pelo WhatsApp, desenhada como card.
 *
 * Antes disto a conversa mostrava a URL crua do Google Maps — que é o que o CRM
 * grava no corpo desde sempre, nos quatro webhooks. São 1.281 mensagens em 13
 * empresas. Quem lê o corpo é `helpers/localizacaoDaMensagem`; aqui só o
 * desenho.
 *
 * ## Sem imagem de mapa, por decisão
 *
 * O card do WhatsApp mostra um recorte do mapa. Aqui não: uma imagem estática
 * exige Google Static Maps (chave e cobrança por carregamento) ou um serviço
 * aberto com limite de uso — e, nos dois casos, **as coordenadas do cliente
 * viajariam para um terceiro a cada abertura da conversa**, em toda mensagem de
 * localização já existente. Decisão do Fabio em 2026-08-31: pino, endereço e um
 * botão que abre no mapa de quem clicou.
 *
 * O botão é o que devolve o mapa de verdade — no aparelho do atendente ele cai
 * no app nativo, que é onde a rota realmente serve.
 */

const useStyles = makeStyles((theme) => ({
  cartao: {
    minWidth: 220,
    maxWidth: 320,
    /*
     * Fio, não fundo sólido: o card mora DENTRO do balão, que tem cor própria e
     * diferente nos dois lados da conversa. Mesma escolha do card de contato
     * compartilhado, e pelo mesmo motivo.
     */
    border: `1px solid ${theme.palette.bordaSuave}`,
    borderRadius: 8,
    padding: "8px 10px",
    marginBottom: 4,
  },

  cabecalho: {
    display: "flex",
    alignItems: "flex-start",
    gap: 10,
  },

  pino: {
    color: theme.palette.primary.main,
    fontSize: 28,
    marginTop: 2,
    flexShrink: 0,
  },

  texto: {
    minWidth: 0,
    flex: 1,
  },

  nome: {
    fontWeight: 600,
    color: theme.palette.tinta,
    fontSize: 14,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },

  endereco: {
    color: theme.palette.tintaSuave,
    fontSize: 12,
    lineHeight: 1.35,
    marginTop: 2,
    /*
     * O endereço vem do aparelho de outra pessoa e pode ser longo. Duas linhas
     * e corta: dentro de um balão, um endereço de cinco linhas empurra a
     * conversa para fora da tela.
     */
    display: "-webkit-box",
    WebkitLineClamp: 2,
    WebkitBoxOrient: "vertical",
    overflow: "hidden",
  },

  coordenadas: {
    color: theme.palette.tintaFraca,
    fontSize: 11,
    marginTop: 2,
    fontFamily: "monospace",
  },

  botao: {
    marginTop: 8,
    textTransform: "none",
  },
}));

const LocationCard = ({ localizacao }) => {
  const classes = useStyles();

  if (!localizacao) return null;

  const { latitude, longitude, nome, endereco, url } = localizacao;

  /*
   * As coordenadas só aparecem quando NÃO há nome nem endereço — nas 1.281
   * mensagens que já existem, elas são tudo que se sabe. Mostrá-las junto de um
   * endereço legível seria ruído: ninguém lê "-3.063354" para se localizar.
   */
  const semDescricao = !nome && !endereco;

  return (
    <div className={classes.cartao}>
      <div className={classes.cabecalho}>
        <RoomOutlinedIcon className={classes.pino} />

        <div className={classes.texto}>
          <div className={classes.nome}>{nome || "Localização"}</div>

          {endereco && (
            <Tooltip title={endereco}>
              <div className={classes.endereco}>{endereco}</div>
            </Tooltip>
          )}

          {semDescricao && (
            <div className={classes.coordenadas}>
              {latitude.toFixed(6)}, {longitude.toFixed(6)}
            </div>
          )}
        </div>
      </div>

      {/*
       * `noopener noreferrer` porque o destino é escolhido por quem mandou a
       * mensagem — sem eles a página aberta ganha referência à janela do painel.
       */}
      <Button
        className={classes.botao}
        size="small"
        variant="outlined"
        color="primary"
        fullWidth
        startIcon={<OpenInNewIcon />}
        href={url}
        target="_blank"
        rel="noopener noreferrer"
      >
        Abrir no mapa
      </Button>
    </div>
  );
};

export default LocationCard;
