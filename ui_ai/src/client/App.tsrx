import { AskPage } from './ask.tsrx'
import { Button } from './button.tsrx'
import { ExplorePage } from './create.tsrx'
import { FunctionPage } from './function.tsrx'
import { MapPage } from './map.tsrx'
import { MarketsPage } from './markets.tsrx'
import { MathPage } from './math.tsrx'
import { RowsPage } from './rows.tsrx'

export function App() @{
	const title = 'Knowledge Router'
	const isExplorePage = window.location.pathname === '/explore'
	const isMathPage = window.location.pathname === '/math'
	const isRowsPage = window.location.pathname === '/rows'
	const isFunctionPage = window.location.pathname === '/function'
	const isMapPage = window.location.pathname === '/map'
	const isMarketsPage = window.location.pathname === '/markets'
	const isAskPage = window.location.pathname === '/ask'

	<>
		{isExplorePage ? (
			<ExplorePage />
		) : isMathPage ? (
			<MathPage />
		) : isRowsPage ? (
			<RowsPage />
		) : isFunctionPage ? (
			<FunctionPage />
		) : isMapPage ? (
			<MapPage />
		) : isMarketsPage ? (
			<MarketsPage />
		) : isAskPage ? (
			<AskPage />
		) : (
			<main class='container'>
				<h1>{title}</h1>
				<p>Knowledge Router</p>

				<Button label='Create' onClick={() => console.log('Button clicked!')} />

				<a href='/explore' class='link'>
					Explore →
				</a>

				<a href='/math' class='link'>
					Math →
				</a>

				<a href='/ask' class='link'>
					Asking →
				</a>

				<a href='/rows' class='link'>
					Rows →
				</a>

				<a href='/function' class='link'>
					Functions →
				</a>

				<a href='/map' class='link'>
					The world →
				</a>

				<a href='/markets' class='link'>
					Markets →
				</a>
			</main>
		)}

		<style>
			.container {
				max-width: 720px;
				margin: 80px auto;
				padding: 24px;
				font-family: system-ui, sans-serif;
			}

			h1 {
				color: #646cff;
			}

			.link {
				display: block;
				margin-top: 24px;
			}
		</style>
	</>
}
