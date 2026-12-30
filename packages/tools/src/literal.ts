export function literal(value: unknown) {
  const text = JSON.stringify(value)
  // An own "__proto__" key is data in JSON and a prototype setter in a JS literal.
  return text.includes('"__proto__":') ? 'JSON.parse(' + JSON.stringify(text) + ')' : text
}
