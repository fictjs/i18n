import { defineConfig } from '@fictjs/kit/config'
import node from '@fictjs/adapter-node'

export default defineConfig({
  appRoot: 'src',
  routesDir: 'src/routes',
  adapter: node({ host: '127.0.0.1' }),
})
