import React, { useState } from "react";

import TextField from "@material-ui/core/TextField";
import Switch from "@material-ui/core/Switch";
import FormControlLabel from "@material-ui/core/FormControlLabel";
import Typography from "@material-ui/core/Typography";
import Button from "@material-ui/core/Button";
import Grid from "@material-ui/core/Grid";
import CircularProgress from "@material-ui/core/CircularProgress";
import { makeStyles } from "@material-ui/core/styles";
import { toast } from "react-toastify";

import api from "../../services/api";
import toastError from "../../errors/toastError";

const useStyles = makeStyles((theme) => ({
  explicacao: {
    color: theme.palette.tintaSuave,
    display: "block",
    marginBottom: theme.spacing(1),
  },
  regra: {
    borderLeft: `3px solid ${theme.palette.divider}`,
    paddingLeft: theme.spacing(1.5),
    marginBottom: theme.spacing(2),
  },
  situacao: { display: "block", margin: "4px 0", fontWeight: 600 },
  emAnalise: { color: theme.palette.warning.dark },
  reprovado: { color: theme.palette.error.main },
  aprovado: { color: theme.palette.success.dark },
}));

const situacaoDoTemplate = (status) => {
  switch (status?.situacao) {
    case "em_analise":
      return { classe: "emAnalise", texto: "Template em análise na Meta. Quando aprovar, o lembrete passa a alcançar quem está com a janela de 24h fechada." };
    case "reprovado":
      return { classe: "reprovado", texto: `A Meta reprovou este template${status.detalhe ? ` (${status.detalhe})` : ""}. Crie outro com um nome diferente.` };
    case "aprovado":
      return { classe: "aprovado", texto: "Template aprovado na Meta." };
    case "nao_existe":
      return { classe: "reprovado", texto: "Este template não existe na conta da Meta desta loja. Crie-o abaixo." };
    default:
      return null;
  }
};

const numeros = (texto) =>
  String(texto || "")
    .split(/[^\d]+/)
    .map(Number)
    .filter((n) => Number.isFinite(n) && n > 0);

/**
 * Template de UMA regra (orçamento ou retirada): nome, situação na Meta e o
 * botão de criar com o texto sugerido. Fora da janela de 24h é o template que
 * alcança o cliente de balcão; dentro dela sai o texto livre.
 */
const TemplateDaRegra = ({ regra, config, status, sugestao, onCriado }) => {
  const classes = useStyles();
  const [corpo, setCorpo] = useState(sugestao?.corpo || "");
  const [criando, setCriando] = useState(false);
  const nome = config.template?.name || "";
  const st = status && status.nome === nome ? status : null;
  const situacao = nome ? situacaoDoTemplate(st) : null;
  const podeCriar = !nome || (st && ["nao_existe", "reprovado"].includes(st.situacao));

  const criar = async () => {
    setCriando(true);
    try {
      const { data } = await api.post("/service-orders/lembretes/template", {
        regra,
        nome: sugestao?.nome,
        corpo,
        variaveis: sugestao?.variaveis,
      });
      onCriado({ name: data.name, languageCode: "pt_BR", variables: sugestao?.variaveis || [] });
      toast.success("Template criado e enviado para aprovação da Meta (categoria Utilidade).");
    } catch (err) {
      toastError(err);
    } finally {
      setCriando(false);
    }
  };

  return (
    <>
      {nome ? (
        <Typography variant="caption" className={classes.explicacao}>
          Template para a janela fechada: <strong>{nome}</strong> (
          {(config.template?.variables || []).map((v, i) => `{{${i + 1}}} = ${v}`).join(", ")})
        </Typography>
      ) : (
        <Typography variant="caption" className={classes.explicacao}>
          Sem template, o lembrete só sai para quem falou com a loja nas últimas 24h (regra da Meta).
        </Typography>
      )}
      {situacao && (
        <Typography variant="caption" className={`${classes.situacao} ${classes[situacao.classe]}`}>
          {situacao.texto}
        </Typography>
      )}
      {podeCriar && (
        <div style={{ marginTop: 4 }}>
          <TextField
            label="Texto do template (para criar na Meta)"
            value={corpo}
            onChange={(e) => setCorpo(e.target.value)}
            variant="outlined"
            margin="dense"
            fullWidth
            multiline
            minRows={2}
            helperText={`Posições: ${(sugestao?.variaveis || []).map((v, i) => `{{${i + 1}}} = ${v}`).join(", ")}. O texto não se edita depois de enviado.`}
          />
          <Button
            size="small"
            variant="outlined"
            color="primary"
            disabled={criando}
            onClick={criar}
            startIcon={criando ? <CircularProgress size={16} /> : undefined}
          >
            Criar template ({sugestao?.nome})
          </Button>
        </div>
      )}
    </>
  );
};

/**
 * Régua de lembretes da O.S. (2026-11-30): orçamento sem resposta, pronto sem
 * retirada e abandono. Só vale para O.S. que chegar ao status DEPOIS de a régua
 * ser ligada; só sai em dia útil; quem conversou com a loja nas últimas 48h
 * fica para o dia seguinte.
 */
const LembretesDaOsSection = ({ config, statusNaMeta, sugestoes, onChange }) => {
  const classes = useStyles();
  const [diasTexto, setDiasTexto] = useState((config.orcamento?.dias || []).join(", "));

  const mexer = (regra, campos) => onChange({ ...config, [regra]: { ...config[regra], ...campos } });

  return (
    <>
      <Typography variant="caption" className={classes.explicacao}>
        Mensagens automáticas para quem não respondeu o orçamento ou não veio buscar o aparelho. Saem só de
        segunda a sexta, às 10h30, e só para O.S. que entrar na situação depois de você ligar
        {config.ativadoEm ? ` (ligado em ${new Date(config.ativadoEm).toLocaleDateString("pt-BR")})` : ""}. Quem
        conversou com a loja nas últimas 48h fica para o dia seguinte. Variáveis do texto:{" "}
        {"{{cliente}}, {{numero}}, {{equipamento}}, {{total}}, {{retirada_ate}}"}.
      </Typography>

      <div className={classes.regra}>
        <FormControlLabel
          control={<Switch color="primary" checked={!!config.orcamento?.enabled} onChange={(e) => mexer("orcamento", { enabled: e.target.checked })} />}
          label="Lembrar o orçamento sem resposta"
        />
        {config.orcamento?.enabled && (
          <>
            <Grid container spacing={1}>
              <Grid item xs={7} sm={5}>
                <TextField
                  label="Dias após enviar (ex.: 7, 15)"
                  value={diasTexto}
                  onChange={(e) => setDiasTexto(e.target.value)}
                  onBlur={() => {
                    const lista = numeros(diasTexto);
                    mexer("orcamento", { dias: lista });
                    setDiasTexto(lista.join(", "));
                  }}
                  variant="outlined"
                  margin="dense"
                  fullWidth
                />
              </Grid>
              <Grid item xs={5} sm={4}>
                <TextField
                  label="Depois, a cada (dias)"
                  type="number"
                  value={config.orcamento.repetirCadaDias ?? 7}
                  onChange={(e) => mexer("orcamento", { repetirCadaDias: Number(e.target.value) })}
                  variant="outlined"
                  margin="dense"
                  fullWidth
                  helperText="0 = não repete"
                  inputProps={{ min: 0, max: 60 }}
                />
              </Grid>
            </Grid>
            <TextField
              label="Mensagem (janela de 24h aberta)"
              value={config.orcamento.texto || ""}
              onChange={(e) => mexer("orcamento", { texto: e.target.value })}
              variant="outlined"
              margin="dense"
              fullWidth
              multiline
              minRows={2}
            />
            <TemplateDaRegra
              regra="orcamento"
              config={config.orcamento}
              status={statusNaMeta?.orcamento}
              sugestao={sugestoes?.orcamento}
              onCriado={(template) => mexer("orcamento", { template })}
            />
          </>
        )}
      </div>

      <div className={classes.regra}>
        <FormControlLabel
          control={<Switch color="primary" checked={!!config.retirada?.enabled} onChange={(e) => mexer("retirada", { enabled: e.target.checked })} />}
          label="Lembrar a retirada do aparelho pronto (O.S. concluída)"
        />
        {config.retirada?.enabled && (
          <>
            <Grid container spacing={1}>
              <Grid item xs={6} sm={4}>
                <TextField
                  label="A cada (dias)"
                  type="number"
                  value={config.retirada.cadaDias ?? 7}
                  onChange={(e) => mexer("retirada", { cadaDias: Number(e.target.value) })}
                  variant="outlined"
                  margin="dense"
                  fullWidth
                  inputProps={{ min: 1, max: 60 }}
                />
              </Grid>
            </Grid>
            <TextField
              label="Mensagem (janela de 24h aberta)"
              value={config.retirada.texto || ""}
              onChange={(e) => mexer("retirada", { texto: e.target.value })}
              variant="outlined"
              margin="dense"
              fullWidth
              multiline
              minRows={2}
            />
            <Typography variant="caption" className={classes.explicacao}>
              Para parar os lembretes, marque <strong>Cliente retirou</strong> na O.S. quando ele vier buscar.
            </Typography>
            <TemplateDaRegra
              regra="retirada"
              config={config.retirada}
              status={statusNaMeta?.retirada}
              sugestao={sugestoes?.retirada}
              onCriado={(template) => mexer("retirada", { template })}
            />
          </>
        )}
      </div>

      <div className={classes.regra}>
        <FormControlLabel
          control={<Switch color="primary" checked={!!config.abandono?.enabled} onChange={(e) => mexer("abandono", { enabled: e.target.checked })} />}
          label="Marcar como abandonado quando ficar pronto e não for retirado"
        />
        {config.abandono?.enabled && (
          <Grid container spacing={1}>
            <Grid item xs={6} sm={4}>
              <TextField
                label="Depois de (dias)"
                type="number"
                value={config.abandono.dias ?? 90}
                onChange={(e) => mexer("abandono", { dias: Number(e.target.value) })}
                variant="outlined"
                margin="dense"
                fullWidth
                inputProps={{ min: 15, max: 365 }}
                helperText="Cria uma tarefa para a oficina"
              />
            </Grid>
          </Grid>
        )}
      </div>

      <Typography variant="subtitle2" style={{ marginTop: 8 }}>
        Alertas para a equipe
      </Typography>
      <Typography variant="caption" className={classes.explicacao}>
        Não vão para o cliente: viram tarefa no CRM para o técnico da O.S. (ou para a equipe, se não houver técnico) e
        avisam na hora.
      </Typography>
      <div className={classes.regra}>
        <FormControlLabel
          control={
            <Switch
              color="primary"
              checked={!!config.equipe?.exigirPrazoAoAprovar}
              onChange={(e) => onChange({ ...config, equipe: { ...config.equipe, exigirPrazoAoAprovar: e.target.checked } })}
            />
          }
          label="Exigir previsão de entrega (dia útil) para aprovar a O.S."
        />
        <FormControlLabel
          control={
            <Switch
              color="primary"
              checked={!!config.equipe?.exigirEntradaCompleta}
              onChange={(e) => onChange({ ...config, equipe: { ...config.equipe, exigirEntradaCompleta: e.target.checked } })}
            />
          }
          label="Só abrir O.S. com telefone, equipamento, defeito e fotos de entrada"
        />
        <FormControlLabel
          control={
            <Switch
              color="primary"
              checked={!!config.equipe?.exigirConferenciaNaEntrega}
              onChange={(e) => onChange({ ...config, equipe: { ...config.equipe, exigirConferenciaNaEntrega: e.target.checked } })}
            />
          }
          label="Entregar só com todos os acessórios conferidos e a 2ª conferência de outra pessoa"
        />
        <FormControlLabel
          control={
            <Switch
              color="primary"
              checked={!!config.equipe?.fotosNoAviso}
              onChange={(e) => onChange({ ...config, equipe: { ...config.equipe, fotosNoAviso: e.target.checked } })}
            />
          }
          label="Mandar as fotos do reparo junto com o aviso de situação ao cliente"
        />
        <FormControlLabel
          control={
            <Switch
              color="primary"
              checked={!!config.equipe?.avisarProntoQuandoTodos}
              onChange={(e) => onChange({ ...config, equipe: { ...config.equipe, avisarProntoQuandoTodos: e.target.checked } })}
            />
          }
          label="Cliente com outro equipamento em serviço: avisar “pronto” só quando todos ficarem prontos"
        />
        <FormControlLabel
          control={
            <Switch
              color="primary"
              checked={!!config.equipe?.alertaVespera}
              onChange={(e) => onChange({ ...config, equipe: { ...config.equipe, alertaVespera: e.target.checked } })}
            />
          }
          label="Avisar o técnico no dia útil anterior ao prazo, se a O.S. não estiver pronta"
        />
        <FormControlLabel
          control={
            <Switch
              color="primary"
              checked={!!config.equipe?.alertaOrcamentoAtrasado}
              onChange={(e) => onChange({ ...config, equipe: { ...config.equipe, alertaOrcamentoAtrasado: e.target.checked } })}
            />
          }
          label="Avisar quando a O.S. ficar sem orçamento por mais de"
        />
        {config.equipe?.alertaOrcamentoAtrasado && (
          <Grid container spacing={1}>
            <Grid item xs={6} sm={4}>
              <TextField
                label="Dias úteis"
                type="number"
                value={config.equipe.diasUteisOrcamento ?? 2}
                onChange={(e) => onChange({ ...config, equipe: { ...config.equipe, diasUteisOrcamento: Number(e.target.value) } })}
                variant="outlined"
                margin="dense"
                fullWidth
                inputProps={{ min: 1, max: 30 }}
              />
            </Grid>
          </Grid>
        )}
        <FormControlLabel
          control={
            <Switch
              color="primary"
              checked={!!config.equipe?.agendaDaPrevisao}
              onChange={(e) => onChange({ ...config, equipe: { ...config.equipe, agendaDaPrevisao: e.target.checked } })}
            />
          }
          label="Colocar a previsão de entrega na agenda Google (compromisso de 1 hora)"
        />
        {config.equipe?.agendaDaPrevisao && (
          <Grid container spacing={1}>
            <Grid item xs={6} sm={4}>
              <TextField
                label="Horário do compromisso"
                type="time"
                value={config.equipe.agendaHora || "09:00"}
                onChange={(e) => onChange({ ...config, equipe: { ...config.equipe, agendaHora: e.target.value } })}
                variant="outlined"
                margin="dense"
                fullWidth
                InputLabelProps={{ shrink: true }}
                helperText="Dura 1 hora, no dia da previsão"
              />
            </Grid>
          </Grid>
        )}
        {config.equipe?.agendaDaPrevisao && (
          <Typography variant="caption" className={classes.explicacao}>
            Vai para a agenda conectada em Agendamentos (é preciso conectar com permissão para marcar compromissos).
            Mudou a data, o compromisso muda junto; O.S. concluída, reprovada, sem reparo ou excluída sai da agenda. Vale
            para as O.S. salvas depois de ligar.
          </Typography>
        )}
      </div>
    </>
  );
};

export default LembretesDaOsSection;
