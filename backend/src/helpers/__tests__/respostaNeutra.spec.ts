import { respostaNeutra } from "../respostaNeutra";

describe("respostaNeutra — o cliente só confirmou o recebimento", () => {
  it.each([
    "Ok", "ok!", "Ok! Obrigada.", "Obrigada!", "Entendi", "Blz", "Beleza, valeu", "👍", "🙏🏼",
    "Tá bem, obrigada", "Ok ta bom muito obrigada", "obrigada pelo retorno.", "Certo qualquer coisa eu aviso",
    "Vou ver aqui já te aviso", "ok, vou te avisando", "Vou pensar e te falo", "Há ok muito obrigado.", "Vlw obrigado"
  ])("%s → recibo", t => expect(respostaNeutra(t)).toBe(true));

  it.each([
    "sim", "Ficou sim 👍🏼", "Já resolvi obg", "Qual o endereço de vocês", "Ok, qual o horário?", "Ok. Irei às 18h.",
    "Entendi. Consegue nova do modelo dele?", "Obrigado Mas, pra mim o valor está caro", "tá caro", "Pode fazer",
    "IMG_2204.jpg", "https://maps.app.goo.gl/x", "", null
  ])("%s → não é recibo", t => expect(respostaNeutra(t as any)).toBe(false));
});
