import React, { useContext, useState } from "react";
import Dialog from "@material-ui/core/Dialog";
import DialogTitle from "@material-ui/core/DialogTitle";
import DialogContent from "@material-ui/core/DialogContent";
import DialogActions from "@material-ui/core/DialogActions";
import Button from "@material-ui/core/Button";
import TextField from "@material-ui/core/TextField";
import Typography from "@material-ui/core/Typography";
import { toast } from "react-toastify";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import { AuthContext } from "../../context/Auth/AuthContext";

const MINIMO = 6;

/*
 * Primeiro acesso da empresa (2026-12-04): o admin entrou com a senha padrão
 * e precisa escolher a dele. Não fecha por Esc nem clique fora — o único jeito
 * de sair é trocar a senha (ou sair do sistema). O servidor confere de novo:
 * tamanho mínimo e senha diferente da atual.
 */
const TrocaDeSenhaObrigatoria = () => {
  const { user, handleLogout, marcarSenhaTrocada } = useContext(AuthContext);
  const [senha, setSenha] = useState("");
  const [confirmacao, setConfirmacao] = useState("");
  const [salvando, setSalvando] = useState(false);

  if (!user?.mustChangePassword) return null;

  const curta = senha.length > 0 && senha.trim().length < MINIMO;
  const diferente = confirmacao.length > 0 && confirmacao !== senha;
  const pode = senha.trim().length >= MINIMO && senha === confirmacao && !salvando;

  const salvar = async (e) => {
    if (e) e.preventDefault();
    if (!pode) return;
    setSalvando(true);
    try {
      await api.post("/users/me/password", { novaSenha: senha });
      toast.success("Senha alterada. Use a nova senha nos próximos acessos.");
      marcarSenhaTrocada();
    } catch (err) {
      toastError(err);
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Dialog open disableBackdropClick disableEscapeKeyDown maxWidth="xs" fullWidth>
      <form onSubmit={salvar}>
        <DialogTitle>Crie a sua senha</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="textSecondary" style={{ marginBottom: 12 }}>
            Este é o seu primeiro acesso. Por segurança, troque a senha que você recebeu por uma
            senha só sua antes de continuar.
          </Typography>
          <TextField
            label="Nova senha"
            type="password"
            value={senha}
            onChange={(e) => setSenha(e.target.value)}
            autoFocus
            fullWidth
            variant="outlined"
            margin="dense"
            autoComplete="new-password"
            error={curta}
            helperText={curta ? `Pelo menos ${MINIMO} caracteres.` : " "}
          />
          <TextField
            label="Confirme a nova senha"
            type="password"
            value={confirmacao}
            onChange={(e) => setConfirmacao(e.target.value)}
            fullWidth
            variant="outlined"
            margin="dense"
            autoComplete="new-password"
            error={diferente}
            helperText={diferente ? "As senhas não são iguais." : " "}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={handleLogout} disabled={salvando}>
            Sair
          </Button>
          <Button type="submit" variant="contained" color="primary" disabled={!pode}>
            {salvando ? "Salvando…" : "Salvar senha"}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
};

export default TrocaDeSenhaObrigatoria;
