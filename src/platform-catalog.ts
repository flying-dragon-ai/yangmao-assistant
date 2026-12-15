export const platformBatches = [
  ['京东', '淘宝', '天猫', '拼多多'],
  ['唯品会', '苏宁易购', '当当', '小米商城', '华为商城', '得物', '孔夫子旧书网', '新华书店网上商城'],
  ['抖音商城', '快手', '小红书', '微信小店', '闲鱼', '转转'],
  ['美团外卖', '淘宝闪购', '京东外卖', '盒马', '叮咚买菜', '朴朴'],
  ['携程', '飞猪', '去哪儿', '同程旅行', '美团酒店', '猫眼', '淘票票', '大麦'],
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

export const acceptanceSteps = [
  ['discovery', '发现'],
  ['jump', '原商品'],
  ['checkout', '到手价'],
  ['monitoring', '监控'],
  ['coupon', '领券'],
  ['protection', '价保'],
  ['order', '下单'],
] as const
type Platform = (typeof platformBatches)[number][number]
type Step = (typeof acceptanceSteps)[number][0]
export type Evidence = {
  state: '实测可用' | '部分验证' | '待授权' | '不适用'
  channel: string
  detail: string
  checked: string
  url?: string
}
const evidence = (state: Evidence['state'], channel: string, detail: string, url?: string): Evidence => ({
  state,
  channel,
  detail,
  url,
  checked: '2026-12-15',
})
export const acceptance: Partial<Record<Platform, Partial<Record<Step, Evidence>>>> = {
  京东: {
    discovery: evidence(
      '实测可用',
      '逛丢',
      '已从真实优惠原文读取券后报价',
      'https://guangdiu.com/detail.php?id=31126531',
    ),
    jump: evidence('部分验证', '京东网页', '已定位 SKU，商品页访问受限'),
    checkout: evidence('部分验证', '本机结算复核', '复核流程已测试，待真实结算'),
    monitoring: evidence('部分验证', '优惠原文与本机提醒', '来源报价可追踪，个人到手价提醒待真实结算验证'),
    coupon: evidence(
      '待授权',
      '京东券包网页',
      '已定位官方登录入口，自动领券待授权',
      'https://quan.jd.com/user_quan.action',
    ),
    protection: evidence(
      '部分验证',
      '京东价保与本机台账',
      '已验证申请记录和部分到账，平台申请待授权',
      'https://help.jd.com/user/issue/291-4537.html',
    ),
    order: evidence('部分验证', '本机确认与京东网页', '已验证逐笔确认和打开原商品，平台建单待授权'),
  },
  淘宝: {
    jump: evidence('部分验证', '淘宝网页', '可绑定商品链接，最终页面待实测'),
    monitoring: evidence('部分验证', '优惠原文', '支持来源报价历史，淘宝个人结算待测'),
    coupon: evidence('待授权', '淘宝开放平台', '身份复核已通过测试响应，真实授权和领券待测'),
    order: evidence(
      '待授权',
      '淘宝开放平台',
      '已定位授权创单接口，平台建单待授权',
      'https://developer.alibaba.com/docs/api.htm?apiId=33546',
    ),
  },
  天猫: {
    jump: evidence('部分验证', '推广中转', '中转未得到商品编号，开放平台转链待授权'),
    monitoring: evidence('部分验证', '优惠原文', '支持来源报价历史，天猫个人结算待测'),
    coupon: evidence('待授权', '淘宝开放平台', '天猫需单独验证账号、优惠资格和券处理结果'),
  },
  拼多多: {
    jump: evidence('部分验证', '推广中转', '已得到候选地址，商品内容待核对'),
    monitoring: evidence('部分验证', '优惠原文与多多进宝', '支持来源报价历史，多多进宝查询待授权'),
  },
  小米商城: {
    discovery: evidence('实测可用', '小米商城公开目录', '实测读取公开标价和起价', 'https://www.mi.com/shop'),
    jump: evidence(
      '实测可用',
      '小米商城网页',
      'Chrome 已打开并核对商品编号',
      'https://www.mi.com/shop/buy/detail?product_id=25971',
    ),
    monitoring: evidence('实测可用', '小米商城公开目录', '商城标价和起价可保存历史'),
  },
  华为商城: {
    discovery: evidence(
      '实测可用',
      '华为商城公开目录',
      '实测读取商品规格与商城报价',
      'https://www.vmall.com/index.html',
    ),
    jump: evidence(
      '实测可用',
      '华为商城网页',
      'Chrome 已核对移动电源商品和规格编号',
      'https://www.vmall.com/product/comdetail/index.html?prdId=10086876262582&sbomCode=3102010033901',
    ),
    monitoring: evidence(
      '实测可用',
      '华为商城商品详情',
      '可按原商品与规格编号回查详情标价并保存历史',
      'https://www.vmall.com/product/comdetail/index.html?prdId=10086876262582&sbomCode=3102010033902',
    ),
  },
  当当: {
    discovery: evidence('实测可用', '当当图书频道', '实测读取频道报价', 'https://book.dangdang.com/'),
    jump: evidence(
      '实测可用',
      '当当商品网页',
      'Chrome 已打开并核对书名和商品编号',
      'https://product.dangdang.com/30129856.html',
    ),
    monitoring: evidence('实测可用', '当当图书频道', '图书频道公开报价可保存历史'),
  },
  孔夫子旧书网: {
    discovery: evidence(
      '部分验证',
      '图书按 ISBN 比价',
      '可粘贴公开商品链接并读取 ISBN、标价和卖家标注的成色，目录检索待接入',
      'https://book.kongfz.com/515017/7196469442/',
    ),
    jump: evidence('实测可用', '孔夫子旧书网商品页', 'Chrome 已从比价结果打开《活着》商品页'),
  },
  新华书店网上商城: {
    discovery: evidence(
      '部分验证',
      '图书按 ISBN 比价',
      '可粘贴商城商品链接并读取 ISBN 和销售标价，目录检索待接入',
      'https://item.xhsd.com/items/1010000103261680',
    ),
    jump: evidence('实测可用', '新华书店网上商城商品页', 'Chrome 已从比价结果打开《活着》商品页'),
  },
  苏宁易购: {
    discovery: evidence('实测可用', '苏宁易购首页', '实测读取首页展示的上海报价', 'https://www.suning.com/'),
    jump: evidence(
      '部分验证',
      '苏宁易购网页',
      '官网商品入口已定位，实际跳到登录页',
      'https://product.suning.com/0000000000/12415673222.html',
    ),
    monitoring: evidence('实测可用', '苏宁上海公开报价', '已按店铺与商品单独复查金额'),
  },
  唯品会: {
    discovery: evidence(
      '实测可用',
      '逛丢',
      '已从真实优惠原文读取来源价',
      'https://guangdiu.com/detail.php?id=31128950',
    ),
    jump: evidence(
      '部分验证',
      '唯品会网页',
      '按推广信息定位原商品，实测跳到官方登录页',
      'https://detail.vip.com/detail-1713323238-6921754165172908166.html',
    ),
    monitoring: evidence(
      '部分验证',
      '优惠原文与唯品会联盟',
      '来源报价可追踪，联盟查询等待应用授权',
      'https://union.vip.com/login',
    ),
  },
  得物: {
    discovery: evidence(
      '部分验证',
      '得物公开分享页',
      '实测读取商品、货号和发售价，未获取当前尺码价',
      'https://fast.dewu.com/page/productDetail?spuId=33425209',
    ),
    jump: evidence(
      '部分验证',
      '得物分享短链',
      '短链解析到商品与分享规格，Chrome 商品入口返回官网首页',
      'https://dw4.co/t/A/HmkJzPmhZ',
    ),
    checkout: evidence(
      '部分验证',
      '得物 App',
      '官方说明要求核对尺码、费用和应付金额，真实结算待查',
      'https://dewu.com/faq.html',
    ),
    protection: evidence(
      '不适用',
      '得物普通竞价交易',
      '已支付订单的市场降价退差不适用',
      'https://dewu.com/usage',
    ),
  },
  抖音商城: {
    discovery: evidence(
      '待授权',
      '抖音精选联盟',
      '商品参考价查询需要开放平台应用和达人或抖客授权',
      'https://op.jinritemai.com/docs/api-docs/61/2866',
    ),
    jump: evidence(
      '部分验证',
      '抖音商城分享地址',
      '已核对官方商品编号格式，网页提示在 App 查看',
      'https://support.oceanengine.com/support/content/138699?mappingType=2&pageId=454&spaceId=247',
    ),
    checkout: evidence('待授权', '抖音 App', '直播时段、专属优惠和个人应付待真实结算复核'),
  },
  快手: {
    discovery: evidence(
      '待授权',
      '快手小店开放平台',
      '商品详情接口需要商家授权，买家公开报价待验证',
      'https://open.kwaixiaodian.com/zone/new/docs/api?name=open.item.get&version=1',
    ),
    jump: evidence(
      '部分验证',
      '快手 App',
      '官方文档确认视频可关联商品，分享样本的商品跳转待测',
      'https://www.kuaishou.com/help/feedback/2772?categoryId=hot',
    ),
  },
  小红书: {
    discovery: evidence(
      '部分验证',
      '小红书商城商品详情',
      '可通过商品链接读取规格、商城标价和券条件。目录关键词采集待接入。',
      'https://www.xiaohongshu.com/goods-detail/64cb5fc5f7e7660001fd8ff8',
    ),
    jump: evidence('实测可用', '小红书商城商品页', 'Chrome 已按商品链接打开并核对同一规格。'),
    monitoring: evidence('实测可用', '小红书商城商品详情', '支持按规格复查普通标价和保存历史。'),
    coupon: evidence('部分验证', '小红书商城商品页', '已核对公开券条件和券后参考价，领券回执仍待本人核对。'),
  },
  微信小店: {
    discovery: evidence(
      '部分验证',
      '微信小店官方 H5 分享页',
      '可按分享链接核对商品标题、店铺、口令和下架状态。',
      'https://store.weixin.qq.com/shop/a/DXaqdB1iBmYfGcH',
    ),
    jump: evidence(
      '部分验证',
      '微信小店官方页',
      '已验证浏览器能打开官方页并获取商品口令，手机微信内的最终商品页待复核。',
      'https://store.weixin.qq.com/chengzhang/webdoc/wiki/7610/51d6647cc40d2077/growth_center_platform_notice',
    ),
    checkout: evidence(
      '待授权',
      '微信小店开放平台与买家结算页',
      '商家授权接口可查询对应店铺的规格售价。买家优惠、配送和结算需在微信核对。',
      'https://developers.weixin.qq.com/doc/store/shop/API/channels-shop-product/shop/api_getproduct.html',
    ),
  },
  美团外卖: {
    discovery: evidence(
      '实测可用',
      '美团外卖官方活动目录',
      '可读取仍在有效期内的活动、适用范围、参与方式和原文',
      'https://source.meituan.com/food-delivery',
    ),
    jump: evidence('部分验证', '美团外卖门店分享页', '两个门店样本在空白浏览器要求身份核实'),
    checkout: evidence(
      '待授权',
      '美团外卖 App',
      '需按门店和配送范围核对起送条件、打包费、配送费、优惠和整单应付',
      'https://i.waimai.meituan.com/node/rules/protocol',
    ),
  },
  淘宝闪购: {
    jump: evidence(
      '部分验证',
      '淘宝闪购买家入口',
      '原饿了么 H5 实测跳转到淘宝闪购登录，门店和餐品入口待核对',
      'https://h5.ele.me/',
    ),
    checkout: evidence('待授权', '淘宝闪购 App', '门店、配送范围和整单费用待核对'),
  },
  京东外卖: {
    jump: evidence(
      '部分验证',
      '京东 App 秒送频道',
      '已核对官方 App 入口及下载页，门店和餐品入口待核对',
      'https://wqs.jd.com/downloadApp/download.html',
    ),
    checkout: evidence('待授权', '京东 App 秒送频道', '门店起送与配送费用待核对'),
  },
  携程: {
    discovery: evidence(
      '部分验证',
      '携程酒店目录',
      '已验证上海公开酒店目录和原酒店地址，房型报价待核对',
      'https://hotels.ctrip.com/shanghai2',
    ),
    checkout: evidence('待授权', '携程酒店网页', '匿名访问跳转登录，需按日期、房型、人数、取消规则核对总价'),
  },
  猫眼: {
    discovery: evidence(
      '实测可用',
      '猫眼演出上海公开目录',
      '已核对公开报价或起价、演出日期和场馆',
      'https://show.maoyan.com/qqw/',
    ),
    jump: evidence(
      '实测可用',
      '猫眼演出详情',
      'Chrome 已核对同一演出的价格区间、日期和场馆',
      'https://show.maoyan.com/qqw/detail?id=509495',
    ),
    checkout: evidence('部分验证', '猫眼演出详情', '已核对价格区间，场次、票档、费用和应付仍需在购票页确认'),
    monitoring: evidence('实测可用', '猫眼演出上海公开目录', '支持复查同一演出目录报价并保存历史'),
  },
  大麦: {
    discovery: evidence(
      '实测可用',
      '大麦官网精选',
      '北京和上海公开推荐含演出日期、场馆和票价区间',
      'https://www.damai.cn/',
    ),
    jump: evidence(
      '实测可用',
      '大麦移动演出详情',
      'Chrome 已打开《边城》并核对演出、场馆和价格区间',
      'https://m.damai.cn/shows/item.html?itemId=1106125774331',
    ),
    checkout: evidence('部分验证', '大麦演出详情', '可读公开票价和场次优惠条件，个人应付及资格待核对'),
    monitoring: evidence('实测可用', '大麦官方演出详情', '可按演出编号定向回查公开价格并记录历史'),
  },
}
