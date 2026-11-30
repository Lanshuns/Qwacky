import archiver from 'archiver'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const browser = process.argv[2] || 'chrome'
const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '../package.json'), 'utf-8'))
const version = pkg.version

const releasesDir = path.join(__dirname, '../releases')
fs.mkdirSync(releasesDir, { recursive: true })

const outputPath = path.join(releasesDir, `${browser}-v${version}.zip`)
const output = fs.createWriteStream(outputPath)
const archive = archiver('zip', { zlib: { level: 9 } })

output.on('close', () => {
  const sizeKB = (archive.pointer() / 1024).toFixed(1)
  console.log(`Packaged: releases/${browser}-v${version}.zip (${sizeKB} KB)`)
})

archive.on('error', (err) => { throw err })
archive.pipe(output)

const distDir = browser === 'firefox' ? 'dist_firefox' : 'dist_chrome'
archive.glob('**/*', {
  cwd: path.join(__dirname, '..', distDir),
  ignore: ['**/*.map']
})

archive.finalize()
