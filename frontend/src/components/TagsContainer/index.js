import { Chip, Paper, TextField } from "@material-ui/core";
import tagTones from "../../helpers/tagTones";
import Autocomplete from "@material-ui/lab/Autocomplete";
import React, { useEffect, useRef, useState } from "react";
import { isArray, isString } from "lodash";
import toastError from "../../errors/toastError";
import api from "../../services/api";

export function TagsContainer({ ticket }) {

    const [tags, setTags] = useState([]);
    const [selecteds, setSelecteds] = useState([]);
    const isMounted = useRef(true);

    useEffect(() => {
        return () => {
            isMounted.current = false
        }
    }, [])

    useEffect(() => {
        if (isMounted.current) {
            loadTags().then((etiquetas) => {
                /*
                 * A COLUNA do funil também é uma tag do ticket, mas não entra
                 * aqui: o campo agora só oferece etiquetas, e um chip que a
                 * lista não tem é um chip que o usuário remove achando que
                 * removeu algo — o servidor preserva a coluna, e a tela ficaria
                 * mentindo até o próximo F5.
                 */
                const ids = (etiquetas || []).map((e) => String(e.id));
                setSelecteds(
                    Array.isArray(ticket.tags)
                        ? ticket.tags.filter((t) => ids.includes(String(t.id)))
                        : []
                );
            });
        }
    }, [ticket]);

    const createTag = async (data) => {
        try {
            const { data: responseData } = await api.post(`/tags`, data);
            return responseData;
        } catch (err) {
            toastError(err);
        }
    }

    /*
     * Só as ETIQUETAS (`kanban=0`). As colunas do funil ficavam na mesma lista,
     * e como este campo salva por `/tags/sync` — que regravava os vínculos
     * inteiros —, mexer aqui movia o card de etapa sem dizer: tirar do campo a
     * tag que por acaso era a coluna tirava o lead do funil, e escolher duas
     * colunas o punha em duas raias ao mesmo tempo.
     *
     * Etapa se muda arrastando o card no Kanban ou pelo seletor de etapa nos
     * Detalhes — caminhos que registram na linha do tempo, disparam automação e
     * devolvem a conversão. O `SyncTagsService` também passou a preservar as
     * colunas, então a regra vale mesmo para quem chamar a rota na mão.
     */
    const loadTags = async () => {
        try {
            const { data } = await api.get(`/tags/list`);
            const etiquetas = (Array.isArray(data) ? data : []).filter(
                t => Number(t.kanban) !== 1
            );
            setTags(etiquetas);
            return etiquetas;
        } catch (err) {
            toastError(err);
            return [];
        }
    }

    const syncTags = async (data) => {
        try {
            const { data: responseData } = await api.post(`/tags/sync`, data);
            return responseData;
        } catch (err) {
            toastError(err);
        }
    }

    const onChange = async (value, reason) => {
        let optionsChanged = []
        if (reason === 'create-option') {
            if (isArray(value)) {
                for (let item of value) {
                    if (isString(item)) {
                        const newTag = await createTag({ name: item })
                        optionsChanged.push(newTag);
                    } else {
                        optionsChanged.push(item);
                    }
                }
            }
            await loadTags();
        } else {
            optionsChanged = value;
        }
        setSelecteds(optionsChanged);
        await syncTags({ ticketId: ticket.id, tags: optionsChanged });
    }

    return (
        // 12px em volta e o campo inteiro custavam ~60px da conversa no celular;
        // lá o respiro cai pela metade.
        <Paper style={{ padding: window.innerWidth < 600 ? "6px 8px" : 12 }}>
            <Autocomplete
                multiple
                size="small"
                // No celular, com o campo fechado, mostra duas etiquetas e um
                // "+N": seis etiquetas viravam três linhas (~100px) roubadas da
                // conversa. Ao tocar no campo todas aparecem para editar.
                limitTags={window.innerWidth < 600 ? 2 : -1}
                getLimitTagsText={(mais) => `+${mais}`}
                options={tags}
                value={selecteds}
                freeSolo
                onChange={(e, v, r) => onChange(v, r)}
                getOptionLabel={(option) => option.name}
                renderTags={(value, getTagProps) =>
                    value.map((option, index) => (
                        <Chip
                            variant="outlined"
                            // Mesma etiqueta monocromática do resto do sistema:
                            // fundo claro e escrita escura do mesmo matiz, com
                            // contraste calculado. Era cor cheia com texto
                            // branco fixo — numa tag amarela, ilegível.
                            style={{
                                background: tagTones(option.color).background,
                                color: tagTones(option.color).text,
                                borderColor: tagTones(option.color).border,
                                marginRight: 4,
                                fontWeight: 600,
                                borderRadius: 5,
                                fontSize: "0.7rem",
                                whiteSpace: "nowrap"
                            }}
                            label={option.name}
                            {...getTagProps({ index })}
                            size="small"
                        />
                    ))
                }
                renderInput={(params) => (
                    <TextField {...params} variant="outlined" placeholder="Tags" />
                )}
                PaperComponent={({ children }) => (
                    // 400px fixos passavam da tela do celular.
                    <Paper style={{ width: 400, maxWidth: "calc(100vw - 24px)", marginLeft: 12 }}>
                        {children}
                    </Paper>
                )}
            />
        </Paper>
    )
}