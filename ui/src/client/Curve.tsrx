import { createMemo } from 'solid-js'

import { KNOTS, WAD, valueAt } from '../shared/market/shape.ts'
import type { Axis, Shape } from '../shared/market/shape.ts'
import { parts } from '../shared/market/shape.ts'

/** Something already true about the market, drawn behind the shape. */
export interface Layer {
	/** A height a knot, from nothing to one. Everything shown shares one scale. */
	heights: number[]
	tone: string
	/** Drawn as a line rather than filled, for what would be rather than what is. */
	dashed?: boolean
}

interface Props {
	shape: Shape
	onShape: (shape: Shape) => void
	axis: Axis
	behind?: Layer[]
	/** The colour the shape is drawn in, since buying and backing differ. */
	tone?: string
}

const WIDE = 640
const TALL = 150

/** Where a knot sits across the picture. */
function across(knot: number): number {
	return (knot / (KNOTS - 1)) * WIDE
}

/** A run of heights as a filled shape standing on the floor. */
function area(heights: number[], from: number): string {
	if (heights.length === 0) return ''

	const steps = heights.map((high, at) => `L ${across(from + at).toFixed(1)} ${(TALL - high * TALL).toFixed(1)}`)

	return `M ${across(from).toFixed(1)} ${TALL} ${steps.join(' ')} L ${across(from + heights.length - 1).toFixed(1)} ${TALL} Z`
}

/**
 * A shape drawn over the axis of a market.
 *
 * Three handles say the whole of it — where it starts, where it is tallest,
 * where it ends — so leaning it left or right is dragging the peak, and there
 * is no fourth number to explain.
 */
export function Curve(props: Props) @{
	let picture!: SVGSVGElement

	const tone = () => props.tone ?? '#646cff'

	const drawn = createMemo(() => {
		const { from, part } = parts(props.shape)

		return { from, heights: part.map(one => Number(one) / Number(WAD)) }
	})

	/** The knot under the pointer, which is where a handle is being put. */
	function knotAt(x: number): number {
		const box = picture.getBoundingClientRect()
		const part = (x - box.left) / box.width

		return Math.min(KNOTS - 1, Math.max(0, Math.round(part * (KNOTS - 1))))
	}

	/** Keep the three in order, whichever one is being moved. */
	function put(which: 'from' | 'peak' | 'to', knot: number) {
		const { from, peak, to } = props.shape
		const next = { ...props.shape, [which]: knot }

		if (which === 'from') {
			next.peak = Math.max(knot, peak)
			next.to = Math.max(knot, to)
		} else if (which === 'to') {
			next.peak = Math.min(knot, peak)
			next.from = Math.min(knot, from)
		} else {
			next.from = Math.min(knot, from)
			next.to = Math.max(knot, to)
		}

		props.onShape(next)
	}

	function grab(which: 'from' | 'peak' | 'to') {
		return (event: PointerEvent) => {
			event.preventDefault()

			const move = (moved: PointerEvent) => put(which, knotAt(moved.clientX))
			const drop = () => {
				window.removeEventListener('pointermove', move)
				window.removeEventListener('pointerup', drop)
			}

			window.addEventListener('pointermove', move)
			window.addEventListener('pointerup', drop)
		}
	}

	const reads = (knot: number) => {
		const at = valueAt(props.axis, knot)

		return Math.abs(at) >= 1000 ? at.toPrecision(6) : at.toPrecision(4)
	}

	<div class='select-none'>
		<svg ref={picture} viewBox={`0 0 ${WIDE} ${TALL + 26}`} class='w-full touch-none'>
			@for (const layer of props.behind ?? []) {
				@if (layer.dashed) {
					<path
						d={area(layer.heights, 0)}
						fill='none'
						stroke={layer.tone}
						stroke-width='1.5'
						stroke-dasharray='5 4'
					/>
				} @else {
					<path d={area(layer.heights, 0)} fill={layer.tone} opacity='0.12' stroke={layer.tone} stroke-width='1' />
				}
			}

			<path d={area(drawn().heights, drawn().from)} fill={tone()} opacity='0.22' />
			<path d={area(drawn().heights, drawn().from)} fill='none' stroke={tone()} stroke-width='2' />

			<line x1='0' y1={TALL} x2={WIDE} y2={TALL} stroke='#e2e8f0' stroke-width='1' />

			@for (const which of ['from', 'peak', 'to'] as const) {
				<g class='cursor-ew-resize' onPointerDown={grab(which)}>
					<line
						x1={across(props.shape[which])}
						y1={which === 'peak' ? 0 : TALL - 18}
						x2={across(props.shape[which])}
						y2={TALL}
						stroke={tone()}
						stroke-width={which === 'peak' ? 1.5 : 1}
						stroke-dasharray={which === 'peak' ? '4 3' : ''}
					/>

					<circle cx={across(props.shape[which])} cy={TALL} r='9' fill={tone()} opacity='0.001' />
					<circle cx={across(props.shape[which])} cy={TALL} r='4.5' fill={tone()} />

					<text
						x={Math.min(Math.max(across(props.shape[which]), 26), WIDE - 26)}
						y={TALL + 20}
						text-anchor='middle'
						class='fill-slate-400'
						font-size='11'
						font-family='ui-monospace, monospace'>
						{reads(props.shape[which])}
					</text>
				</g>
			}
		</svg>

		<div class='mt-1 flex gap-1 font-mono text-xs'>
			@for (const kind of ['bell', 'tent', 'flat'] as const) {
				<button
					class={[
						'rounded px-2 py-1',
						{
							'bg-slate-100 text-slate-700': props.shape.kind === kind,
							'text-slate-400 hover:bg-slate-50': props.shape.kind !== kind,
						},
					]}
					onClick={() => props.onShape({ ...props.shape, kind })}>
					{kind}
				</button>
			}

			<span class='ml-auto text-slate-400'>
				{drawn().heights.length} knots
			</span>
		</div>
	</div>
}
