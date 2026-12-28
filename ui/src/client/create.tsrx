import { createEffect, createSignal } from 'solid-js'

import { ROLES } from '../shared/db/structure.ts'
import { declared, intervals, parse, say } from '../shared/db'
import type { Entity } from '../shared/db'
import { db } from './db/index.ts'
import { account, shortly } from './account.ts'
import { saidBy } from './sign.ts'

export function Create() @{
	const [input, setInput] = createSignal('real_gdp(region, time_range, currency)')
	const [search, setSearch] = createSignal('country')
	const [results, setResults] = createSignal<Entity[]>([])
	const [loading, setLoading] = createSignal(false)
	const [error, setError] = createSignal<string | null>(null)

	const [saving, setSaving] = createSignal(false)
	const [said, setSaid] = createSignal<string | null>(null)
	const [trouble, setTrouble] = createSignal<string | null>(null)

	let asked = 0
	let later: ReturnType<typeof setTimeout> | undefined

	async function save() {
		const text = input().trim()

		if (text === '' || saving()) return

		setSaving(true)
		setTrouble(null)
		setSaid(null)

		try {
			const out = await say(db, declared(parse(intervals(text))))

			// Whoever is here claims it. The statement is the same either way;
			// this only adds who says so.
			const mine = await saidBy(db, out.entity)

			setSaid(
				[
					out.entity.form,
					'saved',
					out.made.length === 0 ? null : `new names: ${out.made.join(', ')}`,
					mine === null ? null : `said by ${shortly(account()!.key)}`,
				]
					.filter(part => part !== null)
					.join(' — '),
			)

			void look(search().trim())
		} catch (err) {
			setTrouble(err instanceof Error ? err.message : 'Could not say that')
		} finally {
			setSaving(false)
		}
	}

	async function look(query: string) {
		const mine = (asked += 1)

		try {
			const found = await db.search(query, 20, 0, 'name')

			if (mine !== asked) return

			setResults(found)
			setError(null)
		} catch (err) {
			if (mine !== asked) return

			setResults([])
			setError(err instanceof Error ? err.message : 'Could not search')
		} finally {
			if (mine === asked) setLoading(false)
		}
	}

	createEffect(
		() => search().trim(),
		query => {
			clearTimeout(later)

			if (query === '') {
				asked += 1

				setResults([])
				setError(null)
				setLoading(false)

				return
			}

			setLoading(true)

			later = setTimeout(() => void look(query), 300)
		},
	)

	<main class='mx-auto my-20 flex max-w-[980px] gap-8 p-6 font-sans'>
		<div class='flex-1'>
			<h1 class='text-3xl font-bold text-[#646cff]'>Create</h1>

			<div class='mt-6 flex flex-wrap gap-2'>
				@for (const role of Object.keys(ROLES)) {
					<button class='rounded-md bg-slate-100 px-2 py-1 font-mono text-sm text-slate-600 hover:bg-slate-200' onClick={() => setInput(input() + role)}>
						{role}
					</button>
				}
			</div>

			<textarea
				class='mt-6 block h-28 w-full rounded-lg border border-slate-200 p-3 font-mono text-sm outline-none focus:border-[#646cff]'
				value={input()}
				onInput={e => setInput(e.currentTarget.value)}
			/>

			<div class='mt-3 flex items-center gap-3'>
				<button
					class='rounded-lg bg-[#646cff] px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-[#535bf2] active:scale-[0.98] focus:outline-none focus:ring-2 focus:ring-[#646cff]/40 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 disabled:shadow-none'
					disabled={saving() || input().trim() === ''}
					onClick={() => void save()}>
					{saving() ? 'Saving...' : 'Save'}
				</button>

				<span class='font-mono text-xs text-slate-400'>{input().length} characters</span>
			</div>

			@if (said()) {
				<p class='mt-3 break-all rounded-lg bg-emerald-50 p-3 font-mono text-xs text-emerald-700'>{said()}</p>
			}

			@if (trouble()) {
				<p class='mt-3 break-all rounded-lg bg-red-50 p-3 font-mono text-xs text-red-700'>{trouble()}</p>
			}
		</div>

		<div class='flex-1'>
			<input
				class='block w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-[#646cff]'
				value={search()}
				onInput={e => setSearch(e.currentTarget.value)}
				placeholder='Search the database...'
			/>

			<p class='mt-2 h-4 font-mono text-xs text-slate-400'>{loading() ? 'searching...' : `${results().length} found`}</p>

			@if (error()) {
				<p class='mt-2 text-sm text-red-600'>{error()}</p>
			}

			<div class='mt-2 divide-y divide-slate-100'>
				@for (const result of results()) {
					<div class='py-2 font-mono text-sm text-slate-700'>{result.name ?? result.form}</div>
				}
			</div>
		</div>
	</main>
}
