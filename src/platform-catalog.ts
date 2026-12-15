export const platformBatches = [
  ['京东', '淘宝', '天猫', '拼多多'],
  ['唯品会', '苏宁易购', '当当', '小米商城', '华为商城', '得物'],
  ['抖音商城', '快手', '小红书', '微信小店', '闲鱼', '转转'],
  ['美团外卖', '淘宝闪购', '京东外卖', '盒马', '叮咚买菜', '朴朴'],
  ['携程', '飞猪', '去哪儿', '同程旅行', '美团酒店', '猫眼', '淘票票'],
] as const

const labels = platformBatches.flat().sort((a, b) => b.length - a.length)
const aliases: Record<string, string> = {
  抖音: '抖音商城',
  苏宁: '苏宁易购',
  同程: '同程旅行',
  朴朴超市: '朴朴',
}
export function platformName(raw: string) {
  const value = raw.trim()
  return labels.find((name) => value.includes(name)) ?? aliases[value] ?? (value.slice(0, 20) || '其他')
}

export const acceptance: Record<
  string,
  {
    jump: string
    checkout: string
    monitoring: string
  }
> = {
  京东: {
    jump: '已定位 SKU，商品页访问受限',
    checkout: '复核流程已测试，待真实结算',
    monitoring: '来源报价可追踪',
  },
  淘宝: {
    jump: '可绑定商品链接，待实测',
    checkout: '尚未实测',
    monitoring: '来源报价可追踪',
  },
  天猫: {
    jump: '中转未得到商品编号',
    checkout: '尚未实测',
    monitoring: '来源报价可追踪',
  },
  拼多多: {
    jump: '已得到候选地址，商品内容待核对',
    checkout: '尚未实测',
    monitoring: '来源报价可追踪',
  },
  小米商城: {
    jump: '支持商城公开商品链接',
    checkout: '尚未实测',
    monitoring: '商城标价和起价可追踪',
  },
  华为商城: {
    jump: '支持带规格编号的商城公开商品链接',
    checkout: '尚未实测',
    monitoring: '按商品和规格追踪公开标价',
  },
  当当: {
    jump: '支持图书频道原商品链接',
    checkout: '尚未实测',
    monitoring: '图书频道公开报价可追踪',
  },
  苏宁易购: {
    jump: '官网商品入口可能要求登录',
    checkout: '尚未实测',
    monitoring: '按商品和店铺追踪上海公开报价',
  },
  唯品会: {
    jump: '可解析部分推广链接，商品页可能要求登录',
    checkout: '尚未实测',
    monitoring: '来源报价可追踪，联盟查询等待应用授权',
  },
}
