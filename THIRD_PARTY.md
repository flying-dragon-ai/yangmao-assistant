# 第三方代码

src/filter.ts 将 [smzdmForGo 的 removeByFilterRules](https://github.com/a1667834841/smzdmForGo/blob/cab642c230e801d245d75c5502f9baea973b7219/smzdm/smzdm.go) 中按标题排除和文章标识去重的规则移植为 TypeScript，并按来源区分条目、忽略英文大小写。仅复用这两项筛选规则。真实页面采集单独实现，未采用该仓库的二进制、登录逻辑或定时任务。

京东联盟接入用 GitHub CLI 查阅了 [qq15725/jd-sdk 的 SKU 查询](https://github.com/qq15725/jd-sdk/blob/e37274cf21efd3696de9cfb0a7b83cfed0ad1701/src/Union/Open/Goods/Promotiongoodsinfo/Promotiongoodsinfo.php) 和 [irebit/jingdong_union_go 的响应结构](https://github.com/irebit/jingdong_union_go/blob/a6ec579207cbf7a4290e946f35b9b25b0d0b96f9/jd.union.open.goods.promotiongoodsinfo.query.go)。TypeScript 请求与响应校验按接口协议单独实现。

唯品会联盟使用 GitHub CLI 核对了 [smartjsoncom/vip 的商品查询请求](https://github.com/smartjsoncom/vip/blob/ef6b45f837a4d2e6788a027fc8f8268fb8f13e68/src/Requests/Union/ProductInfoRequest.php)、[HMAC 签名规则](https://github.com/smartjsoncom/vip/blob/ef6b45f837a4d2e6788a027fc8f8268fb8f13e68/src/Libs/Signer.php) 和 [skyfile/vopvips-sdk 的请求及结果结构](https://github.com/skyfile/vopvips-sdk/blob/82f89598d1308c3fb6cae00154fba633915c80e9/src/com/vip/adp/api/open/service/UnionGoodsService.php)。本项目用 Node.js 重新实现请求和结果校验，保留 19 位商品编号，拒绝不匹配或冲突的结果。

抖音商品查询通过 GitHub CLI 核对 [ai-product-selection 的官方 API 签名和请求格式](https://github.com/unrealinux/ai-product-selection/blob/84635c4628ac5c7098880d87300b5a967836595e/app/sources/douyin.py) 和 [jinritemaiSDK 的店铺商品请求](https://github.com/hopex/jinritemaiSDK/blob/9e0f09abc65ffc463f9013578227a85322ea67a4/request/ProductDetailRequest.php)。本项目使用抖店官方达人视角详情接口，按文档独立实现请求签名与金额校验。 [达人视角商品详情](https://op.jinritemai.com/docs/api-docs/61/2866)

邮件使用锁文件固定版本的 [Nodemailer](https://github.com/nodemailer/nodemailer)。回环邮件测试使用 [smtp-server](https://github.com/nodemailer/smtp-server)，仅用于开发测试。

MIT License

Copyright (c) 2026 ggball

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
