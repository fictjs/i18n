export interface MessageDescriptor<Key extends string = string> {
  id: Key
  message: string
  namespace?: string
  description?: string
}

/** An extraction marker. The tools compile the source text and Vite replaces the call with its ID. */
export function msg<const Key extends string>(definition: MessageDescriptor<Key>): Key {
  return definition.id
}
