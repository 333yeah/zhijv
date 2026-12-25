let lock

function lockWorkspace() {
  if (lock) return
  lock = document.createElement('dialog')
  lock.style.cssText = 'inset:0;margin:0;padding:0;border:0;width:100%;height:100%;max-width:none;max-height:none'
  lock.oncancel = event => event.preventDefault()
  const frame = document.createElement('iframe')
  frame.src = '/login.html'
  frame.title = '重新登录'
  frame.style.cssText = 'display:block;border:0;width:100%;height:100%'
  lock.append(frame)
  document.body.append(lock)
  lock.showModal()
}

export async function apiFetch(path, options) {
  const response = await fetch(path, options)
  if (response.status === 401) lockWorkspace()
  return response
}

async function checkSession() {
  try {
    const response = await apiFetch('/auth/session')
    if (response.ok && lock) {
      lock.close()
      lock.remove()
      lock = null
    }
  } catch {
    // Retry on the next check if the network is down.
  }
}

window.addEventListener('message', event => {
  if (event.origin === location.origin && event.data === 'signed-in') checkSession()
})
window.addEventListener('pageshow', checkSession)
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) checkSession()
})
setInterval(checkSession, 60000)

const channel = new BroadcastChannel('zhiju-login')
channel.onmessage = checkSession

export async function logout() {
  if (!confirm('退出登录？请先保存需要保留的方案。')) return
  try {
    const response = await fetch('/auth/logout', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
    })
    if (!response.ok && response.status !== 401) throw new Error()
    channel.postMessage('logout')
    location.replace('/')
  } catch {
    alert('退出失败，请检查网络后重试')
  }
}
