import { useEffect, useState } from 'react'
import { Check, AlertCircle, Bell, ChevronRight } from 'lucide-react'
import { api, stamp } from './api'
import { type Feed, type Config, type Notice } from './model'
import { Button } from './components/ui/button'
import { PlatformCoverage } from './PlatformCoverage'
import { WebhookInbox } from './WebhookInbox'
import { notificationChannels } from './notification'
import { WechatQuoteLookup } from './WechatShop'
export type Update = (op: () => Promise<unknown>, msg: string) => Promise<boolean>
export function Settings({ feed, update }: { feed: Feed; update: Update }) {
  const [cfg, set] = useState<Config>(feed.config)
  const [words, edit] = useState((feed.config.keywords || []).join('，'))
  const [pendingStops, setPendingStops] = useState<number>(0)
  useEffect(() => {
    let live = true
    const read = () =>
      void api<unknown[]>('tracking/cloud')
        .then((rows) => {
          if (live) setPendingStops(rows.length)
        })
        .catch(() => {})
    read()
    const timer = window.setInterval(read, 15000)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [])
  return (
    <div className="panels">
      <section className="panel">
        <h2>自动采集</h2>
        <p>本机服务运行时刷新公开优惠源，关闭网页后继续工作。</p>
        <label>
          关键词订阅
          <input value={words} placeholder="例如 咖啡，耳机，京东" onChange={(e) => edit(e.target.value)} />
        </label>
        <p>用逗号分隔，最多 30 个词。新收录的商品命中任一关键词时，写入站内消息。</p>
        <label className="switchline">
          提醒已关注优惠的来源报价下降
          <input
            type="checkbox"
            checked={!!cfg.priceHints}
            onChange={(e) => set({ ...cfg, priceHints: e.target.checked })}
          />
        </label>
        <label className="switchline">
          启用定时更新
          <input
            type="checkbox"
            checked={cfg.auto}
            onChange={(e) => set({ ...cfg, auto: e.target.checked })}
          />
        </label>
        <label>
          采集间隔（10–1440 分钟）
          <input
            type="number"
            min="10"
            max="1440"
            value={cfg.interval || ''}
            onChange={(e) => set({ ...cfg, interval: Number(e.target.value) })}
          />
        </label>
        <label className="switchline">
          网页打开时启用浏览器通知
          <input
            type="checkbox"
            checked={cfg.desktop}
            onChange={(e) => set({ ...cfg, desktop: e.target.checked })}
          />
        </label>
        <label className="switchline">
          Windows 后台通知
          <input
            type="checkbox"
            checked={!!cfg.windows}
            onChange={(e) => set({ ...cfg, windows: e.target.checked })}
          />
        </label>
        <Button
          size="small"
          variant="outline"
          onClick={() => update(() => api('notices/windows', 'POST'), '已提交给 Windows，请检查通知中心')}
        >
          测试 Windows 通知
        </Button>
        <label className="switchline">
          采集时同步云端公开报价
          <input
            type="checkbox"
            checked={!!cfg.cloud}
            onChange={(e) => set({ ...cfg, cloud: e.target.checked })}
          />
        </label>
        <p>
          {feed.sync.updated
            ? '最近导入 ' + stamp(feed.sync.updated) + ' · 批次 ' + feed.sync.cursor
            : '需先在本机启动私有隧道，仅接收公开商品数据。'}
        </p>
        {pendingStops > 0 && <p>还有 {pendingStops} 条定向追踪等待云端停止，私有隧道恢复后自动重试。</p>}
        <Button
          variant="outline"
          className="mr-2"
          onClick={() => update(() => api('sync', 'POST'), '云端公开报价已同步')}
        >
          立即同步
        </Button>
        <Button
          onClick={() =>
            update(async () => {
              if (
                cfg.desktop &&
                (!('Notification' in window) || (await Notification.requestPermission()) !== 'granted')
              )
                throw Error('浏览器未允许通知，请检查网站权限')
              const keywords = [
                ...new Set(
                  words
                    .split(/[,，]/)
                    .map((x) => x.trim())
                    .filter(Boolean),
                ),
              ]
              await api('config', 'PUT', { ...cfg, keywords })
            }, '设置已更新')
          }
        >
          保存设置
        </Button>
      </section>
      <section className="panel">
        <h2>采集记录</h2>
        <p>
          {feed.next ? '下次更新 ' + stamp(feed.next) : feed.busy ? '正在更新' : '自动更新已暂停'} ·
          成功仅表示解析出公开优惠。
        </p>
        {feed.runs.length === 0 && <p>暂无记录</p>}
        {feed.runs.slice(0, 12).map((r, i) => (
          <div key={i} className="run">
            {r.error ? <AlertCircle color="#d14011" size={15} /> : <Check color="#24835a" size={15} />}
            <b>{r.source}</b>
            <span>{r.error || '收录 ' + r.found + ' 条 · 新增 ' + r.added}</span>
            <small>{stamp(r.time)}</small>
          </div>
        ))}
      </section>
      <section className="panel">
        <h2>本机留存</h2>
        <p>采集运行记录保留 90 天，便携版日志保留 14 个自然日。账号截图保留 7 天。</p>
        <Button
          size="small"
          variant="outline"
          onClick={() => {
            if (confirm('清除羊毛助手保存在本机的所有账号截图？'))
              void update(() => api('screenshots', 'DELETE'), '已清除本机账号截图')
          }}
        >
          清除全部账号截图
        </Button>
      </section>
      <PlatformCoverage items={feed.items} />
      {feed.channels?.wechatShop && <WechatQuoteLookup />}
    </div>
  )
}
export function Inbox({ feed, update, open }: { feed: Feed; update: Update; open: (id: string) => void }) {
  return (
    <div className="panel">
      <div className="tools">
        <Button
          variant="outline"
          onClick={() =>
            update(async () => {
              const n = await api<Notice>('notices/test', 'POST')
              if (feed.config.desktop && 'Notification' in window && Notification.permission === 'granted')
                new Notification(n.title, { body: n.body, icon: '/mark.svg' })
            }, '测试消息已写入站内消息中心')
          }
        >
          发送站内测试
        </Button>
        <Button variant="ghost" onClick={() => update(() => api('notices/seen', 'POST'), '已全部标为已读')}>
          全部已读
        </Button>
      </div>
      {notificationChannels.map((channel) => (
        <WebhookInbox key={channel} channel={channel} update={update} />
      ))}
      {!feed.notices.length && (
        <div className="empty">
          <Bell />
          还没有消息
        </div>
      )}
      {feed.notices.map((n) => (
        <div className="message" key={n.id}>
          <div>
            <h3>
              {!n.seen && <i />}
              {n.title}
            </h3>
            <p>{n.body}</p>
            <small>{stamp(n.time)}</small>
          </div>
          {n.deal && (
            <Button variant="ghost" onClick={() => open(n.deal!)}>
              查看 <ChevronRight size={16} />
            </Button>
          )}
        </div>
      ))}
    </div>
  )
}
