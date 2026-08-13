import React, { useState, useContext } from "react";
import { Link as RouterLink } from "react-router-dom";

import Button from "@material-ui/core/Button";
import CssBaseline from "@material-ui/core/CssBaseline";
import TextField from "@material-ui/core/TextField";
import Link from "@material-ui/core/Link";
import Grid from "@material-ui/core/Grid";
import Box from "@material-ui/core/Box";
import Typography from "@material-ui/core/Typography";
import { makeStyles, useTheme } from "@material-ui/core/styles";
import Container from "@material-ui/core/Container";
import { i18n } from "../../translate/i18n";
import { nomeEmpresa } from "../../../package.json";
import { AuthContext } from "../../context/Auth/AuthContext";
import Wordmark from "../../components/Wordmark";
import {LanguageOutlined} from "@material-ui/icons";
import {IconButton, Menu, MenuItem} from "@material-ui/core";
import LanguageControl from "../../components/LanguageControl";


const Copyright = () => {
	return (
		<Typography variant="body2" color="primary" align="center">
			{"Copyright "}
 			<Link color="primary" href="#">
 				{ nomeEmpresa }
 			</Link>{" "}
 			{new Date().getFullYear()}
 			{"."}
 		</Typography>
 	);
 };

const useStyles = makeStyles(theme => ({
	"@keyframes fadeIn": {
		from: { opacity: 0 },
		to: { opacity: 1 },
	},
	"@keyframes riseIn": {
		from: { opacity: 0, transform: "translateY(14px)" },
		to: { opacity: 1, transform: "translateY(0)" },
	},
	"@keyframes driftGrid": {
		from: { backgroundPosition: "0px 0px" },
		to: { backgroundPosition: "26px 26px" },
	},
	/*
	 * A tela de entrada era clara e cravada: creme, card branco, campos
	 * brancos. Quem estava no modo escuro tomava um clarão a cada logout e a
	 * cada expiração de sessão. A estrutura é a mesma — canvas, card com a
	 * borda superior da marca —, o que muda é de onde vêm as cores.
	 */
	root: {
		width: "100vw",
		height: "100vh",
		backgroundColor: theme.palette.canvas,
		display: "flex",
		flexDirection: "column",
		alignItems: "center",
		justifyContent: "center",
		textAlign: "center",
		position: "relative",
		overflow: "hidden",
		"&::before": {
			content: '""',
			position: "absolute",
			top: "-30px",
			left: "-30px",
			right: "-30px",
			bottom: "-30px",
			backgroundImage: `radial-gradient(${theme.palette.marcaSuaveForte} 1.6px, transparent 1.6px)`,
			backgroundSize: "26px 26px",
			animation: "$driftGrid 7s linear infinite",
			pointerEvents: "none",
			zIndex: 0,
		},
	},
	paper: {
		backgroundColor: theme.palette.superficie,
		display: "flex",
		flexDirection: "column",
		alignItems: "center",
		padding: "44px 40px 36px",
		borderRadius: "12px",
		border: `1px solid ${theme.palette.borda}`,
		borderTop: `4px solid ${theme.palette.primary.main}`,
		boxShadow: theme.palette.type === "light"
			? "0 2px 16px rgba(0,0,0,0.06)"
			: "none",
		animation: "$fadeIn 0.4s ease both",
	},
	/*
	 * O painel da logo era um retângulo de roxo chapado, escrito quando a arte
	 * da marca ainda era branca. Hoje o `Wordmark` escolhe a variante certa
	 * para cada modo — e no claro ele entrega a versão em TINTA, que sobre o
	 * roxo sólido quase não se lia. Sem o bloco, a marca fica sobre o card e os
	 * dois modos funcionam. É também o que manda o Editorial Bold: roxo é ação,
	 * não moldura.
	 */
	logoWrapper: {
		width: "100%",
		borderRadius: 10,
		padding: "12px 24px 20px",
		marginBottom: 10,
		display: "flex",
		justifyContent: "center",
		alignItems: "center",
		opacity: 0,
		animation: "$riseIn 0.5s cubic-bezier(0.16, 1, 0.3, 1) 0.1s both",
	},
	logoImg: {
		width: "70%",
		display: "block",
	},
	form: {
		width: "100%",
		marginTop: theme.spacing(1),
		"& > *": {
			opacity: 0,
			animation: "$riseIn 0.5s cubic-bezier(0.16, 1, 0.3, 1) both",
		},
		"& > *:nth-child(1)": { animationDelay: "0.22s" },
		"& > *:nth-child(2)": { animationDelay: "0.34s" },
		"& > *:nth-child(3)": { animationDelay: "0.46s" },
		"& > *:nth-child(4)": { animationDelay: "0.58s" },
		"& .MuiOutlinedInput-root": {
			borderRadius: 10,
			backgroundColor: theme.palette.type === "light"
				? "#FFFFFF"
				: theme.palette.superficie2,
			"& fieldset": {
				borderColor: theme.palette.type === "light"
					? "#D8D4CC"
					: theme.palette.borda,
			},
			"&:hover fieldset": {
				borderColor: theme.palette.bordaForte,
			},
			"&.Mui-focused fieldset": {
				borderColor: theme.palette.primary.main,
			},
		},
		"& .MuiOutlinedInput-input": {
			color: theme.palette.type === "light" ? "#2A2A33" : theme.palette.tinta,
		},
		/*
		 * O preenchimento automático do Chrome pinta o campo de amarelo-claro
		 * com texto preto e ignora `background-color`. O truque é a sombra
		 * interna de 1000px, que ele respeita — no escuro ela também precisa
		 * ser escura, senão o campo autopreenchido volta a ser um bloco claro.
		 */
		"& input:-webkit-autofill, & input:-webkit-autofill:hover, & input:-webkit-autofill:focus": {
			WebkitBoxShadow: `0 0 0 1000px ${theme.palette.type === "light" ? "#FFFFFF" : theme.palette.superficie2} inset`,
			WebkitTextFillColor: theme.palette.type === "light" ? "#2A2A33" : theme.palette.tinta,
			caretColor: theme.palette.type === "light" ? "#2A2A33" : theme.palette.tinta,
			borderRadius: 10,
			transition: "background-color 9999s ease-in-out 0s",
		},
		"& .MuiInputLabel-root": {
			color: theme.palette.tintaSuave,
		},
		"& .MuiInputLabel-root.Mui-focused": {
			color: theme.palette.primary.main,
		},
	},
	submit: {
		margin: theme.spacing(3, 0, 2),
		borderRadius: 10,
		fontWeight: 600,
		padding: "11px 0",
		fontSize: "0.95rem",
		backgroundColor: theme.palette.primary.main,
		// No escuro a primária é clara, e branco sobre ela some. O tema já
		// calcula a tinta certa para cada modo.
		color: theme.palette.primary.contrastText,
		boxShadow: "none",
		"&:hover": {
			backgroundColor: theme.palette.primary.dark,
			boxShadow: "none",
		},
	},
	powered: {
		color: theme.palette.tintaFraca,
	},
	languageControl: {
		position: "absolute",
		top: 0,
		left: 0,
		paddingLeft: 15,
		zIndex: 2,
	}
}));

const Login = () => {
	const classes = useStyles();
	const theme = useTheme();

	const [user, setUser] = useState({ email: "", password: "" });

	// Languages
	const [anchorElLanguage, setAnchorElLanguage] = useState(null);
	const [menuLanguageOpen, setMenuLanguageOpen] = useState(false);

	const { handleLogin } = useContext(AuthContext);

	const handleChangeInput = e => {
		setUser({ ...user, [e.target.name]: e.target.value });
	};

	const handlSubmit = e => {
		e.preventDefault();
		handleLogin(user);
	};

	const handlemenuLanguage = ( event ) => {
		setAnchorElLanguage(event.currentTarget);
		setMenuLanguageOpen( true );
	}

	const handleCloseMenuLanguage = (  ) => {
		setAnchorElLanguage(null);
		setMenuLanguageOpen(false);
	}

	return (
		<div className={classes.root}>
		<div className={classes.languageControl}>
			{/* Mesmo defeito do layout: o clique estava no ícone, não no botão,
			    então o teclado não alcançava o seletor de idioma. */}
			<IconButton
				edge="start"
				aria-label="Escolher idioma"
				aria-controls="menu-appbar"
				aria-haspopup="true"
				onClick={handlemenuLanguage}
				style={{ color: theme.palette.tintaSuave, marginRight: 10 }}
			>
				<LanguageOutlined />
			</IconButton>
			<Menu
				id="menu-appbar-language"
				anchorEl={anchorElLanguage}
				getContentAnchorEl={null}
				anchorOrigin={{
					vertical: "bottom",
					horizontal: "right",
				}}
				transformOrigin={{
					vertical: "top",
					horizontal: "right",
				}}
				open={menuLanguageOpen}
				onClose={handleCloseMenuLanguage}
			>
				<MenuItem>
					<LanguageControl />
				</MenuItem>
			</Menu>
		</div>
		<Container component="main" maxWidth="xs" style={{ position: "relative", zIndex: 1 }}>
			<CssBaseline/>
			<div className={classes.paper}>
				<div className={classes.logoWrapper}>
					<Wordmark size={48} />
				</div>
				<form className={classes.form} noValidate onSubmit={handlSubmit}>
					<TextField
						variant="outlined"
						margin="normal"
						required
						fullWidth
						id="email"
						label={i18n.t("login.form.email")}
						name="email"
						value={user.email}
						onChange={handleChangeInput}
						autoComplete="email"
						autoFocus
					/>
					<TextField
						variant="outlined"
						margin="normal"
						required
						fullWidth
						name="password"
						label={i18n.t("login.form.password")}
						type="password"
						id="password"
						value={user.password}
						onChange={handleChangeInput}
						autoComplete="current-password"
					/>
					<Button
						type="submit"
						fullWidth
						variant="contained"
						color="primary"
						className={classes.submit}
					>
						{i18n.t("login.buttons.submit")}
					</Button>
					{ <Grid container>
						<Grid item>
							<Link
								href="#"
								variant="body2"
								component={RouterLink}
								to="/signup"
							>
								{i18n.t("login.buttons.register")}
							</Link>
						</Grid>
					</Grid> }
				</form>
			</div>
			<Box mt={8}><Copyright /></Box>
		</Container>
		</div>
	);
};

export default Login;
