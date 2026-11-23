import { TemplateDoModelo } from "./modeloReagendamento";

/**
 * O `pronto_retirada` que nasce sozinho com a conexão oficial (2026-11-23,
 * pedido do Fabio), junto com os três do Reagendamento.
 *
 * É o template que o aviso de "Concluído" da O.S. usa por padrão fora da
 * janela de 24h, e o da automação da coluna "Serviço finalizado" do modelo
 * "Assistência técnica". Sem ele na conta, o cliente de balcão não fica
 * sabendo que o aparelho ficou pronto.
 *
 * **Sem nome nem endereço da loja**, por decisão: o do modelo de Kanban
 * (`kanbanTemplates.ts`) tem os dois escritos no texto, digitados no modal do
 * modelo — e na criação da conexão o CRM não tem esse dado em lugar nenhum.
 * Sem variáveis, ele serve aos dois caminhos sem configurar nada. Quem quiser
 * o endereço aplica o modelo de Kanban antes, ou edita o template.
 *
 * O mesmo nome dos dois lados de propósito: conta que já tem um
 * `pronto_retirada` (com endereço) é pulada, e o aviso da O.S. acha o template
 * pelo nome.
 */
export const TEMPLATE_PRONTO_RETIRADA: TemplateDoModelo = {
  name: "pronto_retirada",
  category: "UTILITY",
  components: [
    {
      type: "BODY",
      text:
        "Olá! ✅\n\nSeu aparelho já está pronto para retirada 📱\n\n" +
        "Pode vir no horário de atendimento da loja.\n\n" +
        "Qualquer dúvida, estamos à disposição!"
    },
    {
      type: "BUTTONS",
      buttons: [{ type: "QUICK_REPLY", text: "Confirmado!" }]
    }
  ]
};
