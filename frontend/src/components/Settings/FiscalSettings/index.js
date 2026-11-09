import React, { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "react-toastify";

import { makeStyles } from "@material-ui/core/styles";
import Button from "@material-ui/core/Button";
import CircularProgress from "@material-ui/core/CircularProgress";
import Link from "@material-ui/core/Link";
import MenuItem from "@material-ui/core/MenuItem";
import Paper from "@material-ui/core/Paper";
import TextField from "@material-ui/core/TextField";
import Switch from "@material-ui/core/Switch";
import FormControlLabel from "@material-ui/core/FormControlLabel";
import Typography from "@material-ui/core/Typography";
import InfoOutlinedIcon from "@material-ui/icons/InfoOutlined";
import WarningOutlinedIcon from "@material-ui/icons/ReportProblemOutlined";
import CheckCircleOutlineIcon from "@material-ui/icons/CheckCircleOutline";

import ConfirmationModal from "../../ConfirmationModal";
import toastError from "../../../errors/toastError";
import api from "../../../services/api";

/**
 * Configuração fiscal da empresa — NFS-e pelo padrão nacional (DPS).
 *
 * Fase 1: só a configuração. Nada é emitido daqui.
 *
 * O certificado e a senha nunca voltam do servidor: a tela recebe só o que se
 * lê deles (titular, CNPJ, validade).
 */

const AJUDA_PORTAL = "https://www.gov.br/nfse/pt-br";

const useStyles = makeStyles(theme => ({
  cartao: {
    padding: theme.spacing(2),
    marginBottom: theme.spacing(2),
    background: theme.palette.superficie
  },
  titulo: {
    fontWeight: 700,
    color: theme.palette.tinta,
    marginBottom: theme.spacing(0.5)
  },
  apoio: { color: theme.palette.tintaSuave },
  campos: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
    gap: theme.spacing(2),
    alignItems: "start",
    marginTop: theme.spacing(2)
  },
  largo: { gridColumn: "1 / -1" },
  aviso: {
    display: "flex",
    gap: theme.spacing(1),
    alignItems: "flex-start",
    padding: theme.spacing(1.5),
    borderRadius: 6,
    marginTop: theme.spacing(1.5),
    border: `1px solid ${theme.palette.borda}`
  },
  avisoLaranja: {
    background: "#FFF4E5",
    color: "#1A1A1A",
    borderColor: "#F5C07A"
  },
  avisoVerde: {
    background: "#EAF7EE",
    color: "#1A1A1A",
    borderColor: "#9BD3AE"
  },
  acoes: {
    display: "flex",
    gap: theme.spacing(1),
    flexWrap: "wrap",
    marginTop: theme.spacing(2)
  }
}));

const CAMPOS = [
  "ambiente",
  "cnpj",
  "inscricaoMunicipal",
  "codigoMunicipio",
  "simplesNacional",
  "regimeApuracaoSN",
  "regimeEspecial",
  "serieDps",
  "proximoNumeroDps",
  "codigoServico",
  "codigoServicoMunicipal",
  "descricaoServico",
  "aliquotaIss",
  "tributacaoIss",
  "tipoImunidade",
  "codigoNbs",
  "percentualTributosSN",
  "ibsCbsCst",
  "ibsCbsClassTrib",
  "ibsCbsIndOp",
  "templateNotaNome",
  "templateNotaIdioma"
];

const paraFormulario = cfg => {
  const form = {};
  CAMPOS.forEach(c => {
    const v = cfg?.[c];
    form[c] = v === null || v === undefined ? "" : String(v);
  });
  form.permitirAtendentes = Boolean(cfg?.permitirAtendentes);
  form.issRetidoPeloTomador = Boolean(cfg?.issRetidoPeloTomador);
  if (!form.tributacaoIss) form.tributacaoIss = "1";
  return form;
};

const formatarData = valor => {
  if (!valor) return "—";
  try {
    return new Date(valor).toLocaleDateString("pt-BR");
  } catch {
    return "—";
  }
};

const FiscalSettings = () => {
  const classes = useStyles();
  const arquivoRef = useRef(null);

  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [enviandoCert, setEnviandoCert] = useState(false);
  const [confirmarRemocao, setConfirmarRemocao] = useState(false);

  const [opcoes, setOpcoes] = useState({
    simplesNacional: [],
    regimeApuracaoSN: [],
    regimeEspecial: [],
    tributacaoIss: [],
    tipoImunidade: []
  });
  const [cfg, setCfg] = useState(null);
  const [form, setForm] = useState(paraFormulario(null));
  const [arquivo, setArquivo] = useState(null);
  // Template da nota (fora da janela de 24h): situação na Meta e criação.
  const [template, setTemplate] = useState(null);
  const [nomeNovoTemplate, setNomeNovoTemplate] = useState("");
  const [criandoTemplate, setCriandoTemplate] = useState(false);
  const [senha, setSenha] = useState("");

  const aplicar = useCallback(configuracao => {
    setCfg(configuracao);
    setForm(paraFormulario(configuracao));
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const { data } = await api.get("/fiscal-settings");
        setOpcoes(data.opcoes);
        aplicar(data.configuracao);
      } catch (err) {
        toastError(err);
      } finally {
        setCarregando(false);
      }
    })();
  }, [aplicar]);

  const carregarTemplate = useCallback(async () => {
    try {
      const { data } = await api.get("/fiscal-settings/template");
      setTemplate(data);
      setNomeNovoTemplate(atual => atual || data.nomeSugerido || "");
    } catch {
      setTemplate(null);
    }
  }, []);

  useEffect(() => {
    carregarTemplate();
  }, [carregarTemplate]);

  const criarTemplate = async () => {
    setCriandoTemplate(true);
    try {
      const { data } = await api.post("/fiscal-settings/template", { nome: nomeNovoTemplate });
      toast.success(
        `Template "${data.nome}" criado na Meta (${data.status}). Ele passa a valer quando for aprovado.`
      );
      setForm(atual => ({ ...atual, templateNotaNome: data.nome, templateNotaIdioma: "pt_BR" }));
      setCfg(atual => (atual ? { ...atual, templateNotaNome: data.nome } : atual));
      carregarTemplate();
    } catch (err) {
      toastError(err);
    } finally {
      setCriandoTemplate(false);
    }
  };

  const campo = chave => evento =>
    setForm(atual => ({ ...atual, [chave]: evento.target.value }));

  const salvar = async () => {
    setSalvando(true);
    try {
      const { data } = await api.put("/fiscal-settings", form);
      aplicar(data);
      toast.success("Configuração fiscal salva.");
    } catch (err) {
      toastError(err);
    } finally {
      setSalvando(false);
    }
  };

  const enviarCertificado = async () => {
    if (!arquivo) {
      toast.warn("Escolha o arquivo do certificado (.pfx ou .p12).");
      return;
    }
    if (!senha) {
      toast.warn("Informe a senha do certificado.");
      return;
    }
    setEnviandoCert(true);
    try {
      const corpo = new FormData();
      corpo.append("certificado", arquivo);
      corpo.append("senha", senha);
      const { data } = await api.post("/fiscal-settings/certificate", corpo);
      // Só o certificado mudou: o resto do formulário fica como a pessoa deixou.
      setCfg(data);
      setArquivo(null);
      setSenha("");
      if (arquivoRef.current) arquivoRef.current.value = "";
      toast.success("Certificado guardado.");
    } catch (err) {
      toastError(err);
    } finally {
      setEnviandoCert(false);
    }
  };

  const removerCertificado = async () => {
    try {
      const { data } = await api.delete("/fiscal-settings/certificate");
      setCfg(data);
      toast.success("Certificado removido.");
    } catch (err) {
      toastError(err);
    }
  };

  if (carregando) return <CircularProgress size={24} />;

  const ehMeEpp = form.simplesNacional === "3";
  const faltando = cfg?.faltando || [];
  const avisos = cfg?.avisos || [];
  const avisosTributacao = cfg?.avisosTributacao || [];

  return (
    <div>
      <Paper className={classes.cartao} variant="outlined">
        <Typography variant="subtitle1" className={classes.titulo}>
          Nota fiscal de serviço (NFS-e) — padrão nacional
        </Typography>
        <Typography variant="body2" className={classes.apoio}>
          Configuração para emitir NFS-e pelo Portal Nacional. As configurações
          antigas da prefeitura deixam de valer: ao migrar, revise e selecione de
          novo os dados da empresa. <strong>Na dúvida sobre qualquer campo,
          consulte o seu contador.</strong> Não sabe o que preencher?{" "}
          <Link href={AJUDA_PORTAL} target="_blank" rel="noopener noreferrer">
            Central de ajuda da NFS-e Nacional
          </Link>
          .
        </Typography>

        {faltando.length > 0 ? (
          <div className={`${classes.aviso} ${classes.avisoLaranja}`}>
            <InfoOutlinedIcon fontSize="small" />
            <Typography variant="body2">
              Para emitir ainda falta: {faltando.join(", ")}.
            </Typography>
          </div>
        ) : (
          <div className={`${classes.aviso} ${classes.avisoVerde}`}>
            <CheckCircleOutlineIcon fontSize="small" />
            <Typography variant="body2">
              Configuração completa. A nota é emitida pela O.S.
            </Typography>
          </div>
        )}

        {avisosTributacao.map(a => (
          <div key={a} className={`${classes.aviso} ${classes.avisoLaranja}`}>
            <InfoOutlinedIcon fontSize="small" />
            <Typography variant="body2">{a}</Typography>
          </div>
        ))}

        <div className={classes.campos}>
          <TextField
            select
            label="Ambiente"
            variant="outlined"
            size="small"
            value={form.ambiente}
            onChange={campo("ambiente")}
            helperText="Homologação é o teste do portal, sem valor fiscal."
          >
            <MenuItem value="homologacao">Homologação (teste)</MenuItem>
            <MenuItem value="producao">Produção</MenuItem>
          </TextField>
          <TextField
            label="CNPJ"
            variant="outlined"
            size="small"
            value={form.cnpj}
            onChange={campo("cnpj")}
          />
          <TextField
            label="Inscrição municipal"
            variant="outlined"
            size="small"
            value={form.inscricaoMunicipal}
            onChange={campo("inscricaoMunicipal")}
          />
          <TextField
            label="Código IBGE do município"
            variant="outlined"
            size="small"
            value={form.codigoMunicipio}
            onChange={campo("codigoMunicipio")}
            helperText="7 dígitos. Ex.: Manaus = 1302603."
          />

          <TextField
            select
            className={classes.largo}
            label="Situação perante o Simples Nacional"
            variant="outlined"
            size="small"
            value={form.simplesNacional}
            onChange={campo("simplesNacional")}
          >
            <MenuItem value="">
              <em>Selecione</em>
            </MenuItem>
            {opcoes.simplesNacional.map(o => (
              <MenuItem key={o.codigo} value={String(o.codigo)}>
                {o.rotulo}
              </MenuItem>
            ))}
          </TextField>

          {ehMeEpp && (
            <TextField
              select
              className={classes.largo}
              label="Regime de apuração tributária pelo Simples Nacional"
              variant="outlined"
              size="small"
              value={form.regimeApuracaoSN}
              onChange={campo("regimeApuracaoSN")}
              helperText="Na dúvida, consulte o seu contador."
              SelectProps={{ MenuProps: { PaperProps: { style: { maxWidth: 720 } } } }}
            >
              <MenuItem value="">
                <em>Selecione</em>
              </MenuItem>
              {opcoes.regimeApuracaoSN.map(o => (
                <MenuItem
                  key={o.codigo}
                  value={String(o.codigo)}
                  style={{ whiteSpace: "normal" }}
                >
                  {o.rotulo}
                </MenuItem>
              ))}
            </TextField>
          )}

          <TextField
            select
            className={classes.largo}
            label="Regime especial de tributação"
            variant="outlined"
            size="small"
            value={form.regimeEspecial}
            onChange={campo("regimeEspecial")}
            helperText="Para quase toda assistência técnica é “Nenhum”. Na dúvida, consulte o seu contador."
          >
            {opcoes.regimeEspecial.map(o => (
              <MenuItem key={o.codigo} value={String(o.codigo)}>
                {o.rotulo}
              </MenuItem>
            ))}
          </TextField>

          <TextField
            label="Série da NF"
            variant="outlined"
            size="small"
            value={form.serieDps}
            onChange={campo("serieDps")}
            helperText="No padrão nacional, normalmente 1."
          />
          <TextField
            label="Próximo número da DPS"
            variant="outlined"
            size="small"
            value={form.proximoNumeroDps}
            onChange={campo("proximoNumeroDps")}
            helperText="Substitui o número do RPS. Se já emitiu pelo portal ou outro sistema, use o seguinte ao último — número repetido é recusado."
          />
          <TextField
            label="Código de tributação nacional"
            variant="outlined"
            size="small"
            value={form.codigoServico}
            onChange={campo("codigoServico")}
            helperText="6 dígitos (item, subitem e desdobramento da LC 116). Confirme com o contador."
          />
          <TextField
            label="Código de tributação municipal (se houver)"
            variant="outlined"
            size="small"
            value={form.codigoServicoMunicipal}
            onChange={campo("codigoServicoMunicipal")}
          />
          <TextField
            label="Alíquota do ISS (%)"
            variant="outlined"
            size="small"
            value={form.aliquotaIss}
            onChange={campo("aliquotaIss")}
            helperText="Entre 0 e 5."
          />
          <TextField
            label="Código NBS do serviço"
            variant="outlined"
            size="small"
            value={form.codigoNbs}
            onChange={campo("codigoNbs")}
            helperText="9 dígitos. Base do IBS/CBS — peça ao contador."
          />
          <TextField
            select
            label="Tributação do ISS"
            variant="outlined"
            size="small"
            value={form.tributacaoIss}
            onChange={campo("tributacaoIss")}
            helperText="Quase sempre “Operação tributável”."
          >
            {(opcoes.tributacaoIss || []).map(o => (
              <MenuItem key={o.codigo} value={String(o.codigo)}>
                {o.rotulo}
              </MenuItem>
            ))}
          </TextField>
          {form.tributacaoIss === "2" && (
            <TextField
              select
              className={classes.largo}
              label="Tipo de imunidade"
              variant="outlined"
              size="small"
              value={form.tipoImunidade}
              onChange={campo("tipoImunidade")}
            >
              {(opcoes.tipoImunidade || []).map(o => (
                <MenuItem key={o.codigo} value={String(o.codigo)}>
                  {o.rotulo}
                </MenuItem>
              ))}
            </TextField>
          )}
          {form.simplesNacional && form.simplesNacional !== "1" && (
            <TextField
              label="Tributos aproximados (%)"
              variant="outlined"
              size="small"
              value={form.percentualTributosSN}
              onChange={campo("percentualTributosSN")}
              helperText="Lei 12.741: a alíquota efetiva do Simples. Em branco, a nota vai como “não informar”."
            />
          )}
          <TextField
            className={classes.largo}
            label="Descrição padrão do serviço"
            variant="outlined"
            size="small"
            multiline
            minRows={2}
            value={form.descricaoServico}
            onChange={campo("descricaoServico")}
            helperText="Usada na nota quando a O.S. não trouxer descrição própria."
          />
        </div>

        <FormControlLabel
          style={{ marginTop: 12 }}
          control={
            <Switch
              color="primary"
              checked={Boolean(form.issRetidoPeloTomador)}
              onChange={e =>
                setForm(atual => ({ ...atual, issRetidoPeloTomador: e.target.checked }))
              }
            />
          }
          label="O tomador EMPRESA retém o ISS (só vale quando a O.S. tem CNPJ do cliente)"
        />

        <Typography variant="subtitle2" style={{ marginTop: 16 }}>
          IBS e CBS (reforma tributária)
        </Typography>
        <Typography variant="body2" className={classes.apoio}>
          Empresa fora do Simples: obrigatório na nota com competência a partir de
          01/10/2026 (o portal ainda não recusa em 2026). Simples Nacional: a partir
          de 2027. Os códigos vêm do contador; em branco, o grupo não vai na nota.
        </Typography>
        <div className={classes.campos}>
          <TextField
            label="CST do IBS/CBS"
            variant="outlined"
            size="small"
            value={form.ibsCbsCst}
            onChange={campo("ibsCbsCst")}
            helperText="3 dígitos."
          />
          <TextField
            label="Classificação tributária"
            variant="outlined"
            size="small"
            value={form.ibsCbsClassTrib}
            onChange={campo("ibsCbsClassTrib")}
            helperText="cClassTrib, 6 dígitos."
          />
          <TextField
            label="Indicador de operação"
            variant="outlined"
            size="small"
            value={form.ibsCbsIndOp}
            onChange={campo("ibsCbsIndOp")}
            helperText="cIndOp, 6 dígitos (Anexo VII da NT 009)."
          />
        </div>
        {cfg?.leiaute && (
          <Typography variant="body2" className={classes.apoio} style={{ marginTop: 8 }}>
            A próxima nota sai no leiaute{" "}
            <strong>{cfg.leiaute === "nt009" ? "da NT 009 (versão 1.01)" : "da NT 004 (versão 1.00)"}</strong>
            . A produção passa à NT 009 em 01/12/2026, sozinha.
          </Typography>
        )}

        <FormControlLabel
          style={{ marginTop: 12 }}
          control={
            <Switch
              color="primary"
              checked={Boolean(form.permitirAtendentes)}
              onChange={e =>
                setForm(atual => ({ ...atual, permitirAtendentes: e.target.checked }))
              }
            />
          }
          label="Atendentes também emitem, consultam e enviam a nota (cancelar continua só para administradores)"
        />

        <div className={classes.acoes}>
          <Button
            variant="contained"
            color="primary"
            onClick={salvar}
            disabled={salvando}
          >
            {salvando ? "Salvando..." : "Salvar configuração"}
          </Button>
        </div>
      </Paper>

      <Paper className={classes.cartao} variant="outlined">
        <Typography variant="subtitle1" className={classes.titulo}>
          Certificado digital A1
        </Typography>
        <Typography variant="body2" className={classes.apoio}>
          O arquivo .pfx (ou .p12) do e-CNPJ da empresa e a senha dele. Os dois
          ficam cifrados e não voltam para a tela. Certificado A3 (cartão ou
          token) não serve para emissão automática.
        </Typography>

        {cfg?.certificado ? (
          <div className={classes.aviso}>
            <CheckCircleOutlineIcon fontSize="small" />
            <Typography variant="body2">
              <strong>{cfg.certificado.titular || "Certificado"}</strong>
              {cfg.certificado.cnpj ? ` — CNPJ ${cfg.certificado.cnpj}` : ""}
              <br />
              Válido até {formatarData(cfg.certificado.validoAte)} · enviado em{" "}
              {formatarData(cfg.certificado.enviadoEm)}
            </Typography>
          </div>
        ) : (
          <Typography variant="body2" style={{ marginTop: 12 }}>
            Nenhum certificado enviado.
          </Typography>
        )}

        {avisos.map(a => (
          <div key={a} className={`${classes.aviso} ${classes.avisoLaranja}`}>
            <WarningOutlinedIcon fontSize="small" />
            <Typography variant="body2">{a}</Typography>
          </div>
        ))}

        <div className={classes.campos}>
          <TextField
            type="file"
            variant="outlined"
            size="small"
            label={cfg?.certificado ? "Trocar certificado" : "Arquivo do certificado"}
            InputLabelProps={{ shrink: true }}
            inputProps={{ accept: ".pfx,.p12", ref: arquivoRef }}
            onChange={e => setArquivo(e.target.files?.[0] || null)}
          />
          <TextField
            type="password"
            label="Senha do certificado"
            variant="outlined"
            size="small"
            autoComplete="new-password"
            value={senha}
            onChange={e => setSenha(e.target.value)}
          />
        </div>

        <div className={classes.acoes}>
          <Button
            variant="contained"
            color="primary"
            onClick={enviarCertificado}
            disabled={enviandoCert}
          >
            {enviandoCert ? "Conferindo..." : "Enviar certificado"}
          </Button>
          {cfg?.certificado && (
            <Button
              variant="outlined"
              color="primary"
              onClick={() => setConfirmarRemocao(true)}
            >
              Remover certificado
            </Button>
          )}
        </div>
      </Paper>

      <Paper className={classes.cartao} variant="outlined">
        <Typography variant="subtitle1" className={classes.titulo}>
          Enviar a nota fora da janela de 24h
        </Typography>
        <Typography variant="body2" className={classes.apoio}>
          Quando o cliente não escreveu nas últimas 24 horas, o WhatsApp só entrega
          arquivo dentro de um template aprovado pela Meta. Com o template configurado,
          o botão "Enviar ao cliente" da nota passa a funcionar também nesse caso. O
          template custa uma conversa iniciada pela empresa.
        </Typography>

        {template?.corpo && (
          <Typography variant="body2" style={{ marginTop: 12 }}>
            Texto do template: <em>{template.corpo}</em> — com o PDF da nota anexado.
          </Typography>
        )}

        {template?.status && template.status.situacao !== "nao_configurado" && (
          <div
            className={`${classes.aviso} ${
              template.status.situacao === "aprovado" ? classes.avisoVerde : classes.avisoLaranja
            }`}
          >
            <InfoOutlinedIcon fontSize="small" />
            <Typography variant="body2">
              Template "{cfg?.templateNotaNome}":{" "}
              {{
                aprovado: "aprovado — a nota já sai por ele.",
                em_analise: "em análise na Meta. Costuma levar minutos; às vezes horas.",
                reprovado: `reprovado${template.status.detalhe ? ` (${template.status.detalhe})` : ""}. Crie outro com nome diferente.`,
                sem_documento: "aprovado sem cabeçalho de documento — não leva o PDF. Crie outro.",
                nao_existe: "não existe nesta conta. Crie abaixo.",
                desconhecido: "não deu para consultar a Meta agora."
              }[template.status.situacao] || template.status.situacao}
            </Typography>
          </div>
        )}

        <div className={classes.campos}>
          <TextField
            label="Nome do template já aprovado (opcional)"
            variant="outlined"
            size="small"
            value={form.templateNotaNome}
            onChange={campo("templateNotaNome")}
            helperText="Se a loja já tem um template com PDF no cabeçalho e as variáveis {{1}} nome e {{2}} número da nota. Salve a configuração depois."
          />
          <TextField
            label="Nome do template a criar"
            variant="outlined"
            size="small"
            value={nomeNovoTemplate}
            onChange={e => setNomeNovoTemplate(e.target.value)}
            helperText="Só minúsculas, números e sublinhado. O texto é o mostrado acima."
          />
        </div>
        <div className={classes.acoes}>
          <Button
            variant="outlined"
            color="primary"
            onClick={criarTemplate}
            disabled={criandoTemplate || !nomeNovoTemplate.trim()}
          >
            {criandoTemplate ? "Criando..." : "Criar o template na Meta"}
          </Button>
        </div>
      </Paper>

      <ConfirmationModal
        title="Remover o certificado?"
        open={confirmarRemocao}
        onClose={() => setConfirmarRemocao(false)}
        onConfirm={removerCertificado}
      >
        Sem o certificado a empresa não consegue emitir nota. Você pode enviar
        outro depois.
      </ConfirmationModal>
    </div>
  );
};

export default FiscalSettings;
