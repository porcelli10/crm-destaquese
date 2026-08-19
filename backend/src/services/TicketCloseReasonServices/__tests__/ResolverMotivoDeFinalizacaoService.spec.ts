/*
 * Por que o atendimento foi finalizado.
 *
 * O que se testa aqui é QUANDO o motivo é exigido e QUANDO ele não pode ser.
 * Errar para o lado de exigir demais trava a fila inteira — inclusive o
 * fechamento automático, que não tem a quem perguntar. Errar para o lado de
 * exigir de menos devolve o relatório vazio que a lista existe para preencher.
 */
jest.mock("../../../models/TicketCloseReason", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), count: jest.fn() }
}));
jest.mock("../../SettingServices/ListSettingsServiceOne", () => ({
  __esModule: true,
  default: jest.fn()
}));

import ResolverMotivoDeFinalizacaoService, {
  LIMITE_DA_OBSERVACAO
} from "../ResolverMotivoDeFinalizacaoService";
import AppError from "../../../errors/AppError";
import TicketCloseReason from "../../../models/TicketCloseReason";
import ListSettingsServiceOne from "../../SettingServices/ListSettingsServiceOne";

const buscarMotivo = (TicketCloseReason as any).findOne as jest.Mock;
const contarMotivos = (TicketCloseReason as any).count as jest.Mock;
const lerSetting = ListSettingsServiceOne as unknown as jest.Mock;

const motivo = (extra: any = {}) => ({
  id: 7,
  companyId: 9,
  name: "Orçamento recusado",
  active: true,
  ...extra
});

// `AppError` não estende `Error` neste projeto, e o jest não casa a classe de
// um lançado que não seja Error — `toThrow(AppError)` relata "did not throw"
// mesmo com a promessa rejeitada. Daí o `.catch(e => e)` + `toBeInstanceOf`.
const erroDe = (promessa: Promise<any>) => promessa.catch(e => e);

describe("ResolverMotivoDeFinalizacaoService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    lerSetting.mockResolvedValue(undefined);
    contarMotivos.mockResolvedValue(3);
  });

  it("copia o NOME do motivo, além de guardar o vínculo", async () => {
    // A fotografia é o que mantém o atendimento legível depois que o motivo for
    // renomeado ou desativado.
    buscarMotivo.mockResolvedValue(motivo());

    const resolvido = await ResolverMotivoDeFinalizacaoService({
      companyId: 9,
      closeReasonId: 7,
      closeNote: "  cliente achou caro  ",
      actionUserId: 40
    });

    expect(resolvido).toEqual({
      closeReasonId: 7,
      closeReason: "Orçamento recusado",
      closeNote: "cliente achou caro"
    });
  });

  it("procura o motivo DENTRO da empresa", async () => {
    // Sem o companyId na busca, um id solto carimbaria no atendimento o motivo
    // cadastrado por outro cliente do CRM.
    buscarMotivo.mockResolvedValue(motivo());

    await ResolverMotivoDeFinalizacaoService({
      companyId: 9,
      closeReasonId: 7,
      actionUserId: 40
    });

    expect(buscarMotivo).toHaveBeenCalledWith({
      where: { id: 7, companyId: 9 }
    });
  });

  it("recusa motivo que não existe naquela empresa", async () => {
    buscarMotivo.mockResolvedValue(null);

    const erro = await erroDe(
      ResolverMotivoDeFinalizacaoService({
        companyId: 9,
        closeReasonId: 7,
        actionUserId: 40
      })
    );

    expect(erro).toBeInstanceOf(AppError);
    expect(erro.message).toBe("ERR_CLOSE_REASON_NOT_FOUND");
  });

  it("recusa motivo DESATIVADO", async () => {
    // Ele continua explicando o passado, mas escolher de novo faria o motivo
    // que o admin tirou da lista voltar a aparecer.
    buscarMotivo.mockResolvedValue(motivo({ active: false }));

    const erro = await erroDe(
      ResolverMotivoDeFinalizacaoService({
        companyId: 9,
        closeReasonId: 7,
        actionUserId: 40
      })
    );

    expect(erro).toBeInstanceOf(AppError);
    expect(erro.message).toBe("ERR_CLOSE_REASON_INACTIVE");
  });

  it("exige motivo de quem apertou o botão", async () => {
    const erro = await erroDe(
      ResolverMotivoDeFinalizacaoService({ companyId: 9, actionUserId: 40 })
    );

    expect(erro).toBeInstanceOf(AppError);
    expect(erro.message).toBe("ERR_CLOSE_REASON_REQUIRED");
  });

  it("NÃO exige nada do fechamento automático", async () => {
    // O job de inatividade, o typebot e os scripts chamam sem `actionUserId`.
    // Exigir motivo deles derrubaria a limpeza da fila ticket a ticket.
    const resolvido = await ResolverMotivoDeFinalizacaoService({
      companyId: 9
    });

    expect(resolvido).toEqual({
      closeReasonId: null,
      closeReason: null,
      closeNote: null
    });
  });

  it("não exige quando o interruptor da empresa está desligado", async () => {
    lerSetting.mockResolvedValue({ value: "disabled" });

    const resolvido = await ResolverMotivoDeFinalizacaoService({
      companyId: 9,
      actionUserId: 40
    });

    expect(resolvido.closeReasonId).toBeNull();
  });

  it("não exige enquanto a empresa não tiver motivo cadastrado", async () => {
    // Esta é a trava que impede o sistema de subir com a exigência ligada e
    // NINGUÉM conseguindo finalizar atendimento nenhum.
    contarMotivos.mockResolvedValue(0);

    const resolvido = await ResolverMotivoDeFinalizacaoService({
      companyId: 9,
      actionUserId: 40
    });

    expect(resolvido.closeReasonId).toBeNull();
  });

  it("corta a observação em vez de recusar a finalização", async () => {
    // Texto comprido é incômodo; atendimento preso por causa de um comentário
    // é pior.
    buscarMotivo.mockResolvedValue(motivo());

    const resolvido = await ResolverMotivoDeFinalizacaoService({
      companyId: 9,
      closeReasonId: 7,
      closeNote: "x".repeat(LIMITE_DA_OBSERVACAO + 500),
      actionUserId: 40
    });

    expect(resolvido.closeNote).toHaveLength(LIMITE_DA_OBSERVACAO);
  });

  it("observação vazia vira nulo, não string vazia", async () => {
    buscarMotivo.mockResolvedValue(motivo());

    const resolvido = await ResolverMotivoDeFinalizacaoService({
      companyId: 9,
      closeReasonId: 7,
      closeNote: "   ",
      actionUserId: 40
    });

    expect(resolvido.closeNote).toBeNull();
  });

  it("id inválido é tratado como ausente, não como consulta", async () => {
    // "0", "abc" e nulo chegam da query do jeito que o navegador mandou.
    lerSetting.mockResolvedValue({ value: "disabled" });

    await ResolverMotivoDeFinalizacaoService({
      companyId: 9,
      closeReasonId: "abc",
      actionUserId: 40
    });

    expect(buscarMotivo).not.toHaveBeenCalled();
  });
});
