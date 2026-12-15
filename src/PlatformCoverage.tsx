import { acceptance, acceptanceSteps, platformBatches, platformName } from './platform-catalog'
import type { Evidence } from './platform-catalog'
import type { Item } from './model'

const tones: Record<Evidence['state'], string> = {
  实测可用: 'text-emerald-800',
  部分验证: 'text-amber-800',
  待授权: 'text-amber-800',
  不适用: 'text-stone-600',
}

function StepEvidence({ entry }: { entry: Evidence }) {
  return (
    <details>
      <summary className="cursor-pointer">
        <span className={'text-xs font-semibold ' + tones[entry.state]}>{entry.state}</span>
        <span className="block leading-snug">{entry.detail}</span>
      </summary>
      <p className="sub">
        {entry.channel} · <time dateTime={entry.checked}>{entry.checked}</time>
      </p>
      {entry.url && (
        <a className="underline" href={entry.url} target="_blank" rel="noreferrer">
          查看依据
        </a>
      )}
    </details>
  )
}

export function PlatformCoverage({ items }: { items: Item[] }) {
  const counts = new Map<string, number>()
  for (const item of items) {
    const platform = platformName(item.platform)
    counts.set(platform, (counts.get(platform) ?? 0) + 1)
  }
  return (
    <section className="panel col-span-full min-w-0">
      <details>
        <summary className="cursor-pointer font-semibold">
          平台覆盖与验收 · {platformBatches.flat().length} 个计划平台
        </summary>
        <p>展开单项查看最近核对的渠道、日期和依据。发现数量来自当前本机目录。</p>
        {platformBatches.map((batch, index) => (
          <details key={batch[0]} open={index === 0 ? true : undefined} className="mb-4">
            <summary className="cursor-pointer font-medium">
              第 {index + 1} 批 · {batch.length} 个平台
            </summary>
            <div
              className="mt-2 overflow-x-auto"
              tabIndex={0}
              role="region"
              aria-label={`第 ${index + 1} 批验收明细`}
            >
              <table
                className="w-full min-w-[850px] text-left text-sm"
                aria-label={`第 ${index + 1} 批平台验收`}
              >
                <thead>
                  <tr>
                    <th scope="col" className="p-2">
                      平台
                    </th>
                    {acceptanceSteps.map(([key, label]) => (
                      <th key={key} scope="col" className="p-2 whitespace-nowrap">
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {batch.map((platform) => (
                    <tr key={platform} className="border-t border-stone-200 align-top">
                      <th scope="row" className="p-2 whitespace-nowrap">
                        {platform}
                      </th>
                      {acceptanceSteps.map(([key]) => {
                        const entry = acceptance[platform]?.[key]
                        const count = counts.get(platform)
                        return (
                          <td key={key} className="p-2">
                            {key === 'discovery' && (
                              <span className="block sub">
                                {count ? `${count} 条公开线索` : '当前未收录'}
                              </span>
                            )}
                            {entry ? <StepEvidence entry={entry} /> : <span className="sub">尚未实测</span>}
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        ))}
      </details>
    </section>
  )
}
