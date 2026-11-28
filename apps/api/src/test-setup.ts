import 'dotenv/config'

process.env.NODE_ENV = 'test'

if (
  process.env.DATABASE_URL &&
  !process.env.DATABASE_URL.includes('bowlbox_test')
) {
  process.env.DATABASE_URL = process.env.DATABASE_URL.replace(
    /\/bowlbox(\?|$)/,
    '/bowlbox_test$1',
  )
}
