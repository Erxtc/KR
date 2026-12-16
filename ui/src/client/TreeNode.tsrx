import { createSignal } from 'solid-js'

import { StatementTable } from './StatementTable.tsrx'
import { dragging, setDragging, shape } from './draft'
import type { Node } from './draft'
import { db } from './db'

import { headName } from '../shared/db'

/** Where a drop lands: next to a node, or inside it. */
type Where = 'before' | 'into' | 'after'

interface Props {
	node: Node
	/** The node this one hangs under. The root has none. */
	parent?: Node
	onDrop: (parent: string, before: string | null) => void
	/** Put a named entity under this node, stating it first if it is new. */
	onAdd: (parent: string, name: string) => void
	onRemove: (key: string) => void
}

/**
 * One node of the statement being built, and the nodes under it.
 *
 * Drop near the top or bottom edge of a row to put something beside it, or in
 * the middle to put it inside — which makes that row the relation type and the
 * dropped entity its argument.
 */
export function TreeNode(props: Props) @{
	const [where, setWhere] = createSignal<Where | null>(null)

	// A statement dragged in whole keeps its own shape, so it reads as the one
	// thing it is. Anything else is just its name.
	const unit = () => props.node.children.length === 0 && props.node.entity.isRelation

	/** The sibling after this one, which a drop below this row lands before. */
	const next = () => {
		const siblings = props.parent?.children ?? []
		const at = siblings.indexOf(props.node)

		return at < 0 ? undefined : siblings[at + 1]
	}

	function zone(event: DragEvent): Where {
		if (!props.parent) return 'into'

		const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
		const offset = (event.clientY - box.top) / box.height

		return offset < 0.25 ? 'before' : offset > 0.75 ? 'after' : 'into'
	}

	function over(event: DragEvent) {
		if (!dragging()) return

		event.preventDefault()
		event.stopPropagation()

		setWhere(zone(event))
	}

	function drop(event: DragEvent) {
		event.preventDefault()
		event.stopPropagation()

		const landing = zone(event)

		setWhere(null)

		if (landing === 'into') {
			props.onDrop(props.node.key, null)
		} else if (props.parent) {
			props.onDrop(
				props.parent.key,
				landing === 'before' ? props.node.key : (next()?.key ?? null),
			)
		}
	}

	function start(event: DragEvent) {
		setDragging({ key: props.node.key })

		event.dataTransfer?.setData('text/plain', headName(props.node.entity))
	}

	// Naming an argument here instead of finding one to drag. The names that
	// already exist are offered, so a typo does not quietly make a second one.
	const [adding, setAdding] = createSignal(false)
	const [known, setKnown] = createSignal<string[]>([])

	let timer: ReturnType<typeof setTimeout> | undefined

	function suggest(value: string) {
		if (timer !== undefined) clearTimeout(timer)

		timer = setTimeout(async () => {
			const text = value.trim()

			if (!text) return setKnown([])

			const found = await db.search(text, 8)

			setKnown(found.map(entity => entity.name).filter(name => name !== null))
		}, 200)
	}

	function typed(event: KeyboardEvent & { currentTarget: HTMLInputElement }) {
		if (event.key === 'Escape') setAdding(false)

		if (event.key !== 'Enter') return

		props.onAdd(props.node.key, event.currentTarget.value)

		setAdding(false)
	}

	<>
		<div class='node'>
			<div
				class='row'
				data-where={where() ?? ''}
				draggable={props.parent === undefined ? 'false' : 'true'}
				onDragStart={start}
				onDragEnd={() => setDragging(null)}
				onDragOver={over}
				onDragLeave={() => setWhere(null)}
				onDrop={drop}>
				<span class='handle'>⠿</span>

				@if (unit()) {
					<StatementTable statement={shape(props.node)} />
				} @else {
					<span class='name'>{headName(props.node.entity)}</span>
				}

				@if (adding()) {
					<>
						<input
							class='naming'
							placeholder='argument name...'
							list={`known-${props.node.key}`}
							ref={element => queueMicrotask(() => element.focus())}
							onInput={event => suggest(event.currentTarget.value)}
							onKeyDown={typed}
							onBlur={() => setAdding(false)}
						/>

						<datalist id={`known-${props.node.key}`}>
							@for (const name of known()) {
								<option value={name} />
							}
						</datalist>
					</>
				} @else {
					<button class='add' title='Add an argument here' onClick={() => setAdding(true)}>
						＋
					</button>
				}

				@if (props.parent !== undefined) {
					<button class='remove' title='Take out' onClick={() => props.onRemove(props.node.key)}>
						✕
					</button>
				}
			</div>

			@if (props.node.children.length > 0) {
				<div class='children'>
					@for (const child of props.node.children) {
						<TreeNode
							node={child}
							parent={props.node}
							onDrop={props.onDrop}
							onAdd={props.onAdd}
							onRemove={props.onRemove}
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
				padding: 5px 8px;
				border: 1px solid transparent;
				border-radius: 8px;
				cursor: grab;
			}

			.row:hover {
				background: #fafafa;
			}

			.row:active {
				cursor: grabbing;
			}

			/* Where the drop will land. */
			.row[data-where='before'] {
				box-shadow: inset 0 2px 0 #646cff;
			}

			.row[data-where='after'] {
				box-shadow: inset 0 -2px 0 #646cff;
			}

			.row[data-where='into'] {
				border-color: #646cff;
				background: #f0f1ff;
			}

			.handle {
				color: #ccc;
				font-size: 12px;
				cursor: grab;
			}

			.name {
				font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
				font-size: 13px;
				color: #222;
			}

			.add {
				margin-left: auto;
				border: 1px solid transparent;
				border-radius: 6px;
				background: none;
				color: #646cff;
				cursor: pointer;
				font-size: 13px;
				opacity: 0;
			}

			.row:hover .add {
				opacity: 1;
			}

			.add:hover {
				border-color: #646cff;
				background: #f0f1ff;
			}

			.naming {
				margin-left: auto;
				width: 160px;
				padding: 2px 8px;
				border: 1px solid #646cff;
				border-radius: 6px;
				outline: none;
				font: inherit;
				font-size: 13px;
			}

			.remove {
				border: 1px solid transparent;
				border-radius: 6px;
				background: none;
				color: #c66;
				cursor: pointer;
				font-size: 12px;
				opacity: 0;
			}

			.row:hover .remove {
				opacity: 1;
			}

			.remove:hover {
				border-color: #e99;
				background: #fff5f5;
			}

			.children {
				margin-left: 18px;
				border-left: 1px solid #eee;
				padding-left: 10px;
			}
		</style>
	</>
}
