import React, { useEffect, useState } from "react";
import Autocomplete from "@material-ui/lab/Autocomplete";
import TextField from "@material-ui/core/TextField";

import api from "../../services/api";

/*
 * Seletor de template para quem NÃO sabe a conexão na hora de configurar:
 * o funil de mensagens e a automação de coluna disparam pela conexão do
 * ATENDIMENTO, decidida só no envio. Até 2026-09-17 os dois lugares tinham
 * um campo de texto livre ("Nome do template") — e quem abria o funil
 * procurava um seletor que não existia, ou digitava o nome com um erro e o
 * passo falhava com 132001 no primeiro disparo, longe de quem configurou.
 *
 * A lista é a UNIÃO dos templates aprovados de todas as conexões oficiais da
 * empresa, deduplicada por nome (15 das 16 empresas têm uma conexão só; na
 * Ritech os dois números costumam ter os mesmos modelos). Continua `freeSolo`:
 * empresa sem conexão oficial, ou com a Graph fora do ar, ainda consegue
 * digitar o nome — um seletor vazio e travado seria pior do que o campo de
 * texto que existia.
 *
 * O idioma vai junto na escolha: a Meta casa template por nome E idioma, e
 * um `pt_BR` digitado como `pt-BR` é o mesmo 132001.
 */
const cache = { lista: null, promessa: null };
// Quando a conexão é conhecida (agendar de dentro de uma conversa), só os
// templates DELA — um modelo aprovado em outro número seria recusado (132001).
const cachePorConexao = new Map();

/**
 * Os templates aprovados: de uma conexão, ou a união de todas. Cada item leva
 * `modelo`, o template inteiro (com `components`), para quem precisa desenhar
 * os campos das variáveis.
 */
export const carregarTemplates = async (whatsappId) => {
  if (whatsappId) {
    if (cachePorConexao.has(whatsappId)) return cachePorConexao.get(whatsappId);
    const { data } = await api.get(`/official-templates/${whatsappId}`);
    const lista = (data?.data || data || [])
      .filter((t) => t?.name)
      .map((t) => ({ name: t.name, language: t.language || "pt_BR", modelo: t }))
      .sort((a, b) => a.name.localeCompare(b.name));
    cachePorConexao.set(whatsappId, lista);
    return lista;
  }
  if (cache.lista) return cache.lista;
  if (cache.promessa) return cache.promessa;

  cache.promessa = (async () => {
    const { data: conexoes } = await api.get("/official-connections");
    const porNome = new Map();

    await Promise.all(
      (conexoes || []).map(async (c) => {
        try {
          const { data } = await api.get(`/official-templates/${c.id}`);
          (data?.data || data || []).forEach((t) => {
            if (!t?.name) return;
            const chave = `${t.name}|${t.language || ""}`;
            if (!porNome.has(chave)) {
              porNome.set(chave, {
                name: t.name,
                language: t.language || "pt_BR",
                conexao: c.name,
                modelo: t,
              });
            }
          });
        } catch (err) {
          // Uma conexão com token vencido não pode esconder os templates das
          // outras: ela simplesmente não contribui para a lista.
        }
      })
    );

    const lista = Array.from(porNome.values()).sort((a, b) =>
      a.name.localeCompare(b.name)
    );
    cache.lista = lista;
    return lista;
  })();

  try {
    return await cache.promessa;
  } finally {
    cache.promessa = null;
  }
};

/** Esvazia o cache — para quem acabou de criar/sincronizar um template. */
export const limparCacheDeTemplates = () => {
  cache.lista = null;
  cachePorConexao.clear();
};

const TemplatePicker = ({
  value,
  language,
  onChange,
  label = "Template",
  helperText,
  margin = "dense",
  size,
  disabled,
  whatsappId,
  freeSolo = true,
}) => {
  const [opcoes, setOpcoes] = useState([]);
  const [carregando, setCarregando] = useState(false);
  const [falhou, setFalhou] = useState(false);

  useEffect(() => {
    let vivo = true;
    setCarregando(true);
    carregarTemplates(whatsappId)
      .then((lista) => {
        if (!vivo) return;
        setOpcoes(lista);
        setFalhou(false);
      })
      .catch(() => {
        if (!vivo) return;
        setOpcoes([]);
        setFalhou(true);
      })
      .finally(() => {
        if (vivo) setCarregando(false);
      });
    return () => {
      vivo = false;
    };
  }, [whatsappId]);

  const selecionado =
    opcoes.find(
      (o) => o.name === value && (!language || o.language === language)
    ) ||
    opcoes.find((o) => o.name === value) ||
    null;

  const ajuda =
    helperText ||
    (falhou
      ? "Não foi possível listar os templates; digite o nome exatamente como está na Meta."
      : !carregando && opcoes.length === 0
      ? "Nenhum template aprovado nas conexões desta empresa. Digite o nome, ou crie um em Atendimentos › Template."
      : undefined);

  return (
    <Autocomplete
      freeSolo={freeSolo}
      disabled={disabled}
      options={opcoes}
      loading={carregando}
      value={selecionado || value || ""}
      getOptionLabel={(o) => (typeof o === "string" ? o : o.name)}
      renderOption={(o) => (
        <span>
          {o.name}
          <span style={{ opacity: 0.6, marginLeft: 8, fontSize: 12 }}>
            {o.language}
          </span>
        </span>
      )}
      onChange={(_, nova) => {
        if (!nova) return onChange({ name: "", language: "" });
        if (typeof nova === "string") return onChange({ name: nova });
        return onChange({
          name: nova.name,
          language: nova.language,
          template: nova.modelo,
        });
      }}
      onInputChange={(_, texto, motivo) => {
        // Digitação livre: vale o que foi escrito, sem mexer no idioma.
        if (motivo === "input" && freeSolo) onChange({ name: texto });
      }}
      renderInput={(params) => (
        <TextField
          {...params}
          label={label}
          variant="outlined"
          margin={margin}
          size={size}
          fullWidth
          helperText={ajuda}
        />
      )}
    />
  );
};

export default TemplatePicker;
