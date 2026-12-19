import { createEffect, createSignal } from 'solid-js'

import { db } from './db'

import { answers, ask, figure, numeric, shown, toMathml, write } from '../shared/db'
import type { Answer, Entity, Question } from '../shared/db'

const examples = [
	['what a country is', 'Countries(X) where instance_of(X, country)'],
	['the vocabulary', 'Relations(X) where is(X, relation)'],
	['and what each word means', 'Meanings(X, Y) where is(X, relation), =(definition(X), Y)'],
	['every market', 'Markets(X, A, D) where pool(X A D)'],
	['a column of the map', 'Populations(X, N) where function(population, input(X, 2020-07-01)) = N'],
	[
		'two of them, joined',
		'Both(X, People, Land) where function(population, input(X, 2020-07-01)) = People, function(land_area, input(X, 2023-07-01)) = Land',
	],
	['one country, every year', 'Spain(T, N) where function(population, input(spain, T)) = N'],
	['asked as it is not kept', 'Countries(X) Where is(X Country)'],
] as const

/** How long to wait before asking, so a question is asked once and not per key. */
const SETTLE = 350

/**
 * Asking.
 *
 * A question is a statement with holes in it. The head names the holes; what
 * follows `where` is what has to be true of them; and the answer is every way
 * of filling them that the database already agrees with. Beside it is how the
 * question was read and what each condition did, because a question that comes
 * back empty is worth as much as one that does not — if you can see why.
 */
export function AskPage() @{
	const [text, setText] = createSignal(examples[0][1])
	const [reading, setReading] = createSignal<Question | null>(null)
	const [answer, setAnswer] = createSignal<Answer | null>(null)
	const [trouble, setTrouble] = createSignal('')
	const [busy, setBusy] = createSignal(false)

	/* Only the last question asked is the one being answered. */
	let asked = 0
	let later: ReturnType<typeof setTimeout> | undefined

	async function run(said: string) {
		const mine = (asked += 1)

		setBusy(true)

		try {
			const question = ask(said)

			if (mine !== asked) return

			setReading(question)
			setTrouble('')

			const out = await answers(db, question)

			if (mine !== asked) return

			setAnswer(out)
		} catch (err) {
			if (mine !== asked) return

			setReading(null)
			setAnswer(null)
			setTrouble(err instanceof Error ? err.message : 'Could not read that')
		} finally {
			if (mine === asked) setBusy(false)
		}
	}

	// A block, not an arrow: an effect that returns something is read as having
	// handed back a way to clean itself up, and reactivity stops there.
	createEffect(text, said => {
		clearTimeout(later)

		later = setTimeout(() => void run(said), SETTLE)
	})

	/**
	 * What one answer looks like: a name as a word, a statement as itself.
	 *
	 * The role a hole stood in says how to read what came back, which is how a
	 * moment comes back as the day it is rather than as its milliseconds.
	 */
	function says(one: Entity, role: string | null): string {
		if (one.name === null) return toMathml(one.written, 'inline')

		const said = role === null ? one.name : shown([role], one.name)

		if (said !== one.name) return said

		return numeric(said) ? figure(Number(said)) : said
	}

	<>
		<main>
			<header>
				<a class='back' href='/'>← Home</a>

				<h1>Asking</h1>

				<p class='note'>
					A question is a statement with a hole in it.{' '}
					<code>Countries(X) where instance_of(X, country)</code> is the ordinary statement{' '}
					<code>instance_of(X, country)</code> with one place left open, and the answer is every way of
					filling it that something already said agrees with.
				</p>

				<p class='note quiet'>
					The head is a name for the answer and a list of the holes: a name written there is a hole
					wherever it appears below, and every other name is a thing. Conditions are separated by commas
					and join wherever they name the same hole. Inside a bracket a gap is a comma, so{' '}
					<code>is(X Country)</code> and <code>is(X, Country)</code> are one question. A head written as a
					bare name is a head of that name however it was labelled — what is kept is{' '}
					<code>instance_of(entity, class)(finland, country)</code>, and the roles say nothing the
					positions do not.
				</p>
			</header>

			<div class='ask'>
				<textarea
					class='question'
					spellcheck={false}
					rows={3}
					value={text()}
					onInput={event => setText(event.currentTarget.value)}
				/>

				<div class='examples'>
					@for (const one of examples) {
						<button
							class={text() === one[1] ? 'pill on' : 'pill'}
							onClick={() => setText(one[1])}
						>
							{one[0]}
						</button>
					}
				</div>
			</div>

			@if (trouble() !== '') {
				<p class='complaint'>{trouble()}</p>
			}

			<div class='work'>
				<section class='answer'>
					@if (answer() === null) {
						<p class='quiet'>{busy() ? 'Asking…' : 'Nothing asked yet.'}</p>
					}

					@if (answer() !== null) {
						<div class='found'>
							<span class='count'>
								{answer()!.rows.length === 0
									? 'nothing fits'
									: `${answer()!.rows.length}${answer()!.more ? '+' : ''} ${answer()!.rows.length === 1 ? 'answer' : 'answers'}`}
							</span>

							@if (answer()!.more) {
								<span class='quiet'>showing the first of them</span>
							}

							@if (busy()) {
								<span class='quiet'>asking again…</span>
							}
						</div>
					}

					@if (answer() !== null && answer()!.rows.length > 0) {
						<table class='rows'>
							<thead>
								<tr>
									@for (const hole of answer()!.holes) {
										<th>{hole}</th>
									}
								</tr>
							</thead>

							<tbody>
								@for (const row of answer()!.rows) {
									<tr>
										@for (const cell of row.map((one, at) => ({ one, at }))) {
											<td innerHTML={says(cell.one, answer()!.roles[cell.at] ?? null)} />
										}
									</tr>
								}
							</tbody>
						</table>
					}
				</section>

				<aside class='how'>
					<h2>How it was read</h2>

					@if (reading() === null) {
						<p class='quiet'>Nothing readable yet.</p>
					}

					@if (reading() !== null) {
						<div class='holes'>
							<span class='quiet'>holes</span>

							@for (const hole of reading()!.holes) {
								<code class='hole'>{hole}</code>
							}
						</div>
					}

					@if (reading() !== null) {
						<ol class='steps'>
							@for (const when of reading()!.when.map((one, at) => ({ one, at }))) {
								<li>
									<div class='maths' innerHTML={toMathml(when.one, 'inline')} />

									<code class='form'>{write(when.one)}</code>

									@if (answer() !== null && answer()!.steps[when.at] !== undefined) {
										<span
											class={answer()!.steps[when.at]!.kept === 0 ? 'tally none' : 'tally'}
										>
											looked at {answer()!.steps[when.at]!.looked}, kept{' '}
											{answer()!.steps[when.at]!.kept}
										</span>
									}
								</li>
							}
						</ol>
					}

					@if (answer() !== null && answer()!.missing.length > 0) {
						<p class='complaint small'>
							Nothing answers to {answer()!.missing.join(', ')} — so nothing can fit.
						</p>
					}
				</aside>
			</div>

			<p class='note'>
				<a href='/rows'>Rows →</a> <a href='/map'>The world →</a>
			</p>
		</main>

		<style>
			main {
				max-width: 1340px;
				margin: 36px auto;
				padding: 24px 28px 60px;
				font-family: system-ui, sans-serif;
				color: #222;
			}

			.back {
				color: #888;
				font-size: 13px;
				text-decoration: none;
			}

			.back:hover {
				color: #646cff;
			}

			h1 {
				margin: 14px 0 8px;
				font-size: 34px;
				letter-spacing: -0.02em;
			}

			h2 {
				margin: 0 0 10px;
				font-size: 13px;
				font-weight: 600;
				color: #888;
				text-transform: lowercase;
			}

			.note {
				color: #777;
				margin: 0 0 10px;
				max-width: 78ch;
				line-height: 1.65;
			}

			.note.quiet {
				color: #9a9aa5;
				font-size: 13px;
			}

			.note code,
			code.hole,
			code.form {
				padding: 1px 5px;
				border-radius: 6px;
				background: #f4f4f8;
				font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
				font-size: 12px;
				color: #555;
			}

			.ask {
				margin: 22px 0 10px;
			}

			.question {
				display: block;
				width: 100%;
				box-sizing: border-box;
				padding: 16px 18px;
				border: 1px solid #e4e4ee;
				border-radius: 14px;
				outline: none;
				resize: vertical;
				background: #fcfcfe;
				font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
				font-size: 15px;
				line-height: 1.6;
				color: #333;
			}

			.question:focus {
				border-color: #646cff;
				background: white;
			}

			.examples {
				display: flex;
				flex-wrap: wrap;
				gap: 7px;
				margin-top: 10px;
			}

			.pill {
				padding: 5px 11px;
				border: 1px solid #ececf2;
				border-radius: 8px;
				background: white;
				cursor: pointer;
				font: inherit;
				font-size: 12px;
				color: #666;
			}

			.pill:hover {
				border-color: #646cff;
				color: #646cff;
			}

			.pill.on {
				border-color: #646cff;
				background: #f0f1ff;
				color: #4249d8;
			}

			.complaint {
				color: #b33;
				font-size: 13px;
				margin: 10px 2px;
			}

			.complaint.small {
				font-size: 12px;
			}

			.quiet {
				color: #aaa;
				font-size: 12px;
			}

			/* The answer, and beside it how the question was read. */
			.work {
				display: grid;
				grid-template-columns: minmax(0, 1fr) 420px;
				align-items: start;
				gap: 28px;
				margin-top: 18px;
			}

			@media (max-width: 1080px) {
				.work {
					grid-template-columns: minmax(0, 1fr);
				}
			}

			.found {
				display: flex;
				align-items: baseline;
				gap: 10px;
				margin-bottom: 10px;
			}

			.count {
				font-size: 15px;
				font-weight: 600;
				color: #4249d8;
			}

			.rows {
				border-collapse: collapse;
				width: 100%;
				font-size: 13px;
			}

			.rows th {
				text-align: left;
				padding: 7px 10px;
				border-bottom: 1px solid #ececf2;
				font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
				font-size: 12px;
				font-weight: 600;
				color: #4249d8;

				/* A hole is a name and `X` is not `x`. */
				text-transform: none;
			}

			.rows td {
				padding: 7px 10px;
				border-bottom: 1px solid #f6f6f9;
				vertical-align: top;
			}

			.rows tr:hover td {
				background: #fafaff;
			}

			.how {
				border: 1px solid #eee;
				border-radius: 14px;
				padding: 16px 18px;
				background: #fcfcfe;
			}

			.holes {
				display: flex;
				align-items: center;
				flex-wrap: wrap;
				gap: 6px;
				margin-bottom: 14px;
			}

			code.hole {
				background: #f0f1ff;
				color: #4249d8;
			}

			.steps {
				margin: 0;
				padding-left: 18px;
				display: flex;
				flex-direction: column;
				gap: 14px;
			}

			.steps li {
				color: #bbb;
			}

			.maths {
				font-size: 15px;
				color: #222;
				margin-bottom: 4px;
				overflow-x: auto;
			}

			code.form {
				display: block;
				word-break: break-all;
				line-height: 1.5;
			}

			.tally {
				display: inline-block;
				margin-top: 5px;
				font-size: 11px;
				color: #aaa;
			}

			.tally.none {
				color: #b33;
			}
		</style>
	</>
}
