import { useState } from 'react'
import { UserRound, ExternalLink, Plus } from 'lucide-react'
import { Button } from './components/ui/button'
import { api, stamp } from './api'
import { platforms, type Feed } from './model'
import type { Update } from './Settings'
import { AccountEvidence } from './AccountEvidence'
export function Accounts({ feed, update }: { feed: Feed; update: Update }) {
  const [platform, shop] = useState<string>('京东')
  const [name, edit] = useState('')
  const [group, groupBy] = useState('')
  const [checking, setChecking] = useState('')
  return (
    <div className="panels">
      <section className="panel">
        <h2>添加本机账号</h2>
        <p>每个账号使用独立的浏览器目录。只填写便于辨认的别名，密码和短信验证码仅在平台官网输入。</p>
        <label>
          平台
          <select
            className="block w-full rounded-lg border border-stone-200 p-3 mt-2"
            value={platform}
            onChange={(e) => shop(e.target.value)}
          >
            {platforms.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        <label>
          账号别名
          <input
            placeholder="例如 主账号"
            value={name}
            maxLength={30}
            onChange={(e) => edit(e.target.value)}
          />
        </label>
        <label>
          分组（选填）
          <input
            placeholder="例如 家用"
            value={group}
            maxLength={20}
            onChange={(e) => groupBy(e.target.value)}
          />
        </label>
        <Button
          disabled={!name.trim()}
          onClick={async () => {
            if (await update(() => api('accounts', 'POST', { platform, name, group }), '已添加账号')) edit('')
          }}
        >
          <Plus size={16} />
          添加账号
        </Button>
      </section>
      <section className="panel">
        <h2>账号列表 · {feed.accounts.length}</h2>
        <p>打开平台后请自行登录。淘宝和天猫可用已配置的开放平台授权核对账号。移除前请在浏览器退出登录。</p>
        {!feed.accounts.length && (
          <div className="empty">
            <UserRound size={32} />
            暂无本机账号
          </div>
        )}
        {feed.accounts.map((a) => (
          <div key={a.id} className="border-t border-stone-100 py-4">
            <h3 className="font-semibold">
              {a.platform} · {a.name}
            </h3>
            <p>
              {a.group || '未分组'} · {a.paused ? '已暂停' : '登录状态未核实'}
            </p>
            {a.identityAvailable && a.identity && (
              <p>
                {
                  { verified: '授权账号匹配', mismatch: '授权账号不匹配', unavailable: '授权身份未取得' }[
                    a.identity.state
                  ]
                }{' '}
                · {stamp(a.identity.checked)}
              </p>
            )}
            {(a.platform === '淘宝' || a.platform === '天猫') && (
              <details className="mb-2">
                <summary className="cursor-pointer">开放平台配置</summary>
                <p>
                  本机账号编号 <code className="break-all">{a.id}</code>
                </p>
                <p>
                  {a.identityAvailable
                    ? '可以核对该账号的开放平台授权。'
                    : '需要在本机启动环境中配置该账号的应用授权。'}
                </p>
              </details>
            )}
            <div className="flex gap-1 flex-wrap">
              <Button
                variant="outline"
                size="small"
                disabled={a.paused}
                onClick={() =>
                  update(() => api('accounts/' + a.id + '/open', 'POST'), '已请求打开独立浏览器')
                }
              >
                <ExternalLink size={14} />
                打开平台
              </Button>
              {a.platform === '京东' && (
                <>
                  <Button
                    variant="outline"
                    size="small"
                    disabled={a.paused}
                    onClick={() =>
                      update(
                        () => api('accounts/' + a.id + '/open', 'POST', { service: 'coupon-wallet' }),
                        '已请求打开京东券包',
                      )
                    }
                  >
                    打开京东券包
                  </Button>
                  <Button
                    variant="outline"
                    size="small"
                    disabled={a.paused}
                    onClick={() =>
                      update(
                        () => api('accounts/' + a.id + '/open', 'POST', { service: 'price-protection' }),
                        '已请求打开京东价保',
                      )
                    }
                  >
                    打开京东价保
                  </Button>
                </>
              )}
              {a.identityAvailable && (
                <Button
                  variant="outline"
                  size="small"
                  disabled={a.paused || checking === a.id}
                  onClick={async () => {
                    setChecking(a.id)
                    try {
                      await update(() => api('accounts/' + a.id + '/verify', 'POST'), '已读取授权核对结果')
                    } finally {
                      setChecking('')
                    }
                  }}
                >
                  {checking === a.id ? '核对中…' : '核对授权账号'}
                </Button>
              )}
              <Button
                variant="ghost"
                size="small"
                onClick={() =>
                  update(() => api('accounts/' + a.id, 'PUT', { paused: !a.paused }), '账号状态已更新')
                }
              >
                {a.paused ? '恢复' : '暂停'}
              </Button>
              <Button
                variant="ghost"
                size="small"
                onClick={() => {
                  if (confirm('移除账号登记？浏览器目录将保留在本机。'))
                    void update(() => api('accounts/' + a.id, 'DELETE'), '已移除登记')
                }}
              >
                移除
              </Button>
            </div>
            <AccountEvidence account={a.id} />
          </div>
        ))}
      </section>
    </div>
  )
}
