import { createMemo } from 'solid-js'

import { rows } from '../shared/db'
import type { Tree } from '../shared/db'

interface Props {
	statement: Tree
}

/**
 * A statement as aligned columns. The relation type sits on the left, each
 * argument gets a column, and every row below unfolds one level deeper — so a
 * value always sits under the role it fills.
 */
export function StatementTable(props: Props) @{
	const table = createMemo(() => rows(props.statement))

	// The first row names the roles; the rows under it fill them in.
	const first = () => table()[0]

	<>
		@if (table().length === 0) {
			<span class='leaf'>{props.statement.text}</span>
		} @else {
			<table class='statement'>
				<tbody>
					@for (const row of table()) {
						<tr class={row === first() ? 'roles' : 'values'}>
							@if (row === first()) {
								<td class='head' rowSpan={table().length}>
									{props.statement.text}
								</td>
							}

							@for (const cell of row) {
								<td class='cell' colSpan={cell.span}>
									{cell.text}
								</td>
							}
						</tr>
					}
				</tbody>
			</table>
		}

		<style>
			.statement {
				border-collapse: collapse;
				font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
				font-size: 13px;
			}

			.head {
				padding: 0 14px 0 0;
				color: #646cff;
				font-weight: 600;
				white-space: nowrap;
				vertical-align: top;
			}

			.cell {
				padding: 3px 12px;
				border: 1px solid #e8e8e8;
				white-space: nowrap;
				text-align: left;
			}

			.roles .cell {
				background: #f7f7fb;
				color: #555;
			}

			.values .cell {
				color: #222;
			}

			.leaf {
				font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
				font-size: 13px;
			}
		</style>
	</>
}
