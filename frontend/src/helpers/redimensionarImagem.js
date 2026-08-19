/**
 * Reduz uma imagem escolhida pelo usuário antes de enviá-la ao servidor.
 *
 * **Por que no navegador, e não no backend:** a imagem do backend é
 * `node:20-alpine` e **não tem `sharp`** (está documentado no CLAUDE.md, junto
 * da mesma armadilha do puppeteer). Sem um decodificador de imagem lá, o que
 * for gravado é servido exatamente como chegou — e a foto do atendente é
 * baixada por todo mundo que abre a lista de atendimentos, não uma vez num
 * PDF. Uma foto de celular de 4 MB viraria 4 MB no carregamento de cada
 * painel, de cada atendente, o dia inteiro.
 *
 * O `<canvas>` já está em todo navegador e não custa dependência nenhuma.
 */

const LADO_MAXIMO = 256;

// JPEG, não PNG: foto de pessoa é fotografia, e PNG de 256x256 sai ~10x maior.
// A transparência que se perde não faz falta num avatar, que é recortado em
// círculo pelo próprio componente.
const QUALIDADE = 0.85;

/**
 * Recorta no centro e reduz para 256x256.
 *
 * O recorte quadrado é feito aqui e não por CSS de propósito: o `<Avatar>`
 * mostra um círculo, então uma foto retangular teria as bordas cortadas na
 * exibição de qualquer forma — e enviá-la inteira só gastaria bytes com
 * pedaço que ninguém vê. Recortando pelo centro, o que se envia é o que se vê.
 *
 * @returns {Promise<Blob>} a imagem reduzida, pronta para o upload.
 */
export default function redimensionarImagem(file) {
	return new Promise((resolve, reject) => {
		const url = URL.createObjectURL(file);
		const img = new Image();

		img.onload = () => {
			URL.revokeObjectURL(url);

			try {
				const lado = Math.min(img.width, img.height);
				const sx = (img.width - lado) / 2;
				const sy = (img.height - lado) / 2;

				const canvas = document.createElement("canvas");
				canvas.width = LADO_MAXIMO;
				canvas.height = LADO_MAXIMO;

				const ctx = canvas.getContext("2d");
				ctx.drawImage(img, sx, sy, lado, lado, 0, 0, LADO_MAXIMO, LADO_MAXIMO);

				canvas.toBlob(
					(blob) => {
						// `toBlob` devolve null quando o canvas está "sujo" — o
						// que aqui não acontece (o arquivo é local), mas
						// resolver com null faria o upload subir um corpo vazio
						// e o erro apareceria como "foto em branco".
						if (blob) resolve(blob);
						else reject(new Error("ERR_IMAGE_RESIZE_FAILED"));
					},
					"image/jpeg",
					QUALIDADE
				);
			} catch (err) {
				reject(err);
			}
		};

		img.onerror = () => {
			URL.revokeObjectURL(url);
			// Arquivo com extensão de imagem que o navegador não decodifica
			// (HEIC do iPhone é o caso comum). Melhor recusar aqui, com o
			// motivo na tela, do que enviar bytes que ninguém consegue exibir.
			reject(new Error("ERR_IMAGE_INVALID"));
		};

		img.src = url;
	});
}
