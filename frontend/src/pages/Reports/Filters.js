import React, { useContext, useEffect, useState } from "react";

import Paper from "@material-ui/core/Paper";
import Grid from "@material-ui/core/Grid";
import TextField from "@material-ui/core/TextField";
import MenuItem from "@material-ui/core/MenuItem";
import Chip from "@material-ui/core/Chip";
import Autocomplete from "@material-ui/lab/Autocomplete";
import { makeStyles } from "@material-ui/core/styles";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import tagTones from "../../helpers/tagTones";
import { WhatsAppsContext } from "../../context/WhatsApp/WhatsAppsContext";
import {
  OPCOES_DE_PLATAFORMA,
  rotuloDaPlataforma,
} from "../../helpers/origemDoLead";
import { RESULTADOS } from "../../helpers/resultadoDoMotivo";

const useStyles = makeStyles((theme) => ({
  paper: {
    padding: theme.spacing(2),
    marginBottom: theme.spacing(2),
    borderRadius: 14,
    border:
      `1px solid ${theme.palette.borda}`,
  },
  legend: {
    fontSize: "0.6875rem",
    fontWeight: 700,
    textTransform: "uppercase",
    letterSpacing: "0.075em",
    color: theme.palette.type === "light" ? "#6B6B6B" : theme.palette.tintaSuave,
    marginBottom: theme.spacing(1.5),
  },
}));

/**
 * Autocomplete múltiplo controlado. Os quatro filtros de lista (etiqueta, fila,
 * atendente, conexão) são o mesmo campo com opções diferentes — um componente
 * só evita quatro blocos quase idênticos divergindo com o tempo.
 *
 * `chipColor` existe porque só a etiqueta tem cor escolhida pelo usuário; nos
 * outros o chip usa o cinza neutro que `tagTones` devolve para cor dessaturada.
 */
const MultiSelect = ({
  label,
  placeholder,
  options,
  value,
  onChange,
  renderOption,
}) => (
  <Autocomplete
    multiple
    size="small"
    options={options}
    value={value}
    onChange={(e, selected) => onChange(selected)}
    getOptionLabel={(option) => option.name || ""}
    getOptionSelected={(option, selected) => option.id === selected.id}
    renderOption={renderOption}
    renderTags={(selected, getTagProps) =>
      selected.map((option, index) => {
        const tones = tagTones(option.color || "#BFBFBF");
        return (
          <Chip
            variant="outlined"
            size="small"
            label={option.name}
            style={{
              backgroundColor: tones.background,
              color: tones.text,
              borderColor: tones.border,
            }}
            {...getTagProps({ index })}
          />
        );
      })
    }
    renderInput={(params) => (
      <TextField
        {...params}
        variant="outlined"
        label={label}
        placeholder={value.length ? undefined : placeholder}
        InputLabelProps={{ shrink: true }}
      />
    )}
  />
);

const Filters = ({ values, onChange }) => {
  const classes = useStyles();
  const { whatsApps } = useContext(WhatsAppsContext);

  const [tags, setTags] = useState([]);
  const [queues, setQueues] = useState([]);
  const [users, setUsers] = useState([]);
  const [closeReasons, setCloseReasons] = useState([]);
  const [campaigns, setCampaigns] = useState([]);
  const [pages, setPages] = useState([]);

  useEffect(() => {
    const loadOptions = async () => {
      try {
        const [tagList, queueList, userList, reasonList, campaignList] =
          await Promise.all([
            api.get("/tags/list"),
            api.get("/queue"),
            api.get("/users/list"),
            // Inclui os DESATIVADOS: eles saíram do modal de finalizar, mas
            // continuam explicando meses de atendimento — sem eles no filtro,
            // a barra do gráfico não teria como ser aberta.
            api.get("/ticket-close-reasons", { params: { all: true } }),
            // As campanhas da base INTEIRA, não do período: quem abre a tela
            // em setembro precisa poder escolher a campanha que rodou em
            // julho. O rótulo é o mesmo da tabela "Fechamento por campanha".
            api.get("/reports/campaigns"),
          ]);
        setTags(tagList.data || []);
        setQueues(queueList.data || []);
        setCloseReasons(reasonList.data?.reasons || []);
        setCampaigns(
          (campaignList.data || []).map((c) => ({
            // O id É o nome: é por ele que o servidor filtra (ver
            // `condicaoDeCampanha`), e é o que a linha da tabela de campanhas
            // manda ao clicar em "ver leads".
            id: c.title,
            // Origem confirmada sem nome de campanha cai no nome da
            // plataforma ("google") — 611 leads assim só na IBTECH. Na opção
            // isso vira uma frase; o id continua sendo o rótulo cru, que é o
            // que o servidor compara.
            name:
              c.title === c.platform
                ? `${rotuloDaPlataforma(c.platform)} (sem nome de campanha)`
                : c.title,
            platform: c.platform,
            leads: c.leads,
          }))
        );
        setUsers(
          (userList.data || []).map((user) => ({
            id: user.id,
            name: user.name,
          }))
        );
      } catch (err) {
        toastError(err);
      }
    };
    loadOptions();

    // As páginas do site vêm à parte: só existem nas empresas cuja landing
    // registra o clique, e uma falha aqui não pode apagar as outras opções.
    api
      .get("/reports/pages")
      .then(({ data }) =>
        setPages(
          (data || []).map((p) => ({
            // O id É a página: é por ela que o servidor filtra.
            id: p.page,
            name: p.page,
            leads: p.leads,
          }))
        )
      )
      .catch(() => setPages([]));
  }, []);

  const set = (field) => (value) => onChange({ ...values, [field]: value });

  const connections = (whatsApps || []).map((whatsApp) => ({
    id: whatsApp.id,
    name: whatsApp.name,
  }));

  return (
    <Paper className={classes.paper} elevation={0}>
      <div className={classes.legend}>Filtros</div>

      <Grid container spacing={2}>
        <Grid item xs={12} sm={6} md={3}>
          <TextField
            fullWidth
            variant="outlined"
            size="small"
            type="date"
            label="De"
            value={values.dateFrom}
            onChange={(e) => set("dateFrom")(e.target.value)}
            InputLabelProps={{ shrink: true }}
          />
        </Grid>

        <Grid item xs={12} sm={6} md={3}>
          <TextField
            fullWidth
            variant="outlined"
            size="small"
            type="date"
            label="Até"
            value={values.dateTo}
            onChange={(e) => set("dateTo")(e.target.value)}
            InputLabelProps={{ shrink: true }}
          />
        </Grid>

        <Grid item xs={12} sm={6} md={3}>
          <TextField
            select
            fullWidth
            variant="outlined"
            size="small"
            label="Situação"
            value={values.status}
            onChange={(e) => set("status")(e.target.value)}
            InputLabelProps={{ shrink: true }}
          >
            <MenuItem value="">Todas</MenuItem>
            <MenuItem value="pending">FixIA</MenuItem>
            <MenuItem value="open">Equipe</MenuItem>
            <MenuItem value="closed">Finalizado</MenuItem>
          </TextField>
        </Grid>

        <Grid item xs={12} sm={6} md={3}>
          <TextField
            select
            fullWidth
            variant="outlined"
            size="small"
            label="Combinar etiquetas"
            value={values.tagMode}
            onChange={(e) => set("tagMode")(e.target.value)}
            InputLabelProps={{ shrink: true }}
            // Sem isso o usuário não sabe se marcar duas etiquetas soma ou
            // cruza — e o número muda muito conforme a resposta.
            helperText={
              values.tagMode === "all"
                ? "Só atendimentos com todas as etiquetas marcadas"
                : "Atendimentos com pelo menos uma das etiquetas"
            }
          >
            <MenuItem value="any">Qualquer uma</MenuItem>
            <MenuItem value="all">Todas</MenuItem>
          </TextField>
        </Grid>

        <Grid item xs={12} md={4}>
          <MultiSelect
            label="Etiquetas"
            placeholder="Todas as etiquetas"
            options={tags}
            value={values.tags}
            onChange={set("tags")}
          />
        </Grid>

        <Grid item xs={12} sm={6} md={2}>
          {/* De onde o lead veio. A lista é fixa (não vem da API) porque as
              plataformas são um vocabulário fechado do sistema, não um
              cadastro do cliente — é a mesma razão de o filtro de Situação não
              buscar nada. */}
          <MultiSelect
            label="Origem"
            placeholder="Todas"
            options={OPCOES_DE_PLATAFORMA}
            value={values.platforms}
            onChange={set("platforms")}
          />
        </Grid>

        <Grid item xs={12} md={4}>
          {/* Uma campanha específica — o que o filtro de Origem (plataforma)
              não separa: a Meta sozinha tem dezenas de anúncios na IBTECH. As
              opções vêm do servidor com o MESMO rótulo da tabela "Fechamento
              por campanha", então escolher uma aqui devolve exatamente os
              leads que a linha dela soma. */}
          <MultiSelect
            label="Campanha"
            placeholder="Todas as campanhas"
            options={campaigns}
            value={values.campaigns}
            onChange={set("campaigns")}
            renderOption={(option) => (
              <div style={{ lineHeight: 1.25 }}>
                <div>{option.name}</div>
                <div style={{ fontSize: "0.75rem", opacity: 0.7 }}>
                  {rotuloDaPlataforma(option.platform)} · {option.leads} lead
                  {option.leads === 1 ? "" : "s"}
                </div>
              </div>
            )}
          />
        </Grid>

        {/* A página do site de onde o lead clicou (só quem veio pelo clique
            registrado da landing). Só aparece onde há página: nas outras
            empresas seria um campo que sempre devolve vazio. */}
        {(pages.length > 0 || (values.pages || []).length > 0) && (
          <Grid item xs={12} md={4}>
            <MultiSelect
              label="Página do site"
              placeholder="Todas as páginas"
              options={pages}
              value={values.pages || []}
              onChange={set("pages")}
              renderOption={(option) => (
                <div style={{ lineHeight: 1.25 }}>
                  <div>{option.name}</div>
                  {option.leads !== undefined && (
                    <div style={{ fontSize: "0.75rem", opacity: 0.7 }}>
                      {option.leads} lead{option.leads === 1 ? "" : "s"}
                    </div>
                  )}
                </div>
              )}
            />
          </Grid>
        )}

        <Grid item xs={12} sm={6} md={2}>
          {/* O desfecho do motivo de finalização, pela MESMA régua do cartão
              "Fecharam, vindos de campanha": ganho, perda ou "não conta" vêm
              da classificação em Configurações › Motivos. "Finalizado sem
              motivo" é o quarto caso, e existe porque é o maior — sem ele
              ninguém acha os atendimentos que a cobertura do cartão diz que
              faltam. Escolha única: os quatro são excludentes. */}
          <TextField
            select
            fullWidth
            variant="outlined"
            size="small"
            label="Resultado"
            value={values.outcome}
            onChange={(e) => set("outcome")(e.target.value)}
            InputLabelProps={{ shrink: true }}
          >
            <MenuItem value="">Tanto faz</MenuItem>
            {RESULTADOS.map((r) => (
              <MenuItem key={r.valor} value={r.valor} title={r.ajuda}>
                {r.valor === "ganho" ? "Fecharam (ganho)" : r.rotulo}
              </MenuItem>
            ))}
            <MenuItem value="sem_motivo">Finalizado sem motivo</MenuItem>
          </TextField>
        </Grid>

        <Grid item xs={12} sm={6} md={2}>
          {/* Escolha única, e não múltipla: as quatro respostas são
              excludentes por construção ("só pelo celular" e "pelos dois" não
              se somam), e um campo múltiplo convidaria a marcar as duas e
              esperar um resultado que não existe. */}
          <TextField
            select
            fullWidth
            variant="outlined"
            size="small"
            label="Onde respondeu"
            value={values.answeredVia}
            onChange={(e) => set("answeredVia")(e.target.value)}
            InputLabelProps={{ shrink: true }}
          >
            <MenuItem value="">Tanto faz</MenuItem>
            <MenuItem value="phone">Só pelo celular</MenuItem>
            <MenuItem value="crm">Só pelo CRM</MenuItem>
            <MenuItem value="both">Pelos dois</MenuItem>
            {/* "Nem um nem outro", e não "ninguém respondeu": aqui caem também
                o que a IA respondeu sozinha e o que veio por importação. */}
            <MenuItem value="none">Nem celular nem CRM</MenuItem>
          </TextField>
        </Grid>

        <Grid item xs={12} sm={6} md={2}>
          <TextField
            select
            fullWidth
            variant="outlined"
            size="small"
            label="Agendamento"
            value={values.scheduled}
            onChange={(e) => set("scheduled")(e.target.value)}
            InputLabelProps={{ shrink: true }}
          >
            <MenuItem value="">Tanto faz</MenuItem>
            {/* A régua é a do cartão: tem a data gravada pelo agente OU está na
                coluna "Agendado". Quem decide é o servidor, para o filtro e o
                número acima dele não discordarem. */}
            <MenuItem value="yes">Só quem agendou</MenuItem>
            <MenuItem value="no">Só quem não agendou</MenuItem>
          </TextField>
        </Grid>

        <Grid item xs={12} sm={6} md={2}>
          <TextField
            select
            fullWidth
            variant="outlined"
            size="small"
            label="Fila de Suporte"
            value={values.supportWait}
            onChange={(e) => set("supportWait")(e.target.value)}
            InputLabelProps={{ shrink: true }}
          >
            <MenuItem value="">Tanto faz</MenuItem>
            {/* A régua é a do cartão: entrou na coluna Suporte, ninguém de
                carne e osso respondeu depois disso, e o atendimento não está
                fechado. É por aqui que se acha quem está esperando há dias. */}
            <MenuItem value="waiting">Só os parados sem resposta</MenuItem>
          </TextField>
        </Grid>

        <Grid item xs={12} sm={6} md={2}>
          <MultiSelect
            label="Motivos"
            placeholder="Todos"
            options={closeReasons}
            value={values.closeReasons}
            onChange={set("closeReasons")}
          />
        </Grid>

        <Grid item xs={12} sm={6} md={2}>
          <MultiSelect
            label="Filas"
            placeholder="Todas"
            options={queues}
            value={values.queues}
            onChange={set("queues")}
          />
        </Grid>

        <Grid item xs={12} sm={6} md={2}>
          <MultiSelect
            label="Atendentes"
            placeholder="Todos"
            options={users}
            value={values.users}
            onChange={set("users")}
          />
        </Grid>

        <Grid item xs={12} sm={6} md={2}>
          <MultiSelect
            label="Conexões"
            placeholder="Todas"
            options={connections}
            value={values.whatsapps}
            onChange={set("whatsapps")}
          />
        </Grid>
      </Grid>
    </Paper>
  );
};

export default Filters;
