import React, { useEffect, useState } from "react";
import Grid from "@material-ui/core/Grid";
import FormControl from "@material-ui/core/FormControl";
import FormControlLabel from "@material-ui/core/FormControlLabel";
import FormHelperText from "@material-ui/core/FormHelperText";
import Switch from "@material-ui/core/Switch";
import TextField from "@material-ui/core/TextField";
import { Tabs, Tab } from "@material-ui/core";
import { toast } from "react-toastify";
import useSettings from "../../hooks/useSettings";
import { i18n } from "../../translate/i18n";

/*
 * O mesmo limite de `backend/helpers/pesquisaDeSatisfacao`. Os dois lados não
 * se importam (builds separados); quem decide de verdade é o servidor, que
 * cai no texto padrão se chegar algo maior.
 */
const LIMITE = 500;

// Os padrões do servidor, só para o placeholder: em branco = vale o padrão.
const PERGUNTA_PADRAO =
  "Olá, {{firstName}}! Seu atendimento foi finalizado. Como você avalia o atendimento que recebeu?";
const AGRADECIMENTO_PADRAO =
  "Obrigado pela sua avaliação, {{firstName}}! Ela nos ajuda a atender cada vez melhor.";

/**
 * Configurações › Opções › PESQUISA DE SATISFAÇÃO.
 *
 * Ligada, o cliente recebe a pesquisa (nota de 1 a 5, numa lista para tocar)
 * quando uma pessoa finaliza o atendimento. Nasce DESLIGADA: manda mensagem
 * para o cliente da loja.
 */
export default function PesquisaDeSatisfacao({ settings, tabClassName, selectClassName }) {
  const { update } = useSettings();

  const [ligada, setLigada] = useState("disabled");
  const [pergunta, setPergunta] = useState("");
  const [agradecimento, setAgradecimento] = useState("");
  const [salvando, setSalvando] = useState("");
  const [erro, setErro] = useState({});

  useEffect(() => {
    if (!Array.isArray(settings) || !settings.length) return;
    const valor = (chave) => settings.find((s) => s.key === chave)?.value;
    if (valor("pesquisaSatisfacao")) setLigada(valor("pesquisaSatisfacao"));
    setPergunta(valor("pesquisaSatisfacaoPergunta") || "");
    setAgradecimento(valor("pesquisaSatisfacaoAgradecimento") || "");
  }, [settings]);

  const gravar = async (chave, value) => {
    setSalvando(chave);
    try {
      await update({ key: chave, value });
      toast.success(i18n.t("settings.options.toasts.success"));
    } finally {
      setSalvando("");
    }
  };

  const gravarTexto = async (chave, texto) => {
    const limpo = String(texto || "").trim();
    if (limpo.length > LIMITE) {
      setErro((e) => ({ ...e, [chave]: `No máximo ${LIMITE} caracteres.` }));
      return;
    }
    setErro((e) => ({ ...e, [chave]: "" }));
    await gravar(chave, limpo);
  };

  const ajuda = (chave, texto) =>
    erro[chave] || (salvando === chave ? i18n.t("settings.options.updating") : texto);

  return (
    <Grid spacing={3} container style={{ marginBottom: 10 }}>
      <Tabs
        indicatorColor="primary"
        textColor="primary"
        scrollButtons="on"
        variant="scrollable"
        className={tabClassName}
      >
        <Tab label="PESQUISA DE SATISFAÇÃO" />
      </Tabs>
      <Grid xs={12} sm={6} md={4} item>
        <FormControl className={selectClassName}>
          <FormControlLabel
            control={
              <Switch
                color="primary"
                checked={ligada === "enabled"}
                onChange={(e) => {
                  const value = e.target.checked ? "enabled" : "disabled";
                  setLigada(value);
                  gravar("pesquisaSatisfacao", value);
                }}
              />
            }
            label="Enviar pesquisa ao finalizar"
          />
          <FormHelperText>
            {ajuda(
              "pesquisaSatisfacao",
              "Quando alguém clica em Finalizar, o cliente recebe a pesquisa com uma lista para escolher a nota de 1 a 5. Vale só para conexões da API oficial e com a janela de 24h aberta. O fechamento automático e as automações não mandam pesquisa. A resposta vale por 24h e não reabre o atendimento. O resultado fica em Relatórios."
            )}
          </FormHelperText>
        </FormControl>
      </Grid>
      <Grid xs={12} sm={12} md={8} item>
        <FormControl className={selectClassName} style={{ marginBottom: 16 }}>
          <TextField
            label="Pergunta"
            multiline
            minRows={2}
            value={pergunta}
            error={!!erro.pesquisaSatisfacaoPergunta}
            placeholder={PERGUNTA_PADRAO}
            onChange={(e) => setPergunta(e.target.value)}
            onBlur={() => gravarTexto("pesquisaSatisfacaoPergunta", pergunta)}
          />
          <FormHelperText error={!!erro.pesquisaSatisfacaoPergunta}>
            {ajuda(
              "pesquisaSatisfacaoPergunta",
              "Em branco, vale o texto de exemplo. As opções de nota (5 Excelente a 1 Péssimo) são acrescentadas sozinhas. Variáveis: {{firstName}} e {{name}}."
            )}
          </FormHelperText>
        </FormControl>
        <FormControl className={selectClassName}>
          <TextField
            label="Agradecimento"
            multiline
            minRows={2}
            value={agradecimento}
            error={!!erro.pesquisaSatisfacaoAgradecimento}
            placeholder={AGRADECIMENTO_PADRAO}
            onChange={(e) => setAgradecimento(e.target.value)}
            onBlur={() =>
              gravarTexto("pesquisaSatisfacaoAgradecimento", agradecimento)
            }
          />
          <FormHelperText error={!!erro.pesquisaSatisfacaoAgradecimento}>
            {ajuda(
              "pesquisaSatisfacaoAgradecimento",
              "Enviado logo depois que o cliente dá a nota. Em branco, vale o texto de exemplo."
            )}
          </FormHelperText>
        </FormControl>
      </Grid>
    </Grid>
  );
}
