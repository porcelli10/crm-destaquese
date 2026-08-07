/**
 * Quem está mandando a mensagem.
 *
 * Viaja do ponto de origem (controller, webhook, job) até o serviço que grava
 * a `Message`, atravessando o dispatcher e o sender do canal. É um objeto e
 * não dois parâmetros soltos para que acrescentar informação depois — o id da
 * automação, por exemplo — não mude a assinatura de doze arquivos.
 *
 * Quando não é informado, a mensagem nasce com `origin` nulo. Nulo é honesto:
 * significa "não sabemos", e é o que já vale para as 21 mil mensagens
 * anteriores a 2026-08-07.
 */
export type OrigemMensagem = "user" | "phone" | "ai" | "system";

export interface AutorDaMensagem {
  origin: OrigemMensagem;
  /** só faz sentido com `origin: "user"` — qual atendente escreveu */
  userId?: number | null;
}

/** Atalho para o caso mais comum: uma pessoa escrevendo pelo CRM. */
export const autorUsuario = (userId?: number | null): AutorDaMensagem => ({
  origin: "user",
  userId: userId ?? null
});

/** O agente de IA, entrando pela API externa. */
export const AUTOR_IA: AutorDaMensagem = { origin: "ai" };

/** Campanha, aviso de O.S., agendamento, automação — ninguém digitou. */
export const AUTOR_SISTEMA: AutorDaMensagem = { origin: "system" };

/** Pessoa escrevendo pelo app do celular (eco da Coexistência). */
export const AUTOR_CELULAR: AutorDaMensagem = { origin: "phone" };

/**
 * Espalha o autor dentro do `messageData` sem inventar campo quando ele não
 * foi informado — gravar `origin: null` explicitamente por cima de um valor
 * existente apagaria a autoria numa regravação.
 */
export const camposDoAutor = (autor?: AutorDaMensagem) =>
  autor ? { origin: autor.origin, userId: autor.userId ?? null } : {};
