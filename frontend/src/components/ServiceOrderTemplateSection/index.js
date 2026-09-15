import React, { useContext, useEffect, useMemo, useState } from "react";

import TextField from "@material-ui/core/TextField";
import MenuItem from "@material-ui/core/MenuItem";
import Switch from "@material-ui/core/Switch";
import FormControlLabel from "@material-ui/core/FormControlLabel";
import Typography from "@material-ui/core/Typography";
import IconButton from "@material-ui/core/IconButton";
import Button from "@material-ui/core/Button";
import Grid from "@material-ui/core/Grid";
import Tooltip from "@material-ui/core/Tooltip";
import CircularProgress from "@material-ui/core/CircularProgress";
import AddIcon from "@material-ui/icons/Add";
import DeleteOutlineIcon from "@material-ui/icons/DeleteOutline";
import { makeStyles } from "@material-ui/core/styles";

import api from "../../services/api";
import ServiceOrderTemplateCreate from "../ServiceOrderTemplateCreate";
import { WhatsAppsContext } from "../../context/WhatsApp/WhatsAppsContext";

const useStyles = makeStyles((theme) => ({
  explicacao: {
    color: theme.palette.tintaSuave,
    display: "block",
    marginBottom: theme.spacing(1),
  },
  linhaVariavel: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    marginBottom: 4,
  },
  posicao: {
    minWidth: 44,
    fontWeight: 700,
    color: theme.palette.primary.main,
  },
  situacao: {
    display: "block",
    marginBottom: theme.spacing(1),
    fontWeight: 600,
  },
  emAnalise: { color: theme.palette.warning.dark },
  reprovado: { color: theme.palette.error.main },
  aprovado: { color: theme.palette.success.dark },
}));

/**
 * O que a tela escreve sobre o template que está gravado, do lado da Meta.
 *
 * "Não existe ou não está aprovado" — a frase do 132001 — cobre quatro
 * situações, e a mais comum logo depois de criar é a que pede ESPERA: o template
 * fica PENDING na fila de revisão. Sem isto, quem acabou de criar lê "não
 * existe" e procura um botão de criar de novo — que não aparece, porque criar o
 * que já existe falha com "nome em uso".
 */
const situacaoDoTemplate = (status) => {
  switch (status?.situacao) {
    case "em_analise":
      return {
        classe: "emAnalise",
        texto:
          "Este template já foi criado e está em análise na Meta. Costuma levar alguns minutos, às vezes horas; assim que ela aprovar, a O.S. passa a sair pelo WhatsApp sozinha.",
      };
    case "reprovado":
      return {
        classe: "reprovado",
        texto: `A Meta reprovou este template${
          status.detalhe ? ` (${status.detalhe})` : ""
        }. Crie outro, com um nome diferente.`,
      };
    case "sem_documento":
      return {
        classe: "reprovado",
        texto:
          "Este template está aprovado, mas sem cabeçalho de documento — ele não consegue levar o PDF. Crie outro, com um nome diferente.",
      };
    case "aprovado":
      return {
        classe: "aprovado",
        texto: "Aprovado na Meta, com cabeçalho de documento.",
      };
    case "nao_existe":
      return {
        classe: "reprovado",
        texto: `Este template não existe na conta da Meta desta loja${
          status.detalhe ? ` (${status.detalhe})` : ""
        }.`,
      };
    default:
      return null;
  }
};

// Canais que aceitam template. `uazapi` e `hub` não têm HSM, e o Instagram não
// tem template nenhum — espelha o CANAIS_COM_TEMPLATE do backend.
const CANAIS_COM_TEMPLATE = ["official", "iasolution"];

/**
 * O template que leva o PDF da O.S. quando a janela de 24h já fechou.
 *
 * ## Por que isto existe
 *
 * Mídia livre só sai dentro de 24h contadas da última mensagem do CLIENTE. Fora
 * dela, a Meta só entrega um documento dentro de um template aprovado com
 * cabeçalho do tipo DOCUMENT — não há contorno, e não é escolha do CRM.
 *
 * E a janela fechada é o caso comum no balcão: medido na produção em 2026-09-10,
 * em 13 das 15 O.S. de uma loja a janela já estava fechada no instante em que a
 * O.S. foi criada.
 *
 * ## O CRM CRIA o template; a Meta é que aprova
 *
 * Isto dizia que o CRM não criava — deixou de valer em 2026-09-10, com o
 * `ServiceOrderTemplateCreate` logo abaixo: ele monta o cabeçalho de documento, o
 * exemplo de cada `{{n}}` e manda para a WABA da loja.
 *
 * O que continua **não** sendo nosso é a APROVAÇÃO: o template nasce `PENDING` e
 * a Meta revisa. Até liberar, a O.S. continua saindo pelo link público — e é por
 * isso que a falha do template devolve o link em vez de um erro seco.
 */
const ServiceOrderTemplateSection = ({
  template,
  variables,
  statusNaMeta,
  onChange,
}) => {
  const classes = useStyles();
  const { whatsApps } = useContext(WhatsAppsContext);

  const [whatsappId, setWhatsappId] = useState("");
  const [templates, setTemplates] = useState([]);
  const [carregando, setCarregando] = useState(false);
  const [erroDaLista, setErroDaLista] = useState("");

  /*
   * A lista de conexões sai do `WhatsAppsContext`, que o provider já carregou
   * para a sessão. Buscar aqui custaria uma chamada a `/whatsapp` a cada
   * abertura do modal — e aquela rota devolve a linha inteira da conexão, token
   * inclusive.
   */
  const conexoes = useMemo(
    () =>
      (whatsApps || []).filter((w) => CANAIS_COM_TEMPLATE.includes(w.channel)),
    [whatsApps]
  );

  // Uma conexão só (15 das 16 empresas): escolhe sozinha. Pedir para escolher
  // entre uma opção é trabalho sem decisão.
  useEffect(() => {
    if (!whatsappId && conexoes.length === 1) setWhatsappId(conexoes[0].id);
  }, [conexoes, whatsappId]);

  useEffect(() => {
    if (!whatsappId) {
      setTemplates([]);
      return;
    }

    setCarregando(true);
    setErroDaLista("");
    api
      .get(`/official-templates/${whatsappId}`)
      .then(({ data }) => setTemplates(data || []))
      .catch(() => {
        setTemplates([]);
        // A lista vem da Graph API; sem ela o campo continua digitável, senão
        // uma instabilidade da Meta impediria de configurar.
        setErroDaLista(
          "Não deu para listar os templates da Meta agora. Você pode digitar o nome à mão."
        );
      })
      .finally(() => setCarregando(false));
  }, [whatsappId]);

  const mexer = (campos) => onChange({ ...template, ...campos });

  const trocarVariavel = (indice, nome) => {
    const lista = [...(template.variables || [])];
    lista[indice] = nome;
    mexer({ variables: lista });
  };

  const removerVariavel = (indice) =>
    mexer({
      variables: (template.variables || []).filter((_, i) => i !== indice),
    });

  const escolhido = templates.find((t) => t.name === template.name);

  // O status é do nome GRAVADO. Quem troca o nome no campo está falando de
  // outro template, e o status antigo passaria a descrever a coisa errada.
  const status =
    statusNaMeta && statusNaMeta.nome === template.name ? statusNaMeta : null;
  const situacao = situacaoDoTemplate(status);

  /*
   * Criar só resolve quando não há template, ou quando o que há não serve
   * (reprovado, ou sem cabeçalho de documento). Em análise e aprovado, "criar"
   * repetiria o nome e a Meta recusaria — e foi exatamente a ausência deste
   * botão, sem explicação, que virou o chamado de 2026-09-15.
   */
  const podeCriar = status
    ? ["nao_existe", "reprovado", "sem_documento"].includes(status.situacao)
    : !templates.some((t) => t.name === template.name);

  return (
    <>
      <FormControlLabel
        control={
          <Switch
            color="primary"
            checked={!!template.enabled}
            onChange={(e) => mexer({ enabled: e.target.checked })}
          />
        }
        label="Enviar a O.S. por template quando a janela de 24h estiver fechada"
      />

      <Typography variant="caption" className={classes.explicacao}>
        Sem isto, uma O.S. cujo cliente não escreveu nas últimas 24 horas não sai
        pelo WhatsApp — o painel oferece o link de acompanhamento para mandar por
        outro caminho. O template precisa estar aprovado na Meta{" "}
        <strong>com cabeçalho de documento</strong>; é nele que o PDF vai colado.
      </Typography>

      {template.enabled && (
        <>
          <Grid container spacing={1}>
            {conexoes.length > 1 && (
              <Grid item xs={12} sm={5}>
                <TextField
                  select
                  label="Conexão (para listar os templates)"
                  value={whatsappId}
                  onChange={(e) => setWhatsappId(e.target.value)}
                  variant="outlined"
                  margin="dense"
                  fullWidth
                >
                  {conexoes.map((c) => (
                    <MenuItem key={c.id} value={c.id}>
                      {c.name}
                    </MenuItem>
                  ))}
                </TextField>
              </Grid>
            )}

            <Grid item xs={12} sm={conexoes.length > 1 ? 4 : 8}>
              <TextField
                select={templates.length > 0}
                label="Template aprovado"
                value={template.name || ""}
                onChange={(e) => mexer({ name: e.target.value })}
                variant="outlined"
                margin="dense"
                fullWidth
                helperText={
                  erroDaLista ||
                  (carregando ? "Buscando os templates na Meta..." : undefined)
                }
                InputProps={
                  carregando
                    ? { endAdornment: <CircularProgress size={18} /> }
                    : undefined
                }
              >
                {templates.map((t) => (
                  <MenuItem key={`${t.name}-${t.language}`} value={t.name}>
                    {t.name}
                  </MenuItem>
                ))}
              </TextField>
            </Grid>

            <Grid item xs={12} sm={3}>
              <TextField
                label="Idioma"
                value={template.languageCode || ""}
                onChange={(e) => mexer({ languageCode: e.target.value })}
                variant="outlined"
                margin="dense"
                fullWidth
                placeholder="pt_BR"
              />
            </Grid>
          </Grid>

          {situacao && (
            <Typography
              variant="caption"
              className={`${classes.situacao} ${classes[situacao.classe]}`}
            >
              {situacao.texto}
            </Typography>
          )}

          {escolhido?.language &&
            escolhido.language !== template.languageCode && (
              <Typography variant="caption" className={classes.explicacao}>
                Este template está aprovado como <strong>{escolhido.language}</strong>.
                Um idioma diferente do aprovado faz a Meta recusar o envio.
              </Typography>
            )}

          <Typography variant="caption" className={classes.explicacao}>
            Se o template tem variáveis no corpo, diga o que vai em cada posição.
            A Meta casa por <strong>posição</strong>: a ordem abaixo é a ordem dos{" "}
            {"{{1}}, {{2}}…"} do modelo aprovado. Variável sem valor na O.S. faz a
            Meta recusar a mensagem inteira, então o painel avisa antes de mandar.
          </Typography>

          {(template.variables || []).map((nome, indice) => (
            // eslint-disable-next-line react/no-array-index-key
            <div className={classes.linhaVariavel} key={indice}>
              <span className={classes.posicao}>{`{{${indice + 1}}}`}</span>
              <TextField
                select
                value={nome || ""}
                onChange={(e) => trocarVariavel(indice, e.target.value)}
                variant="outlined"
                margin="dense"
                style={{ flex: 1 }}
              >
                {(variables || []).map((v) => (
                  <MenuItem key={v} value={v}>
                    {v}
                  </MenuItem>
                ))}
              </TextField>
              <Tooltip title="Remover esta posição">
                <IconButton
                  size="small"
                  aria-label="Remover esta posição"
                  onClick={() => removerVariavel(indice)}
                >
                  <DeleteOutlineIcon fontSize="small" />
                </IconButton>
              </Tooltip>
            </div>
          ))}

          <Button
            size="small"
            startIcon={<AddIcon />}
            onClick={() =>
              mexer({
                variables: [...(template.variables || []), variables?.[0] || ""],
              })
            }
          >
            Acrescentar variável
          </Button>
        </>
      )}

      {/*
        Criar o template daqui, sem sair para o Gerenciador da Meta.

        O mesmo componente aparece no diálogo de envio — é lá que a pessoa
        descobre que falta um template, no momento em que clicou em enviar e não
        deu. Aqui ele existe para quem veio configurar de propósito.

        `onCriado` empurra a configuração recém-gravada para o estado do modal:
        sem isso, o Salvar depois sobrescreveria o que a criação acabou de
        apontar.
      */}
      {podeCriar && (
        <ServiceOrderTemplateCreate
          onCriado={(criado) => criado?.template && onChange(criado.template)}
        />
      )}
    </>
  );
};

export default ServiceOrderTemplateSection;
