import { createSignal } from "solid-js";

interface Provider {
	request(call: { method: string; params?: unknown[] }): Promise<unknown>;
	on?(event: string, listen: (...args: never[]) => void): void;
	removeListener?(event: string, listen: (...args: never[]) => void): void;
}

export interface Wallet {
	id: string;
	name: string;
	icon: string;
	provider: Provider;
}

export interface Account {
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

	if (wallet.id === localStorage.getItem(REMEMBERED) && account() === null) {
		void resume(wallet);
	}
}

if (typeof window !== "undefined") {
	window.addEventListener("eip6963:announceProvider", announced);
	window.dispatchEvent(new Event("eip6963:requestProvider"));
}

async function resume(wallet: Wallet): Promise<void> {
	try {
		arrive(wallet, (await wallet.provider.request({ method: "eth_accounts" })) as string[]);
	} catch {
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

	wallet.provider.on?.("accountsChanged", ((changed: string[]) =>
		arrive(wallet, changed)) as never);
}

function forget(): void {
	setAccount(null);
	localStorage.removeItem(REMEMBERED);
}

export async function connect(wallet: Wallet): Promise<void> {
	arrive(wallet, (await wallet.provider.request({ method: "eth_requestAccounts" })) as string[]);
}

export function disconnect(): void {
	forget();
}

function hex(text: string): string {
	return `0x${[...new TextEncoder().encode(text)]
		.map(byte => byte.toString(16).padStart(2, "0"))
		.join("")}`;
}

export async function sign(text: string): Promise<string> {
	const here = account();

	if (here === null) throw new Error("No account to sign with");

	return (await here.wallet.provider.request({
		method: "personal_sign",
		params: [hex(text), here.key],
	})) as string;
}

export function shortly(key: string): string {
	return key.length <= 12 ? key : `${key.slice(0, 6)}…${key.slice(-4)}`;
}
