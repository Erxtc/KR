import { Button } from './button.tsrx'
import { MathPage } from './create.tsrx'

export function App() @{
	const title = 'Knowledge Router'
	const isMathPage = window.location.pathname === '/math'
	const isCreatePage = window.location.pathname === '/create'

	<>
		{isMathPage ? (
			<MathPage />
		) : isCreatePage ? (
			// <CreatePage />
			<></>
		) : (
			<main class='container'>
				<h1>{title}</h1>
				<p>Knowledge Router</p>

				<Button label='Create' onClick={() => console.log('Button clicked!')} />

				<a href='/math' class='link'>
					View entities →
				</a>

				<a href='/math' class='link'>
					Create →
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
