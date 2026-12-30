import { untrack, useContextAccessor, type FictNode } from '@fictjs/runtime'
import { reactive } from '@fictjs/runtime/advanced'
import { jsx } from '@fictjs/runtime/jsx-runtime'
import { ensure, I18nContext } from './hooks.js'
import type { AppCatalog, AppRichCatalog, DefaultNamespace, Namespace } from './contracts.js'
import type { RichHandler, Argument } from './translator.js'

export type RichComponent = (props: { children: FictNode }) => FictNode
type Slots<Args> = {
  [K in keyof Args]: Args[K] extends RichHandler<FictNode> ? K : never
}[keyof Args]
type Variables<Args> = Omit<Args, Slots<Args>>
type Content<Args> = {
  components: Record<Slots<Args>, RichComponent>
} & (keyof Variables<Args> extends never ? { values?: never } : { values: Variables<Args> })
type RegisteredProps = {
  [N in keyof AppRichCatalog]: {
    [K in keyof AppRichCatalog[N]]: (N extends DefaultNamespace
      ? { namespace?: N }
      : { namespace: N }) & { id: K } & Content<AppRichCatalog[N][K]>
  }[keyof AppRichCatalog[N]]
}[keyof AppRichCatalog]
type LooseProps = {
  namespace?: Namespace
  id: string
  values?: Readonly<Record<string, Argument>>
  components: Readonly<Record<string, RichComponent>>
}
export type TransProps = [keyof AppCatalog | keyof AppRichCatalog] extends [never]
  ? LooseProps
  : RegisteredProps

/** Render a message as Fict children. Translations can only place application-provided components. */
export function Trans(props: TransProps): FictNode {
  const get = useContextAccessor(I18nContext)
  ensure(untrack(() => get()))
  // A manual reactive root avoids inserting a wrapper element into translated prose.
  return reactive(() => {
    const instance = get()!
    const values: Record<string, Argument | RichHandler<FictNode>> = Object.assign(
      Object.create(null),
      props.values,
    )
    for (const [name, component] of Object.entries(props.components)) {
      if (typeof component !== 'function' || Object.hasOwn(values, name))
        throw new TypeError('Invalid slot: ' + name)
      values[name] = (children, { key }) => jsx(component, { children }, key)
    }
    return instance.rich(props.namespace ?? instance.defaultNamespace, props.id, values)
  }) as unknown as FictNode
}
