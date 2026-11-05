/*
 * Endereço pelo CEP (2026-11-03, pedido do Fabio): o atendente digita o CEP, a
 * rua, o bairro e a cidade vêm do ViaCEP, e só falta o número da casa.
 *
 * O endereço continua sendo UM texto (`ServiceOrders.address`) — é o que vai
 * impresso no PDF e o que as telas já leem. Aqui só se monta esse texto.
 */

/** Só os dígitos, até 8. */
export const digitosDoCep = (valor) => String(valor || "").replace(/\D/g, "").slice(0, 8);

/** "01310100" → "01310-100" enquanto digita. */
export const formatarCep = (valor) => {
  const d = digitosDoCep(valor);
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
};

/**
 * O texto do endereço: "Rua X, 123 - Bairro, Cidade/UF - CEP 01310-100".
 * Sem número, fica "Rua X, s/n" só depois de alguém decidir; enquanto o campo
 * está vazio, a rua vai sem número (o atendente ainda vai digitar).
 */
export const montarEndereco = (base, numero) => {
  if (!base) return "";
  const rua = [base.logradouro, String(numero || "").trim()].filter(Boolean).join(", ");
  const cidade = [base.localidade, base.uf].filter(Boolean).join("/");
  const partes = [rua, base.bairro, cidade].filter(Boolean);
  const texto = partes.length > 1 ? `${partes[0]} - ${partes.slice(1).join(", ")}` : partes[0] || "";
  return `${texto} - CEP ${formatarCep(base.cep)}`.replace(/^ - /, "");
};

/**
 * Consulta o ViaCEP. Devolve `{ cep, logradouro, bairro, localidade, uf }`, ou
 * `null` quando o CEP não existe. Lança em falha de rede, para a tela dizer
 * que não conseguiu consultar (e a pessoa digitar à mão).
 *
 * `fetch` e não o `api` do CRM: o `api` manda o token de login no cabeçalho, e
 * ele não tem por que ir para um serviço de fora.
 */
export const buscarCep = async (valor) => {
  const d = digitosDoCep(valor);
  if (d.length !== 8) return null;
  const resposta = await fetch(`https://viacep.com.br/ws/${d}/json/`);
  if (!resposta.ok) throw new Error(`ViaCEP respondeu ${resposta.status}`);
  const dados = await resposta.json();
  if (!dados || dados.erro) return null;
  return {
    cep: d,
    logradouro: dados.logradouro || "",
    bairro: dados.bairro || "",
    localidade: dados.localidade || "",
    uf: dados.uf || "",
    // Código IBGE da cidade: é o que a NFS-e exige (2026-11-05).
    ibge: dados.ibge || "",
  };
};
