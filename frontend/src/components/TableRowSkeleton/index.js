import React from "react";
import TableCell from "@material-ui/core/TableCell";
import TableRow from "@material-ui/core/TableRow";
import Skeleton from "@material-ui/lab/Skeleton";
import { makeStyles } from "@material-ui/core";

const useStyles = makeStyles(theme => ({
	customTableCell: {
		display: "flex",
		alignItems: "center",
		justifyContent: "center",
	},
}));

// Larguras fixas em ciclo: uma única linha de skeleton pisca e some, o que lê
// como falha. Várias linhas com larguras irregulares leem como conteúdo
// chegando. Fixas (e não aleatórias) para não mudar a cada re-render.
const WIDTHS = [80, 110, 65, 95, 75];

const TableRowSkeleton = ({ avatar, columns, rows = 5 }) => {
	const classes = useStyles();

	return (
		<>
			{Array.from({ length: rows }, (_, rowIndex) => (
				<TableRow key={rowIndex}>
					{avatar && (
						<>
							<TableCell style={{ paddingRight: 0 }}>
								<Skeleton
									animation="wave"
									variant="circle"
									width={40}
									height={40}
								/>
							</TableCell>
							<TableCell>
								<Skeleton
									animation="wave"
									height={30}
									width={WIDTHS[rowIndex % WIDTHS.length]}
								/>
							</TableCell>
						</>
					)}
					{Array.from({ length: columns }, (_, index) => (
						<TableCell align="center" key={index}>
							<div className={classes.customTableCell}>
								<Skeleton
									align="center"
									animation="wave"
									height={30}
									width={WIDTHS[(rowIndex + index) % WIDTHS.length]}
								/>
							</div>
						</TableCell>
					))}
				</TableRow>
			))}
		</>
	);
};

export default TableRowSkeleton;
