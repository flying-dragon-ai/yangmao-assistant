import { useEffect, useRef } from 'react'
import { init, use } from 'echarts/core'
import { LineChart } from 'echarts/charts'
import { GridComponent, TooltipComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import type { Point } from './model'
import { stamp } from './api'
use([LineChart, TooltipComponent, GridComponent, CanvasRenderer])
export default function Trend({ points }: { points: Point[] }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!box.current) return
    const chart = init(box.current)
    chart.setOption({
      grid: { left: 54, right: 24, top: 15, bottom: 25 },
      tooltip: { trigger: 'axis' },
      xAxis: {
        type: 'category',
        boundaryGap: false,
        data: points.map((p) => stamp(p.time)),
        axisLabel: { hideOverlap: true, color: '#888' },
        axisLine: { show: false },
        axisTick: { show: false },
      },
      yAxis: {
        scale: true,
        type: 'value',
        axisLabel: { formatter: '¥{value}', color: '#888' },
        splitLine: { lineStyle: { color: '#efede8' } },
      },
      series: [
        {
          type: 'line',
          data: points.map((p) => p.price / 100),
          symbolSize: 7,
          lineStyle: { width: 2 },
          color: '#f25027',
          areaStyle: { color: '#fff2e9' },
        },
      ],
    })
    const observer = new ResizeObserver(() => chart.resize())
    observer.observe(box.current)
    return () => {
      observer.disconnect()
      chart.dispose()
    }
  }, [points])
  return <div ref={box} style={{ height: 152 }} aria-label="来源报价走势" />
}
