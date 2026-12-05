import { createSignal, For, Show } from 'solid-js'
import { api } from './api'

import type { Entity, RelationInstance, RelationArgument } from '../shared/db/types'

interface Props {
	entity: Entity
	relationType?: Entity
	depth?: number
	path?: string[]
}

const MAX_DEPTH = 8
const PAGE_SIZE = 50

function entityName(entity: Entity): string {
	switch (entity.type) {
		case 0:
			return entity.name
		case 1:
			return String(entity.value)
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
			const response = await api.api.entities[':id'].instances.$get({
				param: { id: props.entity.id },
				query: { limit: '50', offset: '0' },
			})

			if (!response.ok) {
				throw new Error('')
			}
			console.log('(await response.json()).instances', (await response.json()).instances)

			setResults((await response.json()).instances)
		}
	}

	<>
		<div class='entity-node'>
			<p onClick={() => load_relations()}>
				{(expanded() && '▼') || '▶︎'}
				{entityName(props.entity)}
			</p>
		</div>

		<Show when={expanded()}>
			<div>
				<table> {} </table>
			</div>
		</Show>
		<div></div>
	</>
}
