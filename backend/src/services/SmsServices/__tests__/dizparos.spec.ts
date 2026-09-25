/*
 * O provedor Dizparos.
 *
 * Dois testes aqui não são zelo:
 *
 * 1. **HTTP 200 com `errors` dentro é RECUSA.** É a mesma mentira de formato
 *    que a Comtele (`hasError`), a Meta (`error` no corpo) e o Google Ads
 *    (`partialFailureError`) já obrigaram a tratar. Tratar o código HTTP como
 *    sucesso daria mensagem "enviada" que nunca saiu — e o cliente reclamando
 *    de algo que o CRM jura ter mandado.
 * 2. **O saldo vem como STRING com vírgula.** `Number("1.234,56")` é `NaN`, e
 *    um NaN aqui viraria "sem saldo" numa conta cheia — bloqueando envio que o
 *    cliente já pagou.
 */
jest.mock("axios", () => ({
  __esModule: true,
  default: { post: jest.fn(), get: jest.fn() }
}));

import axios from "axios";
import { montarProvedor } from "../smsProvider";

const mock = (fn: any) => fn as jest.Mock;

const CHAVE = "chave-de-teste";
const provedor = () => montarProvedor("dizparos", CHAVE);

describe("montarProvedor", () => {
  it('reconhece "dizparos"', () => {
    expect(provedor().nome).toBe("dizparos");
  });

  it("nome desconhecido continua caindo no simulado, que não envia nada", () => {
    expect(montarProvedor("dizpaross", CHAVE).nome).not.toBe("dizparos");
  });
});

describe("DizparosProvider.enviar", () => {
  /*
   * A doc pública manda `POST /v1/sms/send` em `api.dizparos.dev`. Medido em
   * 2026-08-31: aquele host não tem DNS e aquele caminho é 404. O que existe é
   * `/v1/messaging/send`, com o canal DENTRO do corpo.
   */
  it("usa o host e o caminho REAIS, com o canal no corpo", async () => {
    mock(axios.post).mockResolvedValue({
      data: {
        messaging_id: "messaging_fbjlwje16q",
        messages: [{ phone: "5511999", reference: "sms_msg_qelanm88aa" }],
        errors: [],
        total_cost: "0,07"
      }
    });

    const r = await provedor().enviar({
      numero: "5511999",
      texto: "oi"
    });

    const [url, corpo, opcoes] = mock(axios.post).mock.calls[0];
    expect(url).toBe("https://api.dizparos.com/v1/messaging/send");
    expect(corpo).toEqual({
      channel: "sms",
      details: [{ to: "5511999", message: "oi" }]
    });
    expect(opcoes.headers.Authorization).toBe(`Bearer ${CHAVE}`);
    expect(r.ok).toBe(true);
  });

  /*
   * O `reference` é o que amarra o envio ao webhook de status. Sem guardá-lo
   * não há como saber depois se a mensagem foi entregue — o buraco que travou
   * o diagnóstico de 2026-08-25 na Comtele.
   */
  it("guarda o reference da mensagem como idExterno", async () => {
    mock(axios.post).mockResolvedValue({
      data: {
        messages: [{ phone: "5511999", reference: "sms_msg_abc123" }],
        errors: []
      }
    });

    const r = await provedor().enviar({ numero: "5511999", texto: "oi" });
    expect(r.idExterno).toBe("sms_msg_abc123");
  });

  /* O teste que impede "enviada" para o que não saiu. */
  it("HTTP 200 com errors dentro é RECUSA, não sucesso", async () => {
    mock(axios.post).mockResolvedValue({
      data: {
        messages: [],
        errors: [{ message: "blacklist" }],
        total_cost: "0,00"
      }
    });

    const r = await provedor().enviar({ numero: "5511999", texto: "oi" });
    expect(r.ok).toBe(false);
    expect(r.erro).toContain("blacklist");
  });

  it("aceita errors como texto solto também", async () => {
    mock(axios.post).mockResolvedValue({
      data: { messages: [], errors: ["ANATEL inválida"] }
    });

    const r = await provedor().enviar({ numero: "5511999", texto: "oi" });
    expect(r.ok).toBe(false);
    expect(r.erro).toContain("ANATEL");
  });

  /*
   * Resposta REAL, medida contra a API em 2026-08-31 com a conta zerada.
   *
   * Saldo insuficiente NÃO vem como 200 com `errors` — vem como **400 com
   * `message`**. São dois formatos de recusa no mesmo provedor, e quem tratar
   * só o array do 200 deixaria este cair no `catch` genérico e mostraria
   * "erro desconhecido" para o caso mais comum de todos: acabou o crédito.
   */
  it("saldo insuficiente vira motivo legível (400 com message)", async () => {
    mock(axios.post).mockRejectedValue({
      response: { status: 400, data: { message: "Company balance is insufficient" } }
    });

    const r = await provedor().enviar({ numero: "5511999", texto: "oi" });
    expect(r.ok).toBe(false);
    expect(r.erro).toBe("Company balance is insufficient");
  });

  it("erro de rede vira motivo, não exceção", async () => {
    mock(axios.post).mockRejectedValue({
      response: { data: { message: "unauthorized" } }
    });

    const r = await provedor().enviar({ numero: "5511999", texto: "oi" });
    expect(r.ok).toBe(false);
    expect(r.erro).toContain("unauthorized");
  });

  /* Sem reference a mensagem saiu, mas não há o que conciliar depois. */
  it("resposta sem reference ainda é sucesso, com idExterno vazio", async () => {
    mock(axios.post).mockResolvedValue({ data: { errors: [] } });

    const r = await provedor().enviar({ numero: "5511999", texto: "oi" });
    expect(r.ok).toBe(true);
    expect(r.idExterno).toBe("");
  });
});

describe("DizparosProvider.consultarSaldo", () => {
  /*
   * Conferido contra a conta real em 2026-08-31: `/v1/access/me` devolveu a
   * empresa "Destaque-se" com `balance: "0,00"`.
   */
  it("lê o saldo de /v1/access/me, em REAIS", async () => {
    mock(axios.get).mockResolvedValue({
      data: {
        user: { id: 737, name: "Fabio" },
        company: { id: 748, name: "Destaque-se", balance: "12,34" }
      }
    });

    const r = await provedor().consultarSaldo();

    expect(mock(axios.get).mock.calls[0][0]).toBe(
      "https://api.dizparos.com/v1/access/me"
    );
    expect(r.ok).toBe(true);
    expect(r.saldo).toBe(12.34);
    // REAL, não crédito — ao contrário da Comtele. É o que autoriza a tela a
    // escrever "R$".
    expect(r.unidade).toBe("brl");
  });

  /* `Number("1.234,56")` é NaN: sem tratar, conta cheia leria "sem saldo". */
  it("entende o formato brasileiro com milhar", async () => {
    mock(axios.get).mockResolvedValue({
      data: { company: { balance: "1.234,56" } }
    });

    const r = await provedor().consultarSaldo();
    expect(r.saldo).toBe(1234.56);
  });

  it("saldo zero é um saldo, não ausência de saldo", async () => {
    mock(axios.get).mockResolvedValue({
      data: { company: { balance: "0,00" } }
    });

    const r = await provedor().consultarSaldo();
    expect(r.ok).toBe(true);
    expect(r.saldo).toBe(0);
  });

  it("resposta sem saldo diz isso, em vez de inventar zero", async () => {
    mock(axios.get).mockResolvedValue({ data: { user: { id: 1 } } });

    const r = await provedor().consultarSaldo();
    expect(r.ok).toBe(false);
    expect(r.erro).toMatch(/saldo/i);
  });

  it("credencial recusada vira motivo", async () => {
    mock(axios.get).mockRejectedValue({
      response: { data: { message: "Invalid token" } }
    });

    const r = await provedor().consultarSaldo();
    expect(r.ok).toBe(false);
    expect(r.erro).toContain("Invalid token");
  });
});

describe("DizparosProvider — o que ele NÃO faz", () => {
  /*
   * O Dizparos entrega status por WEBHOOK (2000 tentando, 2001 enviado, 2002
   * entregue, 2003 não entregue, 2004 rejeitado), não por consulta. O método
   * ausente é o que faz a aba "Entregas" saber que não há o que mostrar neste
   * provedor — ele é opcional na interface justamente para isso.
   */
  it("não implementa listarEnviadas, porque a entrega vem por webhook", () => {
    expect(provedor().listarEnviadas).toBeUndefined();
  });

  /* Só a Comtele exige escolher rota; aqui não há rota a escolher. */
  it("não pede rota de envio", () => {
    expect(provedor().listarRotas).toBeUndefined();
  });
});

/*
 * O erro que o provedor deu, e não o título genérico dele (2026-09-25).
 *
 * A recusa por tamanho chega como **HTTP 422**, com o motivo dentro do item:
 *
 *   { message: "No valid messages found",
 *     errors: [{ phone: "...", error: "The message must be less than 160 characters" }] }
 *
 * O `detalheDoErro` lia o `message` PRIMEIRO e parava ali — então o CRM
 * registrou 14 recusas como "No valid messages found", uma frase que não diz o
 * que corrigir. A causa (texto de 163 caracteres) só apareceu reproduzindo a
 * chamada à mão contra a API real.
 */
describe("o motivo da recusa chega inteiro", () => {
  it("junta o título com o erro do ITEM, que é onde está a explicação", async () => {
    mock(axios.post).mockRejectedValue({
      response: {
        status: 422,
        data: {
          message: "No valid messages found",
          errors: [
            {
              phone: "5511915656962",
              error: "The message must be less than 160 characters"
            }
          ]
        }
      }
    });

    const r = await provedor().enviar({ numero: "5511915656962", texto: "x" });

    expect(r.ok).toBe(false);
    expect(r.erro).toContain("must be less than 160 characters");
  });

  it("não escreve [object Object] quando o item é um objeto", async () => {
    // O ramo antigo fazia `errors.join("; ")` — desenhado para uma lista de
    // strings. Os itens do Dizparos são objetos.
    mock(axios.post).mockRejectedValue({
      response: { status: 422, data: { errors: [{ error: "lista negra" }] } }
    });

    const r = await provedor().enviar({ numero: "5511915656962", texto: "x" });

    expect(r.erro).toBe("lista negra");
    expect(r.erro).not.toContain("object Object");
  });

  it("lista de STRINGS continua funcionando", async () => {
    mock(axios.post).mockRejectedValue({
      response: { status: 400, data: { errors: ["telefone duplicado"] } }
    });

    expect((await provedor().enviar({ numero: "55119", texto: "x" })).erro).toBe(
      "telefone duplicado"
    );
  });
});

describe("o teto de caracteres", () => {
  it("é declarado pelo provedor, e vem da mensagem da própria API", () => {
    // "The message must be less than 160 characters" — menor que 160, então
    // 159 passa. Quem confere é o `SendSmsService`, antes de gastar a chamada.
    expect(provedor().limiteDeCaracteres).toBe(159);
  });
});
