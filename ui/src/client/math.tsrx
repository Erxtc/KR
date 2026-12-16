import { createSignal } from 'solid-js'

import { StatementTable } from './StatementTable.tsrx'
import { db } from './db'

import { parse, statementKey, toMathml, toTypst, tree, write } from '../shared/db'
import type { Entity, Tree, Written } from '../shared/db'
import { ROLES } from '../shared/db/structure'

const vocabulary = Object.entries(ROLES)

/** `∈` with its roles is `∈(element, set)`; `ℤ` stands over nothing. */
function skeleton(name: string, roles: string[] | null): string {
	return roles === null || roles.length === 0 ? name : `${name}(${roles.join(', ')})`
}

const examples = [
	['a population figure', 'function(name, input)(name(population), input(region(spain), time(2030)))'],
	['the best plan', '=(left(Plan*), right(argmax(∈(element(p), set(Plans)), 𝔼(Utility(Outcome(p)), given(Case)))))'],
] as const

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

/** Every name the text mentions, once each. */
function names(written: Written, into = new Set<string>()): Set<string> {
	if ('name' in written) into.add(written.name)
	else for (const part of [written.head, ...written.args]) names(part, into)

	return into
}

export function MathPage() @{
	const [text, setText] = createSignal(examples[0][1])
	const [stated, setStated] = createSignal<Entity | null>(null)
	const [made, setMade] = createSignal<string[]>([])
	const [error, setError] = createSignal('')
	const [working, setWorking] = createSignal(false)
	const [hash, setHash] = createSignal('')

	let box!: HTMLTextAreaElement

	/** What the text says, if it says anything yet. */
	const reading = (): Written | null => {
		try {
			return parse(text())
		} catch {
			return null
		}
	}

	const complaint = () => {
		try {
			parse(text())

			return ''
		} catch (err) {
			return err instanceof Error ? err.message : 'Cannot read that'
		}
	}

	function insert(symbol: string) {
		const at = box.selectionStart

		setText(`${text().slice(0, at)}${symbol}${text().slice(box.selectionEnd)}`)
		box.focus()

		queueMicrotask(() => box.setSelectionRange(at + symbol.length, at + symbol.length))
	}

	/** Say it: name whatever has no name yet, then state it from the leaves up. */
	async function state() {
		const written = reading()

		if (!written) return

		setWorking(true)
		setError('')
		setStated(null)
		setMade([])

		try {
			// One question for every name at once, then one answer each.
			const wanted = [...names(written)]
			const found = await db.entities(wanted)
			const known = new Map<string, Entity>()
			const fresh: string[] = []

			for (const [at, name] of wanted.entries()) {
				const entity = found[at]

				known.set(name, entity ?? (await db.create(name)))

				if (!entity) fresh.push(name)
			}

			const say = async (part: Written): Promise<Entity> => {
				if ('name' in part) return known.get(part.name)!

				if (part.args.length === 0) {
					throw new Error(`${write(part.head)}() needs an argument to say anything`)
				}

				const head = await say(part.head)
				const args: Entity[] = []

				for (const argument of part.args) args.push(await say(argument))

				return db.statement(head, args)
			}

			const entity = await say(written)

			setStated(entity)
			setMade(fresh)
			setHash(entity.hash ?? (await statementKey(write(written))))
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Failed to state it')
		} finally {
			setWorking(false)
		}
	}

	<>
		<main>
			<header>
				<a href='/'>← Home</a>

				<h1>Math</h1>

				<p class='note'>A statement is a name, or a name over the things it stands over. Nesting is brackets, and what you write here is exactly the text its identity is taken over.</p>
			</header>

			<div class='palette'>
				@for (const [name, roles] of vocabulary) {
					<button title={skeleton(name, roles)} onClick={() => insert(skeleton(name, roles))}>
						{name}
					</button>
				}
			</div>

			<textarea ref={box} class='writing' rows={4} value={text()} onInput={event => setText(event.currentTarget.value)} />

			<div class='actions'>
				@for (const [label, example] of examples) {
					<button onClick={() => setText(example)}>{label}</button>
				}

				<button class='primary' disabled={working() || reading() === null} onClick={() => void state()}>
					{working() ? 'Stating...' : 'State it'}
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

					<code class='written'>{write(reading()!)}</code>

					<details class='source'>
						<summary>Typst</summary>

						<code class='latex'>{`$ ${toTypst(reading()!)} $`}</code>
					</details>

					<div class='reading'>
						<StatementTable statement={shown(reading()!)} />
					</div>
				</section>
			}

			@if (stated() !== null) {
				<section>
					<h2>Stated</h2>

					<div class='formatted' innerHTML={toMathml(parse(stated()!.form))} />

					<StatementTable statement={tree(stated()!)} />

					<p class='said'>
						<span class='hash'>{hash()}</span>

						@if (made().length > 0) {
							<span> · named for the first time: {made().join(', ')}</span>
						} @else {
							<span> · every name was already known</span>
						}
					</p>
				</section>
			}
		</main>

		<style>
			main {
				max-width: 940px;
				margin: 40px auto;
				padding: 24px;
				font-family: system-ui, sans-serif;
				color: #222;
			}

			h1 {
				margin: 16px 0 6px;
			}

			h2 {
				margin: 28px 0 10px;
				font-size: 15px;
				color: #555;
			}

			.note {
				color: #888;
				margin: 0 0 20px;
				max-width: 62ch;
			}

			.palette {
				display: flex;
				flex-wrap: wrap;
				gap: 6px;
				margin-bottom: 10px;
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
				font-size: 20px;
			}

			.source {
				margin-top: 10px;
				font-size: 12px;
				color: #888;
			}

			.source summary {
				cursor: pointer;
			}

			.latex {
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
				font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
				font-size: 13px;
				color: #555;
				word-break: break-all;
			}

			.reading {
				margin-top: 14px;
			}

			.said {
				margin-top: 10px;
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
