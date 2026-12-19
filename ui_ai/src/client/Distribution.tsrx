import { createMemo, createSignal } from 'solid-js'

interface Props {
	/** The stretch of the axis the belief lives on. */
	from: number
	to: number

	/**
	 * The belief now and before anyone moved it, sampled evenly — and, where
	 * a trade is being considered, where that trade would leave it.
	 */
	curve: { x: number; now: number; was: number; next?: number }[]

	/** Where values were actually stated, which is only a few places. */
	marks: { x: number; y: number }[]

	/** Where the level is pinned. */
	at: number

	/** Which point is being read off. */
	spot: number

	/** How the axis is written where it is labelled. */
	ticks: { x: number; label: string }[]

	/** How much of the belief lies at or before the point being read. */
	below: number

	/** How a place on the axis is written out, when it is not just a number. */
	label?: (x: number) => string

	/**
	 * The parts a pending trade is made of, drawn faintly under it.
	 *
	 * A plan over several places is one trade — the field bought is the sum of
	 * its parts — and these are the parts, each one the belief it would leave
	 * on its own. Seeing them is how a person checks that what they said about
	 * one year has not been paid for by what they said about another.
	 */
	shades?: { x: number; y: number }[][]

	/** Said when the belief is dragged to somewhere new. */
	onRaise: (x: number, to: number) => void

	/** Said when a point is picked out. */
	onPick: (x: number) => void
}

/** The drawing is pure geometry; every word on it is html over the top. */
const WIDE = 1000
const TALL = 220

/**
 * A belief over an axis, drawn and dragged.
 *
 * There are no bars because there are no bins: the market holds a density on
 * the axis, and what is drawn is that density. The pale curve is the shape the
 * stated numbers have; the solid one is what the market believes, and it is
 * the one you can move. Drag anywhere — between the stated points as readily
 * as on them — and the trade is a smooth hill bought around where you pulled.
 *
 * Height is relative level. A point drawn twice as high as another is a claim
 * that there will be twice as much there.
 */
export function Distribution(props: Props) @{
	const [dragging, setDragging] = createSignal(false)

	const span = () => Math.max(1e-9, props.to - props.from)

	/**
	 * Enough headroom that the tallest part is not against the ceiling.
	 *
	 * A density is per unit of the axis, so on an axis measured in trillions
	 * every height is a number like 2e-13. There is no such thing as a height
	 * too small to draw — only a height relative to the tallest one — so the
	 * ceiling is whatever the tallest is, and nothing may be said about scale
	 * before looking.
	 */
	const ceiling = createMemo(() => {
		const tallest = Math.max(
			...props.curve.map(point => Math.max(point.now, point.was, point.next ?? 0)),
			...(props.shades ?? []).flat().map(point => point.y),
		)

		return tallest > 0 ? tallest * 1.2 : 1
	})

	const across = (x: number) => ((x - props.from) / span()) * WIDE
	const up = (y: number) => TALL - (y / ceiling()) * TALL

	/** One curve as an outline, and the same closed along the floor. */
	function draw(of: (point: { now: number; was: number; next?: number }) => number) {
		const points = props.curve.map(
			point => `${across(point.x).toFixed(2)},${up(of(point)).toFixed(2)}`,
		)

		if (points.length === 0) return { line: '', area: '' }

		const first = across(props.curve[0]!.x).toFixed(2)
		const last = across(props.curve[props.curve.length - 1]!.x).toFixed(2)

		return {
			line: `M ${points.join(' L ')}`,
			area: `M ${first},${TALL} L ${points.join(' L ')} L ${last},${TALL} Z`,
		}
	}

	/** Any list of points as an outline, in the same frame as everything else. */
	const line = (points: { x: number; y: number }[]) =>
		`M ${points.map(point => `${across(point.x).toFixed(2)},${up(point.y).toFixed(2)}`).join(' L ')}`

	const now = createMemo(() => draw(point => point.now))
	const was = createMemo(() => draw(point => point.was))

	/** Where a trade that has not been made yet would leave the belief. */
	const pending = createMemo(() =>
		props.curve.some(point => point.next !== undefined)
			? draw(point => point.next ?? point.now)
			: null,
	)

	/** The knob sits on the curve at whichever point is being read. */
	const reading = createMemo(() => {
		const found = props.curve.reduce(
			(best, point) =>
				Math.abs(point.x - props.spot) < Math.abs(best.x - props.spot) ? point : best,
			props.curve[0] ?? { x: props.from, now: 0, was: 0 },
		)

		return { top: up(found.now), left: across(found.x) }
	})

	/** Where a pointer is, in the axis's own measure. */
	function where(event: PointerEvent & { currentTarget: SVGSVGElement }) {
		const box = event.currentTarget.getBoundingClientRect()
		const along = (event.clientX - box.left) / Math.max(1, box.width)
		const down = (event.clientY - box.top) / Math.max(1, box.height)

		return {
			x: props.from + Math.min(1, Math.max(0, along)) * span(),
			height: Math.max(0, 1 - down) * ceiling(),
		}
	}

	/** Moving across reads; moving across while held also moves the belief. */
	function move(event: PointerEvent & { currentTarget: SVGSVGElement }) {
		const found = where(event)

		props.onPick(found.x)

		if (dragging()) props.onRaise(found.x, found.height)
	}

	function take(event: PointerEvent & { currentTarget: SVGSVGElement }) {
		const found = where(event)

		// Keeping the pointer means the drag survives leaving the drawing. One
		// that was never really down cannot be kept, which is no reason to
		// refuse the rest.
		try {
			event.currentTarget.setPointerCapture(event.pointerId)
		} catch {
			/* nothing to keep */
		}

		setDragging(true)
		props.onPick(found.x)
		props.onRaise(found.x, found.height)
	}

	<>
		<div class='plot'>
			<svg
				viewBox={`0 0 ${WIDE} ${TALL}`}
				preserveAspectRatio='none'
				onPointerDown={take}
				onPointerMove={move}
				onPointerUp={() => setDragging(false)}
				onPointerCancel={() => setDragging(false)}
				onPointerLeave={() => setDragging(false)}
			>
				@for (const tick of props.ticks) {
					<line class='rule' x1={across(tick.x)} y1={0} x2={across(tick.x)} y2={TALL} />
				}

				<path class='priorarea' d={was().area} />
				<path class='priorline' d={was().line} />

				@for (const shade of props.shades ?? []) {
					<path class='shade' d={line(shade)} />
				}

				<path class='area' d={now().area} />
				<path class='line' d={now().line} />

				@if (pending() !== null) {
					<path class='pending' d={pending()!.line} />
				}

				<line class='pin' x1={across(props.at)} y1={0} x2={across(props.at)} y2={TALL} />

				<line
					class='here'
					x1={reading().left}
					y1={0}
					x2={reading().left}
					y2={TALL}
				/>

				@for (const mark of props.marks) {
					<circle class='point' cx={across(mark.x)} cy={up(mark.y)} r={2.5} />
				}

				<circle class='knob' cx={reading().left} cy={reading().top} r={6} />
			</svg>

			<div
				class='over'
				style={`left: ${Math.min(95, Math.max(5, ((props.spot - props.from) / span()) * 100)).toFixed(3)}%`}
			>
				<span class='before'>{(props.below * 100).toFixed(1)}% ≤</span>

				<span class='after'>≥ {((1 - props.below) * 100).toFixed(1)}%</span>

				<span class='where'>
					{props.label ? props.label(props.spot) : props.spot.toFixed(1)}
				</span>
			</div>
		</div>

		<div class='ticks'>
			@for (const tick of props.ticks) {
				<button
					class={Math.abs(tick.x - props.at) < 1e-9 ? 'tick pinned' : 'tick'}
					style={`left: ${((tick.x - props.from) / span() * 100).toFixed(3)}%`}
					onClick={() => props.onPick(tick.x)}
				>
					{tick.label}
				</button>
			}
		</div>

		<style>
			.plot {
				position: relative;
				border: 1px solid #eee;
				border-radius: 12px;
				background: linear-gradient(to top, #fbfbff, white);
				overflow: hidden;
			}

			/* The two halves the point divides the belief into, which is the
			   coherence of the thing made visible: they always add to one. */
			.over {
				position: absolute;
				top: 0;
				bottom: 0;
				pointer-events: none;
				font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
				font-size: 11px;
				font-weight: 600;
			}

			.before, .after, .where {
				position: absolute;
				white-space: nowrap;
			}

			.before {
				top: 8px;
				right: 7px;
				color: #333;
			}

			.after {
				top: 8px;
				left: 7px;
				color: #aaa;
			}

			.where {
				bottom: 6px;
				left: 0;
				transform: translateX(-50%);
				color: #646cff;
			}

			svg {
				display: block;
				width: 100%;
				height: 240px;
				cursor: crosshair;
				touch-action: none;
			}

			.rule {
				stroke: #f0f0f5;
				stroke-width: 1;
				vector-effect: non-scaling-stroke;
			}

			.priorarea {
				fill: #9aa0b5;
				opacity: 0.09;
			}

			.priorline {
				fill: none;
				stroke: #9aa0b5;
				stroke-width: 1.5;
				stroke-dasharray: 5 4;
				vector-effect: non-scaling-stroke;
			}

			.area {
				fill: #646cff;
				opacity: 0.12;
			}

			.line {
				fill: none;
				stroke: #646cff;
				stroke-width: 2.5;
				vector-effect: non-scaling-stroke;
				stroke-linejoin: round;
			}

			/* One part of a plan, on its own. */
			.shade {
				fill: none;
				stroke: #7a3cff;
				stroke-width: 1;
				opacity: 0.35;
				vector-effect: non-scaling-stroke;
			}

			/* A trade that has not been paid for yet: where it would land. */
			.pending {
				fill: none;
				stroke: #7a3cff;
				stroke-width: 2;
				stroke-dasharray: 6 4;
				vector-effect: non-scaling-stroke;
				stroke-linejoin: round;
			}

			.pin {
				stroke: #4249d8;
				stroke-width: 1.5;
				stroke-dasharray: 3 3;
				vector-effect: non-scaling-stroke;
			}

			.here {
				stroke: #c7cbe8;
				stroke-width: 1;
				vector-effect: non-scaling-stroke;
			}

			.point {
				fill: #8a90aa;
			}

			.knob {
				fill: white;
				stroke: #646cff;
				stroke-width: 2.5;
				vector-effect: non-scaling-stroke;
			}

			.ticks {
				position: relative;
				height: 18px;
				margin-top: 4px;
			}

			.tick {
				position: absolute;
				transform: translateX(-50%);
				border: 0;
				background: none;
				padding: 2px 4px;
				font: inherit;
				font-size: 10px;
				font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
				color: #bbb;
				cursor: pointer;
				white-space: nowrap;
			}

			.tick:hover {
				color: #646cff;
			}

			.tick.pinned {
				color: #4249d8;
				font-weight: 700;
			}
		</style>
	</>
}
