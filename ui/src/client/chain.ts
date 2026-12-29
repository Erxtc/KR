import { createPublicClient, createWalletClient, custom, http } from "viem";
import type { Address, Hash, PublicClient, WalletClient } from "viem";
import { anvil } from "viem/chains";

import { account } from "./account.ts";

/*
 * The chain, as two clients.
 *
 * Reading is nobody's business but the chain's, so it is read straight over
 * http and works with no wallet connected at all. Writing is the wallet's
 * business, so it goes through whatever the wallet announced.
 */

export const reader: PublicClient = createPublicClient({ chain: anvil, transport: http() });

export async function writer(): Promise<WalletClient> {
	const here = account();

	if (here === null) throw new Error("Connect a wallet first");

	const hand = createWalletClient({
		account: here.key as Address,
		chain: anvil,
		transport: custom(here.wallet.provider),
	});

	// A wallet writes wherever it happens to be pointed, and what is written
	// here only means anything on the chain the market is on — so the wallet
	// is asked to come here, and told where here is if it has never heard of
	// it. Reading never asks, because reading is the chain's own business.
	if ((await hand.getChainId()) !== anvil.id) {
		try {
			await hand.switchChain({ id: anvil.id });
		} catch {
			await hand.addChain({ chain: anvil });
			await hand.switchChain({ id: anvil.id });
		}
	}

	return hand;
}

/** Who is here, as an address. */
export function me(): Address | null {
	return (account()?.key ?? null) as Address | null;
}

/** Wait for what a write did, so the next read sees it. */
export async function done(hash: Hash): Promise<void> {
	await reader.waitForTransactionReceipt({ hash });
}

/** Whether anything is listening, which is the first thing to go wrong. */
export async function alive(): Promise<boolean> {
	try {
		await reader.getBlockNumber();

		return true;
	} catch {
		return false;
	}
}
