import { createSignal } from "solid-js";

/**
 * Who is here.
 *
 * A wallet is one thing to us: a key, and a way to get that key to sign a
 * piece of text. Nothing here knows about chains, balances or tokens, because
 * nothing here needs to — a signature says a key said something, and that is
 * the whole of what an account is for.
 *
 * Wallets announce themselves (EIP-6963) and answer requests (EIP-1193), both
 * of which are just the browser talking to itself, so this needs no library.
 */
interface Provider {
	request(call: { method: string; params?: unknown[] }): Promise<unknown>;
	on?(event: string, listen: (...args: never[]) => void): void;
	removeListener?(event: string, listen: (...args: never[]) => void): void;
}

export interface Wallet {
	/** Reverse domain name — the one id a wallet keeps between visits. */
	id: string;
	name: string;
	icon: string;
	provider: Provider;
}

export interface Account {
	/** The address, which is the name this key goes by. */
	key: string;
	wallet: Wallet;
}

const [wallets, setWallets] = createSignal<Wallet[]>([]);
const [account, setAccount] = createSignal<Account | null>(null);

export { account, wallets };

/** The one wallet to go back to, remembered between visits. */
const REMEMBERED = "kr.wallet";

const known = new Map<string, Wallet>();

function announced(event: Event) {
	const detail = (event as CustomEvent<{ info?: Wallet; provider?: Provider }>).detail;
	const info = detail?.info as unknown as { rdns?: string; name?: string; icon?: string };

	if (!info?.rdns || !detail?.provider) return;

	const wallet: Wallet = {
		id: info.rdns,
		name: info.name ?? info.rdns,
		icon: info.icon ?? "",
		provider: detail.provider,
	};

	known.set(wallet.id, wallet);
	setWallets([...known.values()]);

	// The one that was here last time comes back without asking again.
	if (wallet.id === localStorage.getItem(REMEMBERED) && account() === null) {
		void resume(wallet);
	}
}

if (typeof window !== "undefined") {
	window.addEventListener("eip6963:announceProvider", announced);
	window.dispatchEvent(new Event("eip6963:requestProvider"));
}

/** Whatever this wallet already allows, without putting a question to anyone. */
async function resume(wallet: Wallet): Promise<void> {
	try {
		await arrive(wallet, (await wallet.provider.request({ method: "eth_accounts" })) as string[]);
	} catch {
		// A wallet that will not say is simply not connected.
	}
}

function arrive(wallet: Wallet, keys: string[]): void {
	const key = keys[0];

	if (key === undefined) {
		forget();

		return;
	}

	setAccount({ key, wallet });
	localStorage.setItem(REMEMBERED, wallet.id);

	// Switching accounts in the wallet switches who is here.
	wallet.provider.on?.("accountsChanged", ((changed: string[]) =>
		arrive(wallet, changed)) as never);
}

function forget(): void {
	setAccount(null);
	localStorage.removeItem(REMEMBERED);
}

/** Ask to be let in. The wallet decides; we only hear the answer. */
export async function connect(wallet: Wallet): Promise<void> {
	arrive(wallet, (await wallet.provider.request({ method: "eth_requestAccounts" })) as string[]);
}

/** Forget who is here. A wallet cannot be made to forget us, only we it. */
export function disconnect(): void {
	forget();
}

/** Text as the bytes a wallet signs. */
function hex(text: string): string {
	return `0x${[...new TextEncoder().encode(text)]
		.map(byte => byte.toString(16).padStart(2, "0"))
		.join("")}`;
}

/** This key, saying this. Throws if nobody is here or the wallet refuses. */
export async function sign(text: string): Promise<string> {
	const here = account();

	if (here === null) throw new Error("No account to sign with");

	return (await here.wallet.provider.request({
		method: "personal_sign",
		params: [hex(text), here.key],
	})) as string;
}

/** A key, short enough to read. */
export function shortly(key: string): string {
	return key.length <= 12 ? key : `${key.slice(0, 6)}…${key.slice(-4)}`;
}
