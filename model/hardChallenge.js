import fs from 'node:fs'

/** 提瓦特小助手的幽境危战统计（miao-plugin 的 #幽境使用率 用的也是这个接口），version 参数取 history_list 里的 value */
const API = 'https://api.lelaer.com/ys/getAbyssRank2.php?star=all&role=all&lang=zh-Hans'
const CACHE_KEY = 'Yz:TeamDamage:hardChallenge'
/** 当期数据小助手每隔几个小时更新，缓存 1 小时；往期数据不再变化，缓存 1 天 */
const CACHE_TTL = 3600
const OLD_TTL = 86400

const miaoRes = `${process.cwd().replace(/\\/g, '/')}/plugins/miao-plugin/resources/`

/** 每页队伍数 */
export const TEAM_PAGE = 20
/** 角色使用率显示的档位 */
const SHOW_TIERS = ['S+', 'S', 'A', 'B', 'C']

async function fetchData (version) {
  const key = version === undefined ? `${CACHE_KEY}:now` : `${CACHE_KEY}:${version}`
  const ttl = version === undefined ? CACHE_TTL : OLD_TTL
  let cached = null
  try {
    cached = JSON.parse(await redis.get(key))
  } catch {}
  if (cached?.time && Date.now() - cached.time < ttl * 1000) return cached.data
  try {
    const url = version === undefined ? API : `${API}&version=${version}`
    const res = await fetch(url, { signal: AbortSignal.timeout(20000) })
    const data = await res.json()
    if (data?.code !== 200 || !Array.isArray(data.result)) throw new Error(`接口返回 ${data?.code}`)
    await redis.set(key, JSON.stringify({ time: Date.now(), data }), { EX: ttl * 24 })
    return data
  } catch (err) {
    logger.warn('[队伍伤害] 幽境危战统计获取失败', err.message)
    return cached?.data || null
  }
}

/**
 * 取数据：ver 为空时取当期；写了版本号（如 7.2）或「上期」时按当期数据里的版本列表换成接口参数
 * @return {Promise<{data?: object, error?: string}>}
 */
export async function getHardChallenge (ver = '') {
  const now = await fetchData()
  if (!ver) return now ? { data: now } : { error: '幽境危战统计获取失败，请稍后再试' }
  if (!now?.history_list) return { error: '幽境危战统计获取失败，请稍后再试' }
  const list = now.history_list
  const hit = ver === '上期' ? list[1] : list.find(h => String(h.title).replace(/^v/i, '') === ver)
  if (!hit) {
    return { error: `没有 ${ver} 版本的幽境危战统计，可查：${list.map(h => String(h.title).replace(/^v/i, '')).join('、')}` }
  }
  if (hit === list[0]) return { data: now }
  const data = await fetchData(hit.value)
  return data ? { data } : { error: '幽境危战统计获取失败，请稍后再试' }
}

/** 头像地址 → 角色名：接口的队伍里只有头像 */
function nameMap (data) {
  const map = {}
  const add = c => { if (c?.avatar && c?.name && !map[c.avatar]) map[c.avatar] = c.name }
  for (const g of data.result[0] || []) (g.list || []).forEach(add)
  ;(data.result[1] || []).forEach(add)
  ;(data.has_list || []).forEach(add)
  return map
}

/** 优先用 miao 的本地头像，没有（新角色、旅行者）时用接口给的图片地址 */
function face (name, avatar) {
  if (name) {
    const local = `${miaoRes}meta-gs/character/${name}/imgs/face.webp`
    if (fs.existsSync(local)) return local
  }
  return avatar || ''
}

function member (role, names) {
  let name = names[role.avatar] || ''
  if (!name && /UI_AvatarIcon_Player/.test(role.avatar)) name = '旅行者'
  return { name, star: role.star || 4, face: face(name, role.avatar) }
}

const ratio = t => `${t.up_use}:${t.mid_use}:${t.down_use}`

/** 页面公共部分 */
function head (data) {
  return {
    title: data.title || '幽境危战使用率统计',
    update: data.update_time || data.last_update || '',
    tips: String(data.tips || '').replace(/^数据总结：/, '')
  }
}

/** 角色使用率：按档位分组 */
export function roleView (data) {
  const change = {}
  for (const c of data.result[1] || []) change[c.name] = c.use_rate_change
  const tiers = []
  let hidden = 0
  for (const g of data.result[0] || []) {
    const list = (g.list || []).filter(c => Number(c.use_rate) > 0)
    if (!SHOW_TIERS.includes(g.rank_name)) {
      hidden += list.length
      continue
    }
    tiers.push({
      name: g.rank_name,
      list: list.map(c => ({
        name: c.name,
        star: c.star || 4,
        face: face(c.name, c.avatar),
        rate: c.use_rate,
        change: Number(change[c.name]) || 0
      }))
    })
  }
  return { ...head(data), mode: 'role', tiers, hidden }
}

/** 队伍使用率：分页 */
export function teamView (data, page = 1) {
  const names = nameMap(data)
  const all = data.result[3] || []
  const pages = Math.max(1, Math.ceil(all.length / TEAM_PAGE))
  page = Math.min(Math.max(1, page), pages)
  const start = (page - 1) * TEAM_PAGE
  const teams = all.slice(start, start + TEAM_PAGE).map((t, i) => ({
    rank: start + i + 1,
    members: t.role.map(r => member(r, names)),
    use: t.use_rate,
    has: t.has_rate,
    ratio: ratio(t)
  }))
  return { ...head(data), mode: 'team', teams, page, pages }
}

/** 配队推荐：三个战场各自的 Top5 */
export function comboView (data) {
  const names = nameMap(data)
  const key = ['up_use_num', 'mid_use_num', 'down_use_num']
  const fields = (data.result[2] || []).map((list, i) => ({
    name: `战场${['一', '二', '三'][i] || i + 1}`,
    teams: list.map((t, j) => ({
      rank: j + 1,
      members: t.role.map(r => member(r, names)),
      num: t[key[i]],
      use: t.use_rate,
      ratio: ratio(t)
    }))
  }))
  return { ...head(data), mode: 'combo', fields }
}
