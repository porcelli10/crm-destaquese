import { toast } from "react-toastify";
import { isString } from 'lodash';
import mensagemDoErro from "./mensagemDoErro";

const toastError = err => {
    // Quem lê o erro do backend é o mensagemDoErro — uma implementação só,
    // compartilhada com o aviso fixo de falha de envio.
    const errorMsg = mensagemDoErro(err);
    if (errorMsg) {
        console.error(`Error: ${errorMsg}`);
        // Optionally log the error to an external service here

        toast.error(errorMsg, {
            toastId: errorMsg,
            // Motivo longo (a janela de 24h, por exemplo) não se lê em 2s.
            autoClose: errorMsg.length > 60 ? 8000 : 2000,
            hideProgressBar: false,
            closeOnClick: true,
            pauseOnHover: true,
            draggable: true,
            progress: undefined,
            theme: "light",
        });

        return;
    } if (isString(err)) {
        console.error(`Error: ${err}`);
        // Optionally log the error to an external service here
        /*
        toast.error(err);
        */
        return;
    } else {
        console.error("An error occurred!");
        // Optionally log the error to an external service here
        /*
        toast.error("An error occurred!");
        */
        return;
    }
};

export default toastError;
