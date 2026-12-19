import { createSignal } from 'solid-js'

import { Compose } from './Compose.tsrx'
import { Stored } from './Stored.tsrx'

import { GLYPHS, maths } from '../shared/db'
import type { Written } from '../shared/db'

const examples = [
	[
		'a chance',
		'P(adult_social_economic_percentile(X) > 0.8 | X ~ Population(birth_region(spain)), birth_social_economic_percentile(X) < 0.2, ℱ)',
	],
	['the best plan', 'Plan* = argmax_{p ∈ Plans} 𝔼[Utility(Outcome(p)) | Case]'],
	['the best country to be born in', 'argmin_{c ∈ countries} 𝔼[born_poor_stays_poor(region(c)) | ℱ]'],
	['when it peaks', 'argmax_{t ∈ [2020, 2050]} population(region(nigeria), t)'],
	['a market on a number', 'gdp(france, 2030) ~ pool([0, 5T], 10000)'],
	['a market on when', 'argmax_{t ∈ [2020, 2050]} population(region(nigeria), t) ~ pool([2020, 2050], 5000)'],
	['a market on a trajectory', 'population(region(nigeria), t) ~ pool([2020, 2050], 2000)'],
	[
		'one of them, never two',
		'wins(spain, euro-2028) ~ pool([0, 1], 2500) ⊔ wins(france, euro-2028) ~ pool([0, 1], 2500) ⊔ wins(italy, euro-2028) ~ pool([0, 1], 2500)',
	],
	['a sum over years', '∑_{t = 2020}^{2050} population(region(spain), t)'],
	['a measurement', 'population(region(spain), unix_ms(1893456000000)) = 49000000'],
] as const

export function MathPage() @{
	const [read, setRead] = createSignal<Written | null>(null)

	<>
		<main>
			<header>
				<a class='back' href='/'>← Home</a>

				<h1>Math</h1>

				<p class='note'>
					Write it the way it is written on paper. An operator moved in front of the things it stands over is
					the same statement — and that form is what its identity is taken over, so what you type and what is
					kept are one thing, shown beside each other here.
				</p>

				<p class='note quiet'>
					A name is a word: <code>birth_region</code>, <code>X</code>, <code>euro-2028</code>. A bar inside
					brackets is what the rest is given, and a comma after it is one more thing given.{' '}
					<code>1.4T</code>, <code>1.4e12</code> and <code>1400000000000</code> are the same number, and are
					kept as the number.
				</p>

				<p class='note quiet'>
					A market is a distribution, so it is written as one: <code>X ~ pool([a, b], d)</code> says X is
					drawn from a pool priced over the provider's stretch <code>[a, b]</code> at their depth{' '}
					<code>d</code>. Saying it here opens it. <code>⊔</code> between markets says they are alternatives
					— at most one of them happens — which binds nobody but tells a trader where the other side is.
				</p>
			</header>

			<div class='work'>
				<Compose
					text={examples[0][1]}
					examples={examples}
					read={maths}
					palette={GLYPHS}
					table={false}
					onReading={setRead}
				/>

				<Stored written={read()} />
			</div>

			<p class='note'>
				<a href='/rows'>Rows →</a>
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

			.note code {
				padding: 1px 5px;
				border-radius: 6px;
				background: #f4f4f8;
				font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
				font-size: 12px;
				color: #555;
			}

			/* What you write, and what that is — side by side. */
			.work {
				display: grid;
				grid-template-columns: minmax(0, 1fr) 430px;
				align-items: start;
				gap: 28px;
				margin-top: 22px;
			}

			@media (max-width: 1080px) {
				.work {
					grid-template-columns: minmax(0, 1fr);
				}
			}
		</style>
	</>
}
