/**
 * Reading a number as a colour.
 *
 * Cividis, because a map that cannot be read by someone with colour vision
 * deficiency is a map that lies to them: it is built to look the same to
 * deuteranopic and to normal vision, and it is monotone in lightness, so the
 * order of two countries is legible even in grey. The polynomial is d3's.
 */
export function cividis(at: number): string {
	const t = Math.max(0, Math.min(1, at));
	const channel = (value: number) => Math.max(0, Math.min(255, Math.round(value)));

	return `rgb(${channel(
		-4.54 - t * (35.34 - t * (2381.73 - t * (6402.7 - t * (7024.72 - t * 2710.57)))),
	)}, ${channel(
		32.49 + t * (170.73 + t * (52.82 - t * (131.46 - t * (176.58 - t * 67.37)))),
	)}, ${channel(
		81.24 + t * (442.36 - t * (2482.43 - t * (6167.24 - t * (6614.94 - t * 2475.67)))),
	)})`;
}

/**
 * Reading a signed number as a colour, away from a middle.
 *
 * A change can be a fall as well as a rise, and a sequential ramp has no way
 * to say which: it only has more and less. So a reading that has a middle
 * needs two ramps meeting at it. Purple and orange, because they stay apart
 * under every kind of colour vision deficiency — the usual red and green do
 * not — and because both darken away from the middle, so the strength of a
 * change survives being printed in grey even when its direction does not.
 */
export function diverging(at: number): string {
	const t = Math.max(-1, Math.min(1, at));
	const [from, to] =
		t < 0
			? [
					[247, 247, 245],
					[84, 39, 136],
				]
			: [
					[247, 247, 245],
					[179, 88, 6],
				];
	const part = Math.abs(t);
	const channel = (index: number) =>
		Math.round(from[index]! + part * (to[index]! - from[index]!));

	return `rgb(${channel(0)}, ${channel(1)}, ${channel(2)})`;
}

export interface Scale {
	/** The ends it reads between. */
	low: number;
	high: number;

	/** Whether it reads ratios rather than differences. */
	log: boolean;

	/** Where a value falls, from nothing to everything. */
	at(value: number): number;

	/** What colour that is. */
	of(value: number): string;

	/** A handful of values to write on the key. */
	ticks(count?: number): number[];
}

/**
 * A scale over these values.
 *
 * Logarithmic where the biggest is many times the smallest, because a world of
 * countries is such a world: a linear reading of a population from two million
 * to a billion is one bright country and a hundred identical dark ones, which
 * is a picture of the arithmetic rather than of the world. Ratios are what a
 * reader of such a map actually compares, so ratios are what the colour shows.
 */
export function scale(
	values: number[],
	want?: "linear" | "log",
	within?: { low?: number; high?: number; about?: number },
): Scale {
	/* A reading with a middle is a reading of direction, and direction is only
	   legible if the two sides are measured alike: one step up has to be the
	   same colour as one step down. So the ends are made even about it. */
	const middle = Number.isFinite(within?.about) ? within!.about! : null;
	const real = values.filter(value => Number.isFinite(value));
	const seen = {
		low: real.length === 0 ? 0 : Math.min(...real),
		high: real.length === 0 ? 1 : Math.max(...real),
	};

	// The ends are the reader's to set. One country a thousand times bigger
	// than the rest takes the whole of a key that is stretched to reach it,
	// and then the map is a picture of that one country; saying where the
	// colours should end instead is how the rest of the world becomes visible.
	const asked = {
		low: Number.isFinite(within?.low) ? within!.low! : seen.low,
		high: Number.isFinite(within?.high) ? within!.high! : seen.high,
	};

	const half =
		middle === null
			? 0
			: Math.max(Math.abs(asked.low - middle), Math.abs(asked.high - middle)) || 1;

	const low = middle === null ? Math.min(asked.low, asked.high) : middle - half;
	const high = middle === null ? Math.max(asked.low, asked.high) : middle + half;
	const spread = low > 0 ? high / low : Infinity;
	const log =
		middle === null && (want === "log" || (want === undefined && low > 0 && spread > 20));

	const place = (value: number) => {
		if (!Number.isFinite(value)) return 0;
		if (high === low) return 0.5;

		// Anything past an end is that end: a value outside the key is still
		// shown, and shown as being out there.
		const held = Math.min(high, Math.max(low, value));

		return log
			? (Math.log(held) - Math.log(low)) / (Math.log(high) - Math.log(low))
			: (held - low) / (high - low);
	};

	return {
		low,
		high,
		log,
		at: place,
		of: value =>
			middle === null ? cividis(place(value)) : diverging(place(value) * 2 - 1),

		ticks(count = 5) {
			const out: number[] = [];

			for (let step = 0; step < count; step += 1) {
				const part = count === 1 ? 0 : step / (count - 1);

				out.push(
					log
						? Math.exp(Math.log(low) + part * (Math.log(high) - Math.log(low)))
						: low + part * (high - low),
				);
			}

			return out;
		},
	};
}
