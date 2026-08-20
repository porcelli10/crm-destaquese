/**
 * O teto de destinos do webhook de automação (IA).
 *
 * Espelha `MAXIMO_DE_WEBHOOKS` de `backend/src/helpers/webhooksDeAutomacao.ts`.
 * Quem recusa é o servidor — isto aqui só faz a tela desabilitar o "Adicionar"
 * e escrever o número certo no aviso, em vez de deixar a pessoa montar a sexta
 * linha e levar um erro no Salvar.
 *
 * Divergindo, o pior que acontece é a tela permitir uma linha a mais e o
 * servidor recusar com a mensagem certa. **Nenhum endereço passa a ser chamado
 * por causa deste arquivo.**
 *
 * O número não é gosto: toda mensagem recebida vira uma requisição por
 * endereço, e são 4.333 mensagens recebidas em 24h na base (medido em
 * 2026-08-20).
 */
export const MAXIMO_DE_WEBHOOKS = 5;
