import { getWallets } from '@wallet-standard/core'

export function discoverSolanaWallets(
	onUpdate: (wallets: readonly any[]) => void,
) {
	const registry = getWallets()

	const update = () => onUpdate(registry.get())

	const removeRegister = registry.on('register', update)
	const removeUnregister = registry.on('unregister', update)

	update()

	return () => {
		removeRegister()
		removeUnregister()
	}
}

export async function connectSolanaWallet(wallet: any) {
	const result = await wallet.features['standard:connect'].connect()

	return result.accounts
}