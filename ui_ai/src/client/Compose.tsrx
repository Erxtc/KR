import { createEffect, createSignal } from 'solid-js'

import { StatementTable } from './StatementTable.tsrx'
import { db } from './db'

import { ROLES, dense, parse, say, toMathml, toTypst, tree, write } from '../shared/db'
import type { Entity, Glyph, Said, Tree, Written } from '../shared/db'

/** `∈` with its roles is `∈(element, set)`; `ℤ` stands over nothing. */
function skeleton(name: string, roles: string[] | null): string {
	return roles === null || roles.length === 0 ? name : `${name}(${roles.join(', ')})`
}

/** The written form's own vocabulary: every relation over the places it takes. */
const vocabulary = [
	{
		group: 'over',
		glyphs: Object.entries(ROLES).map(([name, roles]) => ({
			of: name,
			means: skeleton(name, roles),
			puts: skeleton(name, roles),
		})),
	},
]

/** The parsed text as the table reads it, in the order it will be stated. */
function shown(written: Written): Tree {
	if ('name' in written) return { text: written.name, children: [] }

	return {
		text: write(written.head),
		children: written.args
			.slice()
			.sort((left, right) => (write(left) < write(right) ? -1 : 1))
			.map(shown),
	}
}

interface Props {
	/** What to start from; changing it starts from there again. */
	text?: string

	/** Ways in, offered as buttons. */
	examples?: readonly (readonly [string, string])[]

	/**
	 * How the text is read. The written form by default; a page that takes
	 * ordinary mathematics hands in the reader for that instead, and
	 * everything downstream is the same statement either way.
	 */
	read?: (text: string) => Written

	/** What the buttons above the box put in. */
	palette?: readonly { group: string; glyphs: readonly Glyph[] }[]

	/** Whether the statement is also laid out as a table. */
	table?: boolean

	/** What the text says, as often as that changes. */
	onReading?: (written: Written | null) => void

	onStated?: (said: Said) => void
}

/**
 * Writing a statement out and saying it. What you type is exactly the text its
 * identity is taken over, so there is nothing between the two.
 */
export function Compose(props: Props) @{
	const [text, setText] = createSignal(props.text ?? '')
	const [stated, setStated] = createSignal<Entity | null>(null)
	const [made, setMade] = createSignal<string[]>([])
	const [error, setError] = createSignal('')
	const [working, setWorking] = createSignal(false)
	const [copied, setCopied] = createSignal(false)

	let box!: HTMLTextAreaElement

	// Whatever it was handed, it starts from again.
	createEffect(
		() => props.text,
		given => {
			if (given !== undefined) setText(given)
		},
	)

	/**
	 * What the text says, if it says anything yet — in the one spelling, so
	 * writing a label the relation already carries reads back without it.
	 */
	const reading = (): Written | null => {
		try {
			return dense((props.read ?? parse)(text()))
		} catch {
			return null
		}
	}

	const complaint = () => {
		try {
			;(props.read ?? parse)(text())

			return ''
		} catch (err) {
			return err instanceof Error ? err.message : 'Cannot read that'
		}
	}

	/** The one text its identity is taken over, whatever was typed. */
	const written = () => {
		const read = reading()

		return read === null ? '' : write(read)
	}

	// A block, not an arrow: what a setter answers is not a cleanup.
	createEffect(written, () => {
		props.onReading?.(reading())
	})

	async function copy() {
		await navigator.clipboard.writeText(written())
		setCopied(true)
		setTimeout(() => setCopied(false), 1200)
	}

	function insert(symbol: string) {
		const at = box.selectionStart

		setText(`${text().slice(0, at)}${symbol}${text().slice(box.selectionEnd)}`)
		box.focus()

		queueMicrotask(() => box.setSelectionRange(at + symbol.length, at + symbol.length))
	}

	async function state() {
		const written = reading()

		if (!written) return

		setWorking(true)
		setError('')
		setStated(null)
		setMade([])

		try {
			const said = await say(db, written)

			setStated(said.entity)
			setMade(said.made)
			props.onStated?.(said)
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Failed to state it')
		} finally {
			setWorking(false)
		}
	}

	<>
		<div class='compose'>
			@for (const { group, glyphs } of props.palette ?? vocabulary) {
				<div class='palette'>
					<span class='group'>{group}</span>

					@for (const glyph of glyphs) {
						<button title={glyph.means} onClick={() => insert(glyph.puts ?? glyph.of)}>
							{glyph.of}
						</button>
					}
				</div>
			}

			<textarea ref={box} class='writing' rows={4} value={text()} onInput={event => setText(event.currentTarget.value)} />

			<div class='actions'>
				@for (const [label, example] of props.examples ?? []) {
					<button onClick={() => setText(example)}>{label}</button>
				}

				<button class='primary' disabled={working() || reading() === null} onClick={() => void state()}>
					{working() ? 'Saying...' : 'State it'}
				</button>
			</div>

			@if (complaint() !== '') {
				<p class='complaint'>{complaint()}</p>
			}

			@if (error() !== '') {
				<p class='complaint'>{error()}</p>
			}

			@if (reading() !== null) {
				<section>
					<h2>As it is written</h2>

					<div class='formatted' innerHTML={toMathml(reading()!)} />

					<h2>
						As the database says it

						<button class='copy' onClick={() => void copy()}>{copied() ? 'copied' : 'copy'}</button>
					</h2>

					<code class='written'>{written()}</code>

					<details class='source'>
						<summary>Typst</summary>

						<code class='typst'>{`$ ${toTypst(reading()!)} $`}</code>
					</details>

					@if (props.table ?? true) {
						<div class='reading'>
							<StatementTable statement={shown(reading()!)} />
						</div>
					}
				</section>
			}

			@if (stated() !== null) {
				<section>
					<h2>Stated</h2>

					<p class='said'>
						<span class='hash'>{stated()!.hash}</span>

						@if (made().length > 0) {
							<span> · named for the first time: {made().join(', ')}</span>
						} @else {
							<span> · every name was already known</span>
						}
					</p>

					@if (props.table ?? true) {
						<StatementTable statement={tree(stated()!)} />
					}
				</section>
			}
		</div>

		<style>
			.compose {
				font-family: system-ui, sans-serif;
				color: #222;
			}

			h2 {
				margin: 24px 0 10px;
				font-size: 15px;
				color: #555;
			}

			.palette {
				display: flex;
				flex-wrap: wrap;
				align-items: center;
				gap: 6px;
				margin-bottom: 6px;
			}

			.group {
				width: 46px;
				font-size: 11px;
				color: #aaa;
				text-align: right;
			}

			.copy {
				margin-left: 10px;
				padding: 2px 8px;
				border: 1px solid #ddd;
				border-radius: 8px;
				background: white;
				cursor: pointer;
				font: inherit;
				font-size: 11px;
				color: #888;
			}

			.palette button {
				min-width: 32px;
				padding: 4px 8px;
				border: 1px solid #eee;
				border-radius: 8px;
				background: white;
				cursor: pointer;
				font-size: 15px;
			}

			.palette button:hover {
				border-color: #646cff;
				background: #f0f1ff;
			}

			.writing {
				width: 100%;
				box-sizing: border-box;
				padding: 14px;
				border: 1px solid #ddd;
				border-radius: 12px;
				outline: none;
				resize: vertical;
				font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
				font-size: 15px;
				line-height: 1.5;
			}

			.writing:focus {
				border-color: #646cff;
			}

			.actions {
				display: flex;
				flex-wrap: wrap;
				gap: 8px;
				margin-top: 12px;
			}

			.actions button {
				padding: 7px 14px;
				border: 1px solid #ddd;
				border-radius: 10px;
				background: white;
				cursor: pointer;
				font: inherit;
			}

			.actions .primary {
				margin-left: auto;
				border-color: #646cff;
				background: #646cff;
				color: white;
			}

			.actions button:disabled {
				opacity: 0.4;
				cursor: not-allowed;
			}

			.complaint {
				color: #b33;
				font-size: 13px;
			}

			/* The statement as mathematics, set by the browser itself. */
			.formatted {
				padding: 18px 20px;
				border: 1px solid #eee;
				border-radius: 12px;
				background: #fcfcff;
				overflow-x: auto;
				font-size: 18px;
			}

			.source {
				margin-top: 10px;
				font-size: 12px;
				color: #888;
			}

			.source summary {
				cursor: pointer;
			}

			.typst {
				display: block;
				margin-top: 8px;
				font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
				font-size: 12px;
				color: #555;
				white-space: pre-wrap;
				word-break: break-word;
				user-select: all;
			}

			.written {
				display: block;
				margin-top: 8px;
				font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
				font-size: 13px;
				color: #555;
				word-break: break-all;
			}

			.reading {
				margin-top: 14px;
			}

			.said {
				margin: 0 0 10px;
				color: #888;
				font-size: 12px;
			}

			.hash {
				font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
				color: #2a8;
			}
		</style>
	</>
}
