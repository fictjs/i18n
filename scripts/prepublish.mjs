// pnpm pack removes prepublishOnly. Only a source-directory publish runs this hook.
console.error(
  'Publish the verified tarballs through a GitHub Release. Direct npm publishing leaves workspace dependencies unresolved. See docs/publishing.md.',
)
process.exitCode = 1
