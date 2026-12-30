# Fict i18n

[English](README.md) · [运行时指南](docs/runtime.md) · [编译器](docs/compiler.md) · [SSR 和 Kit](docs/server.md) · [示例](examples)

面向 Fict 0.40 的国际化库。在 JSX 内直接读取译文，按路由加载词典。切换语言时，Fict 只更新依赖相关语言和命名空间的绑定，表单输入、光标和组件状态可以保留。ICU 消息在构建阶段编译，浏览器按需加载带类型的词典。

| 入口                                   | 适用场景                                                 |
| -------------------------------------- | -------------------------------------------------------- |
| [`@fictjs/i18n`](packages/i18n)        | 应用级 Provider、响应式翻译、富文本、格式化和 SSR        |
| [`@fictjs/i18n/lite`](docs/runtime.md) | 独立小组件，内联词典、简单插值、同步切换语言             |
| [`@fictjs/i18n/core`](docs/runtime.md) | 独立翻译函数、语言匹配与回退，无需导入 Fict              |
| [`@fictjs/i18n-tools`](packages/tools) | ICU 编译、类型生成、文案提取、伪本地化、CLI 和 Vite 插件 |

## 在本仓库运行

使用 Node 22.18 及以上版本和 pnpm 9.1.1。示例直接使用本地工作区的包。

```sh
pnpm install --frozen-lockfile --strict-peer-dependencies
pnpm build
pnpm example:vite
```

- [Vite 商品页](examples/vite)支持英文、简体中文和阿拉伯文。可以先修改数量、输入收件人，再切换语言。用 `pnpm --dir examples/vite static` 构建中文单语言版本。
- [流式 SSR](examples/ssr) 使用 `pnpm example:ssr` 启动。打开 `http://127.0.0.1:4174/?locale=ar&mode=stream`，也可以将 `mode` 改成 `hydrate` 或 `csr`。
- [Fict Kit](examples/kit) 使用 `pnpm example:kit` 启动。访问 `/en`、`/zh-CN` 或 `/ar`，再通过链接切换语言。

要在独立项目试用尚未发布的改动，请参阅[本地打包说明](CONTRIBUTING.md#test-the-packages-locally)。运行时依赖 `@fictjs/runtime@^0.40.0` 和现代 Intl API，支持 Node 18 及以上版本，提供 ESM、CommonJS 和对应的类型声明。构建工具采用 ESM，要求 Node 22.18 及以上版本。Vite 插件的版本范围为 `^7.3.8 || ^8.4.6`。

## 接入已有 Fict 应用

以下示例假定已配置 Fict、页面有 `#app` 容器，TypeScript 的 `jsxImportSource` 为 `fict`。从 npm 安装[运行时](https://www.npmjs.com/package/@fictjs/i18n)和[构建工具](https://www.npmjs.com/package/@fictjs/i18n-tools)。

> **使用 npm 从 0.1.0 升级**
>
> 如果项目把两个包都锁定在 0.1.0，请运行 `npm install @fictjs/i18n@0.1.1 @fictjs/i18n-tools@0.1.1` 同时升级两个包。单独升级运行时会让 npm 继续解析旧工具包中的 `workspace:^` 依赖，导致 `EUNSUPPORTEDPROTOCOL`。

```sh
pnpm add @fictjs/i18n
pnpm add -D @fictjs/i18n-tools
pnpm exec fict-i18n init
pnpm exec fict-i18n compile
```

`init` 会创建 `fict-i18n.config.ts`、`locales/en/common.json` 和 `locales/zh-CN/common.json`。维护这些源文件即可。`compile` 会生成 `src/i18n.generated`。在 `vite.config.ts` 中，将 i18n 插件放在 Fict 插件前面。

```ts
import { defineConfig } from 'vite'
import fict from '@fictjs/vite-plugin'
import i18n from '@fictjs/i18n-tools/vite'

export default defineConfig({
  plugins: [i18n(), fict({ strictGuarantee: true })],
})
```

将下面的代码放入 `src/main.tsx`，即可使用初始词典中的两条消息。

```tsx
import { $state, onDestroy, render } from 'fict'
import { createI18n, I18nProvider, useI18n } from '@fictjs/i18n'
import { useDocumentLocale } from '@fictjs/i18n/browser'
import { options } from './i18n.generated/catalogs.js'

const app = createI18n({ ...options, locale: 'en' })

function Counter() {
  const { t, locale, pending, setLocale } = useI18n()
  let count = $state(1)
  useDocumentLocale()
  onDestroy(() => app.dispose())
  return (
    <main aria-busy={pending()}>
      <h1>{t('welcome', { name: 'Lin' })}</h1>
      <button onClick={() => count++}>{t('items', { count })}</button>
      <button onClick={() => setLocale(locale() === 'en' ? 'zh-CN' : 'en').catch(console.error)}>
        English / 中文
      </button>
    </main>
  )
}

async function start() {
  await app.load(['common'])
  render(
    () => (
      <I18nProvider value={app}>
        <Counter />
      </I18nProvider>
    ),
    document.querySelector<HTMLElement>('#app')!,
  )
}
void start().catch(console.error)
```

在 JSX 或响应式表达式内调用 `t`、`locale`、`dir` 等读取函数。需要复用派生文案时，写成 `const title = $memo(() => t('title'))`，在 JSX 中使用 `title()`。翻译调用保持同步，渲染前用 `load` 加载当前页面。切换语言时，所有必需的词典准备好才会一起生效。加载失败时保留原语言，新请求替代旧请求时旧调用返回 `false`。

只需要少量静态文案和 `{name}` 插值时，可以直接使用[内联词典](packages/i18n/README.md)。复数、序数、选择分支、日期、数字格式和富文本标签使用 ICU 编译流程。富文本中的链接和事件由应用提供，翻译文件只决定标签的位置与内容。

## 开发与交付

- 用 `pnpm exec fict-i18n check --strict` 检查缺失翻译、参数不一致和未使用的键。用 `pnpm exec fict-i18n extract` 导出原文、说明和引用位置。
- [编译器指南](docs/compiler.md)介绍按需加载、单语言构建、按消息导出、类型生成和热更新。裁剪默认为关闭，开启前请核对动态键并按需配置 `keep`。
- [SSR 和 Kit 指南](docs/server.md)说明如何协商语言、隔离请求、序列化快照以及水合后释放缓存。SSR 首帧使用服务端选定的语言和时区。
- [迁移指南](docs/migration.md)覆盖 i18next、FormatJS 和源码优先的工作流。[性能报告](docs/performance.md)区分包入口、Vite 应用、运行时耗时和十万条消息的类型检查成本。
- 参见[贡献与验证说明](CONTRIBUTING.md)和 [MIT 许可证](LICENSE)。
