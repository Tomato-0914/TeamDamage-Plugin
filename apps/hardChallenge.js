import plugin from '../../../lib/plugins/plugin.js'
import puppeteer from '../../../lib/puppeteer/puppeteer.js'
import { getHardChallenge, roleView, teamView, comboView } from '../model/hardChallenge.js'
import { pluginRoot, pluginName } from '../model/path.js'
import { getConfig } from '../model/config.js'

/** 版本前缀（可选）+ 幽境 / 危战 / 幽境危战 */
const PRE = '^#?(上期|[vV]?\\d+\\.\\d+)?(?:幽境危战|幽境|危战)'

/**
 * 幽境危战统计（数据来自提瓦特小助手）
 * 优先级比 miao-plugin（50）靠前，接管 miao 的 #幽境使用率 / #幽境角色使用率 等写法；
 * #幽境、#上期幽境（个人挑战数据）不匹配，仍由 miao 处理
 */
export class HardChallenge extends plugin {
  constructor () {
    super({
      name: '队伍伤害:幽境危战统计',
      dsc: '幽境危战角色 / 队伍使用率与配队推荐',
      event: 'message',
      priority: 40,
      rule: [
        // 版本写在前面，可选：#7.2幽境角色、#上期幽境队伍；不写为当期
        // 角色：必须带「角色」或「使用率 / 出场率」，单独的 #幽境 留给 miao 的个人数据
        { reg: new RegExp(`${PRE}(?:第?.{1,3}层)?(?:角色(?:出场|使用)?(?:率|统计|排行|分级)*|(?:出场|使用)(?:率|统计)+)$`), fnc: 'role' },
        { reg: new RegExp(`${PRE}队伍(?:出场|使用)?(?:率|统计|排行)*\\s*(\\d+)?$`), fnc: 'team' },
        { reg: new RegExp(`${PRE}(?:配队|组队)(?:推荐)?$`), fnc: 'combo' }
      ]
    })
  }

  async role (e) {
    return this.render(e, roleView, '角色使用率')
  }

  async team (e) {
    const page = Number(e.msg.match(/队伍\D*(\d+)\s*$/)?.[1]) || 1
    return this.render(e, data => teamView(data, page), `队伍使用率${page > 1 ? `（第 ${page} 页）` : ''}`)
  }

  async combo (e) {
    return this.render(e, comboView, '配队推荐')
  }

  async render (e, view, name) {
    const ver = (e.msg.match(new RegExp(PRE))?.[1] || '').replace(/^v/i, '')
    // 与队伍伤害一致：按设置发送提示并自动撤回
    const cfg = getConfig()
    if (cfg.sendTips !== false) {
      const which = !ver ? '当期' : ver === '上期' ? '上期' : `${ver} 版本`
      await e.reply(`正在获取${which}幽境危战${name}…`, false, { recallMsg: Math.min(120, Math.max(0, Number(cfg.tipsRecall) || 0)) })
    }
    const { data, error } = await getHardChallenge(ver)
    if (!data) return e.reply(error, true)
    const v = { ...view(data), prefix: ver }
    const img = await puppeteer.screenshot('TeamDamageHardChallenge', {
      ...v,
      tplFile: `${pluginRoot}/resources/Teyvat/hardChallenge.html`,
      pluResPath: `${pluginRoot}/resources/Teyvat/`,
      saveId: `hard-${v.mode}${ver ? `-${ver}` : ''}`,
      pluginName
    })
    if (!img) return e.reply('幽境危战统计图片生成失败，请稍后再试', true)
    return e.reply(withButtons(e, img, v))
  }
}

/** QQ 官方机器人下图后带切换按钮；其他适配器只发图 */
function withButtons (e, img, v) {
  const bot = e.bot || Bot[e.self_id]
  if (bot?.adapter?.id !== 'QQBot' || typeof segment?.button !== 'function') return img
  // 按钮沿用当前查看的版本
  const p = v.prefix
  const list = [
    { text: '角色使用率', callback: `#${p}幽境角色` },
    { text: '队伍使用率', callback: `#${p}幽境队伍` },
    { text: '配队推荐', callback: `#${p}幽境配队` }
  ]
  if (v.mode === 'team' && v.pages > 1) {
    if (v.page > 1) list.push({ text: '上一页', callback: `#${p}幽境队伍${v.page - 1}` })
    if (v.page < v.pages) list.push({ text: '下一页', callback: `#${p}幽境队伍${v.page + 1}` })
  }
  // 一行两个，小屏手机上按钮文字也能显示完整
  const rows = []
  for (let i = 0; i < list.length; i += 2) rows.push(list.slice(i, i + 2))
  return [img, segment.button(...rows)]
}
