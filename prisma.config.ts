import dotenv from 'dotenv'
import path from 'path'
import { fileURLToPath } from 'url'
import { defineConfig } from 'prisma/config'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
dotenv.config({ path: path.resolve(__dirname, 'apps/api/.env') })

export default defineConfig({
  schema: 'apps/api/prisma/schema.prisma',
})
