import { Connect } from './Connect.tsrx'
import { Create } from './create.tsrx'

export function App() @{
	const title = 'Knowledge Router'
	const isCreatePage = window.location.pathname === '/create'

	<>
		<div class='fixed right-4 top-4 z-30'>
			<Connect />
		</div>

		@if (isCreatePage) {
			<Create />
		} @else {
			<main class='mx-auto my-20 max-w-[720px] p-6 font-sans'>
				<h1 class='text-3xl font-bold text-[#646cff]'>{title}</h1>

				<p>Knowledge Router</p>

				<a href='/create' class='mt-6 block text-[#646cff] hover:underline'>
					Create →
				</a>
			</main>
		}
	</>
}
