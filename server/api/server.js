import { beginSpatial, claimRound } from '../agent/spatialTools.js'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { extname } from 'node:path'
import { initial, exportPlan, selectable, restorePlan } from './drawing.js'
import { startTrial, registerTrial, sourceFor, confirmTrial } from '../agent/trial.js'
import { rememberChanges } from '../../shared/planning/spatialMemory.js'
import { change } from '../../shared/layouts/layout.js'
import { sameLayout } from '../../shared/layouts/projects.js'
import { readProject } from './import.js'
import { chat, floorIntent, floorActions, planDay } from '../agent/agent.js'

import { createAuth } from '../auth/auth.js'

const fresh = () => ({ list: initial, history: [], memory:{}, drafts:new Map(), undo: [], busy: false })
function checkpoint(s) {
  s.undo.push({ list: s.list, history: s.history, memory:s.memory })
  s.drafts.clear()
  if (s.undo.length > 30) s.undo.shift()
}
const view = (s) => ({
  items: selectable(s.list),
  canUndo: !!s.undo.length,
  previous: s.undo.length ? selectable(s.undo.at(-1).list) : null,
  history: s.history,
  configured: !!process.env.DEEPSEEK_API_KEY,
})
const types = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.json': 'application/json',
}
export function createAppServer(config) {
  const auth = createAuth(config)
  const sessions = new Map()
  let active = 0,
    requests = []
  setInterval(() => {
    for (const [key, s] of sessions) if (!s.busy && Date.now() - s.time > 4 * 3600000) sessions.delete(key)
  }, 600000).unref()

  return createServer(async (req, res) => {
    let path
    try { path = new URL(req.url, 'http://localhost').pathname }
    catch { res.writeHead(400).end(); return }
    res.setHeader('X-Frame-Options', 'SAMEORIGIN')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cache-Control', 'no-store')
    function fail(code, error) {
      res.writeHead(code, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error }))
    }
    if (req.method === 'GET') {
      const loggedIn = auth.valid(req)
      if (path === '/auth/session') {
        if (!loggedIn) return fail(401, '请先登录')
        return res.end('{}')
      }
      const home = path === '/' || path === '/index.html'
      const file = home && !loggedIn ? '/login.html' : home ? '/index.html' : path
      if (!loggedIn && file !== '/login.html') return fail(401, '请先登录')
      if (!/^\/(login\.html|index\.html|plan\.json|assets\/[\w.-]+\.(js|css))$/.test(file)) return fail(404, '找不到文件')
      try {
        const body = readFileSync('dist' + file)
        res.setHeader('Content-Type', types[extname(file)] + '; charset=utf-8')
        return res.end(body)
      } catch {
        return fail(404, '请先运行 npm run build')
      }
    }
    if (
      req.method !== 'POST' ||
      req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json' ||
      req.headers['sec-fetch-site'] === 'cross-site'
    )
      return fail(403, '请求被拒绝')
    if (path !== '/auth/login' && !auth.valid(req)) return fail(401, '请先登录')
    let data
    try {
      let raw = ''
      req.setEncoding('utf8')
      for await (const part of req) {
        raw += part
        if (raw.length > (path === '/import' ? 262144 : path === '/floor-chat' ? 65536 : 16384)) return fail(413, '请求太长')
      }
      data = JSON.parse(raw)
    } catch {
      return fail(400, '请求格式错误')
    }
    res.setHeader('Content-Type', 'application/json')
    if (path === '/auth/login') return auth.login(req, res, data, fail)
    if (!auth.valid(req)) return fail(401, '请先登录')
    if (path === '/auth/logout') return auth.logout(req, res)
    const key = data?.session
    if (typeof key !== 'string' || !/^[-a-f0-9]{36}$/.test(key)) return fail(400, '会话无效')
    if (!sessions.has(key)) {
      if (sessions.size >= 200) return fail(429, '会话过多')
      const created = fresh()
      if (data.resume && path !== '/reset') {
        try {
          created.list = restorePlan(data.resume)
        } catch {
          return fail(400, '无法恢复此标签页的布局，请打开新标签页加载备份')
        }
      }
      sessions.set(key, created)
    }
    const s = sessions.get(key)
    s.time = Date.now()
    if (path === '/cancel') {
      if(s.spatial?.id===data.taskId) delete s.spatial
      if (s.job && s.job.id === data.requestId) s.job.controller.abort()
      res.setHeader('Content-Type', 'application/json')
      return res.end('{}')
    }
    if (s.busy) return fail(409, '请等待当前调整完成')
    if(path!=='/floor-chat' && path!=='/state' && path!=='/export') delete s.spatial
    // A duplicated tab can share a session ID with an older view. Compare
    // before any work, while this session is idle. /state refreshes the view.
    if (path !== '/state' && path !== '/import' && data.resume != null && !sameLayout(s.list, data.resume))
      return fail(409, '图纸已在其他页面更改，请刷新后再操作。')
    if (path === '/export') {
      try {
        return res.end(exportPlan(s.list))
      } catch {
        return fail(500, '导出失败')
      }
    }
    if (path === '/import') {
      try {
        const parsed = readProject(data.document)
        res.setHeader('Content-Type', 'application/json')
        return res.end(JSON.stringify(parsed))
      } catch (e) {
        return fail(400, e instanceof TypeError ? '无法识别户型数据' : e.message)
      }
    }
    if (path === '/edit') {
      try {
        const { next } = change(s.list, data.actions)
        checkpoint(s)
        s.memory = rememberChanges(s.memory,selectable(s.list),selectable(next))
        s.list = next
      } catch (e) {
        return fail(400, e.message)
      }
    } else if (path === '/apply') {
      try {
        const next = restorePlan(data.items)
        const memory = data.candidateId != null ? confirmTrial(s,data.candidateId,next) : {}
        checkpoint(s)
        s.memory = memory
        s.list = next
        s.history = [
          ...s.history,
          { role: 'user', content: '应用所选布局方案' },
          { role: 'assistant', content: '已应用方案，后续以新图纸为准。可以撤销本次应用。' },
        ].slice(-30)
      } catch (e) {
        return fail(400, e.message)
      }
    } else if (path === '/undo') {
      const snapshot = s.undo.pop()
      if (snapshot) {
        Object.assign(s, snapshot)
        s.drafts.clear()
      }
    } else if (path === '/reset') Object.assign(s, fresh())
    else if (path === '/day' || path === '/chat' || path === '/floor-chat') {
      const text = data.text
      if (typeof text !== 'string' || !text.trim() || text.length > 500) return fail(400, '请输入 1 至 500 字')
      let source
      if (path === '/chat') {
        try { source = sourceFor(s, data.candidateId) }
        catch(e) { return fail(409,e.message) }
      }
      requests = requests.filter((t) => Date.now() - t < 60000)
      const continuation=path==='/floor-chat' && data.taskId!=null
      if (active >= 3 || (!continuation && requests.length >= 12)) return fail(429, '请求较多，请稍后再试')
      if(continuation){
        try { claimRound(s.spatial,data) } catch(e) { return fail(409,e.message) }
      } else {
        delete s.spatial
        requests.push(Date.now())
      }
      active++
      s.busy = true
      const controller = new AbortController()
      s.job = { id: data.requestId || crypto.randomUUID(), controller }
      res.once('close', () => {
        if (!res.writableEnded) controller.abort()
      })
      res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'X-Accel-Buffering': 'no' })
      const emit = (obj) => !controller.signal.aborted && res.write(JSON.stringify(obj) + '\n')
      try {
        if (path === '/day') {
          emit(await planDay(text, controller.signal))
          return
        }
        if (path === '/floor-chat') {
          if(continuation){
            const job=s.spatial
            const steps=await floorActions(job,data.feedback,controller.signal)
            controller.signal.throwIfAborted()
            if(job!==s.spatial) return emit({error:'空间试摆已过期。'})
            job.last=steps
            emit({taskId:job.id,steps})
          }else{
            const out=await floorIntent(text,data.context,controller.signal)
            controller.signal.throwIfAborted()
            if(out.task?.mode==='adjust'){
              s.spatial=beginSpatial(text,data.context,out.task)
              out.taskId=s.spatial.id
            }
            emit(out)
          }
          return
        }
        emit({ step: '正在理解需求' })
        const workspace = startTrial(source.list,text,data.selected,source)
        const { reply, guidance } = await chat(
          source.list,
          s.history,
          text,
          data.selected,
          emit,
          undefined,
          true,
          data.simulation,
          controller.signal,
          workspace,
        )
        controller.signal.throwIfAborted()
        registerTrial(s,workspace,source)
        // All model calls are previews. Only explicit user actions write the drawing.
        s.history = [
          ...s.history,
          { role: 'user', content: text },
          { role: 'assistant', content: reply, guidance, reportId: data.simulation?.dayRank ? crypto.randomUUID() : undefined },
        ].slice(-30)
        emit({ ...view(s), log: [] })
      } catch (e) {
        if (controller.signal.aborted) return
        emit({
          error: e.code === 'SPATIAL_INPUT' || /^(DeepSeek|请在服务端|未找到|模型未|模拟超时|模拟中断)/.test(e.message)
            ? e.message
            : '模型连接超时或不可用，请重试。',
        })
      } finally {
        active--
        s.job = null
        s.busy = false
        res.end()
      }
      return
    } else if (path !== '/state') return fail(404, '未知操作')
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify(view(s)))
  })
}
if (import.meta.main) {
  // Node's --env-file normally lets an inherited shell key shadow the project key.
  try {
    const local = parseEnv(readFileSync('.env', 'utf8'))
    if (local.DEEPSEEK_API_KEY?.trim()) process.env.DEEPSEEK_API_KEY = local.DEEPSEEK_API_KEY.trim()
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  createAppServer().listen(Number(process.env.PORT || 3000), process.env.HOST || '0.0.0.0')
}
