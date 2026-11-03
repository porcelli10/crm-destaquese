import React from "react";

import Grid from "@material-ui/core/Grid";
import TextField from "@material-ui/core/TextField";
import MenuItem from "@material-ui/core/MenuItem";
import Typography from "@material-ui/core/Typography";
import { makeStyles } from "@material-ui/core/styles";

import { variaveisDoTemplate } from "../../helpers/variaveisDoTemplate";

const useStyles = makeStyles((theme) => ({
  bloco: {
    marginTop: theme.spacing(1.5),
  },
  titulo: {
    fontWeight: 600,
    marginBottom: theme.spacing(0.5),
  },
  linha: {
    marginBottom: theme.spacing(1),
  },
  aviso: {
    display: "block",
    marginTop: theme.spacing(0.5),
  },
}));

/**
 * As opções de cada `{{n}}`.
 *
 * `email` NÃO está aqui, e não é esquecimento: medido em 2026-09-04, 139.613
 * dos 139.643 contatos não têm e-mail. Um campo que cai no texto de reserva em
 * 99,98% dos envios não é uma opção — é uma armadilha com cara de opção.
 */
const ORIGENS = [
  { valor: "fixo", rotulo: "Texto fixo (igual para todos)" },
  { valor: "primeiroNome", rotulo: "Primeiro nome do contato" },
  { valor: "nome", rotulo: "Nome completo do contato" },
  { valor: "numero", rotulo: "Número do contato" },
];

const CAMPO_DO_CARD = { valor: "card", rotulo: "Campo do card (automação)" };

const USA_NOME = ["nome", "primeiroNome"];

/** O formato do banco (`{origem, campo, valor, padrao}`) vira uma opção só. */
const opcaoDe = (config) => {
  if (!config) return "fixo";
  if (config.origem === "card") return "card";
  return config.origem === "contato" ? config.campo || "fixo" : "fixo";
};

const paraConfig = (opcao, anterior = {}) =>
  opcao === "fixo"
    ? { origem: "fixo", valor: anterior.valor || "" }
    : opcao === "card"
    ? { origem: "card", campoDoCard: anterior.campoDoCard || "", padrao: anterior.padrao || "" }
    : {
        origem: "contato",
        campo: opcao,
        padrao: anterior.padrao || "",
      };

/**
 * As variáveis `{{n}}` de um template disparado EM MASSA.
 *
 * Diferente do `TemplateVariables` — que é do disparo avulso, onde uma pessoa
 * digita "João" e envia. Aqui não há uma pessoa por envio: cada variável é
 * configurada UMA vez e resolvida contato a contato.
 *
 * ## Por que o texto de reserva é obrigatório no nome
 *
 * Medido na produção em 2026-09-04: **45.871 dos 139.643 contatos (33%) estão
 * salvos com o próprio número no lugar do nome** — 56,6% na maior empresa. Sem
 * reserva, um template "Olá {{1}}" mandaria **"Olá 5592933008264"** para um
 * terço do público. E deixar a variável vazia é pior: a Meta recusa a mensagem
 * inteira, e aquele terço simplesmente não receberia nada.
 *
 * O componente mostra QUANTOS contatos do público vão cair na reserva, porque
 * esse número muda o que a pessoa escreve ali — e não há como descobri-lo sem
 * olhar contato a contato.
 */
const CampaignTemplateVariables = ({
  template,
  valores = {},
  onChange,
  disabled = false,
  totalDoPublico = null,
  semNomeNoPublico = null,
  // Automação: envia para UM atendimento, então a variável pode vir de um
  // campo do card (Kanban › Campos personalizados).
  permitirCampoDoCard = false,
}) => {
  const classes = useStyles();
  const variaveis = variaveisDoTemplate(template);

  if (!template || !variaveis.length) return null;

  const alterar = (indice, config) =>
    onChange({ ...valores, [String(indice)]: config });

  const usaNome = variaveis.some((v) =>
    USA_NOME.includes(opcaoDe(valores[String(v.indice)]))
  );

  return (
    <div className={classes.bloco}>
      <Typography variant="subtitle2" className={classes.titulo}>
        Variáveis do template
      </Typography>

      {variaveis.map((v) => {
        const chave = String(v.indice);
        const config = valores[chave] || { origem: "fixo", valor: "" };
        const opcao = opcaoDe(config);
        const ehNome = USA_NOME.includes(opcao);
        const reservaVazia = ehNome && !String(config.padrao || "").trim();

        return (
          <Grid container spacing={1} key={chave} className={classes.linha}>
            <Grid item xs={12} sm={5}>
              <TextField
                select
                fullWidth
                variant="outlined"
                size="small"
                label={`Variável {{${v.indice}}}`}
                value={opcao}
                onChange={(e) => alterar(v.indice, paraConfig(e.target.value, config))}
                disabled={disabled}
                helperText={v.exemplo ? `Exemplo da Meta: ${v.exemplo}` : " "}
              >
                {(permitirCampoDoCard ? [...ORIGENS, CAMPO_DO_CARD] : ORIGENS).map((o) => (
                  <MenuItem key={o.valor} value={o.valor}>
                    {o.rotulo}
                  </MenuItem>
                ))}
              </TextField>
            </Grid>

            <Grid item xs={12} sm={7}>
              {opcao === "card" ? (
                <Grid container spacing={1}>
                  <Grid item xs={6}>
                    <TextField
                      fullWidth
                      variant="outlined"
                      size="small"
                      label="Nome do campo"
                      placeholder="Serviço"
                      value={config.campoDoCard || ""}
                      onChange={(e) =>
                        alterar(v.indice, { ...config, campoDoCard: e.target.value })
                      }
                      disabled={disabled}
                      error={!String(config.campoDoCard || "").trim()}
                      helperText="Como está no card"
                    />
                  </Grid>
                  <Grid item xs={6}>
                    <TextField
                      fullWidth
                      variant="outlined"
                      size="small"
                      label="Texto de reserva"
                      value={config.padrao || ""}
                      onChange={(e) =>
                        alterar(v.indice, { ...config, padrao: e.target.value })
                      }
                      disabled={disabled}
                      error={!String(config.padrao || "").trim()}
                      helperText="Se o campo estiver vazio"
                    />
                  </Grid>
                </Grid>
              ) : opcao === "fixo" ? (
                <TextField
                  fullWidth
                  variant="outlined"
                  size="small"
                  label="Texto"
                  value={config.valor || ""}
                  onChange={(e) =>
                    alterar(v.indice, { ...config, valor: e.target.value })
                  }
                  disabled={disabled}
                  helperText=" "
                />
              ) : (
                <TextField
                  fullWidth
                  variant="outlined"
                  size="small"
                  label={ehNome ? "Texto de reserva" : "Texto de reserva (opcional)"}
                  placeholder="cliente"
                  value={config.padrao || ""}
                  onChange={(e) =>
                    alterar(v.indice, { ...config, padrao: e.target.value })
                  }
                  disabled={disabled}
                  error={reservaVazia}
                  helperText={
                    reservaVazia
                      ? "Obrigatório: 1 em cada 3 contatos está salvo só com o número."
                      : ehNome
                      ? "Usado quando o contato não tem nome."
                      : " "
                  }
                />
              )}
            </Grid>
          </Grid>
        );
      })}

      {/*
        O número vai COLADO à configuração, e não num aviso genérico: "1.203
        dos 3.410 vão receber 'cliente'" é o que faz alguém repensar o texto de
        reserva — ou o público. Só aparece quando a prévia já respondeu e
        quando alguma variável de fato usa o nome.
      */}
      {usaNome && totalDoPublico > 0 && semNomeNoPublico !== null && (
        <Typography
          variant="caption"
          color={semNomeNoPublico > 0 ? "error" : "textSecondary"}
          className={classes.aviso}
        >
          {semNomeNoPublico > 0
            ? `${semNomeNoPublico.toLocaleString("pt-BR")} dos ${totalDoPublico.toLocaleString(
                "pt-BR"
              )} contatos deste público estão salvos só com o número e vão receber o texto de reserva.`
            : "Todos os contatos deste público têm nome cadastrado."}
        </Typography>
      )}
    </div>
  );
};

export default CampaignTemplateVariables;
