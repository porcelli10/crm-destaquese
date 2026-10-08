/**
 * Reduz uma foto (mantendo a proporção) antes de enviar. Foto de celular tem
 * 3-6 MB; 1280px em JPEG fica em ~200 KB e continua mostrando riscos e trincos.
 * Feito no navegador porque o backend não tem `sharp`.
 */
const LADO_MAXIMO = 1280;
const QUALIDADE = 0.8;

export default function redimensionarFoto(file) {
	return new Promise((resolve, reject) => {
		const url = URL.createObjectURL(file);
		const img = new Image();

		img.onload = () => {
			URL.revokeObjectURL(url);
			try {
				const escala = Math.min(1, LADO_MAXIMO / Math.max(img.width, img.height));
				const canvas = document.createElement("canvas");
				canvas.width = Math.round(img.width * escala);
				canvas.height = Math.round(img.height * escala);
				canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
				canvas.toBlob(
					(blob) => (blob ? resolve(blob) : reject(new Error("ERR_IMAGE_RESIZE_FAILED"))),
					"image/jpeg",
					QUALIDADE
				);
			} catch (err) {
				reject(err);
			}
		};

		img.onerror = () => {
			URL.revokeObjectURL(url);
			reject(new Error("ERR_IMAGE_UNREADABLE"));
		};

		img.src = url;
	});
}
