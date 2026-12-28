import { createSignal } from 'solid-js'

import { account, connect, disconnect, shortly, wallets } from './account.ts'
import type { Wallet } from './account.ts'

/**
 * Who is here, and the way in. One key at a time: a statement is said by a
 * key, so the only thing there is to pick is which one.
 */
export function Connect() @{
	const [open, setOpen] = createSignal(false)
	const [error, setError] = createSignal<string | null>(null)

	async function enter(wallet: Wallet) {
		setError(null)
		setOpen(false)

		try {
			await connect(wallet)
		} catch (err) {
			setError(err instanceof Error ? err.message : 'The wallet said no')
		}
	}

	/** One wallet needs no choosing. */
	function ask() {
		const only = wallets()

		if (only.length === 1 && account() === null) return void enter(only[0]!)

		setOpen(!open())
	}

	<div class='relative font-sans text-sm'>
		@if (account()) {
			<button
				class='flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 transition hover:border-[#646cff]'
				title={account()!.key}
				onClick={ask}>
				@if (account()!.wallet.icon !== '') {
					<img src={account()!.wallet.icon} alt='' class='h-4 w-4 rounded' />
				}

				<span class='font-mono text-emerald-600'>{shortly(account()!.key)}</span>
			</button>
		} @else {
			<button
				class='rounded-lg bg-[#646cff] px-4 py-2 font-semibold text-white shadow-sm transition hover:bg-[#535bf2] active:scale-[0.98]'
				onClick={ask}>
				Connect wallet
			</button>
		}

		@if (open()) {
			<div class='absolute right-0 z-30 mt-2 flex min-w-56 flex-col gap-2 rounded-xl border border-slate-100 bg-white p-2 shadow-lg'>
				@if (account()) {
					<div class='flex flex-col gap-2'>
					<code class='break-all p-1 font-mono text-[11px] text-slate-400'>{account()!.key}</code>

					<button
						class='rounded-lg border border-slate-200 px-3 py-2 text-left transition hover:border-[#646cff]'
						onClick={() => {
							disconnect()
							setOpen(false)
						}}>
						Disconnect
					</button>
					</div>
				} @else {
					<div class='flex flex-col gap-2'>
					@for (const wallet of wallets()) {
						<button
							class='flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-left transition hover:border-[#646cff]'
							onClick={() => void enter(wallet)}>
							@if (wallet.icon !== '') {
								<img src={wallet.icon} alt='' class='h-4 w-4 rounded' />
							}

							{wallet.name}
						</button>
					}

					@if (wallets().length === 0) {
						<p class='p-1 text-slate-400'>No wallet announced itself to this page.</p>
					}
					</div>
				}
			</div>
		}

		@if (error()) {
			<p class='absolute right-0 mt-2 whitespace-nowrap text-xs text-red-600'>{error()}</p>
		}
	</div>
}
