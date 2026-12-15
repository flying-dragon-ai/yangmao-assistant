import { expect, it } from 'vitest'
import { taobaoClickForm, taobaoLocator } from '../server/taobao-open.ts'
import { locate } from '../server/resolve.ts'

const credentials = { key: 'sample-key', secret: 'sample-secret' }
const href = 'https://s.click.taobao.com/t?e=sample'
it('解析使用固定官方网关，按原样传送推广链接，密钥仅用于签名', () => {
  const form = taobaoClickForm(credentials, href, new Date('2026-12-15T07:00:00Z'))
  expect(form.get('method')).toBe('taobao.tbk.item.click.extract')
  expect(form.get('timestamp')).toBe('2026-12-15 15:00:00')
  expect(form.get('click_url')).toBe(href)
  expect(form.has('session')).toBe(false)
  expect(form.toString()).not.toContain(credentials.secret)
})
it('只使用数字商品 ID，分别定位淘宝和天猫，混淆 ID 不作为原商品', async () => {
  const testResolver = taobaoLocator(credentials, async (url, options) => {
    expect(url).toBe('https://eco.taobao.com/router/rest')
    expect(options?.redirect).toBe('error')
    return Response.json({ tbk_item_click_extract_response: { item_id: '1029384756', open_iid: 'redacted' } })
  })
  const noRedirect = async () => {
    throw Error('unexpected request')
  }
  expect(await locate({ platform: '淘宝', buy: href }, noRedirect, testResolver)).toBe(
    'https://item.taobao.com/item.htm?id=1029384756',
  )
  expect(await locate({ platform: '天猫', buy: href }, noRedirect, testResolver)).toBe(
    'https://detail.tmall.com/item.htm?id=1029384756',
  )
  expect(await testResolver('https://s.click.taobao.com.evil.test/a', '淘宝')).toBeNull()
  const withOnlyOpaque = taobaoLocator(credentials, async () =>
    Response.json({ tbk_item_click_extract_response: { open_iid: '123123123' } }),
  )
  expect(await withOnlyOpaque(href, '淘宝')).toBeNull()
})
