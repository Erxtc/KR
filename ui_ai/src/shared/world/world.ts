import topology from "./countries-110m.json";

/**
 * The world, as shapes that can be drawn.
 *
 * The topology is Natural Earth at 1:110m, carried as one file so nothing has
 * to be fetched to draw a map. It is quantised and delta-encoded — the arcs
 * are shared between neighbours, which is why a border is drawn once and two
 * countries both use it — so it is decoded here, once, into absolute degrees.
 *
 * Countries are keyed by ISO 3166-1 numeric, the only name on them that is
 * not a matter of opinion.
 */

interface Transform {
	scale: [number, number];
	translate: [number, number];
}

interface Geometry {
	type: string;
	id?: string;
	arcs: unknown;
	properties?: { name?: string };
}

const atlas = topology as unknown as {
	transform: Transform;
	arcs: number[][][];
	objects: { countries: { geometries: Geometry[] } };
};

/** The arcs, each as absolute degrees rather than steps from the last point. */
const arcs: [number, number][][] = atlas.arcs.map(arc => {
	let x = 0;
	let y = 0;

	return arc.map(([dx, dy]) => {
		x += dx ?? 0;
		y += dy ?? 0;

		return [
			x * atlas.transform.scale[0] + atlas.transform.translate[0],
			y * atlas.transform.scale[1] + atlas.transform.translate[1],
		] as [number, number];
	});
});

/**
 * A ring is a run of arcs; a negative index is an arc walked backwards.
 *
 * A country that reaches past the dateline comes back on the other side of
 * the picture, and the step between those two points is the whole width of
 * the world. Drawn as written, Russia and Fiji each paint a band straight
 * across the map. So a ring is cut wherever it jumps further than half the
 * world, and each piece is drawn on its own: the only honest way to put a
 * sphere on a rectangle is to let it come apart at the edge.
 */
function rings(indexes: number[]): [number, number][][] {
	const whole: [number, number][] = [];

	for (const index of indexes) {
		const arc = index < 0 ? [...arcs[~index]!].reverse() : arcs[index]!;

		// The arcs meet end to end, so the shared point is not repeated.
		whole.push(...(whole.length === 0 ? arc : arc.slice(1)));
	}

	const out: [number, number][][] = [];
	let run: [number, number][] = [];

	for (const [at, point] of whole.entries()) {
		const last = whole[at - 1];

		if (last !== undefined && Math.abs(point[0] - last[0]) > 180) {
			// Walk the step the short way round, find the latitude it crosses
			// the dateline at, and end one piece there while the next begins
			// at the same latitude on the far edge. Cut without this, the
			// fill closes each piece across open water.
			const east = last[0] < point[0];
			const far = point[0] + (east ? -360 : 360);
			const part = (((east ? -180 : 180) - last[0]) / (far - last[0])) || 0;
			const lat = last[1] + part * (point[1] - last[1]);

			run.push([east ? -180 : 180, lat]);
			out.push(run);
			run = [[east ? 180 : -180, lat]];
		}

		run.push(point);
	}

	out.push(run);

	// A ring is closed, so the piece that runs off the end and the piece that
	// started at the beginning are the same piece, met at the ring's own
	// starting point. Left apart, each of them closes across the country.
	const first = whole[0]!;
	const last = whole[whole.length - 1]!;

	if (out.length > 1 && first[0] === last[0] && first[1] === last[1]) {
		out[0] = [...out[out.length - 1]!, ...out[0]!.slice(1)];
		out.pop();
	}

	return out.filter(piece => piece.length > 2);
}

/**
 * Natural Earth: neither angles nor areas are kept, which is the compromise an
 * atlas makes so that no part of the world looks absurd. The polynomial is
 * Šavrič's, as d3 states it.
 */
function project(lon: number, lat: number): [number, number] {
	const phi = (lat * Math.PI) / 180;
	const lambda = (lon * Math.PI) / 180;
	const phi2 = phi * phi;
	const phi4 = phi2 * phi2;

	return [
		lambda *
			(0.8707 -
				0.131979 * phi2 +
				phi4 * (-0.013791 + phi4 * (0.003971 * phi2 - 0.001529 * phi4))),
		phi *
			(1.007226 +
				phi2 * (0.015085 + phi4 * (-0.044475 + 0.028874 * phi2 - 0.005916 * phi4))),
	];
}

/**
 * Nothing is ever said of the ice, and letting it set the frame would halve
 * the size of everywhere that anybody lives.
 */
const ICE = new Set([10, 260]);

export interface Shape {
	/** ISO 3166-1 numeric: what the topology keys a country by. */
	iso: number;

	/** What the atlas calls it, which is not what we call it. */
	name: string;

	/** Its rings, in degrees, before anything is fitted. */
	rings: [number, number][][];
}

const shapes: Shape[] = [];

for (const geometry of atlas.objects.countries.geometries) {
	const iso = Number(geometry.id);

	if (!Number.isFinite(iso) || ICE.has(iso)) continue;

	const parts =
		geometry.type === "Polygon"
			? (geometry.arcs as number[][]).flatMap(rings)
			: (geometry.arcs as number[][][]).flatMap(part => part.flatMap(rings));

	shapes.push({ iso, name: geometry.properties?.name ?? String(iso), rings: parts });
}

/**
 * Where a country's number goes, and how much room there is for it.
 *
 * The middle of the whole country is no good: France would write its number
 * in the Atlantic and the United States in Canada, because a country is its
 * islands as well as its mainland. So the number goes in the middle of the
 * biggest piece, found by area, and the size of that piece comes back with it
 * — a reader can then be told how much will fit, which is the difference
 * between a map with numbers on it and a map with numbers over it.
 */
function middle(rings: [number, number][][]) {
	let best: [number, number][] = [];
	let most = -1;

	for (const ring of rings) {
		let twice = 0;

		for (let at = 0; at < ring.length; at += 1) {
			const [x, y] = ring[at]!;
			const [nx, ny] = ring[(at + 1) % ring.length]!;

			twice += x * ny - nx * y;
		}

		if (Math.abs(twice) > most) {
			most = Math.abs(twice);
			best = ring;
		}
	}

	const xs = best.map(point => point[0]);
	const ys = best.map(point => point[1]);
	const box = {
		wide: Math.max(...xs) - Math.min(...xs),
		tall: Math.max(...ys) - Math.min(...ys),
	};

	// A centroid needs area; a piece cut at the dateline may have none worth
	// dividing by, and then the plain average of its points is as good.
	if (most < 1e-12) {
		return {
			x: xs.reduce((sum, value) => sum + value, 0) / (xs.length || 1),
			y: ys.reduce((sum, value) => sum + value, 0) / (ys.length || 1),
			...box,
		};
	}

	let cx = 0;
	let cy = 0;
	let twice = 0;

	for (let at = 0; at < best.length; at += 1) {
		const [x, y] = best[at]!;
		const [nx, ny] = best[(at + 1) % best.length]!;
		const cross = x * ny - nx * y;

		twice += cross;
		cx += (x + nx) * cross;
		cy += (y + ny) * cross;
	}

	return { x: cx / (3 * twice), y: cy / (3 * twice), ...box };
}

/** How wide the drawing is in its own measure; the height follows the world. */
const WIDE = 1000;

const projected = shapes.map(shape => ({
	...shape,
	rings: shape.rings.map(points => points.map(([lon, lat]) => project(lon, lat))),
}));

const every = projected.flatMap(shape => shape.rings.flat());
const left = Math.min(...every.map(point => point[0]));
const right = Math.max(...every.map(point => point[0]));
const bottom = Math.min(...every.map(point => point[1]));
const top = Math.max(...every.map(point => point[1]));
const across = WIDE / (right - left);

export const VIEW = { width: WIDE, height: (top - bottom) * across };

/** One `d` per country, fitted to the drawing, keyed by ISO numeric. */
export const WORLD: {
	iso: number;
	name: string;
	d: string;
	at: { x: number; y: number; wide: number; tall: number };
}[] = projected.map(shape => {
	const place = middle(shape.rings);

	return {
		iso: shape.iso,
		name: shape.name,

		at: {
			x: (place.x - left) * across,
			y: (top - place.y) * across,
			wide: place.wide * across,
			tall: place.tall * across,
		},

		d: shape.rings
			.map(points => {
				const first = points[0]!;
				const last = points[points.length - 1]!;

				// A ring comes closed. A piece of one that was cut at the
				// dateline does not, and closing it anyway draws a line across
				// the country from one edge of the world to the other.
				const closed = first[0] === last[0] && first[1] === last[1];

				return `M${points
					.map(
						([x, y]) =>
							`${((x - left) * across).toFixed(1)},${((top - y) * across).toFixed(1)}`,
					)
					.join("L")}${closed ? "Z" : ""}`;
			})
			.join(""),
	};
});

