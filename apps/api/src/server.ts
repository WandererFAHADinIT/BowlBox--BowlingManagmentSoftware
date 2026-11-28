import { createApp } from './app.js'
import { env } from './config/env.js'
import { prisma } from './db/prisma.js'
import { startHoldExpiryWorker } from './jobs/hold-expiry-worker.js'

const app = createApp()
const holdExpiryWorker = startHoldExpiryWorker()
const server = app.listen(env.port, () => {
  console.log(`BowlBox API listening on http://localhost:${env.port}`)
})

let shuttingDown = false

function shutdown(signal: NodeJS.Signals): void {
  if (shuttingDown) {
    return
  }

  shuttingDown = true
  console.log(`Received ${signal}. Shutting down BowlBox API.`)

  void holdExpiryWorker.stop().then(() => {
    server.close(() => {
      void prisma.$disconnect().finally(() => {
        process.exit(0)
      })
    })
  })
}

process.on('SIGINT', () => {
  shutdown('SIGINT')
})

process.on('SIGTERM', () => {
  shutdown('SIGTERM')
})
