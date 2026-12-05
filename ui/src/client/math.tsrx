import { createSignal, For, Show } from 'solid-js'
import { api } from './api'
import { EntityNode } from './EntityNode.tsrx'

import type { Entity } from '../shared/db/types'

export function MathPage() @{
	const [query, setQuery] = createSignal('function')
	const [results, setResults] = createSignal<Entity[]>([])
	const [loading, setLoading] = createSignal(false)
	const [error, setError] = createSignal('')

	let timer: ReturnType<typeof setTimeout> | undefined
	let requestId = 0

	async function search(value: string) {
		const currentRequest = ++requestId

		if (!value.trim()) {
			setResults([])
			setLoading(false)
			setError('')
			return
		}

		setLoading(true)
		setError('')

		try {
			const response = await api.api.entities.search.$post({
				json: {
					query: value.trim(),
					limit: 50,
					offset: 0,
				},
			})

			if (!response.ok) {
				throw new Error('Failed to search entities')
			}

			const data = await response.json()
			console.log(data)

			// Prevent re-rendering during debounce
			if (currentRequest === requestId) {
				setResults(data.entities)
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

	<>
		<main class='explorer'>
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

			<div class='toolbar'>
				<span>{results().length} entities</span>

				<Show when={loading()}>
					<span class='loading-label'>Searching...</span>
				</Show>
			</div>

			<Show when={error()}>
				<div class='error-banner'>{error()}</div>
			</Show>

			<Show
				when={query().trim().length > 0}
				fallback={
					<div class='empty-state'>
						<h3>Explore</h3>
						<p>Search for an entity to get started.</p>
					</div>
				}>
				<Show when={!loading() || results().length > 0} fallback={<div class='empty-state'>Searching entities...</div>}>
					<Show when={results().length > 0} fallback={<div class='empty-state'>No matching entities found.</div>}>
						<div class='entity-list'>
							<For each={results()}>{entity => <EntityNode entity={entity} />}</For>
						</div>
					</Show>
				</Show>
			</Show>
		</main>

		<style>
			.explorer {
				max-width: 1100px;
				margin: 50px auto;
				padding: 24px;
				font-family: system-ui, sans-serif;
				color: var(--text, #222);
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
				gap: 12px;
			}

			.error-banner {
				padding: 12px;
				border: 1px solid #e99;
				border-radius: 8px;
				color: #b33;
				margin-bottom: 16px;
			}

			.entity-node {
				border: 1px solid #e5e5e5;
				border-radius: 10px;
				background: white;
				overflow: hidden;
				min-width: 0;
			}

			.entity-row {
				display: flex;
				align-items: center;
				gap: 12px;
				min-height: 64px;
				padding: 8px 12px;
			}

			.entity-info {
				flex: 1;
				min-width: 0;
			}

			.entity-name {
				font-weight: 600;
				overflow-wrap: anywhere;
			}

			.entity-meta {
				color: #999;
				font-size: 12px;
				margin-top: 3px;
			}

			.expand-button {
				display: flex;
				align-items: center;
				justify-content: center;
				gap: 5px;
				min-width: 44px;
				height: 36px;
				border: 1px solid #ddd;
				border-radius: 8px;
				background: transparent;
				cursor: pointer;
				font-size: 14px;
			}

			.expand-button:hover:not(:disabled) {
				background: #f3f3f3;
			}

			.expand-button:disabled {
				opacity: 0.35;
				cursor: not-allowed;
			}

			.left-button {
				color: #2563eb;
			}

			.right-button {
				color: #08916b;
			}

			.args-button {
				padding: 7px 10px;
				border: 1px solid #ddd;
				border-radius: 7px;
				background: transparent;
				cursor: pointer;
				font-size: 12px;
			}

			/* Expansions */

			.expansion {
				margin: 0 12px 12px;
				padding: 12px;
				border-radius: 8px;
				display: flex;
				flex-direction: column;
				gap: 8px;
			}

			.left-expansion {
				border-left: 3px solid #60a5fa;
				background: #eff6ff;
			}

			.right-expansion {
				border-left: 3px solid #34d399;
				background: #ecfdf5;
			}

			.argument-expansion {
				border-left: 3px solid #a78bfa;
				background: #f5f3ff;
			}

			.expansion-heading {
				font-size: 12px;
				font-weight: 600;
				color: #666;
				margin-bottom: 4px;
			}

			.node-status {
				padding: 12px;
				text-align: center;
				font-size: 13px;
				color: #888;
			}

			.node-error {
				color: #b33;
				font-size: 13px;
				padding: 8px;
			}

			.node-notice {
				padding: 8px 12px;
				color: #888;
				font-size: 12px;
				border-top: 1px solid #eee;
			}

			.argument-row {
				display: flex;
				align-items: flex-start;
				gap: 8px;
			}

			.argument-row > .entity-node {
				flex: 1;
				min-width: 0;
			}

			.argument-index {
				padding: 8px 4px;
				color: #888;
				font-family: monospace;
				font-size: 12px;
			}
		</style>
	</>
}
