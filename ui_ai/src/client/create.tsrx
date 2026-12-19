import { createSignal } from 'solid-js'
import { EntityNode } from './EntityNode.tsrx'
import { StatementTable } from './StatementTable.tsrx'
import { TreeNode } from './TreeNode.tsrx'
import { commit, detach, dragging, entities, insert, move, node, phrase, resolve, shape, unfold } from './draft'
import type { Node } from './draft'
import { db } from './db'

import { Entity, headName, tree } from '../shared/db'

export function ExplorePage() @{
	// The statement being put together, and the one that came out of saving it.
	const [building, setBuilding] = createSignal<Node | null>(null)
	const [saved, setSaved] = createSignal<Entity | null>(null)
	const [saving, setSaving] = createSignal(false)
	const [asking, setAsking] = createSignal('')

	/** A drop lands somewhere: under a parent, before one of its children. */
	function onDrop(parent: string, before: string | null) {
		const root = building()
		const drag = dragging()

		if (!root || !drag) return

		setBuilding('key' in drag ? move(root, drag.key, parent, before) : insert(root, parent, node(drag.entity), before))
	}

	/** Dropping on an empty board opens that entity up to be built on. */
	function onStart(event: DragEvent) {
		const drag = dragging()

		event.preventDefault()

		if (building() || !drag || !('entity' in drag)) return

		setBuilding(unfold(drag.entity))
		setSaved(null)
	}

	/** Name an argument instead of dragging one in: `x` becomes an entity. */
	async function onAdd(parent: string, name: string) {
		const wanted = name.trim()

		if (!wanted) return

		try {
			const entity = await db.create(wanted)
			const root = building()

			if (root) setBuilding(insert(root, parent, node(entity), null))
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Failed to add')
		}
	}

	function onRemove(key: string) {
		const root = building()

		if (root) setBuilding(detach(root, key))
	}

	async function save() {
		const root = building()

		if (!root) return

		if (root.children.length === 0) {
			setError('A statement needs at least one argument')
			return
		}

		setSaving(true)
		setError('')

		try {
			setSaved(await commit(root, db))
			await search(query())
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Failed to save')
		} finally {
			setSaving(false)
		}
	}

	/**
	 * The same tree, read as a question: its root says of what kind, and each
	 * argument says what the answer has to mention.
	 */
	async function ask() {
		const root = building()

		if (!root) return

		setLoading(true)
		setError('')

		try {
			// The root says what to look at; each argument narrows it down. An
			// argument that exists as one statement asks for exactly that, and
			// one that does not asks for the names in it.
			const mentions: Entity[] = [root.entity]

			for (const child of root.children) {
				const found = await resolve(child, db)

				mentions.push(...(found ? [found] : entities(child)))
			}

			setResults(await db.find(mentions))
			setAsking(phrase(root))
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Failed to look')
		} finally {
			setLoading(false)
		}
	}

	const [query, setQuery] = createSignal('function')
	const [results, setResults] = createSignal<Entity[]>([])
	const [loading, setLoading] = createSignal(false)
	const [error, setError] = createSignal('')
	const [draft, setDraft] = createSignal('')

	async function add() {
		const name = draft().trim()

		if (!name) return

		try {
			await db.create(name)

			setDraft('')
			setQuery(name)
			await search(name)
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Failed to add')
		}
	}

	let timer: ReturnType<typeof setTimeout> | undefined
	let requestId = 0

	async function search(value: string) {
		const currentRequest = ++requestId

		// Searching by text answers a different question than the pattern did.
		setAsking('')

		if (!value.trim()) {
			setResults([])
			setLoading(false)
			setError('')
			return
		}

		setLoading(true)
		setError('')

		try {
			const found = await db.search(value.trim())

			if (currentRequest === requestId) {
				setResults(found)
			}
		} catch (err) {
			if (currentRequest === requestId) {
				setError(err instanceof Error ? err.message : 'Search failed')
			}
		} finally {
			if (currentRequest === requestId) {
				setLoading(false)
			}
		}
	}

	function handleSearch(value: string) {
		setQuery(value)

		if (timer !== undefined) {
			clearTimeout(timer)
		}

		timer = setTimeout(() => {
			void search(value)
		}, 300)
	}

	// The first search runs once the first render is done.
	queueMicrotask(() => {
		void search(query())
	})

	<>
		<main>
			<div class='explorer'>
				<header class='page-header'>
					<div>
						<a href='/'>← Home</a>
						<h1>Entity explorer</h1>
						<p>Explore entities and their relationships.</p>
					</div>
				</header>

				<div class='search-container'>
					<span class='search-icon'>⌕</span>

					<input type='search' placeholder='Search entities...' value={query()} onInput={event => handleSearch(event.currentTarget.value)} />
				</div>

				<div class='add-container'>
					<input
						type='text'
						placeholder='New entity name...'
						value={draft()}
						onInput={event => setDraft(event.currentTarget.value)}
						onKeyDown={event => event.key === 'Enter' && void add()}
					/>

					<button disabled={draft().trim().length === 0} onClick={() => void add()}>
						Add
					</button>
				</div>

				<div class='toolbar'>
					<span>
						{results().length} {asking() === '' ? 'entities' : results().length === 1 ? 'statement' : 'statements'}
					</span>

					@if (loading()) {
						<span class='loading-label'>Searching...</span>
					}
				</div>

				@if (asking() !== '') {
					<div class='asking'>
						<span class='asking-label'>answering</span>

						<code>{asking()}</code>

						<button onClick={() => void search(query())}>back to search</button>
					</div>
				}

				@if (error()) {
					<div class='error-banner'>{error()}</div>
				}

				@if (asking() === '' && query().trim().length === 0) {
					<div class='empty-state'>
						<h3>Explore</h3>
						<p>Search for an entity to get started.</p>
					</div>
				} @else if (loading() && results().length === 0) {
					<div class='empty-state'>Searching entities...</div>
				} @else if (results().length === 0) {
					<div class='empty-state'>Nothing matches.</div>
				} @else {
					<div class='entity-list'>
						@for (const entity of results()) {
							<EntityNode entity={entity} onRemoved={() => setResults(results().filter(kept => kept.id !== entity.id))} />
						}
					</div>
				}
			</div>

			<div class='builder' onDragOver={onStart} onDrop={onStart}>
				<header class='builder-header'>
					<h2>Build</h2>

					@if (building() !== null) {
						<>
							<button class='primary' onClick={() => void ask()}>
								Find
							</button>

							<button disabled={saving()} onClick={() => void save()}>
								{saving() ? 'Saving...' : 'State it'}
							</button>

							<button onClick={() => setBuilding(null)}>Clear</button>
						</>
					}
				</header>

				@if (building() === null) {
					<p class='hint'>
						Drag an entity in from the left to start, then drop onto a row to put something inside it, or near a row's top or bottom edge to put it beside. ＋ on a row names a new argument
						straight away.
						<br />
						<br />
						The tree reads two ways: <b>Find</b> takes it as a question — everything of that kind which mentions these — and <b>State it</b> takes it as a fact.
					</p>
				} @else {
					<>
						<TreeNode node={building()!} onDrop={onDrop} onAdd={onAdd} onRemove={onRemove} />

						<div class='reading'>
							<StatementTable statement={shape(building()!)} />

							<code class='phrase'>{phrase(building()!)}</code>
						</div>
					</>
				}

				@if (saved() !== null) {
					<div class='saved'>
						<span class='saved-label'>Stated</span>

						<StatementTable statement={tree(saved()!)} />
					</div>
				}
			</div>
		</main>

		<style>
			/* Side by side: you cannot drag onto something you cannot see. */
			main {
				display: grid;
				grid-template-columns: minmax(0, 1fr) minmax(340px, 460px);
				gap: 32px;
				align-items: start;
				max-width: 1500px;
				margin: 40px auto;
				padding: 0 24px;
				font-family: system-ui, sans-serif;
				color: var(--text, #222);
			}

			@media (max-width: 900px) {
				main {
					grid-template-columns: minmax(0, 1fr);
				}
			}

			.explorer {
				min-width: 0;
			}

			.page-header {
				margin-bottom: 32px;
			}

			.page-header h1 {
				margin: 20px 0 6px;
			}

			.page-header p {
				color: #888;
				margin: 0;
			}

			.search-container {
				display: flex;
				align-items: center;
				gap: 12px;
				height: 52px;
				padding: 0 16px;
				border: 1px solid #ddd;
				border-radius: 12px;
				transition: border-color 0.2s;
			}

			.search-container:focus-within {
				border-color: #646cff;
			}

			.search-container input {
				flex: 1;
				min-width: 0;
				border: none;
				outline: none;
				background: transparent;
				font: inherit;
			}

			.search-icon {
				font-size: 24px;
				color: #888;
			}

			.add-container {
				display: flex;
				gap: 8px;
				margin-top: 10px;
			}

			.add-container input {
				flex: 1;
				min-width: 0;
				height: 38px;
				padding: 0 14px;
				border: 1px solid #ddd;
				border-radius: 10px;
				font: inherit;
				outline: none;
			}

			.add-container input:focus {
				border-color: #646cff;
			}

			.add-container button {
				padding: 0 18px;
				border: 1px solid #646cff;
				border-radius: 10px;
				background: #646cff;
				color: white;
				cursor: pointer;
				font: inherit;
			}

			.add-container button:disabled {
				opacity: 0.4;
				cursor: not-allowed;
			}

			.clear-button {
				border: none;
				background: transparent;
				cursor: pointer;
				color: #888;
			}

			.toolbar {
				display: flex;
				justify-content: space-between;
				margin: 18px 0;
				color: #888;
				font-size: 13px;
			}

			.loading-label {
				color: #646cff;
			}

			.empty-state {
				padding: 60px 20px;
				text-align: center;
				color: #888;
			}

			.empty-state h3 {
				color: #555;
			}

			.entity-list {
				display: flex;
				flex-direction: column;
				gap: 4px;
			}

			/* What the list is currently an answer to. */
			.asking {
				display: flex;
				align-items: center;
				gap: 10px;
				margin-bottom: 14px;
				padding: 8px 12px;
				border: 1px solid #dfe0ff;
				border-radius: 10px;
				background: #f7f7fb;
				font-size: 13px;
			}

			.asking code {
				flex: 1;
				min-width: 0;
				font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
				color: #333;
			}

			.asking-label {
				color: #888;
			}

			.asking button {
				border: none;
				background: none;
				color: #646cff;
				cursor: pointer;
				font: inherit;
			}

			.phrase {
				display: block;
				margin-top: 10px;
				color: #888;
				font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
				font-size: 12px;
			}

			.error-banner {
				padding: 12px;
				border: 1px solid #e99;
				border-radius: 8px;
				color: #b33;
				margin-bottom: 16px;
			}

			/* Always in view, so there is always somewhere to drop. */
			.builder {
				position: sticky;
				top: 24px;
				max-height: calc(100vh - 48px);
				overflow: auto;
				padding: 18px;
				border: 1px solid #eee;
				border-radius: 14px;
				background: white;
			}

			.builder-header {
				display: flex;
				align-items: center;
				gap: 10px;
			}

			.builder-header h2 {
				flex: 1;
				margin: 0 0 4px;
			}

			.builder-header button {
				padding: 6px 14px;
				border: 1px solid #ddd;
				border-radius: 10px;
				background: white;
				cursor: pointer;
				font: inherit;
			}

			.builder-header .primary {
				border-color: #646cff;
				background: #646cff;
				color: white;
			}

			.builder-header button:disabled {
				opacity: 0.4;
				cursor: not-allowed;
			}

			.hint {
				padding: 40px 20px;
				border: 1px dashed #ddd;
				border-radius: 12px;
				text-align: center;
				color: #888;
			}

			/* The same draft, read as a statement. */
			.reading {
				margin-top: 18px;
				padding-top: 18px;
				border-top: 1px solid #eee;
			}

			.saved {
				margin-top: 18px;
			}

			.saved-label {
				display: block;
				margin-bottom: 6px;
				color: #2a8;
				font-size: 12px;
			}
		</style>
	</>
}
