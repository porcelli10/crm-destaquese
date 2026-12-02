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
import Autocomplete from "@material-ui/lab/Autocomplete";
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

/** O que a rodada fez, em números — o mesmo painel para todas as origens. */
const Resumo = ({ resumo, classes }) => {
  if (!resumo) return null;

  const linhas = [
    ["Itens recebidos", resumo.total],
    ["Produtos criados", resumo.criados],
    ["Preços atualizados", resumo.atualizados],
    ["Saldos ajustados", resumo.saldoAjustado],
    ["Sem código (pulados)", resumo.semCodigo],
    ["Sem nome (pulados)", resumo.semNome],
    ["Sem quantidade (saldo não tocado)", resumo.semQuantidade],
    ["Existem aqui e não vieram", resumo.naoVieram],
    ["Removidos do catálogo", resumo.removidos],
    ["Falhas", resumo.falhas?.length || 0],
    // Só a VIRABC manda: os outros resumos não têm o campo.
    ...(resumo.comPrazo !== undefined ? [["Serviços com prazo", resumo.comPrazo]] : []),
  ];

  /*
   * A lista dos que saíram, com CÓDIGO e nome.
   *
   * O número sozinho não é acionável — "7 produtos" não diz se são peças
   * descontinuadas ou meio catálogo sumindo por um filtro errado. E como a
   * remoção não tem desfazer (o razão do produto vai junto), esta é a única
   * chance de o lojista ver o que saiu.
   */
  const ausentes = resumo.ausentes || [];
  const emCompra = resumo.emCompra || [];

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

      {resumo.total > 0 &&
        !resumo.criados &&
        !resumo.atualizados &&
        !resumo.saldoAjustado &&
        (resumo.semCodigo > 0 || resumo.semNome > 0) && (
          <div className={classes.erro}>
            Nenhum produto entrou.{" "}
            {resumo.semCodigo > 0 &&
              `${resumo.semCodigo} linha(s) sem código: a planilha precisa de uma coluna chamada Código, Ref, Referência ou SKU. `}
            {resumo.semNome > 0 &&
              `${resumo.semNome} linha(s) sem nome: a planilha precisa de uma coluna chamada Descrição, Nome ou Produto. `}
            {resumo.colunas?.length > 0 &&
              `Colunas encontradas: ${resumo.colunas.join(", ")}.`}
          </div>
        )}

      {resumo.total > 0 && resumo.semPreco === resumo.total && (
        <div className={classes.erro}>
          Nenhum preço foi lido: não reconheci a coluna de preço (use Preço,
          Valor, Preço venda, Valor Pix ou Preço à vista). Os preços daqui não
          foram tocados e produtos novos entram sem preço.
          {resumo.colunas?.length > 0 &&
            ` Colunas encontradas: ${resumo.colunas.join(", ")}.`}
        </div>
      )}

      {resumo.nomesDiferentes > 0 && (
        <div className={classes.aviso}>
          {resumo.nomesDiferentes} produto(s) têm na planilha um nome diferente
          do daqui e mantiveram o nome antigo. Para trocar, importe de novo com
          "Atualizar o nome dos que já existem" ligado.
        </div>
      )}

      {resumo.removidos > 0 && (
        <div className={classes.aviso}>
          {resumo.removidos} produto(s) saíram do catálogo por não virem nesta
          carga. O histórico de estoque deles foi junto e isso não tem desfazer
          — se algum foi só desativado na origem, cadastre de novo.
        </div>
      )}

      {resumo.remocaoBloqueada && resumo.naoVieram > 0 && (
        <div className={classes.erro}>
          Nada foi removido: {resumo.remocaoBloqueada}
        </div>
      )}

      {emCompra.length > 0 && (
        <div className={classes.aviso}>
          {emCompra.length} produto(s) não vieram na carga e <b>não</b> foram
          removidos por estarem em uma compra — apagá-los tiraria a linha da
          nota e o total dela deixaria de bater:{" "}
          {emCompra.map((p) => p.sku || p.name).join(", ")}
        </div>
      )}

      {ausentes.length > 0 && (
        <div className={classes.aviso}>
          <b>Fora da carga:</b>{" "}
          {ausentes.map((p) => `${p.sku} — ${p.name}`).join(" · ")}
          {resumo.naoVieram > ausentes.length &&
            ` (e mais ${resumo.naoVieram - ausentes.length})`}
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
 * Alimenta o estoque de fora, pelas três origens.
 *
 * Planilha, Minha Loja Conectada e Nex são abas do MESMO modal de propósito:
 * são origens para a mesma operação, e o resultado que elas produzem é lido do
 * mesmo jeito. Botões separados na tela dariam a impressão de que uma faz
 * coisa diferente da outra.
 *
 * Houve uma quarta aba, o PEDRINHO, em que o Nextar EMPURRAVA o catálogo para
 * cá por um token de entrada. Ela saiu em 2026-08-28: o Nex puxa o mesmo
 * estoque sem instalar nada na máquina da loja, e manter as duas deixaria dois
 * sistemas escrevendo o mesmo saldo — com a última rodada mandando.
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
  const [atualizarNomesPlanilha, setAtualizarNomesPlanilha] = useState(false);

  // Minha Loja Conectada
  const [integracao, setIntegracao] = useState(null);
  const [baseUrl, setBaseUrl] = useState("");
  const [token, setToken] = useState("");
  const [diagnostico, setDiagnostico] = useState(null);
  const [resumoApi, setResumoApi] = useState(null);

  // Nex (o CRM puxa logando pela loja)
  const [nex, setNex] = useState(null);
  const [nexEmail, setNexEmail] = useState("");
  const [nexSenha, setNexSenha] = useState("");
  const [resumoNex, setResumoNex] = useState(null);

  // SmartPOS (o CRM puxa por API, chave de duas metades)
  const [smartpos, setSmartpos] = useState(null);
  const [spKeyId, setSpKeyId] = useState("");
  const [spSecret, setSpSecret] = useState("");
  const [spTeste, setSpTeste] = useState(null);
  const [resumoSp, setResumoSp] = useState(null);

  // GestãoClick (o CRM puxa por API; os tokens são os mesmos da O.S.)
  const [gestao, setGestao] = useState(null);
  const [gcToken, setGcToken] = useState("");
  const [gcSecret, setGcSecret] = useState("");
  const [gcBase, setGcBase] = useState("");
  const [gcGrupos, setGcGrupos] = useState([]);
  const [gcCodigos, setGcCodigos] = useState("");
  const [gcTeste, setGcTeste] = useState(null);
  const [resumoGc, setResumoGc] = useState(null);

  // VIRABC (tabela de preços e de prazos, um token cada)
  const [virabc, setVirabc] = useState(null);
  const [vbPrecos, setVbPrecos] = useState("");
  const [vbPrazos, setVbPrazos] = useState("");
  const [vbTeste, setVbTeste] = useState(null);
  const [resumoVb, setResumoVb] = useState(null);

  const carregarIntegracao = useCallback(async () => {
    try {
      const { data } = await api.get("/products/integration");
      setIntegracao(data);
      setBaseUrl(data.baseUrl || "");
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
        updateNames: nex?.updateNames ?? false,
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

  const aplicarGestao = (data) => {
    setGestao(data);
    setGcToken(data?.credencial?.accessToken || "");
    setGcBase(data?.credencial?.baseUrl || "");
    setGcGrupos(data?.sincronizacao?.stockGroups || []);
    setGcCodigos((data?.sincronizacao?.stockCodes || []).join("\n"));
  };

  const carregarGestao = useCallback(async () => {
    try {
      const { data } = await api.get("/products/integration/gestaoclick");
      aplicarGestao(data);
    } catch (err) {
      toastError(err);
    }
  }, []);

  const salvarGestaoCredencial = async () => {
    setCarregando(true);
    try {
      const { data } = await api.put("/products/integration/gestaoclick", {
        accessToken: gcToken,
        ...(gcSecret ? { secretToken: gcSecret } : {}),
        ...(gcBase && gcBase !== gestao?.credencial?.baseUrl ? { baseUrl: gcBase } : {}),
      });
      aplicarGestao(data);
      setGcSecret("");
      toast.success("GestãoClick conectado.");
    } catch (err) {
      toastError(err);
    } finally {
      setCarregando(false);
    }
  };

  const alternarGestao = async (campo, valor) => {
    setGestao((atual) => ({
      ...atual,
      sincronizacao: { ...atual?.sincronizacao, [campo]: valor },
    }));
    try {
      const { data } = await api.put("/products/integration/gestaoclick", { [campo]: valor });
      aplicarGestao(data);
    } catch (err) {
      toastError(err);
      await carregarGestao();
    }
  };

  const salvarGestaoSaldo = async () => {
    setCarregando(true);
    try {
      const { data } = await api.put("/products/integration/gestaoclick", {
        stockGroups: gcGrupos,
        stockCodes: gcCodigos,
      });
      aplicarGestao(data);
      toast.success("Grupos e códigos salvos. Valem a partir da próxima sincronização.");
    } catch (err) {
      toastError(err);
    } finally {
      setCarregando(false);
    }
  };

  const testarGestao = async () => {
    setCarregando(true);
    setGcTeste(null);
    try {
      const { data } = await api.post("/products/integration/gestaoclick/test");
      setGcTeste(data);
    } catch (err) {
      toastError(err);
    } finally {
      setCarregando(false);
    }
  };

  const sincronizarGestao = async (simular) => {
    setCarregando(true);
    try {
      const { data } = await api.post("/products/integration/gestaoclick/sync", { simular });
      setResumoGc(data);
      if (!simular) {
        toast.success("Estoque sincronizado com o GestãoClick.");
        if (onImported) await onImported();
      }
      await carregarGestao();
    } catch (err) {
      toastError(err);
    } finally {
      setCarregando(false);
    }
  };

  const carregarVirabc = useCallback(async () => {
    try {
      const { data } = await api.get("/products/integration/virabc");
      setVirabc(data);
    } catch (err) {
      toastError(err);
    }
  }, []);

  const salvarVirabc = async () => {
    setCarregando(true);
    try {
      const { data } = await api.put("/products/integration/virabc", {
        ...(vbPrecos ? { tokenPrecos: vbPrecos } : {}),
        ...(vbPrazos ? { tokenPrazos: vbPrazos } : {}),
      });
      setVirabc(data);
      setVbPrecos("");
      setVbPrazos("");
      toast.success("VIRABC conectada.");
    } catch (err) {
      toastError(err);
    } finally {
      setCarregando(false);
    }
  };

  const alternarVirabc = async (campo, valor) => {
    setVirabc((atual) => ({ ...atual, [campo]: valor }));
    try {
      const { data } = await api.put("/products/integration/virabc", { [campo]: valor });
      setVirabc(data);
    } catch (err) {
      toastError(err);
      await carregarVirabc();
    }
  };

  const testarVirabc = async () => {
    setCarregando(true);
    setVbTeste(null);
    try {
      const { data } = await api.post("/products/integration/virabc/test", {
        ...(vbPrecos ? { tokenPrecos: vbPrecos } : {}),
        ...(vbPrazos ? { tokenPrazos: vbPrazos } : {}),
      });
      setVbTeste(data);
    } catch (err) {
      toastError(err);
    } finally {
      setCarregando(false);
    }
  };

  const sincronizarVirabc = async (simular) => {
    setCarregando(true);
    try {
      const { data } = await api.post("/products/integration/virabc/sync", { simular });
      setResumoVb(data);
      if (!simular) {
        toast.success("Tabela de preços da VIRABC sincronizada.");
        if (onImported) await onImported();
      }
      await carregarVirabc();
    } catch (err) {
      toastError(err);
    } finally {
      setCarregando(false);
    }
  };

  const carregarSmartpos = useCallback(async () => {
    try {
      const { data } = await api.get("/products/integration/smartpos");
      setSmartpos(data);
      setSpKeyId(data.apiKeyId || "");
    } catch (err) {
      toastError(err);
    }
  }, []);

  const salvarSmartpos = async () => {
    setCarregando(true);
    try {
      const { data } = await api.put("/products/integration/smartpos", {
        keyId: spKeyId,
        ...(spSecret ? { secret: spSecret } : {}),
        active: true,
        updatePrices: smartpos?.updatePrices ?? true,
        updateNames: smartpos?.updateNames ?? false,
        createMissing: smartpos?.createMissing ?? true,
      });
      setSmartpos(data);
      setSpSecret("");
      toast.success("SmartPOS conectada.");
    } catch (err) {
      toastError(err);
    } finally {
      setCarregando(false);
    }
  };

  const alternarSmartpos = async (campo, valor) => {
    setSmartpos((atual) => ({ ...atual, [campo]: valor }));
    try {
      const { data } = await api.put("/products/integration/smartpos", {
        keyId: spKeyId,
        [campo]: valor,
      });
      setSmartpos(data);
    } catch (err) {
      toastError(err);
    }
  };

  const testarSmartpos = async () => {
    setCarregando(true);
    setSpTeste(null);
    try {
      const { data } = await api.post("/products/integration/smartpos/test", {
        keyId: spKeyId,
        ...(spSecret ? { secret: spSecret } : {}),
      });
      setSpTeste(data);
    } catch (err) {
      toastError(err);
    } finally {
      setCarregando(false);
    }
  };

  const sincronizarSmartpos = async (simular) => {
    setCarregando(true);
    try {
      const { data } = await api.post("/products/integration/smartpos/sync", { simular });
      setResumoSp(data);
      if (!simular) {
        toast.success("Estoque sincronizado com a SmartPOS.");
        if (onImported) await onImported();
      }
      await carregarSmartpos();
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
    carregarNex();
    setSpSecret("");
    setSpTeste(null);
    setResumoSp(null);
    carregarSmartpos();
    setGcSecret("");
    setGcTeste(null);
    setResumoGc(null);
    carregarGestao();
    setVbPrecos("");
    setVbPrazos("");
    setVbTeste(null);
    setResumoVb(null);
    carregarVirabc();
  }, [open, carregarIntegracao, carregarNex, carregarSmartpos, carregarGestao, carregarVirabc]);

  const enviarPlanilha = async (simular) => {
    if (!arquivo) {
      toast.warn("Escolha um arquivo.");
      return;
    }

    const form = new FormData();
    form.append("file", arquivo);
    form.append("criarNovos", criarNovos);
    form.append("atualizarPrecos", atualizarPrecos);
    form.append("atualizarNomes", atualizarNomesPlanilha);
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
        updateNames: integracao?.updateNames ?? false,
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

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth scroll="paper">
      <DialogTitle>Alimentar o estoque</DialogTitle>

      <DialogContent dividers>
        <Tabs
          value={aba}
          onChange={(e, v) => setAba(v)}
          indicatorColor="primary"
          textColor="primary"
          variant="scrollable"
          scrollButtons="auto"
        >
          <Tab label="Planilha (CSV/Excel)" />
          <Tab label="Minha Loja Conectada" />
          <Tab label="Nex (puxar automático)" />
          <Tab label="SmartPOS" />
          <Tab label="GestãoClick" />
          <Tab label="VIRABC (preços e prazos)" />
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
            <FormControlLabel
              control={
                <Switch
                  size="small"
                  color="primary"
                  checked={atualizarNomesPlanilha}
                  onChange={(e) => setAtualizarNomesPlanilha(e.target.checked)}
                />
              }
              label="Atualizar o nome dos que já existem"
            />
            <Typography className={classes.dica}>
              Desligado, o nome do produto não é sobrescrito: quem renomeou uma
              peça aqui fez isso para achá-la. As colunas Qualidade e Aro, quando
              preenchidas, entram no nome (ex.: "iPhone 11 - OLED").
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
            <FormControlLabel
              control={
                <Switch
                  size="small"
                  color="primary"
                  checked={integracao?.updateNames ?? false}
                  onChange={(e) => alternar("updateNames", e.target.checked)}
                />
              }
              label="Atualizar nome e categoria pelo sistema de origem"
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
            <FormControlLabel
              control={
                <Switch
                  size="small"
                  color="primary"
                  checked={nex?.updateNames ?? false}
                  onChange={(e) => alternarNex("updateNames", e.target.checked)}
                />
              }
              label="Atualizar nome e categoria pelo Nex"
            />

            <div className={classes.aviso}>
              O preço vem <strong>desligado</strong> por padrão: produto sem
              preço no Nex passaria a valer zero aqui se a chave estivesse ligada.
              Nome e categoria também: ligados, o que for renomeado no Nex
              renomeia aqui — e o que for renomeado aqui volta ao nome do Nex
              na próxima sincronização.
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

        {aba === 3 && (
          <>
            <div className={classes.aviso}>
              O CRM puxa o catálogo da SmartPOS pela API dela. A chave é criada
              na SmartPOS em <strong>Configurações › SmartPOS API</strong> ›
              "Cadastrar nova chave": o <strong>Identificador</strong> e o{" "}
              <strong>Segredo</strong>, que ela mostra uma vez só.
            </div>

            <div className={classes.secao}>Chave da API</div>

            <Grid container spacing={2}>
              <Grid item xs={12} sm={6}>
                <TextField
                  label="Identificador (X-Api-Key-Id)"
                  variant="outlined"
                  size="small"
                  fullWidth
                  value={spKeyId}
                  onChange={(e) => setSpKeyId(e.target.value)}
                />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField
                  label="Segredo (X-Api-Key-Secret)"
                  type="password"
                  variant="outlined"
                  size="small"
                  fullWidth
                  value={spSecret}
                  onChange={(e) => setSpSecret(e.target.value)}
                  placeholder={smartpos?.hasApiKeySecret ? "Guardado — deixe em branco" : ""}
                  helperText="Fica cifrado no servidor e nunca volta pela tela."
                />
              </Grid>
            </Grid>

            <div style={{ marginTop: 12 }}>
              <Button
                variant="outlined"
                color="primary"
                onClick={testarSmartpos}
                disabled={carregando || !spKeyId || (!spSecret && !smartpos?.hasApiKeySecret)}
              >
                Testar conexão
              </Button>
              <Button
                variant="outlined"
                color="primary"
                style={{ marginLeft: 8 }}
                onClick={salvarSmartpos}
                disabled={carregando || !spKeyId || (!spSecret && !smartpos?.hasApiKeySecret)}
              >
                Salvar chave
              </Button>
            </div>

            {spTeste && (
              <div style={{ marginTop: 12 }}>
                <Typography className={classes.dica}>
                  Conectou: {spTeste.total ?? "?"} produto(s) no catálogo.
                  {spTeste.traduzido && spTeste.traduzido.quantidade === null && (
                    <>
                      {" "}
                      <strong>
                        A SmartPOS não informou quantidade em estoque neste produto
                      </strong>
                      : catálogo, preço e custo entram, mas o saldo daqui não é
                      alterado.
                    </>
                  )}
                </Typography>
                {spTeste.amostra && (
                  <pre
                    style={{
                      fontSize: 11,
                      maxHeight: 220,
                      overflow: "auto",
                      padding: 8,
                      border: "1px solid rgba(127,127,127,0.3)",
                      borderRadius: 4,
                      whiteSpace: "pre-wrap",
                    }}
                  >
                    {JSON.stringify(spTeste.amostra, null, 2)}
                  </pre>
                )}
              </div>
            )}

            {smartpos?.lastError && <div className={classes.erro}>{smartpos.lastError}</div>}

            {smartpos?.lastSyncAt && (
              <Typography className={classes.dica}>
                Última sincronização:{" "}
                {new Date(smartpos.lastSyncAt).toLocaleString("pt-BR")}
              </Typography>
            )}

            <div className={classes.secao}>O que fazer com o que vier</div>
            <FormControlLabel
              control={
                <Switch
                  size="small"
                  color="primary"
                  checked={smartpos?.createMissing ?? true}
                  onChange={(e) => alternarSmartpos("createMissing", e.target.checked)}
                  disabled={!smartpos?.hasApiKeySecret}
                />
              }
              label="Cadastrar produtos que ainda não existem aqui"
            />
            <FormControlLabel
              control={
                <Switch
                  size="small"
                  color="primary"
                  checked={smartpos?.updatePrices ?? true}
                  onChange={(e) => alternarSmartpos("updatePrices", e.target.checked)}
                  disabled={!smartpos?.hasApiKeySecret}
                />
              }
              label="Atualizar preço e custo dos que já existem"
            />
            <FormControlLabel
              control={
                <Switch
                  size="small"
                  color="primary"
                  checked={smartpos?.updateNames ?? false}
                  onChange={(e) => alternarSmartpos("updateNames", e.target.checked)}
                  disabled={!smartpos?.hasApiKeySecret}
                />
              }
              label="Atualizar nome e categoria pela SmartPOS"
            />

            <div className={classes.aviso}>
              O que liga o produto daqui ao de lá é o{" "}
              <strong>código do produto na SmartPOS</strong>. Produto arquivado
              lá sai do catálogo daqui na sincronização.
            </div>

            <div style={{ marginTop: 12 }}>
              <Button
                variant="outlined"
                color="primary"
                onClick={() => sincronizarSmartpos(true)}
                disabled={carregando || !smartpos?.hasApiKeySecret}
              >
                Simular
              </Button>
              <Button
                variant="contained"
                color="primary"
                style={{ marginLeft: 8 }}
                onClick={() => sincronizarSmartpos(false)}
                disabled={carregando || !smartpos?.hasApiKeySecret}
              >
                Puxar estoque agora
              </Button>
            </div>

            <Resumo resumo={resumoSp} classes={classes} />
          </>
        )}
        {aba === 4 && (
          <>
            <div className={classes.aviso}>
              O CRM puxa o catálogo do GestãoClick pela API, todo dia às 2h e
              quando você clicar em "Puxar estoque agora". Os tokens ficam no
              GestãoClick, na área de API (access-token e secret-access-token).
              São os <strong>mesmos tokens</strong> da consulta de O.S. pelo
              agente: trocar aqui troca lá.
            </div>

            <div className={classes.secao}>Credenciais</div>

            <Grid container spacing={2}>
              <Grid item xs={12} sm={6}>
                <TextField
                  label="access-token"
                  variant="outlined"
                  size="small"
                  fullWidth
                  value={gcToken}
                  onChange={(e) => setGcToken(e.target.value)}
                />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField
                  label="secret-access-token"
                  type="password"
                  variant="outlined"
                  size="small"
                  fullWidth
                  value={gcSecret}
                  onChange={(e) => setGcSecret(e.target.value)}
                  placeholder={gestao?.credencial?.hasSecret ? "Guardado — deixe em branco" : ""}
                  helperText="Fica cifrado no servidor e nunca volta pela tela."
                  autoComplete="new-password"
                />
              </Grid>
              <Grid item xs={12}>
                <TextField
                  label="Endereço da API"
                  variant="outlined"
                  size="small"
                  fullWidth
                  value={gcBase}
                  onChange={(e) => setGcBase(e.target.value)}
                  placeholder={gestao?.basePadrao || ""}
                  helperText="Deixe o padrão, a não ser que o GestãoClick indique outro."
                />
              </Grid>
            </Grid>

            <div style={{ marginTop: 12 }}>
              <Button
                variant="outlined"
                color="primary"
                onClick={salvarGestaoCredencial}
                disabled={carregando || !gcToken || (!gcSecret && !gestao?.credencial?.hasSecret)}
              >
                Salvar credenciais
              </Button>
              <Button
                variant="outlined"
                color="primary"
                style={{ marginLeft: 8 }}
                onClick={testarGestao}
                disabled={carregando || !gestao?.credencial?.conectada}
              >
                Testar
              </Button>
            </div>

            {gestao?.credencial?.conectada && (
              <Typography className={classes.dica}>
                Onde o agente procura as O.S. continua como está (
                {gestao.fonteDaOs === "gestaoclick"
                  ? "GestãoClick"
                  : gestao.fonteDaOs === "inforos"
                  ? "InforOS"
                  : "O.S. do CRM"}
                ). Para trocar, use "Consulta pelo agente" na tela de O.S.
              </Typography>
            )}

            {gcTeste && (
              <div style={{ marginTop: 12 }}>
                <Typography className={classes.dica}>
                  Conectou: {gcTeste.total ?? "?"} produto(s) no catálogo.
                  {gcTeste.traduzido &&
                    (gcTeste.traduzido.quantidade === null
                      ? " Neste produto a quantidade NÃO entra (o grupo dele não está na lista abaixo)."
                      : ` Neste produto a quantidade entra: ${gcTeste.traduzido.quantidade}.`)}
                </Typography>
                {gcTeste.amostra && (
                  <pre
                    style={{
                      fontSize: 11,
                      maxHeight: 220,
                      overflow: "auto",
                      padding: 8,
                      border: "1px solid rgba(127,127,127,0.3)",
                      borderRadius: 4,
                      whiteSpace: "pre-wrap",
                    }}
                  >
                    {JSON.stringify(gcTeste.amostra, null, 2)}
                  </pre>
                )}
              </div>
            )}

            {gestao?.sincronizacao?.lastError && (
              <div className={classes.erro}>{gestao.sincronizacao.lastError}</div>
            )}

            {gestao?.sincronizacao?.lastSyncAt && (
              <Typography className={classes.dica}>
                Última sincronização:{" "}
                {new Date(gestao.sincronizacao.lastSyncAt).toLocaleString("pt-BR")}
              </Typography>
            )}

            <div className={classes.secao}>Sincronização do catálogo</div>
            <FormControlLabel
              control={
                <Switch
                  size="small"
                  color="primary"
                  checked={Boolean(gestao?.sincronizacao?.ligada && gestao?.sincronizacao?.active)}
                  onChange={(e) => alternarGestao("active", e.target.checked)}
                  disabled={!gestao?.credencial?.conectada}
                />
              }
              label="Puxar o catálogo do GestãoClick todo dia às 2h"
            />
            <FormControlLabel
              control={
                <Switch
                  size="small"
                  color="primary"
                  checked={gestao?.sincronizacao?.createMissing ?? true}
                  onChange={(e) => alternarGestao("createMissing", e.target.checked)}
                  disabled={!gestao?.credencial?.conectada}
                />
              }
              label="Cadastrar produtos que ainda não existem aqui"
            />
            <FormControlLabel
              control={
                <Switch
                  size="small"
                  color="primary"
                  checked={gestao?.sincronizacao?.updatePrices ?? true}
                  onChange={(e) => alternarGestao("updatePrices", e.target.checked)}
                  disabled={!gestao?.credencial?.conectada}
                />
              }
              label="Atualizar preço e custo dos que já existem"
            />
            <FormControlLabel
              control={
                <Switch
                  size="small"
                  color="primary"
                  checked={gestao?.sincronizacao?.updateNames ?? true}
                  onChange={(e) => alternarGestao("updateNames", e.target.checked)}
                  disabled={!gestao?.credencial?.conectada}
                />
              }
              label="Atualizar nome e categoria pelo GestãoClick"
            />

            <div className={classes.secao}>Quais produtos trazem a quantidade</div>
            <Typography className={classes.dica} component="div">
              Por padrão a quantidade do GestãoClick <strong>não entra</strong>:
              em loja que trabalha por encomenda ela vem zerada ou negativa, e o
              agente diria "sem estoque" para peça que se encomenda. Liste aqui
              os grupos (e, se preciso, os códigos internos) dos itens de
              prateleira, cujo saldo é real: para eles, zerado quer dizer
              "acabou". Vazio = nenhum produto traz quantidade.
            </Typography>

            <Autocomplete
              multiple
              freeSolo
              options={gestao?.gruposConhecidos || []}
              value={gcGrupos}
              onChange={(e, v) => setGcGrupos(v.map((x) => String(x).trim()).filter(Boolean))}
              disabled={!gestao?.credencial?.conectada}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label="Grupos com quantidade real"
                  variant="outlined"
                  size="small"
                  margin="dense"
                  helperText="Escolha da lista ou digite o nome do grupo e aperte Enter."
                />
              )}
            />
            <TextField
              label="Códigos internos com quantidade real (opcional)"
              variant="outlined"
              size="small"
              fullWidth
              multiline
              minRows={3}
              margin="dense"
              value={gcCodigos}
              onChange={(e) => setGcCodigos(e.target.value)}
              disabled={!gestao?.credencial?.conectada}
              helperText="Um por linha, ou separados por vírgula. Para item de prateleira que está sem grupo no GestãoClick."
            />
            <div style={{ marginTop: 8 }}>
              <Button
                variant="outlined"
                color="primary"
                onClick={salvarGestaoSaldo}
                disabled={carregando || !gestao?.credencial?.conectada}
              >
                Salvar grupos e códigos
              </Button>
            </div>

            <div className={classes.aviso}>
              O que liga o produto daqui ao de lá é o{" "}
              <strong>id do produto no GestãoClick</strong>. Produto que sai do
              catálogo de lá sai daqui na sincronização.
            </div>

            <div style={{ marginTop: 12 }}>
              <Button
                variant="outlined"
                color="primary"
                onClick={() => sincronizarGestao(true)}
                disabled={carregando || !gestao?.credencial?.conectada}
              >
                Simular
              </Button>
              <Button
                variant="contained"
                color="primary"
                style={{ marginLeft: 8 }}
                onClick={() => sincronizarGestao(false)}
                disabled={carregando || !gestao?.credencial?.conectada}
              >
                Puxar estoque agora
              </Button>
            </div>

            <Resumo resumo={resumoGc} classes={classes} />
          </>
        )}
        {aba === 5 && (
          <>
            <div className={classes.aviso}>
              O CRM puxa a <strong>tabela de preços</strong> e a{" "}
              <strong>tabela de prazos</strong> do Portal VIRABC, todo dia às 2h
              e quando você clicar em "Puxar agora". Cada item vira um{" "}
              <strong>serviço</strong> (ex.: "CONECTOR DE CARGA iPhone XS"), com
              o preço e o prazo estimado, e é o que o agente de IA consulta. Cada
              tabela tem o próprio token.
            </div>

            <div className={classes.secao}>Tokens</div>

            <Grid container spacing={2}>
              <Grid item xs={12} sm={6}>
                <TextField
                  label="Token da tabela de preços"
                  type="password"
                  variant="outlined"
                  size="small"
                  fullWidth
                  value={vbPrecos}
                  onChange={(e) => setVbPrecos(e.target.value)}
                  placeholder={virabc?.hasTokenPrecos ? "Guardado — deixe em branco" : ""}
                  autoComplete="new-password"
                />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField
                  label="Token da tabela de prazos"
                  type="password"
                  variant="outlined"
                  size="small"
                  fullWidth
                  value={vbPrazos}
                  onChange={(e) => setVbPrazos(e.target.value)}
                  placeholder={virabc?.hasTokenPrazos ? "Guardado — deixe em branco" : ""}
                  helperText="Opcional. Sem ele os preços entram sem prazo."
                  autoComplete="new-password"
                />
              </Grid>
            </Grid>
            <Typography className={classes.dica}>
              Os tokens ficam cifrados no servidor e nunca voltam pela tela.
            </Typography>

            <div style={{ marginTop: 12 }}>
              <Button
                variant="outlined"
                color="primary"
                onClick={testarVirabc}
                disabled={carregando || (!vbPrecos && !virabc?.hasTokenPrecos)}
              >
                Testar
              </Button>
              <Button
                variant="outlined"
                color="primary"
                style={{ marginLeft: 8 }}
                onClick={salvarVirabc}
                disabled={carregando || (!vbPrecos && !vbPrazos) || (!vbPrecos && !virabc?.hasTokenPrecos)}
              >
                Salvar tokens
              </Button>
            </div>

            {vbTeste && (
              <div style={{ marginTop: 12 }}>
                <Typography className={classes.dica}>
                  Conectou: {vbTeste.precos} preço(s) e {vbTeste.prazos} prazo(s).{" "}
                  {vbTeste.comPrazo} serviço(s) ganham prazo; {vbTeste.semPreco} vêm
                  sem preço (o texto da loja, como "CONSULTAR", vai para o agente).
                </Typography>
                {vbTeste.erroPrazos && <div className={classes.erro}>{vbTeste.erroPrazos}</div>}
                {vbTeste.exemplo && (
                  <Typography className={classes.dica}>
                    Exemplo: <strong>{vbTeste.exemplo.nome}</strong> —{" "}
                    {vbTeste.exemplo.precoVenda !== null
                      ? Number(vbTeste.exemplo.precoVenda).toLocaleString("pt-BR", {
                          style: "currency",
                          currency: "BRL",
                        })
                      : vbTeste.exemplo.textoDoPreco || "sem preço"}
                    {vbTeste.exemplo.prazo ? ` — prazo: ${vbTeste.exemplo.prazo}` : ""}
                  </Typography>
                )}
              </div>
            )}

            {virabc?.lastError && <div className={classes.erro}>{virabc.lastError}</div>}

            {virabc?.lastSyncAt && (
              <Typography className={classes.dica}>
                Última sincronização:{" "}
                {new Date(virabc.lastSyncAt).toLocaleString("pt-BR")}
              </Typography>
            )}

            <div className={classes.secao}>O que fazer com o que vier</div>
            <FormControlLabel
              control={
                <Switch
                  size="small"
                  color="primary"
                  checked={Boolean(virabc?.active)}
                  onChange={(e) => alternarVirabc("active", e.target.checked)}
                  disabled={!virabc?.hasTokenPrecos}
                />
              }
              label="Puxar as tabelas da VIRABC todo dia às 2h"
            />
            <FormControlLabel
              control={
                <Switch
                  size="small"
                  color="primary"
                  checked={virabc?.createMissing ?? true}
                  onChange={(e) => alternarVirabc("createMissing", e.target.checked)}
                  disabled={!virabc?.hasTokenPrecos}
                />
              }
              label="Cadastrar serviços que ainda não existem aqui"
            />
            <FormControlLabel
              control={
                <Switch
                  size="small"
                  color="primary"
                  checked={virabc?.updatePrices ?? true}
                  onChange={(e) => alternarVirabc("updatePrices", e.target.checked)}
                  disabled={!virabc?.hasTokenPrecos}
                />
              }
              label="Atualizar o preço dos que já existem"
            />
            <FormControlLabel
              control={
                <Switch
                  size="small"
                  color="primary"
                  checked={virabc?.updateNames ?? true}
                  onChange={(e) => alternarVirabc("updateNames", e.target.checked)}
                  disabled={!virabc?.hasTokenPrecos}
                />
              }
              label="Atualizar nome e categoria pela tabela da VIRABC"
            />

            <div className={classes.aviso}>
              O prazo vem da tabela de prazos, que é por tipo de aparelho e
              serviço, e é casado com cada preço por uma regra fixa. Onde a regra
              não tem certeza (vidro, lente, Apple Watch), o serviço fica sem
              prazo. O que liga o item daqui ao de lá é o{" "}
              <strong>código do item na VIRABC</strong>; item que sai da tabela
              sai daqui na sincronização.
            </div>

            <div style={{ marginTop: 12 }}>
              <Button
                variant="outlined"
                color="primary"
                onClick={() => sincronizarVirabc(true)}
                disabled={carregando || !virabc?.hasTokenPrecos}
              >
                Simular
              </Button>
              <Button
                variant="contained"
                color="primary"
                style={{ marginLeft: 8 }}
                onClick={() => sincronizarVirabc(false)}
                disabled={carregando || !virabc?.hasTokenPrecos}
              >
                Puxar agora
              </Button>
            </div>

            <Resumo resumo={resumoVb} classes={classes} />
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
