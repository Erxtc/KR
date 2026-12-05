interface ButtonProps {
	label: string
	onClick: () => void
}

export function Button({ label, onClick }: ButtonProps) @{
	<>
		<button class='btn' onClick={onClick}>
			{label}
		</button>

		<style>
			.btn {
				padding: 0.5rem 1rem;
				border-radius: 0.5rem;
				cursor: pointer;
			}
		</style>
	</>
}
