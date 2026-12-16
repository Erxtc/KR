import { Button } from './button.tsrx'
import { ExplorePage } from './create.tsrx'
import { MathPage } from './math.tsrx'

export function App() @{
	const title = 'Knowledge Router'
	const isExplorePage = window.location.pathname === '/explore'
	const isMathPage = window.location.pathname === '/math'

	<>
		{isExplorePage ? (
			<ExplorePage />
		) : isMathPage ? (
			<MathPage />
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
