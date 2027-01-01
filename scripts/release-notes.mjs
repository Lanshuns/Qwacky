import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')

export function readNotes(version) {
  const lines = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf-8').split('\n')
  const start = lines.indexOf(`## ${version}`)
  if (start === -1) return ''
  const rest = lines.slice(start + 1)
  const end = rest.findIndex((line) => line.startsWith('## '))
  return rest.slice(0, end === -1 ? rest.length : end).join('\n').trim()
}

export function toPlainText(version, notes) {
  const body = notes
    .replace(/^### /gm, '')
    .replace(/^- \*\*(.+?)\*\* - /gm, '- $1: ')
    .replace(/ \(suggested by [^)]*\)/g, '')
    .replace(/\*\*/g, '')
    .replace(/`/g, '"')
    .replace(/^(- .*[^.!?\n])$/gm, '$1.')
  return `What's new in ${version}\n\n${body}`
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [version, outDir = 'releases'] = process.argv.slice(2)
  const notes = version ? readNotes(version) : ''
  if (!notes) {
    console.error(`No "## ${version}" section in CHANGELOG.md`)
    process.exit(1)
  }

  fs.mkdirSync(path.join(root, outDir), { recursive: true })
  fs.writeFileSync(path.join(root, outDir, 'notes.md'), `${notes}\n`)
  fs.writeFileSync(
    path.join(root, outDir, 'amo.json'),
    JSON.stringify({ version: { release_notes: { 'en-US': toPlainText(version, notes) } } }, null, 2)
  )
  console.log(`Release notes for ${version} written to ${outDir}/`)
}
