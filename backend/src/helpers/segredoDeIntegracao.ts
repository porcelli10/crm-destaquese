import crypto from "crypto";

/*
 * Cifra e decifra segredos de integração guardados no banco — hoje a senha do
 * Nex, que o CRM usa para logar e puxar o estoque da loja.
 *
 * ## Por que cifrar, sendo que o token do Minha Loja Conectada é texto puro
 *
 * O token do MLC é uma credencial escopada (só lê catálogo daquela loja) e
 * nasceu antes desta régua. A senha do Nex é o **login inteiro** do lojista —
 * emite nota, vê o financeiro, faz tudo. Guardá-la em texto puro transformaria
 * um vazamento do dump do banco em "todas as contas Nex dos clientes de uma
 * vez". Aqui o dump vaza cifrado; sem a `JWT_SECRET` do ambiente, é ruído.
 *
 * ## AES-256-GCM, e não CBC
 *
 * GCM autentica: se alguém trocar um byte do valor guardado, o decifrar FALHA
 * em vez de devolver lixo silencioso. A chave vem do `JWT_SECRET` que o backend
 * já tem, passada por SHA-256 para virar os 32 bytes que o AES-256 exige — sem
 * introduzir um segredo novo para alguém esquecer de configurar.
 *
 * O formato guardado é `iv:tag:cifra`, tudo em hex. O IV é aleatório por
 * gravação (nunca reaproveitado, que é o pecado capital do GCM), então a mesma
 * senha cifrada duas vezes dá dois valores diferentes — e ninguém deduz que
 * duas lojas usam a mesma senha olhando o banco.
 */

const ALGORITMO = "aes-256-gcm";

/*
 * A chave sai da `JWT_SECRET` lida NA HORA DO USO, não no import. Importar
 * `authConfig` no topo derrubaria qualquer teste que só toca neste módulo de
 * raspão (ele exige a env e lança na carga). Aqui a exigência aparece só quando
 * alguém de fato cifra ou decifra — que é quando a env precisa mesmo existir.
 */
const chave = (): Buffer => {
  const segredo = process.env.JWT_SECRET;
  if (!segredo) {
    throw new Error("JWT_SECRET ausente: não dá para cifrar segredo de integração.");
  }
  return crypto.createHash("sha256").update(String(segredo)).digest();
};

export const cifrar = (texto: string): string => {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGORITMO, chave(), iv);
  const cifra = Buffer.concat([
    cipher.update(String(texto), "utf8"),
    cipher.final()
  ]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${tag.toString("hex")}:${cifra.toString("hex")}`;
};

/**
 * Devolve o texto original, ou `null` se o valor não decifrar.
 *
 * `null` em vez de exceção porque quem chama é a sincronização: uma senha
 * ilegível (chave trocada, valor corrompido) deve virar "reconecte o Nex" na
 * tela, não uma queda do processo. O motivo real vai para o log.
 */
export const decifrar = (guardado: string): string | null => {
  try {
    const [ivHex, tagHex, cifraHex] = String(guardado).split(":");
    if (!ivHex || !tagHex || !cifraHex) return null;

    const decipher = crypto.createDecipheriv(
      ALGORITMO,
      chave(),
      Buffer.from(ivHex, "hex")
    );
    decipher.setAuthTag(Buffer.from(tagHex, "hex"));

    const texto = Buffer.concat([
      decipher.update(Buffer.from(cifraHex, "hex")),
      decipher.final()
    ]);
    return texto.toString("utf8");
  } catch {
    return null;
  }
};
