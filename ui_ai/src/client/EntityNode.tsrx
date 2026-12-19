import { createSignal } from 'solid-js'

import { StatementTable } from './StatementTable.tsrx'
import { setDragging } from './draft'
import { db } from './db'

import { headName, tree } from '../shared/db'
import type { Entity } from '../shared/db'

interface Props {
	entity: Entity
	onRemoved?: () => void
}

/** One statement, expandable into the statements that mention it. */
export function EntityNode(props: Props) @{
	const [expanded, setExpanded] = createSignal(false)
	const [loaded, setLoaded] = createSignal(false)
	const [relations, setRelations] = createSignal<Entity[]>([])
	const [error, setError] = createSignal('')

	async function toggle() {
		setExpanded(!expanded())

		if (loaded()) return

		setLoaded(true)

		try {
			// Asking for what stands over this brings the neighbourhood into
			// this copy; reading it is then local. An answer no longer carries
			// a neighbourhood nobody asked for, so this is the asking.
			await db.find([props.entity])

			const entity = props.entity

			// Statements that mention this entity, and statements it is the
			// relation type of — an entity shows up either way.
			const found: Entity[] = []
			const seen = new Set<string>()

			for (const statement of [...entity.relations(), ...entity.instances()]) {
				if (seen.has(statement.id)) continue

				seen.add(statement.id)
				found.push(statement)
			}

			setRelations(found)
		} catch (err) {
			setLoaded(false)
			setError(err instanceof Error ? err.message : 'Failed to load relations')
		}
	}

	async function remove(event: MouseEvent) {
		event.stopPropagation()

		try {
			await db.remove(props.entity)

			props.onRemoved?.()
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Failed to delete')
			setExpanded(true)
		}
	}

	function start(event: DragEvent) {
		setDragging({ entity: props.entity })

		event.dataTransfer?.setData('text/plain', headName(props.entity))
	}

	<>
		<div class='node'>
			<div
				class='row'
				draggable='true'
				onDragStart={start}
				onDragEnd={() => setDragging(null)}
				onClick={() => toggle()}>
				<span class='arrow'>{expanded() ? '▼' : '▶︎'}</span>

				<StatementTable statement={tree(props.entity)} />

				<button class='delete' title='Delete' onClick={remove}>
					✕
				</button>
			</div>

			@if (expanded()) {
				<div class='children'>
					@if (error()) {
						<p class='error'>{error()}</p>
					}

					@if (loaded() && !error() && relations().length === 0) {
						<p class='empty'>Nothing mentions this yet.</p>
					}

					@for (const entity of relations()) {
						<EntityNode
							entity={entity}
							onRemoved={() => setRelations(relations().filter(kept => kept.id !== entity.id))}
						/>
					}
				</div>
			}
		</div>

		<style>
			.row {
				display: flex;
				align-items: center;
				gap: 8px;
				padding: 4px 0;
				cursor: pointer;
			}

			.row:hover {
				background: #fafafa;
			}

			.arrow {
				width: 14px;
				color: #888;
				font-size: 11px;
			}

			.delete {
				margin-left: 8px;
				padding: 2px 7px;
				border: 1px solid transparent;
				border-radius: 6px;
				background: none;
				color: #c66;
				cursor: pointer;
				opacity: 0;
				font-size: 12px;
			}

			.row:hover .delete {
				opacity: 1;
			}

			.delete:hover {
				border-color: #e99;
				background: #fff5f5;
			}

			.children {
				margin-left: 22px;
				border-left: 1px solid #eee;
				padding-left: 12px;
			}

			.error {
				color: #b33;
				font-size: 13px;
			}

			.empty {
				color: #999;
				font-size: 12px;
			}
		</style>
	</>
}
