import React, { useEffect, useState } from "react";

import TemplatePicker, { carregarTemplates } from "../TemplatePicker";
import CampaignTemplateVariables from "../CampaignTemplateVariables";
import { variaveisDoTemplate } from "../../helpers/variaveisDoTemplate";

/*
 * Template + as variáveis `{{n}}` dele, para quem dispara por AUTOMAÇÃO: a
 * ação de coluna do Kanban e o passo do funil de mensagens.
 *
 * Cada variável é configurada uma vez e resolvida no envio, contra o
 * atendimento: o nome do contato, um texto fixo ou um CAMPO DO CARD (ex.:
 * "Valor da promoção", preenchido no detalhe do card). Sem isto, template
 * com variável era recusado pela Meta (132000) em toda automação.
 *
 * O formato gravado é o mesmo da campanha: `{ "1": {origem, campo, valor, padrao} }`.
 */

const vazio = () => ({ origem: "fixo", valor: "" });

/** Garante uma configuração para cada variável do modelo, sem perder as que existem. */
const completar = (mapa, modelo) => {
  const variaveis = variaveisDoTemplate(modelo);
  if (!variaveis.length) return null;
  const atual = mapa && typeof mapa === "object" ? mapa : {};
  const novo = {};
  variaveis.forEach((v) => {
    novo[String(v.indice)] = atual[String(v.indice)] || vazio();
  });
  return novo;
};

/**
 * O que está faltando, para a tela recusar ANTES de salvar. Espelha o
 * `conferirVariaveis` do backend (que também confere no funil).
 */
export const conferirVariaveisDoTemplate = (mapa) => {
  if (!mapa || typeof mapa !== "object") return [];
  const erros = [];
  Object.keys(mapa).forEach((chave) => {
    const c = mapa[chave] || {};
    const rotulo = `A variável {{${chave}}}`;
    if (c.origem === "card") {
      if (!String(c.campo || "").trim()) erros.push(`${rotulo} precisa do nome do campo do card.`);
    } else if (c.origem === "contato") {
      if ((c.campo === "nome" || c.campo === "primeiroNome") && !String(c.padrao || "").trim()) {
        erros.push(`${rotulo} usa o nome do contato e precisa de um texto de reserva.`);
      }
    } else if (!String(c.valor || "").trim()) {
      erros.push(`${rotulo} precisa de um texto.`);
    }
  });
  return erros;
};

const TemplateComVariaveis = ({
  templateName,
  language,
  variaveis,
  onChange,
  label = "Template",
  // "tudo", "seletor" (só o campo do template) ou "variaveis" (só as linhas
  // das variáveis) — o funil põe os dois em lugares diferentes da grade.
  mostrar = "tudo",
  size,
  margin,
}) => {
  const [modelo, setModelo] = useState(null);

  // Ao editar, o modelo não vem do seletor: procura na lista (em cache).
  useEffect(() => {
    let vivo = true;
    if (!templateName) {
      setModelo(null);
      return undefined;
    }
    carregarTemplates()
      .then((lista) => {
        if (!vivo) return;
        const achado =
          lista.find((t) => t.name === templateName && (!language || t.language === language)) ||
          lista.find((t) => t.name === templateName);
        setModelo(achado?.modelo || null);
      })
      .catch(() => vivo && setModelo(null));
    return () => {
      vivo = false;
    };
  }, [templateName, language]);

  // O modelo mudou (ou foi editado na Meta): uma linha por variável. Só a
  // instância que mostra as variáveis completa, para não gravar duas vezes.
  useEffect(() => {
    if (!modelo || mostrar === "seletor") return;
    const completo = completar(variaveis, modelo);
    if (JSON.stringify(completo) !== JSON.stringify(variaveis || null)) {
      onChange({ templateVariables: completo });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modelo]);

  return (
    <>
      {mostrar !== "variaveis" && (
      <TemplatePicker
        label={label}
        size={size}
        margin={margin}
        value={templateName || ""}
        language={language}
        onChange={({ name, language: lang, template }) => {
          const mudou = name !== templateName;
          if (template) setModelo(template);
          onChange({
            templateName: name,
            ...(lang !== undefined ? { language: lang } : {}),
            // Trocar de modelo zera as variáveis: o {{2}} de um raramente é o do outro.
            ...(mudou ? { templateVariables: template ? completar(null, template) : null } : {}),
          });
        }}
      />
      )}
      {mostrar !== "seletor" && (
      <CampaignTemplateVariables
        template={modelo}
        valores={variaveis || {}}
        onChange={(novo) => onChange({ templateVariables: novo })}
        permitirCampoDoCard
      />
      )}
    </>
  );
};

export default TemplateComVariaveis;
