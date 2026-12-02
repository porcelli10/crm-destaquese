import React, { useState } from "react";
import TextField from "@material-ui/core/TextField";
import Typography from "@material-ui/core/Typography";
import MenuItem from "@material-ui/core/MenuItem";
import Button from "@material-ui/core/Button";
import Paper from "@material-ui/core/Paper";
import { toast } from "react-toastify";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import TemplateComVariaveis from "../TemplateComVariaveis";
import { limparCacheDeTemplates } from "../TemplatePicker";

// Os mesmos textos padrão do backend (helpers/pesquisaPorColuna). Aqui só
// servem de exemplo no campo vazio: em branco, vale o do servidor.
const POSITIVO_PADRAO =
  "Que bom saber disso, muito obrigado! 😊\nSe puder, deixe sua avaliação no Google. Leva 1 minuto e ajuda outras pessoas a nos encontrarem:\n{{link}}";
const NEGATIVO_PADRAO =
  "Poxa, sentimos muito por isso. 😕 Pode nos contar o que aconteceu? Já avisamos a equipe e vamos resolver.";
const BOA_PADRAO =
  "Obrigado pelo retorno! 😊 O que faltou para a sua experiência ser excelente? Já avisamos a equipe e vamos falar com você.";

// Quem recebe o link do Google (backend: helpers/pesquisaPorColuna, `linkPara`).
const OPCOES_DO_LINK = [
  { value: "todos", label: "Todos que responderem (recomendado)" },
  { value: "positivas", label: "Só Excelente e Boa" },
  { value: "excelente", label: "Só Excelente" },
];

const AVISO_DO_LINK = {
  todos:
    "Recomendado. O Google proíbe pedir avaliação só de quem ficou satisfeito: “Pode melhorar” recebe o pedido de desculpas, vai para o Suporte e também recebe o link.",
  positivas:
    "“Pode melhorar” não recebe o link e vai para o Suporte. O Google proíbe pedir avaliação só de clientes satisfeitos, e a loja pode ter avaliações removidas ou o perfil penalizado.",
  excelente:
    "Só “Excelente” recebe o link; “Boa” e “Pode melhorar” vão para o Suporte, sem link. O Google proíbe pedir avaliação só de clientes satisfeitos, e a loja pode ter avaliações removidas ou o perfil penalizado.",
};

const OPCOES_DO_ATRASO = [
  { value: 0, label: "Na hora em que o card entra na coluna" },
  { value: 1, label: "No dia seguinte" },
  { value: 2, label: "2 dias depois" },
  { value: 3, label: "3 dias depois" },
  { value: 7, label: "7 dias depois" },
];

// A ação salva antes de `linkPara` só tinha o interruptor `linkParaTodos`.
const linkParaDaAcao = (acao) =>
  ["todos", "positivas", "excelente"].includes(acao.linkPara)
    ? acao.linkPara
    : acao.linkParaTodos === false
      ? "positivas"
      : "todos";

/**
 * Configuração da ação "Pesquisa de satisfação (antes do Google)".
 *
 * O template tem os botões Excelente / Boa / Pode melhorar. Quem responde ao
 * toque é o CRM — não o agente de IA —, então funciona com o agente pausado e
 * com o atendimento com a equipe.
 */
const CampoDaPesquisa = ({ acao, onChange }) => {
  const [loja, setLoja] = useState("");
  const [criando, setCriando] = useState(false);
  const [criado, setCriado] = useState(null);

  const linkPara = linkParaDaAcao(acao);
  const atrasoDias = Number(acao.atrasoDias) || 0;

  const criarTemplate = async () => {
    if (!loja.trim()) {
      toast.warn("Informe o nome da loja que vai no texto do template.");
      return;
    }
    setCriando(true);
    try {
      const { data } = await api.post("/satisfaction-surveys/template", {
        tipo: "pesquisa",
        nomeDaLoja: loja.trim(),
      });
      limparCacheDeTemplates();
      setCriado(data);
      onChange({ templateName: data.name, languageCode: "pt_BR" });
      toast.success(
        `Template "${data.name}" enviado à Meta (${data.status}, ${data.category}).`
      );
    } catch (err) {
      toastError(err);
    } finally {
      setCriando(false);
    }
  };

  return (
    <>
      <TemplateComVariaveis
        mostrar="seletor"
        label="Template da pesquisa (botões Excelente / Boa / Pode melhorar)"
        templateName={acao.templateName}
        language={acao.languageCode}
        onChange={({ templateName, language }) =>
          onChange({
            ...(templateName !== undefined ? { templateName } : {}),
            ...(language !== undefined ? { languageCode: language } : {}),
          })
        }
      />

      <Paper variant="outlined" style={{ padding: 12, margin: "8px 0" }}>
        <Typography variant="body2" style={{ fontWeight: 600 }}>
          Ainda não tem o template?
        </Typography>
        <Typography variant="caption" display="block" color="textSecondary">
          Cria na Meta o texto aprovado: "Olá! Aqui é da [loja] 😊 Seu aparelho
          foi entregue e queremos saber: como foi a sua experiência com a
          gente?", com os três botões. Vai como Utilidade; a Meta pode mudar a
          categoria. Até a Meta aprovar, a pesquisa não sai.
        </Typography>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <TextField
            label="Nome da loja"
            value={loja}
            onChange={(e) => setLoja(e.target.value)}
            variant="outlined"
            margin="dense"
            size="small"
            style={{ flex: 1 }}
            inputProps={{ maxLength: 60 }}
          />
          <Button
            variant="outlined"
            color="primary"
            onClick={criarTemplate}
            disabled={criando}
          >
            {criando ? "Criando…" : "Criar template"}
          </Button>
        </div>
        {criado && (
          <Typography variant="caption" display="block" color="textSecondary">
            Criado: {criado.name} — {criado.status}, categoria {criado.category}.
          </Typography>
        )}
      </Paper>

      <TextField
        label="Link de avaliação do Google"
        value={acao.googleUrl || ""}
        onChange={(e) => onChange({ googleUrl: e.target.value })}
        variant="outlined"
        margin="dense"
        fullWidth
        required
        placeholder="https://g.page/r/.../review"
        helperText="No Perfil da Empresa no Google: Pedir avaliações › copiar o link."
      />

      <TextField
        select
        label="Quando enviar"
        value={atrasoDias}
        onChange={(e) => onChange({ atrasoDias: Number(e.target.value) })}
        variant="outlined"
        margin="dense"
        fullWidth
        helperText={
          atrasoDias > 0
            ? "A pesquisa fica agendada e sai no horário abaixo (de Brasília); domingo passa para segunda. Se o card sair da coluna ou a automação for desligada antes, ela não sai."
            : "Sai assim que o card entra na coluna. Para o cliente testar o aparelho antes de responder, escolha “No dia seguinte”."
        }
      >
        {OPCOES_DO_ATRASO.map((o) => (
          <MenuItem key={o.value} value={o.value}>
            {o.label}
          </MenuItem>
        ))}
      </TextField>
      {atrasoDias > 0 && (
        <TextField
          label="Horário do envio"
          type="time"
          value={acao.horarioEnvio || "10:00"}
          onChange={(e) => onChange({ horarioEnvio: e.target.value })}
          variant="outlined"
          margin="dense"
          InputLabelProps={{ shrink: true }}
          inputProps={{ step: 300 }}
        />
      )}

      <TextField
        select
        label="Quem recebe o link do Google"
        value={linkPara}
        onChange={(e) =>
          onChange({
            linkPara: e.target.value,
            linkParaTodos: e.target.value === "todos",
          })
        }
        variant="outlined"
        margin="dense"
        fullWidth
      >
        {OPCOES_DO_LINK.map((o) => (
          <MenuItem key={o.value} value={o.value}>
            {o.label}
          </MenuItem>
        ))}
      </TextField>
      <Typography
        variant="caption"
        display="block"
        color={linkPara === "todos" ? "textSecondary" : "error"}
      >
        {AVISO_DO_LINK[linkPara]}
      </Typography>

      <TextField
        label={
          linkPara === "excelente"
            ? "Resposta para Excelente"
            : "Resposta para Excelente / Boa"
        }
        value={acao.textoPositivo || ""}
        onChange={(e) => onChange({ textoPositivo: e.target.value })}
        variant="outlined"
        margin="dense"
        fullWidth
        multiline
        minRows={3}
        placeholder={POSITIVO_PADRAO}
        helperText="Em branco, usa o texto de exemplo. {{link}} vira o link do Google; sem ele, o link vai no fim."
      />
      {linkPara === "excelente" && (
        <TextField
          label="Resposta para Boa"
          value={acao.textoBoa || ""}
          onChange={(e) => onChange({ textoBoa: e.target.value })}
          variant="outlined"
          margin="dense"
          fullWidth
          multiline
          minRows={2}
          placeholder={BOA_PADRAO}
          helperText="Sem link. O atendimento vai para o Suporte e o agente de IA pausa, como no Pode melhorar."
        />
      )}
      <TextField
        label="Resposta para Pode melhorar"
        value={acao.textoNegativo || ""}
        onChange={(e) => onChange({ textoNegativo: e.target.value })}
        variant="outlined"
        margin="dense"
        fullWidth
        multiline
        minRows={2}
        placeholder={NEGATIVO_PADRAO}
        helperText="O atendimento vai para o Suporte e o agente de IA pausa. Se alguém da equipe já está com ele, essa pessoa é avisada no meio da tela."
      />
      <TextField
        label="Não repetir para o mesmo cliente por (dias)"
        type="number"
        value={acao.naoRepetirDias ?? 30}
        onChange={(e) => onChange({ naoRepetirDias: e.target.value })}
        variant="outlined"
        margin="dense"
        inputProps={{ min: 0, max: 365 }}
        helperText="0 = sem limite. Quem recebe esta pesquisa não recebe a pesquisa ao finalizar por 7 dias."
      />
    </>
  );
};

export default CampoDaPesquisa;
