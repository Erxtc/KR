import { createSignal, For, Show } from 'solid-js'
import { db } from './db'

import type { Entity } from '../shared/db'

interface Props {
	entity: Entity
	depth?: number
	path?: string[]
}

// A relation type can itself be an unnamed relationship (e.g. "function" of
// "function" of "input"), so the visible name is whatever is at the bottom
// of the relation type chain, same as the Python `toStr`/`to_latex`.
function headName(entity: Entity, seen = new Set<string>()): string {
	if (entity.name !== null) return entity.name

	const relationType = entity.relationType

	if (relationType === null || seen.has(entity.id)) return `Relationship ${entity.id.slice(0, 8)}`

	seen.add(entity.id)

	return headName(relationType, seen)
}

// The full applied form, like Python's `toStr`: a leaf is its name, a
// relationship is `head(arg, arg, ...)` with each argument rendered the same
// way. `depth` bounds the recursion, since a relation type can itself be a
// relationship nested arbitrarily deep (e.g. function(function, input)).
function entityName(entity: Entity, depth = 3): string {
	if (entity.type !== 2) return entity.name ?? ''

	const head = headName(entity)

	if (depth <= 0) return head

	const args = entity.arguments.map(argument => entityName(argument, depth - 1))

	return args.length === 0 ? head : `${head}(${args.join(', ')})`
}

export function EntityNode(props: Props) @{
	const [expanded, setExpanded] = createSignal(false)
	const [fetched, setFetched] = createSignal(false)
	const [results, setResults] = createSignal<Entity[]>([])
	const [error, setError] = createSignal('')

	async function load_relations() {
		setExpanded(!expanded())

		if (!fetched()) {
			setFetched(true)

			try {
				const entity = await db.entity(props.entity.id)

				setResults(entity.relations())
			} catch (err) {
				setFetched(false)
				setError(err instanceof Error ? err.message : 'Failed to load relations')
			}
		}
	}

	<>
		<div class='entity-node'>
			<p onClick={() => load_relations()}>
				{(expanded() && '▼') || '▶︎'}
				{entityName(props.entity)}
			</p>

			<Show when={expanded()}>
				<div style={'margin-left: 2rem;'}>
					<Show when={error()}>
						<p class='node-error'>{error()}</p>
					</Show>

					<p> Relations: </p>
					<For each={results()}>
						{entity => (
							<>
								@if (entity.type != 2) {
									<p> {entityName(entity)} </p>
								} @else {
									<EntityNode entity={entity} />
								}
							</>
						)}
					</For>
				</div>
			</Show>
		</div>
	</>
}
