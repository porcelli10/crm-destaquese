import React, { useContext, useEffect, useMemo, useRef, useState } from "react";

import Dialog from "@material-ui/core/Dialog";
import DialogTitle from "@material-ui/core/DialogTitle";
import DialogContent from "@material-ui/core/DialogContent";
import DialogActions from "@material-ui/core/DialogActions";
import Button from "@material-ui/core/Button";
import Tabs from "@material-ui/core/Tabs";
import Tab from "@material-ui/core/Tab";
import Table from "@material-ui/core/Table";
import TableBody from "@material-ui/core/TableBody";
import TableCell from "@material-ui/core/TableCell";
import TableHead from "@material-ui/core/TableHead";
import TableRow from "@material-ui/core/TableRow";
import TextField from "@material-ui/core/TextField";
import IconButton from "@material-ui/core/IconButton";
import Tooltip from "@material-ui/core/Tooltip";
import MenuItem from "@material-ui/core/MenuItem";
import CircularProgress from "@material-ui/core/CircularProgress";
import { makeStyles } from "@material-ui/core/styles";
import DeleteOutlineIcon from "@material-ui/icons/DeleteOutline";
import AddOutlinedIcon from "@material-ui/icons/AddOutlined";
import CloudUploadOutlinedIcon from "@material-ui/icons/CloudUploadOutlined";
import { toast } from "react-toastify";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import { AuthContext } from "../../context/Auth/AuthContext";
import { formatMoney } from "../../helpers/finance";
import { valorEmReais } from "../../helpers/valorEmReais";

const useStyles = makeStyles((theme) => ({
  barra: { display: "flex", alignItems: "center", gap: 8, margin: theme.spacing(1, 0) },
  ajuda: { fontSize: 12, color: theme.palette.text.secondary },
  campo: { margin: 0 },
  numero: { fontVariantNumeric: "tabular-nums" },
  grade: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(110px, 1fr))",
    gap: 8,
    marginTop: theme.spacing(1),
  },
  simulacao: {
    marginTop: theme.spacing(2),
    padding: theme.spacing(1.5),
    borderRadius: 10,
    border: `1px solid ${theme.palette.borda}`,
  },
}));

const ABAS = [
  { chave: "seminovo", rotulo: "Seminovos", cor: true },
  { chave: "lacrado", rotulo: "Lacrados", cor: true },
  { chave: "troca", rotulo: "Troca", cor: false },
  { chave: "cartao", rotulo: "Cartão e simulação" },
];

const paraTela = (l) => ({
  id: l.id,
  model: l.model || "",
  capacity: l.capacity || "",
  color: l.color || "",
  price: l.price ? String(l.price).replace(".", ",") : "",
});

/** Parcelas pela tabela da maquininha: preço × taxa ÷ n. */
const parcelas = (preco, taxas) =>
  Object.keys(taxas || {})
    .map(Number)
    .sort((a, b) => a - b)
    .map((n) => {
      const total = Math.round(preco * taxas[n] * 100) / 100;
      return { n, total, parcela: Math.round((total / n) * 100) / 100 };
    });

/**
 * Tabela de preços dos aparelhos (2026-12-03): preço de referência de
 * seminovos e lacrados, valor na troca, taxas da maquininha e simulação de
 * upgrade. Todos veem; só admin edita e importa a planilha.
 */
const DevicePriceTableModal = ({ open, onClose }) => {
  const classes = useStyles();
  const { user } = useContext(AuthContext);
  const admin = user.profile === "admin";
  const arquivo = useRef(null);

  const [aba, setAba] = useState("seminovo");
  const [tabela, setTabela] = useState(null);
  const [linhas, setLinhas] = useState({ seminovo: [], lacrado: [], troca: [] });
  const [taxas, setTaxas] = useState({});
  const [regras, setRegras] = useState("");
  const [mensagemSeminovo, setMensagemSeminovo] = useState("");
  const [mensagemLacrado, setMensagemLacrado] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [importando, setImportando] = useState(false);

  const [simPreco, setSimPreco] = useState("");
  const [simTroca, setSimTroca] = useState("");

  // Entrada em massa: quantidade por linha, um clique para todas.
  const [qtd, setQtd] = useState({});
  const [adicionando, setAdicionando] = useState(false);
  const totalQtd = Object.values(qtd).reduce((t, v) => t + (Number(v) > 0 ? Math.round(Number(v)) : 0), 0);
  const adicionarAoEstoque = async () => {
    const itens = Object.entries(qtd)
      .filter(([, v]) => Number(v) > 0)
      .map(([id, v]) => ({ id: Number(id), quantidade: Math.round(Number(v)) }));
    if (!itens.length) return;
    if (!window.confirm(`Adicionar ${totalQtd} aparelho${totalQtd > 1 ? "s" : ""} ao estoque, com o preço da tabela?`)) return;
    setAdicionando(true);
    try {
      const { data } = await api.post("/used-devices/price-table/stock", { itens });
      const n = data.criados.length;
      toast.success(`${n} aparelho${n > 1 ? "s" : ""} no estoque.`);
      setQtd({});
    } catch (err) {
      toastError(err);
    } finally {
      setAdicionando(false);
    }
  };

  const aplicar = (data) => {
    setTabela(data);
    setLinhas({
      seminovo: data.seminovo.map(paraTela),
      lacrado: data.lacrado.map(paraTela),
      troca: data.troca.map(paraTela),
    });
    setTaxas(data.taxas || {});
    setRegras(data.regrasTroca || "");
    setMensagemSeminovo(data.mensagemSeminovo || "");
    setMensagemLacrado(data.mensagemLacrado || "");
  };

  useEffect(() => {
    if (!open) return;
    api
      .get("/used-devices/price-table")
      .then(({ data }) => aplicar(data))
      .catch(toastError);
  }, [open]);

  const mudarLinha = (kind, i, campo) => (e) =>
    setLinhas((atual) => ({
      ...atual,
      [kind]: atual[kind].map((l, j) => (j === i ? { ...l, [campo]: e.target.value } : l)),
    }));

  const salvarAba = async () => {
    setSalvando(true);
    try {
      if (aba === "cartao") {
        const { data } = await api.put("/used-devices/price-table-settings", {
          taxas,
          regrasTroca: regras,
          mensagemSeminovo,
          mensagemLacrado,
        });
        aplicar(data);
      } else {
        const corpo = linhas[aba]
          .filter((l) => l.model.trim() || l.price)
          .map((l) => ({ ...l, price: valorEmReais(l.price) }));
        const { data } = await api.put(`/used-devices/price-table/${aba}`, { linhas: corpo });
        aplicar(data);
      }
      toast.success("Tabela salva.");
    } catch (err) {
      toastError(err);
    } finally {
      setSalvando(false);
    }
  };

  const importar = async (file) => {
    if (!file) return;
    setImportando(true);
    try {
      const corpo = new FormData();
      corpo.append("file", file);
      corpo.append("simular", "true");
      const { data: previa } = await api.post("/used-devices/price-table/import", corpo);
      const c = previa.contagem;
      const ok = window.confirm(
        `A planilha tem ${c.seminovo} seminovos, ${c.lacrado} lacrados, ${c.troca} modelos na troca` +
          ` e ${Object.keys(previa.taxas).length} taxas de cartão.\n\n` +
          "As tabelas que vieram na planilha SUBSTITUEM as atuais. Continuar?"
      );
      if (!ok) return;
      const corpoFinal = new FormData();
      corpoFinal.append("file", file);
      await api.post("/used-devices/price-table/import", corpoFinal);
      const { data } = await api.get("/used-devices/price-table");
      aplicar(data);
      toast.success("Tabela importada da planilha.");
    } catch (err) {
      toastError(err);
    } finally {
      setImportando(false);
      if (arquivo.current) arquivo.current.value = "";
    }
  };

  const referencias = useMemo(() => {
    if (!tabela) return [];
    return [
      ...tabela.lacrado.map((l) => ({ ...l, grupo: "Lacrado" })),
      ...tabela.seminovo.map((l) => ({ ...l, grupo: "Seminovo" })),
    ];
  }, [tabela]);

  const precoSim = valorEmReais(simPreco) || 0;
  const trocaSim = valorEmReais(simTroca) || 0;
  const diferenca = Math.max(0, precoSim - trocaSim);
  const configAba = ABAS.find((a) => a.chave === aba);

  const rotulo = (l) => [l.model, l.capacity, l.color].filter(Boolean).join(" ");

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth scroll="paper">
      <DialogTitle>Tabela de preços dos aparelhos</DialogTitle>
      <DialogContent dividers>
        <Tabs value={aba} onChange={(e, v) => setAba(v)} indicatorColor="primary" textColor="primary" variant="scrollable">
          {ABAS.map((a) => (
            <Tab key={a.chave} value={a.chave} label={a.rotulo} />
          ))}
        </Tabs>

        {!tabela ? (
          <div style={{ padding: 24, textAlign: "center" }}>
            <CircularProgress size={24} />
          </div>
        ) : aba !== "cartao" ? (
          <>
            <div className={classes.barra}>
              <span className={classes.ajuda} style={{ flex: 1 }}>
                {aba === "troca"
                  ? "Quanto a loja paga no aparelho do cliente. Sugerido na compra de usado e usado pelo agente de IA."
                  : "Preço de referência por modelo. Sugerido ao cadastrar o aparelho; o que vale é o preço de cada unidade."}
              </span>
              {admin && (
                <Button
                  size="small"
                  startIcon={<AddOutlinedIcon />}
                  onClick={() =>
                    setLinhas((atual) => ({
                      ...atual,
                      [aba]: [...atual[aba], { model: "", capacity: "", color: "", price: "" }],
                    }))
                  }
                >
                  Linha
                </Button>
              )}
            </div>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Modelo</TableCell>
                  <TableCell>Capacidade</TableCell>
                  {configAba.cor && <TableCell>Cor</TableCell>}
                  <TableCell align="right">{aba === "troca" ? "Valor na troca" : "Preço à vista"}</TableCell>
                  {aba !== "troca" && <TableCell align="center">Qtd. p/ estoque</TableCell>}
                  <TableCell />
                </TableRow>
              </TableHead>
              <TableBody>
                {linhas[aba].map((l, i) => (
                  <TableRow key={i}>
                    <TableCell>
                      {admin ? (
                        <TextField value={l.model} onChange={mudarLinha(aba, i, "model")} size="small" fullWidth placeholder="iPhone 14 Pro" className={classes.campo} />
                      ) : (
                        l.model
                      )}
                    </TableCell>
                    <TableCell>
                      {admin ? (
                        <TextField value={l.capacity} onChange={mudarLinha(aba, i, "capacity")} size="small" placeholder="128GB" className={classes.campo} />
                      ) : (
                        l.capacity || "—"
                      )}
                    </TableCell>
                    {configAba.cor && (
                      <TableCell>
                        {admin ? (
                          <TextField value={l.color} onChange={mudarLinha(aba, i, "color")} size="small" placeholder="(qualquer)" className={classes.campo} />
                        ) : (
                          l.color || "—"
                        )}
                      </TableCell>
                    )}
                    <TableCell align="right" className={classes.numero}>
                      {admin ? (
                        <TextField
                          value={l.price}
                          onChange={mudarLinha(aba, i, "price")}
                          size="small"
                          className={classes.campo}
                          inputProps={{ style: { textAlign: "right" } }}
                          InputProps={{ startAdornment: <span style={{ marginRight: 4 }}>R$</span> }}
                        />
                      ) : (
                        formatMoney(valorEmReais(l.price))
                      )}
                    </TableCell>
                    {aba !== "troca" && (
                      <TableCell align="center" style={{ width: 90 }}>
                        {l.id ? (
                          <TextField
                            value={qtd[l.id] ?? ""}
                            onChange={(e) => setQtd((q) => ({ ...q, [l.id]: e.target.value.replace(/\D/g, "") }))}
                            size="small"
                            placeholder="0"
                            inputProps={{ style: { textAlign: "center", width: 48 }, inputMode: "numeric", "aria-label": `Quantidade de ${rotulo(l)}` }}
                          />
                        ) : (
                          <span className={classes.ajuda}>salve antes</span>
                        )}
                      </TableCell>
                    )}
                    <TableCell padding="checkbox" style={{ whiteSpace: "nowrap" }}>
                      {admin && (
                        <Tooltip title="Tirar da tabela">
                          <IconButton
                            size="small"
                            aria-label="Tirar da tabela"
                            onClick={() =>
                              setLinhas((atual) => ({ ...atual, [aba]: atual[aba].filter((_, j) => j !== i) }))
                            }
                          >
                            <DeleteOutlineIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
                {!linhas[aba].length && (
                  <TableRow>
                    <TableCell colSpan={configAba.cor ? 6 : 4} className={classes.ajuda}>
                      Nenhum modelo ainda.{admin ? " Importe a planilha da loja ou acrescente as linhas." : ""}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
            {aba !== "troca" && linhas[aba].some((l) => l.id) && (
              <div className={classes.barra} style={{ justifyContent: "flex-end" }}>
                <span className={classes.ajuda}>
                  Digite a quantidade de cada modelo e adicione todos de uma vez. Custo, IMEI e garantia são opcionais e podem ser preenchidos depois.
                </span>
                <Button
                  variant="contained"
                  color="primary"
                  onClick={adicionarAoEstoque}
                  disabled={!totalQtd || adicionando}
                  style={{ whiteSpace: "nowrap" }}
                >
                  {adicionando ? <CircularProgress size={20} /> : `Adicionar ao estoque${totalQtd ? ` (${totalQtd})` : ""}`}
                </Button>
              </div>
            )}
            {aba === "troca" && regras && (
              <div className={classes.ajuda} style={{ marginTop: 8, whiteSpace: "pre-line" }}>
                <b>Regras da troca:</b> {regras}
              </div>
            )}
          </>
        ) : (
          <>
            <div className={classes.ajuda} style={{ marginTop: 8 }}>
              Fator da maquininha por número de parcelas (ex.: 12x = 1,1223 → o total parcelado é o preço × 1,1223).
            </div>
            <div className={classes.grade}>
              {Array.from({ length: 18 }, (_, k) => k + 1).map((n) => (
                <TextField
                  key={n}
                  label={`${n}x`}
                  value={taxas[n] ?? ""}
                  onChange={(e) => {
                    const v = e.target.value.replace(",", ".");
                    setTaxas((t) => {
                      const novo = { ...t };
                      if (v === "") delete novo[n];
                      else novo[n] = v;
                      return novo;
                    });
                  }}
                  size="small"
                  variant="outlined"
                  disabled={!admin}
                />
              ))}
            </div>
            <TextField
              label="Regras da troca (o agente de IA lê este texto)"
              value={regras}
              onChange={(e) => setRegras(e.target.value)}
              variant="outlined"
              margin="dense"
              fullWidth
              multiline
              minRows={2}
              disabled={!admin}
            />

            <div className={classes.ajuda} style={{ marginTop: 12 }}>
              Mensagem pronta que o agente de IA envia ao passar o valor de um aparelho, como está aqui.
              Use {"{{modelo}}"}, {"{{parcela12}}"} e {"{{avista}}"} onde entram os dados de cada aparelho.
            </div>
            <TextField
              label="Mensagem pronta — seminovo"
              value={mensagemSeminovo}
              onChange={(e) => setMensagemSeminovo(e.target.value)}
              variant="outlined"
              margin="dense"
              fullWidth
              multiline
              minRows={4}
              maxRows={14}
              disabled={!admin}
            />
            <TextField
              label="Mensagem pronta — lacrado (novo)"
              value={mensagemLacrado}
              onChange={(e) => setMensagemLacrado(e.target.value)}
              variant="outlined"
              margin="dense"
              fullWidth
              multiline
              minRows={4}
              maxRows={14}
              disabled={!admin}
            />

            <div className={classes.simulacao}>
              <b>Simular venda / upgrade</b>
              <div className={classes.barra} style={{ flexWrap: "wrap" }}>
                <TextField
                  select
                  label="Modelo da tabela"
                  value=""
                  onChange={(e) => {
                    const l = referencias[Number(e.target.value)];
                    if (l) setSimPreco(String(l.price).replace(".", ","));
                  }}
                  size="small"
                  variant="outlined"
                  style={{ minWidth: 240 }}
                >
                  {referencias.map((l, i) => (
                    <MenuItem key={i} value={i}>
                      {l.grupo} · {rotulo(l)} · {formatMoney(l.price)}
                    </MenuItem>
                  ))}
                </TextField>
                <TextField label="Preço à vista" value={simPreco} onChange={(e) => setSimPreco(e.target.value)} size="small" variant="outlined" />
                <TextField
                  select
                  label="Aparelho do cliente na troca"
                  value=""
                  onChange={(e) => {
                    const l = tabela.troca[Number(e.target.value)];
                    if (l) setSimTroca(String(l.price).replace(".", ","));
                  }}
                  size="small"
                  variant="outlined"
                  style={{ minWidth: 220 }}
                >
                  {tabela.troca.map((l, i) => (
                    <MenuItem key={i} value={i}>
                      {rotulo(l)} · {formatMoney(l.price)}
                    </MenuItem>
                  ))}
                </TextField>
                <TextField label="Valor na troca" value={simTroca} onChange={(e) => setSimTroca(e.target.value)} size="small" variant="outlined" />
              </div>
              {precoSim > 0 && (
                <>
                  <div style={{ fontSize: 14 }}>
                    {trocaSim > 0 ? "Cliente paga a diferença: " : "À vista: "}
                    <b>{formatMoney(diferenca)}</b>
                  </div>
                  <div className={classes.grade}>
                    {parcelas(diferenca, Object.fromEntries(Object.entries(taxas).map(([k, v]) => [k, Number(v)]).filter(([, v]) => v >= 1))).map((p) => (
                      <div key={p.n} className={classes.numero} style={{ fontSize: 13 }}>
                        {p.n}x de <b>{formatMoney(p.parcela)}</b>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          </>
        )}
      </DialogContent>
      <DialogActions>
        {admin && (
          <>
            <input
              ref={arquivo}
              type="file"
              accept=".xlsx,.xls,.csv"
              style={{ display: "none" }}
              onChange={(e) => importar(e.target.files[0])}
            />
            <Button
              startIcon={importando ? <CircularProgress size={16} /> : <CloudUploadOutlinedIcon />}
              onClick={() => arquivo.current && arquivo.current.click()}
              disabled={importando}
              style={{ marginRight: "auto" }}
            >
              Importar planilha
            </Button>
          </>
        )}
        <Button onClick={onClose}>Fechar</Button>
        {admin && (
          <Button variant="contained" color="primary" onClick={salvarAba} disabled={salvando || !tabela}>
            {salvando ? <CircularProgress size={20} /> : "Salvar esta aba"}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
};

export default DevicePriceTableModal;
