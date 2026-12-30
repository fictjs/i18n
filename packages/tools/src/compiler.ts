import { parse, TYPE, type MessageFormatElement } from '@formatjs/icu-messageformat-parser'
import {
  CATALOG_FORMAT,
  flattenMessages,
  readCatalog,
  type CompiledCatalog,
  type Part,
  type Message,
  type Messages,
  type NumberOptions,
} from '@fictjs/i18n/core'

export type ArgumentKind = 'string' | 'number' | 'date' | 'select' | 'tag'
export interface MessageInfo {
  message: Message
  args: Readonly<Record<string, ArgumentKind>>
  styles: readonly { group: 'date' | 'time' | 'number'; name: string }[]
}
export interface CompileOptions {
  locale?: string
  ignoreTag?: boolean
}

/** One parse supplies the compact runtime, translator checks and declaration generator. */
export function analyzeMessage(text: string, options: CompileOptions = {}): MessageInfo {
  const args: Record<string, ArgumentKind> = Object.create(null)
  const styles: { group: 'date' | 'time' | 'number'; name: string }[] = []
  const ast = parse(text, {
    requiresOtherClause: true,
    shouldParseSkeletons: true,
    ignoreTag: options.ignoreTag ?? false,
    ...(options.locale ? { locale: new Intl.Locale(options.locale) } : {}),
  })
  function argument(name: string, kind: ArgumentKind) {
    const previous = args[name]
    if (previous && previous !== kind) {
      // A scalar may be interpolated directly as well as used in a selector.
      if (previous === 'string' && (kind === 'number' || kind === 'select')) args[name] = kind
      else if (kind !== 'string' || (previous !== 'number' && previous !== 'select'))
        throw new TypeError(
          'Incompatible uses of argument ' + name + ': ' + previous + ' and ' + kind,
        )
    } else args[name] = kind
  }
  function convert(ast: MessageFormatElement[]): Message {
    if (ast.length === 0) return ''
    if (ast.length === 1 && ast[0]!.type === TYPE.literal) return ast[0]!.value
    return ast.map((el): Part => {
      switch (el.type) {
        case TYPE.literal:
          return el.value
        case TYPE.pound:
          return 0
        case TYPE.argument:
          argument(el.value, 'string')
          return [el.value]
        case TYPE.tag:
          argument(el.value, 'tag')
          return [el.value, 7, convert(el.children)]
        case TYPE.plural:
        case TYPE.select: {
          argument(el.value, el.type === TYPE.select ? 'select' : 'number')
          const cases: Record<string, Message> = Object.create(null)
          for (const [name, branch] of Object.entries(el.options)) {
            if (el.type === TYPE.plural && !/^(=-?\d+|zero|one|two|few|many|other)$/.test(name))
              throw new SyntaxError('Invalid plural category: ' + name)
            cases[name] = convert(branch.value)
          }
          if (el.type === TYPE.select) return [el.value, 1, cases]
          const kind = el.pluralType === 'ordinal' ? 3 : 2
          return el.offset ? [el.value, kind, cases, el.offset] : [el.value, kind, cases]
        }
        case TYPE.number: {
          argument(el.value, 'number')
          if (!el.style) return [el.value, 4]
          if (typeof el.style === 'string') {
            styles.push({ group: 'number', name: el.style })
            return [el.value, 4, el.style]
          }
          const style = el.style.parsedOptions as NumberOptions
          new Intl.NumberFormat(options.locale ?? 'en', style)
          return [el.value, 4, style]
        }
        case TYPE.date:
        case TYPE.time: {
          argument(el.value, 'date')
          const kind = el.type === TYPE.date ? 5 : 6
          if (!el.style) return [el.value, kind]
          if (typeof el.style === 'string') {
            styles.push({ group: kind === 5 ? 'date' : 'time', name: el.style })
            return [el.value, kind, el.style]
          }
          const style = el.style.parsedOptions
          new Intl.DateTimeFormat(options.locale ?? 'en', style)
          return [el.value, kind, style]
        }
      }
    })
  }
  return { message: convert(ast), args, styles }
}

export function compileMessage(text: string, options?: CompileOptions): Message {
  return analyzeMessage(text, options).message
}

export function compileCatalog(source: Messages, options?: CompileOptions): CompiledCatalog {
  const messages: Record<string, Message> = Object.create(null)
  for (const [key, text] of Object.entries(flattenMessages(source))) {
    try {
      messages[key] = compileMessage(text, options)
    } catch (error) {
      throw new SyntaxError('Invalid ICU at ' + key + ': ' + (error as Error).message, {
        cause: error,
      })
    }
  }
  return readCatalog({ format: CATALOG_FORMAT, messages })
}
