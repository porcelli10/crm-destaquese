import React, { useCallback, useEffect, useState } from "react";

import Dialog from "@material-ui/core/Dialog";
import DialogTitle from "@material-ui/core/DialogTitle";
import DialogContent from "@material-ui/core/DialogContent";
import DialogActions from "@material-ui/core/DialogActions";
import Button from "@material-ui/core/Button";
import TextField from "@material-ui/core/TextField";
import Tabs from "@material-ui/core/Tabs";
import Tab from "@material-ui/core/Tab";
import Grid from "@material-ui/core/Grid";
import Typography from "@material-ui/core/Typography";
import FormControlLabel from "@material-ui/core/FormControlLabel";
import Switch from "@material-ui/core/Switch";
import CircularProgress from "@material-ui/core/CircularProgress";
import Table from "@material-ui/core/Table";
import TableBody from "@material-ui/core/TableBody";
import TableCell from "@material-ui/core/TableCell";
import TableRow from "@material-ui/core/TableRow";
import { makeStyles } from "@material-ui/core/styles";

import { toast } from "react-toastify";

import api from "../../services/api";
import toastError from "../../errors/toastError";

const useStyles = makeStyles((theme) => ({
  secao: {
    fontSize: 11,
    fontWeight: 700,
    letterSpacing: 1.2,
    textTransform: "uppercase",
    color: theme.palette.primary.main,
    borderBottom: `1px solid ${theme.palette.primary.main}`,
    paddingBottom: 4,
    marginTop: theme.spacing(2),
    marginBottom: theme.spacing(1),
  },
  dica: {
    fontSize: "0.75rem",
    color: theme.palette.text.secondary,
    marginTop: theme.spacing(0.5),
  },
  aviso: {
    fontSize: "0.75rem",
    // Fundo claro fixo pede tinta fixa: herdar a cor do tema deixaria texto
    // quase branco sobre pastel no modo escuro.
    color: "#1A1A1A",
    background: "#FEF3C7",
    border: "1px solid #FCD34D",
    borderRadius: 4,
    padding: theme.spacing(1, 1.5),
    marginTop: theme.spacing(1),
  },
  erro: {
    fontSize: "0.75rem",
    color: "#1A1A1A",
    background: "#FEE2E2",
    border: "1px solid #FCA5A5",
    borderRadius: 4,
    padding: theme.spacing(1, 1.5),
    marginTop: theme.spacing(1),
  },
  arquivo: {
    fontSize: "0.8125rem",
    marginLeft: theme.spacing(1.5),
    color: theme.palette.text.secondary,
  },
  numero: {
    fontVariantNumeric: "tabular-nums",
    fontWeight: 700,
  },
  bruto: {
    fontFamily: "monospace",
    fontSize: "0.6875rem",
    whiteSpace: "pre-wrap",
    wordBreak: "break-all",
    maxHeight: 160,
    overflowY: "auto",
    background: theme.palette.superficie2,
    border: `1px solid ${theme.palette.borda}`,
    borderRadius: 4,
    padding: theme.spacing(1),
  },
}));

const ROTULOS = {
  codigo: "Código (vira o SKU)",
  nome: "Descrição",
  quantidade: "Quantidade em estoque",
  precoVenda: "Preço de venda",
  precoCusto: "Custo",
  categoria: "Categoria",
  marca: "Marca",
  unidade: "Unidade",
  codigoBarras: "Código de barras",
  estoqueMinimo: "Estoque mínimo",
  ativo: "Ativo",
};

/** O que a rodada fez, em números — o mesmo painel para os dois caminhos. */
const Resumo = ({ resumo, classes }) => {
  if (!resumo) return null;

  const linhas = [
    ["Itens recebidos", resumo.total],
    ["Produtos criados", resumo.criados],
    ["Preços atualizados", resumo.atualizados],
    ["Saldos ajustados", resumo.saldoAjustado],
    ["Sem código (pulados)", resumo.semCodigo],
    ["Sem quantidade (saldo não tocado)", resumo.semQuantidade],
    ["Existem aqui e não vieram", resumo.naoVieram],
    ["Falhas", resumo.falhas?.length || 0],
  ];

  return (
    <>
      <div className={classes.secao}>
        {resumo.simulado ? "Simulação — nada foi gravado" : "Resultado"}
      </div>
      <Table size="small">
        <TableBody>
          {linhas.map(([rotulo, valor]) => (
            <TableRow key={rotulo}>
              <TableCell style={{ borderBottom: "none", paddingLeft: 0 }}>
                {rotulo}
              </TableCell>
              <TableCell
                align="right"
                className={classes.numero}
                style={{ borderBottom: "none", paddingRight: 0 }}
              >
                {valor ?? 0}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      {resumo.naoVieram > 0 && (
        <div className={classes.aviso}>
          {resumo.naoVieram} produto(s) do seu catálogo não vieram nesta carga.
          Nada foi desativado — confira se o filtro da origem está certo antes
          de mexer neles.
        </div>
      )}

      {resumo.falhas?.length > 0 && (
        <div className={classes.erro}>
          {resumo.falhas
            .slice(0, 5)
            .map((f) => `${f.codigo}: ${f.erro}`)
            .join(" · ")}
          {resumo.falhas.length > 5 &&
            ` (e mais ${resumo.falhas.length - 5})`}
        </div>
      )}
    </>
  );
};

/**
 * Alimenta o estoque de fora, pelos dois caminhos.
 *
 * Planilha e Minha Loja Conectada são abas do MESMO modal de propósito: são
 * duas origens para a mesma operação, e o resultado que elas produzem é lido
 * do mesmo jeito. Dois botões separados na tela dariam a impressão de que uma
 * faz coisa diferente da outra.
 *
 * O saldo entra como AJUSTE (contagem física): a quantidade que vem de fora
 * passa a valer, e o extrato do produto guarda a diferença.
 */
const StockImportModal = ({ open, onClose, onImported }) => {
  const classes = useStyles();

  const [aba, setAba] = useState(0);
  const [carregando, setCarregando] = useState(false);

  // Planilha
  const [arquivo, setArquivo] = useState(null);
  const [resumoPlanilha, setResumoPlanilha] = useState(null);
  const [criarNovos, setCriarNovos] = useState(true);
  const [atualizarPrecos, setAtualizarPrecos] = useState(true);

  // Minha Loja Conectada
  const [integracao, setIntegracao] = useState(null);
  const [baseUrl, setBaseUrl] = useState("");
  const [token, setToken] = useState("");
  const [diagnostico, setDiagnostico] = useState(null);
  const [resumoApi, setResumoApi] = useState(null);

  // PEDRINHO (envio automático)
  const [pedrinho, setPedrinho] = useState(null);

  // Nex (o CRM puxa logando pela loja)
  const [nex, setNex] = useState(null);
  const [nexEmail, setNexEmail] = useState("");
  const [nexSenha, setNexSenha] = useState("");
  const [resumoNex, setResumoNex] = useState(null);

  const carregarIntegracao = useCallback(async () => {
    try {
      const { data } = await api.get("/products/integration");
      setIntegracao(data);
      setBaseUrl(data.baseUrl || "");
    } catch (err) {
      toastError(err);
    }
  }, []);

  const carregarPedrinho = useCallback(async () => {
    try {
      const { data } = await api.get("/products/integration/pedrinho");
      setPedrinho(data);
    } catch (err) {
      toastError(err);
    }
  }, []);

  const carregarNex = useCallback(async () => {
    try {
      const { data } = await api.get("/products/integration/nex");
      setNex(data);
      setNexEmail(data.nexEmail || "");
    } catch (err) {
      toastError(err);
    }
  }, []);

  const salvarNex = async () => {
    setCarregando(true);
    try {
      const { data } = await api.put("/products/integration/nex", {
        email: nexEmail,
        ...(nexSenha ? { senha: nexSenha } : {}),
        active: true,
        updatePrices: nex?.updatePrices ?? false,
        createMissing: nex?.createMissing ?? true,
      });
      setNex(data);
      setNexSenha("");
      toast.success("Nex conectado.");
    } catch (err) {
      toastError(err);
    } finally {
      setCarregando(false);
    }
  };

  const alternarNex = async (campo, valor) => {
    setNex((atual) => ({ ...atual, [campo]: valor }));
    try {
      const { data } = await api.put("/products/integration/nex", { email: nexEmail, [campo]: valor });
      setNex(data);
    } catch (err) {
      toastError(err);
    }
  };

  const sincronizarNex = async (simular) => {
    setCarregando(true);
    try {
      const { data } = await api.post("/products/integration/nex/sync", { simular });
      setResumoNex(data);
      if (!simular) {
        toast.success("Estoque sincronizado com o Nex.");
        if (onImported) await onImported();
      }
      await carregarNex();
    } catch (err) {
      toastError(err);
    } finally {
      setCarregando(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    setArquivo(null);
    setResumoPlanilha(null);
    setResumoApi(null);
    setDiagnostico(null);
    setToken("");
    carregarIntegracao();
    carregarPedrinho();
    carregarNex();
  }, [open, carregarIntegracao, carregarPedrinho, carregarNex]);

  const enviarPlanilha = async (simular) => {
    if (!arquivo) {
      toast.warn("Escolha um arquivo.");
      return;
    }

    const form = new FormData();
    form.append("file", arquivo);
    form.append("criarNovos", criarNovos);
    form.append("atualizarPrecos", atualizarPrecos);
    form.append("simular", simular);

    setCarregando(true);
    try {
      const { data } = await api.post("/products/import", form, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      setResumoPlanilha(data);
      if (!simular) {
        toast.success("Planilha importada.");
        if (onImported) await onImported();
      }
    } catch (err) {
      toastError(err);
    } finally {
      setCarregando(false);
    }
  };

  const salvarIntegracao = async () => {
    setCarregando(true);
    try {
      const { data } = await api.put("/products/integration", {
        baseUrl,
        // Campo em branco mantém o token guardado: quem só troca a URL não
        // deveria precisar do token de novo em mãos.
        ...(token ? { token } : {}),
        active: true,
        updatePrices: integracao?.updatePrices ?? true,
        createMissing: integracao?.createMissing ?? true,
      });
      setIntegracao(data);
      setToken("");
      toast.success("Integração salva.");
    } catch (err) {
      toastError(err);
    } finally {
      setCarregando(false);
    }
  };

  const testar = async () => {
    setCarregando(true);
    setDiagnostico(null);
    try {
      const { data } = await api.post("/products/integration/test", {
        baseUrl,
        ...(token ? { token } : {}),
      });
      setDiagnostico(data);
      toast.success("Conectado.");
    } catch (err) {
      toastError(err);
    } finally {
      setCarregando(false);
    }
  };

  const sincronizar = async (simular) => {
    setCarregando(true);
    try {
      const { data } = await api.post("/products/integration/sync", {
        simular,
      });
      setResumoApi(data);
      if (!simular) {
        toast.success("Estoque sincronizado.");
        if (onImported) await onImported();
      }
      await carregarIntegracao();
    } catch (err) {
      toastError(err);
    } finally {
      setCarregando(false);
    }
  };

  const preenchidos = integracao?.outrasUnidades?.preenchidos ?? 0;
  const totalDeProdutos = integracao?.outrasUnidades?.total ?? 0;
  /*
   * 1,8s por produto, MEDIDO em produção (33 produtos por minuto).
   *
   * Não é a pausa de 1,2s do backend: some a latência da chamada à API deles
   * (~0,6s) e a gravação. Usar só a pausa erra a estimativa em quase metade —
   * e a estimativa existe para o usuário decidir se espera, então errar para
   * menos é pior do que não estimar.
   */
  const estimativaEmMinutos = Math.max(
    1,
    Math.round(((totalDeProdutos - preenchidos) * 1.8) / 60)
  );

  const preencherOutrasUnidades = async () => {
    setCarregando(true);
    try {
      const { data } = await api.post(
        "/products/integration/other-units/fill"
      );

      if (data.iniciado) {
        toast.success(
          "Comecei a preencher. Os números vão aparecendo na tela de Estoque conforme chegam."
        );
      } else {
        toast.info("Já está em andamento.");
      }

      await carregarIntegracao();
    } catch (err) {
      toastError(err);
    } finally {
      setCarregando(false);
    }
  };

  const alternar = async (campo, valor) => {
    setIntegracao((atual) => ({ ...atual, [campo]: valor }));
    try {
      const { data } = await api.put("/products/integration", {
        baseUrl,
        [campo]: valor,
      });
      setIntegracao(data);
    } catch (err) {
      toastError(err);
    }
  };

  /*
   * O endereço que o PEDRINHO precisa conhecer.
   *
   * Sai do MESMO `REACT_APP_BACKEND_URL` que o painel já usa para falar com a
   * API — escrever a URL à mão numa constante daria certo em produção e
   * mandaria o cliente para o servidor errado em homologação, com o estoque
   * indo junto.
   */
  const enderecoDoEnvio = `${process.env.REACT_APP_BACKEND_URL || ""}/api/stock/push`;

  const salvarPedrinho = async (campos) => {
    setCarregando(true);
    try {
      const { data } = await api.put("/products/integration/pedrinho", campos);
      setPedrinho(data);
      return data;
    } catch (err) {
      toastError(err);
      return null;
    } finally {
      setCarregando(false);
    }
  };

  const alternarPedrinho = (campo, valor) => {
    setPedrinho((atual) => ({ ...atual, [campo]: valor }));
    salvarPedrinho({ [campo]: valor });
  };

  const gerarToken = async () => {
    /*
     * A confirmação existe porque girar o token DERRUBA o envio que já está
     * rodando: o PEDRINHO passa a receber 401 até alguém colar o novo lá. Sem
     * o aviso, o clique curioso pararia a alimentação do estoque e o sintoma
     * só apareceria na madrugada seguinte.
     */
    if (
      pedrinho?.inboundToken &&
      !window.confirm(
        "Gerar um token novo invalida o atual. O PEDRINHO vai parar de enviar até você colar o novo token lá. Continuar?"
      )
    ) {
      return;
    }

    const data = await salvarPedrinho({
      rotacionarToken: Boolean(pedrinho?.inboundToken),
      active: true,
    });

    if (data) toast.success("Token gerado. Copie e cole no PEDRINHO.");
  };

  const copiar = (texto, oque) => {
    /*
     * A área de transferência não existe em contexto inseguro (http) nem em
     * alguns navegadores embutidos. Sem a guarda, o `.then` cairia sobre
     * `undefined` e o clique viraria erro de JavaScript — pior do que o botão
     * não fazer nada. Mesma guarda do `RouletteQrModal`.
     */
    if (!navigator.clipboard) {
      toast.info("Selecione o texto e copie à mão.");
      return;
    }

    navigator.clipboard.writeText(texto).then(
      () => toast.success(`${oque} copiado.`),
      () => toast.error("Não deu para copiar. Selecione o texto à mão.")
    );
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth scroll="paper">
      <DialogTitle>Alimentar o estoque</DialogTitle>

      <DialogContent dividers>
        <Tabs
          value={aba}
          onChange={(e, v) => setAba(v)}
          indicatorColor="primary"
          textColor="primary"
        >
          <Tab label="Planilha (CSV/Excel)" />
          <Tab label="Minha Loja Conectada" />
          <Tab label="PEDRINHO (envio automático)" />
          <Tab label="Nex (puxar automático)" />
        </Tabs>

        <div className={classes.aviso}>
          A quantidade que vier de fora passa a ser o saldo do produto, como
          uma contagem física — o extrato guarda a diferença. O produto é
          encontrado pelo <strong>código</strong>; item sem código é pulado, e
          nada é desativado por não ter vindo na carga.
        </div>

        {aba === 0 && (
          <>
            <div className={classes.secao}>Arquivo</div>

            <Button variant="outlined" color="primary" component="label">
              Escolher arquivo
              <input
                type="file"
                hidden
                accept=".csv,.xls,.xlsx,text/csv"
                onChange={(e) => {
                  setArquivo(e.target.files?.[0] || null);
                  setResumoPlanilha(null);
                }}
              />
            </Button>
            <span className={classes.arquivo}>
              {arquivo ? arquivo.name : "Nenhum arquivo escolhido"}
            </span>

            <Typography className={classes.dica}>
              A primeira linha precisa ser o cabeçalho. Reconheço as colunas
              pelo nome: código/ref/sku, descrição/nome, quantidade/qtde/
              estoque, preço, custo, categoria, unidade, código de barras.
              Coluna de quantidade ausente significa que o saldo não é tocado.
            </Typography>

            <div className={classes.secao}>O que fazer com o que vier</div>
            <FormControlLabel
              control={
                <Switch
                  size="small"
                  color="primary"
                  checked={criarNovos}
                  onChange={(e) => setCriarNovos(e.target.checked)}
                />
              }
              label="Cadastrar produtos que ainda não existem aqui"
            />
            <FormControlLabel
              control={
                <Switch
                  size="small"
                  color="primary"
                  checked={atualizarPrecos}
                  onChange={(e) => setAtualizarPrecos(e.target.checked)}
                />
              }
              label="Atualizar preço e custo dos que já existem"
            />
            <Typography className={classes.dica}>
              O nome do produto nunca é sobrescrito: quem renomeou uma peça
              aqui fez isso para achá-la.
            </Typography>

            <Resumo resumo={resumoPlanilha} classes={classes} />
          </>
        )}

        {aba === 1 && (
          <>
            <div className={classes.secao}>Conexão</div>

            <Grid container spacing={2}>
              <Grid item xs={12} sm={7}>
                <TextField
                  label="Endereço do sistema"
                  placeholder="https://suaempresa.minhalojaconectada.com.br"
                  variant="outlined"
                  size="small"
                  fullWidth
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  helperText="Sem /api e sem barra no fim."
                />
              </Grid>
              <Grid item xs={12} sm={5}>
                <TextField
                  label="Token"
                  type="password"
                  variant="outlined"
                  size="small"
                  fullWidth
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder={
                    integracao?.hasToken ? "Guardado — deixe em branco" : ""
                  }
                  helperText={
                    integracao?.hasToken
                      ? "Preencha só para trocar."
                      : "O token é emitido pelo Minha Loja Conectada."
                  }
                />
              </Grid>
            </Grid>

            <div style={{ marginTop: 12 }}>
              <Button
                variant="outlined"
                color="primary"
                onClick={testar}
                disabled={carregando || !baseUrl}
              >
                Testar conexão
              </Button>
              <Button
                variant="outlined"
                color="primary"
                style={{ marginLeft: 8 }}
                onClick={salvarIntegracao}
                disabled={carregando || !baseUrl}
              >
                Salvar
              </Button>
            </div>

            {integracao?.lastError && (
              <div className={classes.erro}>{integracao.lastError}</div>
            )}

            {integracao?.lastSyncAt && (
              <Typography className={classes.dica}>
                Última sincronização:{" "}
                {new Date(integracao.lastSyncAt).toLocaleString("pt-BR")}
              </Typography>
            )}

            {diagnostico && (
              <>
                <div className={classes.secao}>
                  O que eu reconheci num produto de verdade
                </div>
                <Table size="small">
                  <TableBody>
                    {Object.entries(ROTULOS).map(([campo, rotulo]) => (
                      <TableRow key={campo}>
                        <TableCell style={{ borderBottom: "none", paddingLeft: 0 }}>
                          {rotulo}
                        </TableCell>
                        <TableCell
                          align="right"
                          style={{ borderBottom: "none", paddingRight: 0 }}
                        >
                          {diagnostico.reconhecido?.[campo] || "não veio"}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>

                {!diagnostico.reconhecido?.quantidade && (
                  <div className={classes.erro}>
                    Não achei a quantidade. O saldo NÃO será alterado enquanto
                    isso — confira abaixo como o campo se chama de verdade e me
                    avise para eu incluir o nome.
                  </div>
                )}

                <Typography className={classes.dica}>
                  Produto usado no teste (resposta crua da API):
                </Typography>
                <div className={classes.bruto}>
                  {JSON.stringify(diagnostico.amostra, null, 2)}
                </div>
              </>
            )}

            <div className={classes.secao}>O que fazer com o que vier</div>
            <FormControlLabel
              control={
                <Switch
                  size="small"
                  color="primary"
                  checked={integracao?.createMissing ?? true}
                  onChange={(e) => alternar("createMissing", e.target.checked)}
                />
              }
              label="Cadastrar produtos que ainda não existem aqui"
            />
            <FormControlLabel
              control={
                <Switch
                  size="small"
                  color="primary"
                  checked={integracao?.updatePrices ?? true}
                  onChange={(e) => alternar("updatePrices", e.target.checked)}
                />
              }
              label="Atualizar preço e custo dos que já existem"
            />

            <div style={{ marginTop: 12 }}>
              <Button
                variant="outlined"
                color="primary"
                onClick={() => sincronizar(true)}
                disabled={carregando || !integracao?.hasToken}
              >
                Simular
              </Button>
              <Button
                variant="contained"
                color="primary"
                style={{ marginLeft: 8 }}
                onClick={() => sincronizar(false)}
                disabled={carregando || !integracao?.hasToken}
              >
                Puxar estoque agora
              </Button>
            </div>

            <Resumo resumo={resumoApi} classes={classes} />

            <div className={classes.secao}>Saldo das outras unidades</div>

            <Typography className={classes.dica}>
              {preenchidos} de {totalDeProdutos} produtos já têm o saldo das
              outras unidades na tela de Estoque.
            </Typography>

            <div className={classes.aviso}>
              Este número vem de um endereço da API que responde{" "}
              <strong>um produto por chamada</strong>, e o Minha Loja Conectada
              aceita 60 chamadas por minuto. Por isso o catálogo inteiro é
              preenchido devagar, ao fundo — cerca de 33 produtos por minuto,
              ou {estimativaEmMinutos} min para o que falta. Roda sozinho todos
              os dias às 3h. Você pode fechar esta janela; não precisa ficar
              esperando.
            </div>

            <Button
              variant="outlined"
              color="primary"
              style={{ marginTop: 8 }}
              onClick={preencherOutrasUnidades}
              disabled={
                carregando ||
                !integracao?.hasToken ||
                integracao?.outrasUnidades?.emAndamento
              }
            >
              {integracao?.outrasUnidades?.emAndamento
                ? "Preenchendo..."
                : "Preencher agora"}
            </Button>
          </>
        )}

        {aba === 2 && (
          <>
            <div className={classes.secao}>Como funciona</div>

            <Typography className={classes.dica}>
              Aqui o CRM não vai buscar nada: é o PEDRINHO que{" "}
              <strong>envia</strong> a lista do Nextar para cá, na hora que ele
              rodar. O Nextar fica na máquina da loja, sem endereço para o CRM
              chamar — e é por isso que a direção é essa, e não a das outras
              duas abas.
            </Typography>

            <Typography className={classes.dica}>
              Ele manda as colunas do jeito que o Nextar exporta (Código, Nome,
              Estoque, Preço, Preço de custo…). Não é preciso renomear nada.
            </Typography>

            <div className={classes.secao}>Endereço para onde enviar</div>

            <Grid container spacing={1} alignItems="center">
              <Grid item xs={12} sm={9}>
                <TextField
                  variant="outlined"
                  size="small"
                  fullWidth
                  value={enderecoDoEnvio}
                  InputProps={{ readOnly: true }}
                />
              </Grid>
              <Grid item xs={12} sm={3}>
                <Button
                  variant="outlined"
                  color="primary"
                  fullWidth
                  onClick={() => copiar(enderecoDoEnvio, "Endereço")}
                >
                  Copiar
                </Button>
              </Grid>
            </Grid>

            <div className={classes.secao}>Token</div>

            {pedrinho?.inboundToken ? (
              <>
                <div className={classes.bruto}>{pedrinho.inboundToken}</div>
                <div style={{ marginTop: 8 }}>
                  <Button
                    variant="outlined"
                    color="primary"
                    onClick={() => copiar(pedrinho.inboundToken, "Token")}
                  >
                    Copiar token
                  </Button>
                  <Button
                    variant="outlined"
                    color="secondary"
                    style={{ marginLeft: 8 }}
                    onClick={gerarToken}
                    disabled={carregando}
                  >
                    Gerar outro
                  </Button>
                </div>
                <Typography className={classes.dica}>
                  Cole no PEDRINHO como{" "}
                  <strong>Authorization: Bearer &lt;token&gt;</strong>. Ele vale
                  só para esta empresa e só serve para enviar estoque.
                </Typography>
              </>
            ) : (
              <>
                <Typography className={classes.dica}>
                  Ainda não existe token para esta empresa. Gere um e cole no
                  PEDRINHO.
                </Typography>
                <Button
                  variant="contained"
                  color="primary"
                  style={{ marginTop: 8 }}
                  onClick={gerarToken}
                  disabled={carregando}
                >
                  Gerar token
                </Button>
              </>
            )}

            {pedrinho?.inboundToken && (
              <>
                <div className={classes.secao}>O que fazer com o que chegar</div>

                <FormControlLabel
                  control={
                    <Switch
                      size="small"
                      color="primary"
                      checked={pedrinho?.active ?? false}
                      onChange={(e) => alternarPedrinho("active", e.target.checked)}
                    />
                  }
                  label="Aceitar envios (desligado, todo envio é recusado)"
                />
                <FormControlLabel
                  control={
                    <Switch
                      size="small"
                      color="primary"
                      checked={pedrinho?.createMissing ?? true}
                      onChange={(e) =>
                        alternarPedrinho("createMissing", e.target.checked)
                      }
                    />
                  }
                  label="Cadastrar produtos que ainda não existem aqui"
                />
                <FormControlLabel
                  control={
                    <Switch
                      size="small"
                      color="primary"
                      checked={pedrinho?.updatePrices ?? false}
                      onChange={(e) =>
                        alternarPedrinho("updatePrices", e.target.checked)
                      }
                    />
                  }
                  label="Atualizar preço e custo dos que já existem"
                />

                <div className={classes.aviso}>
                  O preço vem <strong>desligado</strong> nesta aba, ao
                  contrário das outras duas. O Nextar exporta{" "}
                  <strong>R$ 0,00</strong> no produto que ninguém precificou, e
                  zero não é "não informado" — ligando a chave, esses produtos
                  passam a valer zero aqui também.
                </div>
              </>
            )}

            {pedrinho?.lastError && (
              <div className={classes.erro}>{pedrinho.lastError}</div>
            )}

            {pedrinho?.lastSyncAt && (
              <Typography className={classes.dica}>
                Último envio recebido:{" "}
                {new Date(pedrinho.lastSyncAt).toLocaleString("pt-BR")}
              </Typography>
            )}

            <Resumo resumo={pedrinho?.lastResult} classes={classes} />
          </>
        )}

        {aba === 3 && (
          <>
            <div className={classes.aviso}>
              Aqui o CRM entra no Nex com o login da loja e{" "}
              <strong>puxa o estoque sozinho</strong> — nada é instalado no
              computador da loja. A busca roda no nosso servidor.
            </div>

            <div className={classes.secao}>Login do Nex</div>

            <Grid container spacing={2}>
              <Grid item xs={12} sm={6}>
                <TextField
                  label="E-mail do Nex"
                  variant="outlined"
                  size="small"
                  fullWidth
                  value={nexEmail}
                  onChange={(e) => setNexEmail(e.target.value)}
                />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField
                  label="Senha do Nex"
                  type="password"
                  variant="outlined"
                  size="small"
                  fullWidth
                  value={nexSenha}
                  onChange={(e) => setNexSenha(e.target.value)}
                  placeholder={nex?.hasNexPassword ? "Guardada — deixe em branco" : ""}
                  helperText={
                    nex?.hasNexPassword
                      ? "Preencha só para trocar. A senha fica cifrada e nunca volta pela tela."
                      : "A senha fica cifrada no servidor e nunca volta pela tela."
                  }
                />
              </Grid>
            </Grid>

            <div style={{ marginTop: 12 }}>
              <Button
                variant="outlined"
                color="primary"
                onClick={salvarNex}
                disabled={carregando || !nexEmail}
              >
                Salvar login
              </Button>
            </div>

            {nex?.lastError && <div className={classes.erro}>{nex.lastError}</div>}

            {nex?.lastSyncAt && (
              <Typography className={classes.dica}>
                Última sincronização:{" "}
                {new Date(nex.lastSyncAt).toLocaleString("pt-BR")}
              </Typography>
            )}

            <div className={classes.secao}>O que fazer com o que vier</div>
            <FormControlLabel
              control={
                <Switch
                  size="small"
                  color="primary"
                  checked={nex?.createMissing ?? true}
                  onChange={(e) => alternarNex("createMissing", e.target.checked)}
                />
              }
              label="Cadastrar produtos que ainda não existem aqui"
            />
            <FormControlLabel
              control={
                <Switch
                  size="small"
                  color="primary"
                  checked={nex?.updatePrices ?? false}
                  onChange={(e) => alternarNex("updatePrices", e.target.checked)}
                />
              }
              label="Atualizar preço e custo dos que já existem"
            />

            <div className={classes.aviso}>
              O preço vem <strong>desligado</strong> por padrão: produto sem
              preço no Nex passaria a valer zero aqui se a chave estivesse ligada.
            </div>

            <div style={{ marginTop: 12 }}>
              <Button
                variant="outlined"
                color="primary"
                onClick={() => sincronizarNex(true)}
                disabled={carregando || !nex?.hasNexPassword}
              >
                Simular
              </Button>
              <Button
                variant="contained"
                color="primary"
                style={{ marginLeft: 8 }}
                onClick={() => sincronizarNex(false)}
                disabled={carregando || !nex?.hasNexPassword}
              >
                Puxar estoque agora
              </Button>
            </div>

            <Resumo resumo={resumoNex} classes={classes} />
          </>
        )}
      </DialogContent>

      <DialogActions>
        {carregando && <CircularProgress size={20} />}
        <Button onClick={onClose} disabled={carregando} color="secondary">
          Fechar
        </Button>
        {aba === 0 && (
          <>
            <Button
              variant="outlined"
              color="primary"
              onClick={() => enviarPlanilha(true)}
              disabled={carregando || !arquivo}
            >
              Simular
            </Button>
            <Button
              variant="contained"
              color="primary"
              onClick={() => enviarPlanilha(false)}
              disabled={carregando || !arquivo}
            >
              Importar
            </Button>
          </>
        )}
      </DialogActions>
    </Dialog>
  );
};

export default StockImportModal;
