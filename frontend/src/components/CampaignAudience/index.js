import React, { useState, useEffect, useContext, useRef } from "react";

import Grid from "@material-ui/core/Grid";
import TextField from "@material-ui/core/TextField";
import MenuItem from "@material-ui/core/MenuItem";
import Typography from "@material-ui/core/Typography";
import Paper from "@material-ui/core/Paper";
import Chip from "@material-ui/core/Chip";
import CircularProgress from "@material-ui/core/CircularProgress";
import FormControlLabel from "@material-ui/core/FormControlLabel";
import Radio from "@material-ui/core/Radio";
import RadioGroup from "@material-ui/core/RadioGroup";
import Button from "@material-ui/core/Button";
import Autocomplete from "@material-ui/lab/Autocomplete";
import { makeStyles } from "@material-ui/core/styles";

import api from "../../services/api";
import { WhatsAppsContext } from "../../context/WhatsApp/WhatsAppsContext";
import ContatosDoPublicoDialog from "../ContatosDoPublicoDialog";

const useStyles = makeStyles((theme) => ({
  bloco: { marginTop: theme.spacing(1) },
  resumo: {
    padding: theme.spacing(1.5),
    marginTop: theme.spacing(1.5),
    display: "flex",
    alignItems: "center",
    gap: theme.spacing(1.5),
  },
  numero: { fontWeight: 700, fontSize: "1.5rem", lineHeight: 1 },
  campo: { marginBottom: theme.spacing(1) },
  legenda: { display: "block", marginTop: theme.spacing(0.5) },
}));

/** Meio segundo depois da última tecla — a prévia custa uma consulta. */
const ESPERA_DA_PREVIA = 500;

/**
 * Quem recebe a campanha.
 *
 * ## Por que a base real, e não a lista importada
 *
 * Medido em 2026-09-04: as listas de campanha tinham **1 contato** em toda a
 * base — um chamado "teste" —, contra **139.643 contatos reais**. Ninguém
 * mantém a lista paralela, e é por isso que não havia uma única campanha
 * gravada: o motor existia e não tinha com quem falar.
 *
 * ## O número aparece ANTES do disparo, e é o ponto deste componente
 *
 * Disparo em massa não tem desfazer. A prévia (`POST /campaigns/audience/preview`)
 * responde quantos contatos o filtro alcança HOJE e quantos deles estão salvos
 * só com o número — o segundo número muda o texto de reserva das variáveis, e
 * ninguém tem como descobri-lo olhando a tela.
 *
 * ## O filtro é resolvido no DISPARO, não aqui
 *
 * O que se grava é o FILTRO, não a lista de contatos. Salvar a lista faria uma
 * fotografia: quem virasse cliente no intervalo ficaria de fora, e quem fosse
 * marcado como "não perturbe" continuaria dentro.
 */
const CampaignAudience = ({
  origem,
  filtros,
  contactListId,
  listas = [],
  onChangeOrigem,
  onChangeFiltros,
  onChangeContactList,
  onResumo,
  disabled = false,
}) => {
  const classes = useStyles();
  const { whatsApps } = useContext(WhatsAppsContext);

  const [tags, setTags] = useState([]);
  const [resumo, setResumo] = useState(null);
  const [carregando, setCarregando] = useState(false);
  // Qual lista está aberta: "escolher" (marcar na base) ou "revisar" (tirar
  // quem o filtro alcança e não deve receber).
  const [dialogo, setDialogo] = useState(null);

  /*
   * Os TRÊS jeitos de dizer quem recebe. O servidor só conhece dois (`contacts`
   * e `list`); "escolher" é `contacts` com o filtro marcado
   * `somenteEscolhidos` — um sinal explícito, e não deduzido de a lista ter
   * gente: escolher o modo sem marcar ninguém não pode virar "todos".
   */
  const modo =
    origem === "list"
      ? "list"
      : filtros?.somenteEscolhidos
      ? "escolher"
      : "contacts";

  const trocarModo = (novo) => {
    if (novo === "list") {
      onChangeOrigem("list");
      return;
    }
    onChangeOrigem("contacts");
    // Trocar de modo ZERA o filtro: os campos do outro modo ficam escondidos, e
    // um filtro invisível que continua valendo é o tipo de surpresa que só
    // aparece no relatório do disparo.
    onChangeFiltros(
      novo === "escolher" ? { somenteEscolhidos: true, contactIds: [] } : {}
    );
  };

  // O aviso ao pai sai por `ref`: uma callback nova a cada render entraria nas
  // dependências do efeito e viraria laço infinito de requisições. É a mesma
  // armadilha já documentada no `TicketsManagerTabs` e na Agenda.
  const avisar = useRef(onResumo);
  avisar.current = onResumo;

  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const { data } = await api.get("/tags/list");
        if (vivo) setTags(Array.isArray(data) ? data : data?.tags || []);
      } catch (err) {
        if (vivo) setTags([]);
      }
    })();
    return () => {
      vivo = false;
    };
  }, []);

  /*
   * A prévia é refeita a cada mudança do filtro, com meia segundo de espera.
   *
   * `JSON.stringify` nas dependências de propósito: `filtros` é um objeto novo
   * a cada render do pai, e por referência o efeito rodaria para sempre.
   */
  const filtrosSerializados = JSON.stringify(filtros || {});

  /*
   * Lista importada: o total é o número de contatos DA LISTA. Antes este ramo
   * só zerava o resumo local e não avisava o pai — e o pai ficava com o total
   * da base inteira, calculado quando o modal abriu no modo "filtrar a base".
   * O popup de custo mostrava esse número (12 mil numa lista de 26), embora o
   * disparo saia só para a lista.
   */
  useEffect(() => {
    if (origem !== "list") return undefined;

    if (avisar.current) avisar.current(null);
    setResumo(null);
    if (!contactListId) return undefined;

    let vivo = true;
    setCarregando(true);
    (async () => {
      try {
        const { data } = await api.get("/contact-list-items", {
          params: { contactListId, pageNumber: 1 },
        });
        if (!vivo) return;
        const lista = (listas || []).find((l) => l.id === contactListId);
        const total = Number(data?.count) || 0;
        const novo = {
          total,
          semNome: 0,
          descricao: lista ? `Lista "${lista.name}"` : "Lista importada",
        };
        setResumo(novo);
        if (avisar.current) avisar.current(novo);
      } catch (err) {
        if (vivo) setResumo(null);
      } finally {
        if (vivo) setCarregando(false);
      }
    })();
    return () => {
      vivo = false;
    };
    // `listas` só serve ao rótulo; o total depende da lista escolhida.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [origem, contactListId]);

  useEffect(() => {
    if (origem !== "contacts") {
      if (origem !== "list") setResumo(null);
      return undefined;
    }

    let vivo = true;
    setCarregando(true);

    const relogio = setTimeout(async () => {
      try {
        const { data } = await api.post("/campaigns/audience/preview", {
          filtros: JSON.parse(filtrosSerializados),
        });
        if (!vivo) return;
        setResumo(data);
        if (avisar.current) avisar.current(data);
      } catch (err) {
        if (vivo) setResumo(null);
      } finally {
        if (vivo) setCarregando(false);
      }
    }, ESPERA_DA_PREVIA);

    return () => {
      vivo = false;
      clearTimeout(relogio);
    };
  }, [origem, filtrosSerializados]);

  const mudar = (campo) => (valor) =>
    onChangeFiltros({ ...(filtros || {}), [campo]: valor });

  const porIds = (ids) => tags.filter((t) => (ids || []).includes(t.id));

  return (
    <div className={classes.bloco}>
      <RadioGroup
        row
        value={modo}
        onChange={(e) => trocarModo(e.target.value)}
      >
        <FormControlLabel
          value="contacts"
          control={<Radio color="primary" />}
          label="Filtrar a base de contatos"
          disabled={disabled}
        />
        <FormControlLabel
          value="escolher"
          control={<Radio color="primary" />}
          label="Escolher contatos"
          disabled={disabled}
        />
        <FormControlLabel
          value="list"
          control={<Radio color="primary" />}
          label="Usar uma lista importada"
          disabled={disabled}
        />
      </RadioGroup>

      {modo === "escolher" ? (
        <Paper variant="outlined" className={classes.resumo}>
          <div style={{ flex: 1 }}>
            <Typography variant="body2">
              {(filtros?.contactIds || []).length
                ? `${(filtros.contactIds || []).length.toLocaleString(
                    "pt-BR"
                  )} contato(s) escolhido(s).`
                : "Nenhum contato escolhido ainda."}
            </Typography>
            <Typography variant="caption" color="textSecondary">
              Marque quem deve receber, um a um. Sem ninguém marcado a campanha
              não sai para ninguém.
            </Typography>
          </div>
          <Button
            variant="outlined"
            color="primary"
            onClick={() => setDialogo("escolher")}
            disabled={disabled}
          >
            Escolher contatos
          </Button>
        </Paper>
      ) : modo === "list" ? (
        <TextField
          select
          fullWidth
          variant="outlined"
          size="small"
          label="Lista de contatos"
          value={contactListId || ""}
          onChange={(e) => onChangeContactList(e.target.value)}
          disabled={disabled}
          helperText="A lista é uma fotografia: quem entrar na base depois não recebe."
        >
          {listas.map((l) => (
            <MenuItem key={l.id} value={l.id}>
              {l.name}
            </MenuItem>
          ))}
        </TextField>
      ) : (
        <Grid container spacing={1}>
          <Grid item xs={12} sm={8}>
            <Autocomplete
              multiple
              size="small"
              options={tags}
              getOptionLabel={(t) => t.name || ""}
              value={porIds(filtros?.tagIds)}
              onChange={(e, novas) =>
                mudar("tagIds")(novas.map((t) => t.id))
              }
              disabled={disabled}
              renderTags={(valores, getTagProps) =>
                valores.map((t, i) => (
                  <Chip
                    size="small"
                    label={t.name}
                    {...getTagProps({ index: i })}
                  />
                ))
              }
              renderInput={(params) => (
                <TextField
                  {...params}
                  variant="outlined"
                  label="Com as etiquetas"
                  placeholder="qualquer etiqueta"
                  helperText="A etiqueta é do atendimento — inclui as colunas do funil."
                />
              )}
            />
          </Grid>

          <Grid item xs={12} sm={4}>
            <TextField
              select
              fullWidth
              variant="outlined"
              size="small"
              label="Cruzamento"
              value={filtros?.tagMode || "any"}
              onChange={(e) => mudar("tagMode")(e.target.value)}
              disabled={disabled || !(filtros?.tagIds || []).length}
              helperText=" "
            >
              <MenuItem value="any">Qualquer uma</MenuItem>
              <MenuItem value="all">Todas</MenuItem>
            </TextField>
          </Grid>

          <Grid item xs={12}>
            <Autocomplete
              multiple
              size="small"
              options={tags}
              getOptionLabel={(t) => t.name || ""}
              value={porIds(filtros?.tagIdsExcluidos)}
              onChange={(e, novas) =>
                mudar("tagIdsExcluidos")(novas.map((t) => t.id))
              }
              disabled={disabled}
              renderTags={(valores, getTagProps) =>
                valores.map((t, i) => (
                  <Chip
                    size="small"
                    label={t.name}
                    {...getTagProps({ index: i })}
                  />
                ))
              }
              renderInput={(params) => (
                <TextField
                  {...params}
                  variant="outlined"
                  label="Excluindo quem tem"
                  /*
                    Não existe descadastro de WhatsApp neste CRM. Este campo é o
                    freio que dá para ter com o que já existe: a loja cria uma
                    etiqueta "Não perturbe" e a põe aqui. Vale dizer isso na
                    tela — quem não souber, não usa.
                  */
                  helperText='Crie uma etiqueta "Não perturbe" e use aqui: cliente incomodado bloqueia o número, e bloqueio derruba a qualidade na Meta.'
                />
              )}
            />
          </Grid>

          {/*
            O seletor de conexão só aparece onde há mais de uma — a mesma régua
            do filtro da lista de atendimentos. Numa empresa de conexão única
            ele teria uma opção que não separa nada.
          */}
          {(whatsApps || []).length > 1 && (
            <Grid item xs={12}>
              <Autocomplete
                multiple
                size="small"
                options={whatsApps || []}
                getOptionLabel={(w) => w.name || ""}
                value={(whatsApps || []).filter((w) =>
                  (filtros?.whatsappIds || []).includes(w.id)
                )}
                onChange={(e, novas) =>
                  mudar("whatsappIds")(novas.map((w) => w.id))
                }
                disabled={disabled}
                renderInput={(params) => (
                  <TextField
                    {...params}
                    variant="outlined"
                    label="Que entraram pela conexão"
                    placeholder="qualquer conexão"
                  />
                )}
              />
            </Grid>
          )}

          <Grid item xs={6} sm={3}>
            <TextField
              fullWidth
              type="date"
              variant="outlined"
              size="small"
              label="Cadastrado de"
              InputLabelProps={{ shrink: true }}
              value={filtros?.criadoDe || ""}
              onChange={(e) => mudar("criadoDe")(e.target.value)}
              disabled={disabled}
            />
          </Grid>
          <Grid item xs={6} sm={3}>
            <TextField
              fullWidth
              type="date"
              variant="outlined"
              size="small"
              label="Cadastrado até"
              InputLabelProps={{ shrink: true }}
              value={filtros?.criadoAte || ""}
              onChange={(e) => mudar("criadoAte")(e.target.value)}
              disabled={disabled}
            />
          </Grid>
          <Grid item xs={6} sm={3}>
            <TextField
              fullWidth
              type="date"
              variant="outlined"
              size="small"
              label="Escreveu de"
              InputLabelProps={{ shrink: true }}
              value={filtros?.interagiuDe || ""}
              onChange={(e) => mudar("interagiuDe")(e.target.value)}
              disabled={disabled}
            />
          </Grid>
          <Grid item xs={6} sm={3}>
            <TextField
              fullWidth
              type="date"
              variant="outlined"
              size="small"
              label="Escreveu até"
              InputLabelProps={{ shrink: true }}
              value={filtros?.interagiuAte || ""}
              onChange={(e) => mudar("interagiuAte")(e.target.value)}
              disabled={disabled}
            />
          </Grid>
        </Grid>
      )}

      {origem === "list" && contactListId && (
        <Paper variant="outlined" className={classes.resumo}>
          {carregando ? (
            <CircularProgress size={22} />
          ) : (
            <span className={classes.numero}>
              {resumo ? resumo.total.toLocaleString("pt-BR") : "—"}
            </span>
          )}
          <div>
            <Typography variant="body2">
              {carregando
                ? "contando…"
                : resumo?.total === 1
                ? "contato receberá esta campanha"
                : "contatos receberão esta campanha"}
            </Typography>
            <Typography variant="caption" color="textSecondary">
              {resumo?.descricao}
            </Typography>
          </div>
          <Button
            variant="outlined"
            size="small"
            style={{ marginLeft: "auto" }}
            component="a"
            href={`/contact-lists/${contactListId}/contacts`}
            target="_blank"
            rel="noopener noreferrer"
          >
            Ver contatos da lista
          </Button>
        </Paper>
      )}

      {origem === "contacts" && (
        <Paper variant="outlined" className={classes.resumo}>
          {carregando ? (
            <CircularProgress size={22} />
          ) : (
            <span className={classes.numero}>
              {resumo ? resumo.total.toLocaleString("pt-BR") : "—"}
            </span>
          )}
          <div>
            <Typography variant="body2">
              {carregando
                ? "contando…"
                : resumo?.total === 1
                ? "contato receberá esta campanha"
                : "contatos receberão esta campanha"}
            </Typography>
            {/*
              O filtro escrito por extenso não é enfeite: "todos os contatos da
              empresa" é o disparo mais caro que existe aqui, e ele precisa
              estar dito com todas as letras antes de alguém salvar.
            */}
            <Typography variant="caption" color="textSecondary">
              {resumo?.descricao}
            </Typography>
            {resumo?.semNome > 0 && (
              <Typography
                variant="caption"
                color="textSecondary"
                className={classes.legenda}
              >
                {resumo.semNome.toLocaleString("pt-BR")} deles estão salvos só
                com o número.
              </Typography>
            )}
          </div>

          {/*
            Revisar o resultado do filtro: tirar da lista quem não deve
            receber. Só no modo filtro — no "escolher" a lista JÁ é a pessoa
            marcando um a um.
          */}
          {modo === "contacts" && (
            <Button
              variant="outlined"
              size="small"
              style={{ marginLeft: "auto" }}
              onClick={() => setDialogo("revisar")}
              disabled={disabled || !resumo?.total}
            >
              Revisar a lista
            </Button>
          )}
        </Paper>
      )}

      <ContatosDoPublicoDialog
        open={Boolean(dialogo)}
        modo={dialogo || "escolher"}
        filtros={filtros || {}}
        onChangeFiltros={onChangeFiltros}
        onClose={() => setDialogo(null)}
      />
    </div>
  );
};

export default CampaignAudience;
