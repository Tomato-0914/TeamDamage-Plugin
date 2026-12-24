import plugin from '../../../lib/plugins/plugin.js'
import puppeteer from '../../../lib/puppeteer/puppeteer.js'
import { getHardChallenge, roleView, teamView, comboView } from '../model/hardChallenge.js'
import { pluginRoot, pluginName } from '../model/path.js'

/**
 * 幽境危战统计（数据来自提瓦特小助手）
 * 注意 miao-plugin 的 #幽境使用率 / #幽境角色使用率 会先响应，这里用不冲突的指令
 */
export class HardChallenge extends plugin {
  constructor () {
    super({
      name: '队伍伤害:幽境危战统计',
      dsc: '幽境危战角色 / 队伍使用率与配队推荐',
      event: 'message',
      priority: 3140,
      rule: [
        { reg: /^#?幽境(危战)?角色(统计|排行|分级)?$/, fnc: 'role' },
        { reg: /^#?幽境(危战)?队伍(使用率|统计|排行)?\s*(\d+)?$/, fnc: 'team' },
        { reg: /^#?幽境(危战)?(配队|组队)(推荐)?$/, fnc: 'combo' }
      ]
    })
  }

  async role (e) {
    return this.render(e, roleView)
  }

  async team (e) {
    const page = Number(e.msg.match(/(\d+)\s*$/)?.[1]) || 1
    return this.render(e, data => teamView(data, page))
  }

  async combo (e) {
    return this.render(e, comboView)
  }

  async render (e, view) {
    const data = await getHardChallenge()
    if (!data) return e.reply('幽境危战统计获取失败，请稍后再试', true)
    const v = view(data)
    const img = await puppeteer.screenshot('TeamDamageHardChallenge', {
      ...v,
      tplFile: `${pluginRoot}/resources/Teyvat/hardChallenge.html`,
      pluResPath: `${pluginRoot}/resources/Teyvat/`,
      saveId: `hard-${v.mode}`,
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
  const rows = [[
    { text: '角色使用率', callback: '#幽境角色' },
    { text: '队伍使用率', callback: '#幽境队伍' },
    { text: '配队推荐', callback: '#幽境配队' }
  ]]
  if (v.mode === 'team' && v.pages > 1) {
    const nav = []
    if (v.page > 1) nav.push({ text: '上一页', callback: `#幽境队伍${v.page - 1}` })
    if (v.page < v.pages) nav.push({ text: '下一页', callback: `#幽境队伍${v.page + 1}` })
    rows.push(nav)
  }
  return [img, segment.button(...rows)]
}
