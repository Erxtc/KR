/*
 * What the browser needs to talk to a chain, written out of the forge build.
 *
 * The contracts are built next door by forge, so nothing here compiles
 * anything: it copies the one thing a browser cannot work out for itself —
 * what the code is and what it answers to — and, if a chain is listening,
 * puts the cash to settle in on it. Run it again whenever either changes.
 */

import { createPublicClient, createWalletClient, http, parseEther } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { anvil } from "viem/chains";

const OUT = new URL("../../contracts/out/", import.meta.url);
const MADE = new URL("../src/shared/chain/built.ts", import.meta.url);

/** The first account anvil hands out, which is the one that pays for this. */
const DEPLOYER = privateKeyToAccount(
	"0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
);

/** Everyone anvil hands out, so there is money to trade with from any of them. */
const EVERYONE = [
	"0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
	"0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
	"0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
	"0x90F79bf6EB2c4f870365E785982E1f101E93b906",
	"0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65",
] as const;

async function built(name: string) {
	const artefact = await Bun.file(new URL(`${name}.sol/${name}.json`, OUT)).json();

	return { abi: artefact.abi, bytecode: artefact.bytecode.object as `0x${string}` };
}

const scalar = await built("Scalar");
const cash = await built("Cash");

const reader = createPublicClient({ chain: anvil, transport: http() });
const writer = createWalletClient({ account: DEPLOYER, chain: anvil, transport: http() });

/** The cash to settle in, put on the chain if there is one to put it on. */
async function money(): Promise<string | null> {
	try {
		await reader.getBlockNumber();
	} catch {
		console.log("No chain at", anvil.rpcUrls.default.http[0], "— cash not deployed.");

		return null;
	}

	const hash = await writer.deployContract({ abi: cash.abi, bytecode: cash.bytecode });
	const { contractAddress } = await reader.waitForTransactionReceipt({ hash });

	if (!contractAddress) throw new Error("Cash went nowhere");

	for (const who of EVERYONE) {
		await writer.writeContract({
			address: contractAddress,
			abi: cash.abi,
			functionName: "mint",
			args: [who, parseEther("1000000")],
		});
	}

	console.log("Cash at", contractAddress, "— a million each to", EVERYONE.length, "accounts.");

	return contractAddress;
}

const where = await money();

const file = `/*
 * Written by scripts/chain.ts out of the forge build. Do not edit: run
 * \`bun run scripts/chain.ts\` again instead.
 */

export const SCALAR = ${JSON.stringify({ abi: scalar.abi }, null, "\t").replace(/\n/g, "\n")} as const;

export const SCALAR_CODE = "${scalar.bytecode}" as const;

export const CASH = ${JSON.stringify({ abi: cash.abi }, null, "\t")} as const;

export const CASH_CODE = "${cash.bytecode}" as const;

/** Where the cash to settle in was put, or nothing if no chain was listening. */
export const CASH_AT = ${where === null ? "null" : `"${where}"`} as const;
`;

await Bun.write(MADE, file);

console.log("Wrote", MADE.pathname);
