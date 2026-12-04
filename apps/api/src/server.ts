import 'dotenv/config'
import { buildApp } from './app.js'

const app = buildApp()
const port = Number(process.env.PORT ?? process.env.API_PORT ?? 3000)
const host = process.env.API_HOST ?? '127.0.0.1'

app.listen({ port, host }).catch((error) => {
  app.log.error(error)
  process.exit(1)
})
