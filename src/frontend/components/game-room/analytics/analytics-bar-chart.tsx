import type { Resource } from "@/shared/game/types"
import type { ReactNode } from "react"
import { Bar, BarChart, CartesianGrid, XAxis } from "recharts"
import { ResourceIcon } from "@/frontend/components/game/icons"
import {
	ChartContainer,
	ChartTooltip,
	ChartTooltipContent,
	type ChartConfig,
} from "@/frontend/components/ui/chart"

const CHART_TICK_ICON_SIZE = 24

type DiceBarDatum = { label: string; count: number }
type ResourceBarDatum = { resource: Resource; count: number }

type AnalyticsBarChartProps =
	| {
			variant: "dice"
			data: ReadonlyArray<DiceBarDatum>
			valueLabel: string
	  }
	| {
			variant: "resource"
			data: ReadonlyArray<ResourceBarDatum>
			valueLabel: string
	  }

type ResourceAxisTickProps = {
	x?: string | number
	y?: string | number
	payload?: { value: Resource }
}

function ResourceAxisTick({ x = 0, y = 0, payload }: ResourceAxisTickProps) {
	const resource = payload?.value
	if (!resource) return null

	const xPos = typeof x === "number" ? x : Number(x)
	const yPos = typeof y === "number" ? y : Number(y)

	return (
		<g transform={`translate(${xPos},${yPos})`}>
			<foreignObject
				x={-CHART_TICK_ICON_SIZE / 2}
				y={4}
				width={CHART_TICK_ICON_SIZE}
				height={CHART_TICK_ICON_SIZE}
			>
				<div className="flex items-center justify-center">
					<ResourceIcon resource={resource} size={CHART_TICK_ICON_SIZE} />
				</div>
			</foreignObject>
		</g>
	)
}

function AnalyticsBarChartFrame({
	chartConfig,
	data,
	xAxis,
}: {
	chartConfig: ChartConfig
	data: ReadonlyArray<DiceBarDatum | ResourceBarDatum>
	xAxis: ReactNode
}) {
	return (
		<ChartContainer config={chartConfig} className="aspect-auto h-full min-h-0 w-full">
			<BarChart accessibilityLayer data={data}>
				<CartesianGrid vertical={false} />
				{xAxis}
				<ChartTooltip content={<ChartTooltipContent />} />
				<Bar dataKey="count" fill="var(--color-count)" radius={4} />
			</BarChart>
		</ChartContainer>
	)
}

/** Shared bar chart for analytics tabs. */
export function AnalyticsBarChart(props: AnalyticsBarChartProps) {
	const chartConfig = {
		count: {
			label: props.valueLabel,
			color: "var(--color-primary)",
		},
	} satisfies ChartConfig

	if (props.variant === "dice") {
		return (
			<AnalyticsBarChartFrame
				chartConfig={chartConfig}
				data={props.data}
				xAxis={<XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} />}
			/>
		)
	}

	return (
		<AnalyticsBarChartFrame
			chartConfig={chartConfig}
			data={props.data}
			xAxis={
				<XAxis
					dataKey="resource"
					tickLine={false}
					axisLine={false}
					height={40}
					tick={ResourceAxisTick}
				/>
			}
		/>
	)
}
