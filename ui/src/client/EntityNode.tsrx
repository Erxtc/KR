import { createSignal, For, Show } from 'solid-js'
import { db } from './db'

import type { Entity } from '../shared/db'

interface Props {
	entity: Entity
	depth?: number
	path?: string[]
}

function entityName(entity: Entity): string {
	switch (entity.type) {
		case 0:
		case 1:
			return entity.name ?? ''
		case 2:
			return `Relationship ${entity.id.slice(0, 8)}`
	}
}

export function EntityNode(props: Props) @{
	const [expanded, setExpanded] = createSignal(false)
	const [fetched, setFetched] = createSignal(false)
	const [results, setResults] = createSignal<Entity[]>([])

	async function load_relations() {
		setExpanded(!expanded())

		if (!fetched()) {
			setFetched(true)
			const entity = await db.entity(props.entity.id)

			setResults(entity.relations())
		}
	}
	console.log('entity.arguments', results())

	<>
		<div class='entity-node'>
			<p onClick={() => load_relations()}>
				{(expanded() && '▼') || '▶︎'}
				{entityName(props.entity)}
			</p>

			<Show when={expanded()}>
				<div style={'margin-left: 2rem;'}>
					<p> Relations: </p>
					<input> </input>
					<For each={results()}>
						{entity => (
							<>
								<p> {entity.arguments} </p>
							</>
						)}
					</For>
				</div>
			</Show>
		</div>
	</>
}
