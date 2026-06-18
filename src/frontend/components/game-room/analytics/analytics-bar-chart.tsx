import { Bar, BarChart, CartesianGrid, XAxis } from "recharts"
import {
	ChartContainer,
	ChartTooltip,
	ChartTooltipContent,
	type ChartConfig,
} from "@/frontend/components/ui/chart"

type AnalyticsBarChartProps = {
	data: ReadonlyArray<{ label: string; count: number }>
	valueLabel: string
	color: string
}

/** Shared bar chart for analytics tabs. */
export function AnalyticsBarChart({ data, valueLabel, color }: AnalyticsBarChartProps) {
	const chartConfig = {
		count: {
			label: valueLabel,
			color,
		},
	} satisfies ChartConfig

	return (
		<ChartContainer config={chartConfig} className="min-h-[220px] w-full">
			<BarChart accessibilityLayer data={data}>
				<CartesianGrid vertical={false} />
				<XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} />
				<ChartTooltip content={<ChartTooltipContent />} />
				<Bar dataKey="count" fill="var(--color-count)" radius={4} />
			</BarChart>
		</ChartContainer>
	)
}
