import { createEffect, createSignal } from 'solid-js'

import { KIND, added, dropped, given, outline, read as said, shaped, shifted, write } from '../shared/db'
import type { Key, Reading } from '../shared/db'

interface Props {
	text: string
	onText: (text: string) => void
}

/** A key, and what the braces around it do. */
interface Row {
	key: Key
	at: number
	/** Whether a key hangs under this one. */
	opens: boolean
	/** The levels that end after this row, outwards. */
	shuts: number[]
	/** Whether the vocabulary says this place is here, so it is not ours. */
	given: boolean
}



function read(text: string): Key[] | null {
	try {
		return outline(said(text))
	} catch {
		return null
	}
}

function rows(keys: Key[]): Row[] {
	return keys.map((key, at) => {
		const after = keys[at + 1]?.depth ?? 0

		return {
			key,
			at,
			opens: (keys[at + 1]?.depth ?? 0) > key.depth,
			shuts: Array.from({ length: Math.max(key.depth - after, 0) }, (_, out) => key.depth - 1 - out),
			given: given(keys, at),
		}
	})
}

/** How wide a box has to be to hold what is in it. */
function room(name: string): number {
	return Math.max(name.length + 1, 4)
}

/**
 * A value as the box for its kind shows it.
 *
 * A key named after a kind the vocabulary reads — `unix_ms` — is given that
 * kind's box, so a time is picked from a calendar rather than typed as a
 * number. The box wants a date and a time with nothing between them but a T,
 * and anything it cannot read it simply shows empty.
 */
function boxed(kind: Reading, value: string): string {
	const said = kind.shown(value)

	return /^\d{4}-\d\d-\d\d$/.test(said) ? `${said}T00:00` : said.replace(' ', 'T')
}

/**
 * The text, shown as the keys it is made of.
 *
 * The text is the one truth and this is a second way of holding it: every
 * change here is written back out as text, and text written anywhere else is
 * read straight back in. So there is nothing to keep in step — the keys are
 * what the text says, and the text is what the keys say.
 */
export function Outline(props: Props) @{
	const [keys, setKeys] = createSignal<Key[] | null>(read(props.text))
	const [spot, setSpot] = createSignal<number | null>(null)

	// What this editor last said. Text coming back the way it went out is the
	// same keys again, and re-reading it would only throw away the cursor.
	let said = props.text

	createEffect(
		() => props.text,
		text => {
			if (text === said) return

			said = text

			setSpot(null)
			setKeys(read(text))
		},
	)

	/** Say what the keys say, if they say anything a form can hold yet. */
	function say() {
		try {
			said = write(shaped(keys()!))
		} catch {
			// Half a value is not a value, so the text waits for the rest.
			return
		}

		props.onText(said)
	}

	/** Keep these keys, say what they say, and put the cursor on one. */
	function keep(list: Key[], on: number | null) {
		setSpot(on)
		setKeys(list)

		say()
	}

	const add = (at: number) => keep(...added(keys()!, at))
	const drop = (at: number) => keep(...dropped(keys()!, at))
	const shift = (at: number, by: number) => keep(...shifted(keys()!, at, by))

	/**
	 * A name is only a name, and a value only a value: nothing around either
	 * moves, so the box the letters are already in is left alone and only the
	 * text is said again.
	 */
	function rename(key: Key, name: string) {
		key.name = name

		say()
	}

	function fill(key: Key, value: string) {
		key.value = value

		say()
	}

	function typed(event: KeyboardEvent & { currentTarget: HTMLInputElement }, at: number) {
		if (event.key === 'Enter') add(at)
		else if (event.key === 'Tab') shift(at, event.shiftKey ? -1 : 1)
		else if (event.key === 'Backspace' && event.currentTarget.value === '') drop(at)
		else return

		event.preventDefault()
	}

	<div class='rounded-lg border border-slate-200 p-3 font-mono text-sm'>
		@if (keys()) {
			<>
				@for (const row of rows(keys()!)) {
					<>
						<div class='group flex items-center' style={{ 'padding-left': `${row.key.depth * 18}px` }}>
							@if (row.given) {
								<span class='px-1 text-slate-400'>{row.key.name}</span>
							} @else {
								<input
									class='rounded px-1 outline-none hover:bg-slate-50 focus:bg-[#646cff]/10'
									size={room(row.key.name)}
									value={row.key.name}
									placeholder='key'
									ref={element => {
										if (row.at === spot()) queueMicrotask(() => element.focus())
									}}
									onInput={event => {
										event.currentTarget.size = room(event.currentTarget.value)
										rename(row.key, event.currentTarget.value)
									}}
									onKeyDown={event => typed(event, row.at)}
								/>
							}

							@if (row.at !== 0 && (!row.opens || row.key.value !== undefined)) {
								<>
									<span class='text-slate-300'>:</span>

									@if (KIND[row.key.name]) {
										<input
											class='ml-1 rounded px-1 text-slate-600 outline-none hover:bg-slate-50 focus:bg-[#646cff]/10'
											type={KIND[row.key.name]!.box}
											value={boxed(KIND[row.key.name]!, row.key.value ?? '')}
											onInput={event =>
												fill(row.key, KIND[row.key.name]!.typed(event.currentTarget.value))
											}
										/>
									} @else {
										<input
											class='ml-1 rounded px-1 text-slate-600 outline-none hover:bg-slate-50 focus:bg-[#646cff]/10'
											size={room(row.key.value ?? '')}
											value={row.key.value ?? ''}
											placeholder='value'
											onInput={event => {
												event.currentTarget.size = room(event.currentTarget.value)
												fill(row.key, event.currentTarget.value)
											}}
										/>
									}
								</>
							}

							<span class='text-slate-300'>{row.opens ? ' {' : ''}</span>

							<span class='ml-2 flex gap-1 opacity-0 group-hover:opacity-100'>
								@if (!row.given || row.opens) {
									<button
										class='h-5 w-5 rounded text-slate-400 hover:bg-slate-100 hover:text-[#646cff]'
										title={row.given || row.at === 0 ? 'A key inside this one' : 'A key below this one'}
										onClick={() => add(row.at)}>
										+
									</button>
								}

								@if (row.at !== 0 && !row.given) {
									<button
										class='h-5 w-5 rounded text-slate-400 hover:bg-red-50 hover:text-red-600'
										title='Take this key out'
										onClick={() => drop(row.at)}>
										−
									</button>
								}
							</span>
						</div>

						@for (const level of row.shuts) {
							<div class='text-slate-300' style={{ 'padding-left': `${level * 18 + 4}px` }}>
								{'}'}
							</div>
						}
					</>
				}

				<p class='mt-3 text-xs text-slate-400'>enter: a key below — tab: in a level — shift+tab: out</p>
			</>
		} @else {
			<p class='text-xs text-slate-400'>The text does not read as a form, so there are no keys to show.</p>
		}

	</div>
}
