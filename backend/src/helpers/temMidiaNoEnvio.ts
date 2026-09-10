/**
 * O envio tem arquivo, ou é texto?
 *
 * ## A pergunta parece boba e custou um dia de atendimento
 *
 * As três rotas de envio de mensagem faziam `if (medias)`. Com
 * `upload.array("medias")` do multer, um corpo **multipart sem arquivo nenhum**
 * chega como `req.files = []` — e **`[]` é truthy em JavaScript**. Resultado:
 *
 * ```
 * if (medias) {                    // [] -> entra aqui
 *   await Promise.all(medias.map(...));   // não faz nada
 * } else {
 *   await SendWhatsAppMessage(...);       // nunca alcançado
 * }
 * return res.send({ mensagem: "Mensagem enviada" });   // mente
 * ```
 *
 * A rota respondia **200 "Mensagem enviada"** e não mandava nada. Nenhuma
 * mensagem no banco, nenhuma linha de log, nenhum erro em lugar nenhum.
 *
 * ## Provado na produção em 2026-09-10
 *
 * Duas chamadas idênticas à mesma rota, mesmo número, mesmo token:
 *
 * | corpo | resposta | chegou? |
 * |---|---|---|
 * | `multipart-form-data` sem arquivo | 200 "Mensagem enviada" | **não** — sem registro nenhum |
 * | `application/json` | 200 "Mensagem enviada" | sim, `ack 3` (entregue) |
 *
 * O agente da ITV Manaus (empresa 38) parou de responder às 14:00 UTC daquele
 * dia — o nó HTTP do n8n estava como `multipart-form-data`, que é o padrão que
 * ele herda do nó que manda imagem. Das 15:00 em diante: **zero respostas com 19
 * a 33 mensagens chegando por hora**, e o n8n marcando sucesso em todas.
 *
 * O painel escapou por acidente: para texto ele manda um objeto (axios → JSON),
 * então `req.files` fica `undefined`, que é falsy. Bastava alguém trocar aquele
 * `post` por `FormData` para o painel inteiro emudecer do mesmo jeito.
 *
 * ## Por que é um helper e não `medias?.length` escrito três vezes
 *
 * Porque a explicação acima é o que impede alguém de "simplificar" de volta. O
 * `if (medias)` parece certo lendo — e é exatamente por isso que sobreviveu.
 */
export const temMidiaNoEnvio = (
  files: Express.Multer.File[] | undefined | null
): boolean => Array.isArray(files) && files.length > 0;

export default temMidiaNoEnvio;
