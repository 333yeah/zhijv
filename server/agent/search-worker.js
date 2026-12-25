import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { optimize } from './optimizer.js'

// Isolate repeated A* runs from the HTTP event loop. When a household is active,
// return every spatially eligible layout for private ranking in the browser.
if (!isMainThread) {
  const { list, settings, limits } = workerData
  const result = optimize(list, settings, limits, (progress) => parentPort.postMessage({ progress }))
  parentPort.postMessage({ result })
}

export function runSearch(list, settings, limits, emit, signal) {
  signal?.throwIfAborted()
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), {
      workerData: { list, settings, limits },
      execArgv: [],
    })
    const abort = () => {
      reject(signal.reason)
      worker.terminate()
    }
    signal?.addEventListener('abort', abort, { once: true })
    const timeout = setTimeout(() => {
      reject(Error('模拟超时，图纸未修改，请缩小优化范围'))
      worker.terminate()
    }, 45000)
    worker.on('message', ({ progress, result }) => {
      if (signal?.aborted) return
      if (progress) emit({ tool: 'optimize_layout', ...progress })
      if (result) resolve(result)
    })
    worker.on('error', reject)
    worker.on('exit', (code) => {
      signal?.removeEventListener('abort', abort)
      clearTimeout(timeout)
      if (code !== 0) reject(Error('模拟中断，图纸未修改'))
    })
  })
}
